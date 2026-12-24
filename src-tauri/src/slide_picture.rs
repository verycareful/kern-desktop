// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

//! Pictures on their way onto a slide: the clipboard's, held in a file of Kern's private staging
//! folder for as long as the engine reads it, and the size of one dropped on the slide. A window
//! that shows a deck may do these and nothing else with the clipboard of pictures.

use std::fs::{self, File};
use std::io::{ErrorKind, Write};

use kernkraft_tauri::{WireError, WirePath};
use tauri::{AppHandle, Manager, Runtime, WebviewWindow};

use crate::clipboard::{focused, image_extension, on_main, request_picture};
use crate::compact::CompactState;
use crate::pick::{picture_size as size_of, PickedPicture};
use crate::windows::{blocking, io_error, wire_error};

/// Writes the clipboard's picture to the staging folder and answers where it is and how large.
/// `None` when the clipboard holds no picture.
#[tauri::command]
pub async fn paste_picture_stage<R: Runtime>(
    window: WebviewWindow<R>,
) -> Result<Option<PickedPicture>, WireError> {
    focused(&window).await?;
    let app = window.app_handle().clone();
    let Some((target, bytes)) = on_main(&app, request_picture).await? else {
        return Ok(None);
    };
    let ext = image_extension(&target)
        .ok_or_else(|| wire_error("Clipboard", format!("no file extension for {target}"), None))?;
    blocking(move || {
        let path = app.state::<CompactState>().scratch_file(&ext)?;
        File::create_new(&path)
            .and_then(|mut file| file.write_all(&bytes))
            .map_err(|e| io_error(&path, &e))?;
        match size_of(&path) {
            Ok((width, height)) => Ok(Some(PickedPicture {
                path: WirePath::from(path.as_path()),
                width,
                height,
            })),
            Err(e) => {
                let _ = fs::remove_file(&path);
                Err(e)
            }
        }
    })
    .await
}

/// Removes a staged picture. A path outside the staging folder is refused: this removes nothing
/// of the user's.
#[tauri::command]
pub fn paste_picture_discard<R: Runtime>(
    app: AppHandle<R>,
    path: WirePath,
) -> Result<(), WireError> {
    let path = path.to_path_buf().map_err(WireError::from)?;
    if !app.state::<CompactState>().stages(&path) {
        return Err(wire_error(
            "Denied",
            "that file is not a staged picture".to_string(),
            Some(&path),
        ));
    }
    match fs::remove_file(&path) {
        Err(e) if e.kind() != ErrorKind::NotFound => Err(io_error(&path, &e)),
        _ => Ok(()),
    }
}

/// The size in pixels of the picture at `path`, from its header.
#[tauri::command]
pub async fn picture_size(path: WirePath) -> Result<PickedPicture, WireError> {
    let file = path.to_path_buf().map_err(WireError::from)?;
    blocking(move || {
        let (width, height) = size_of(&file)?;
        Ok(PickedPicture {
            path,
            width,
            height,
        })
    })
    .await
}
