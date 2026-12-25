// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

//! Links from one document to another file: what a relative link in a Markdown file leads to, and
//! the heading a link asks for, handed to whichever window shows the file.

use std::collections::HashMap;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};

use kernkraft_tauri::{WireError, WirePath};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Runtime, State};

use crate::open::Kind;
use crate::windows::{blocking, file_kind, io_error};

/// Told to every window when a heading of a document is asked for.
pub const EVENT_HEADING_ASKED: &str = "kern://heading-asked";

/// What a link to a file leads to.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum LinkedFile {
    /// A document Kern opens itself.
    File {
        path: WirePath,
    },
    Folder,
    /// A file of a type Kern does not open.
    OtherType,
    Missing,
}

/// The path `link` leads to from the folder of `document`. A leading slash means that folder too,
/// as kernkraft reads it when it checks the links of a render.
fn target(document: &Path, link: &str) -> PathBuf {
    let folder = document.parent().unwrap_or(Path::new("/"));
    folder.join(link.trim_start_matches('/'))
}

/// `path` without `.` and `..`, its folder resolved on the disk: `..` after a symbolic link leads
/// where the system goes, not to the folder named before it.
fn plain(path: PathBuf) -> io::Result<PathBuf> {
    use std::path::Component::{CurDir, ParentDir};
    if !path.components().any(|c| matches!(c, CurDir | ParentDir)) {
        return Ok(path);
    }
    match (path.parent(), path.file_name()) {
        (Some(folder), Some(name)) => Ok(folder.canonicalize()?.join(name)),
        _ => path.canonicalize(),
    }
}

/// What the link `link` of `document` leads to: a relative path without its `?` and `#` parts, its
/// `%` escapes decoded.
#[tauri::command]
pub async fn linked_file<R: Runtime>(
    app: AppHandle<R>,
    document: WirePath,
    link: String,
) -> Result<LinkedFile, WireError> {
    let document = document.to_path_buf().map_err(WireError::from)?;
    let found = blocking(move || {
        let path = target(&document, &link);
        let looked = std::fs::metadata(&path).and_then(|m| Ok((m.is_dir(), plain(path.clone())?)));
        match looked {
            Ok(found) => Ok(Some(found)),
            Err(e)
                if matches!(
                    e.kind(),
                    io::ErrorKind::NotFound | io::ErrorKind::NotADirectory
                ) =>
            {
                Ok(None)
            }
            Err(e) => Err(io_error(&path, &e)),
        }
    })
    .await?;
    Ok(match found {
        None => LinkedFile::Missing,
        Some((true, _)) => LinkedFile::Folder,
        Some((false, path)) => match file_kind(&app, &path).await?.0 {
            Kind::Text | Kind::Pdf | Kind::Slides | Kind::Book => LinkedFile::File {
                path: WirePath::from(path.as_path()),
            },
            _ => LinkedFile::OtherType,
        },
    })
}

/// The headings asked for and not yet gone to, by file, whatever name leads to it.
#[derive(Default)]
pub struct HeadingState(Mutex<HashMap<PathBuf, String>>);

fn key(path: &WirePath) -> Result<PathBuf, WireError> {
    let path = path.to_path_buf().map_err(WireError::from)?;
    Ok(path.canonicalize().unwrap_or(path))
}

/// Asks for heading `heading` (a link's part after `#`) of the open document `path`: the window
/// that shows it takes it with [`heading_take`].
#[tauri::command]
pub async fn heading_ask<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, HeadingState>,
    path: WirePath,
    heading: String,
) -> Result<(), WireError> {
    let key = blocking(move || key(&path)).await?;
    let mut asked = state.0.lock().unwrap_or_else(PoisonError::into_inner);
    asked.insert(key, heading);
    drop(asked);
    app.emit(EVENT_HEADING_ASKED, ())
        .map_err(crate::windows::window_error)
}

/// The heading asked for in `path`, once.
#[tauri::command]
pub async fn heading_take(
    state: State<'_, HeadingState>,
    path: WirePath,
) -> Result<Option<String>, WireError> {
    let key = blocking(move || key(&path)).await?;
    let mut asked = state.0.lock().unwrap_or_else(PoisonError::into_inner);
    Ok(asked.remove(&key))
}
