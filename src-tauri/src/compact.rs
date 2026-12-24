// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

//! A compacted copy of an open PDF, made before the user says where it goes, so the question can
//! show how large it is.
//!
//! [`compact_stage`] has kernkraft write the copy into its private staging folder
//! (`$XDG_CACHE_HOME/kern/staging`, readable by this user only) and answers both sizes.
//! [`compact_save`] then writes it to a path where nothing is, and [`compact_discard`] drops it. A
//! copy belongs to the window that made it and goes with it; one left behind by a crash goes when
//! the folder is next opened.

use std::collections::HashMap;
use std::fs::{self, File};
use std::io;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError};

use kernkraft_fs::{write_atomic, Expect, FsError, PrivateCache};
use kernkraft_tauri::{KernkraftExt, WireError, WirePath};
use serde::Serialize;
use tauri::{AppHandle, Manager, Runtime, WebviewWindow};

use crate::windows::{blocking, io_error, wire_error};

/// Kern's folder in the cache folder.
const APP_DIR: &str = "kern";

/// The copies waiting for the user's answer.
#[derive(Default)]
pub struct CompactState {
    cache_home: Option<PathBuf>,
    waiting: Mutex<Waiting>,
}

#[derive(Default)]
struct Waiting {
    /// Opened, and so emptied, once: when this run makes its first copy.
    staging: Option<PrivateCache>,
    last_id: u64,
    copies: HashMap<u64, StagedCopy>,
}

struct StagedCopy {
    file: PathBuf,
    window: String,
}

/// A compacted copy that waits to be saved.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct CompactedCopy {
    pub id: u64,
    /// The size of the document's file now, in bytes; none when it cannot be read, as after the
    /// file was deleted.
    pub before: Option<u64>,
    /// The size of the copy, in bytes.
    pub after: u64,
}

impl CompactState {
    /// Copies wait under `cache_home`; without one, none can be made.
    pub fn new(cache_home: Option<PathBuf>) -> Self {
        Self {
            cache_home,
            waiting: Mutex::default(),
        }
    }

    pub fn from_env() -> Self {
        Self::new(kernkraft_fs::base_dirs().map(|dirs| dirs.cache))
    }

    fn lock(&self) -> MutexGuard<'_, Waiting> {
        // Nothing can panic while the list is locked and half changed.
        self.waiting.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// A new name ending in `.ext` in the staging folder, for a file the caller writes and
    /// removes.
    pub(crate) fn scratch_file(&self, ext: &str) -> Result<PathBuf, WireError> {
        self.place(ext).map(|(_, file)| file)
    }

    /// `path` names a file directly in the staging folder.
    pub(crate) fn stages(&self, path: &Path) -> bool {
        let waiting = self.lock();
        let dir = waiting.staging.as_ref().map(PrivateCache::dir);
        dir.is_some() && path.parent() == dir && path.file_name().is_some()
    }

    /// A number for a new file, and the path it is to be written to.
    fn place(&self, ext: &str) -> Result<(u64, PathBuf), WireError> {
        let Some(cache_home) = &self.cache_home else {
            return Err(wire_error(
                "NoCacheDir",
                "neither HOME nor XDG_CACHE_HOME names a folder to make the copy in",
                None,
            ));
        };
        let mut waiting = self.lock();
        if waiting.staging.is_none() {
            waiting.staging = Some(PrivateCache::open(cache_home, APP_DIR)?);
        }
        waiting.last_id += 1;
        let id = waiting.last_id;
        let dir = waiting.staging.as_ref().map(PrivateCache::dir);
        let file = dir.unwrap_or(cache_home).join(format!("{id}.{ext}"));
        Ok((id, file))
    }

    fn file_of(&self, id: u64) -> Result<PathBuf, WireError> {
        let waiting = self.lock();
        waiting
            .copies
            .get(&id)
            .map(|c| c.file.clone())
            .ok_or_else(|| {
                wire_error(
                    "NoCompactedCopy",
                    "the compacted copy is no longer there",
                    None,
                )
            })
    }

    fn discard(&self, id: u64) -> Result<(), WireError> {
        let copy = self.lock().copies.remove(&id);
        copy.map_or(Ok(()), |copy| remove(&copy.file))
    }

    /// Drops the copies window `label` made, or every copy for `None`.
    fn discard_of(&self, label: Option<&str>) {
        let gone: Vec<StagedCopy> = self
            .lock()
            .copies
            .extract_if(|_, copy| label.is_none_or(|label| copy.window == label))
            .map(|(_, copy)| copy)
            .collect();
        for copy in gone {
            if let Err(e) = remove(&copy.file) {
                eprintln!("kern: {e:?}");
            }
        }
    }
}

fn remove(file: &Path) -> Result<(), WireError> {
    match fs::remove_file(file) {
        Err(e) if e.kind() != io::ErrorKind::NotFound => Err(io_error(file, &e)),
        _ => Ok(()),
    }
}

fn size(file: &Path) -> Result<u64, WireError> {
    let meta = fs::metadata(file).map_err(|e| io_error(file, &e))?;
    Ok(meta.len())
}

fn state<R: Runtime>(app: &AppHandle<R>) -> tauri::State<'_, CompactState> {
    app.state::<CompactState>()
}

/// The copies window `label` made are dropped; every window's for `None`.
pub fn window_gone<R: Runtime>(app: &AppHandle<R>, label: Option<&str>) {
    if let Some(state) = app.try_state::<CompactState>() {
        state.discard_of(label);
    }
}

/// Makes a compacted copy of the open PDF `handle`, whose file is `path`, as it stands with its
/// unsaved changes. `job` is a number `pdf_cancel_job` and `pdf_job_progress` take; a cancelled
/// copy leaves nothing behind.
#[tauri::command]
pub async fn compact_stage<R: Runtime>(
    window: WebviewWindow<R>,
    handle: i64,
    path: WirePath,
    job: Option<u64>,
) -> Result<CompactedCopy, WireError> {
    let path = path.to_path_buf().map_err(WireError::from)?;
    blocking(move || {
        let app = window.app_handle();
        // The copy is made from the open document, so a file that is gone or cannot be read does
        // not stand in its way: it may be the only way to get the PDF back.
        let before = size(&path).ok();
        let (id, file) = state(app).place("pdf")?;
        app.kernkraft()
            .pdf_compact(handle, WirePath::from(file.as_path()), job)?;
        let copy = StagedCopy {
            file: file.clone(),
            window: window.label().to_owned(),
        };
        state(app).lock().copies.insert(id, copy);
        // A window closed while its copy was made has had its copies dropped already.
        if app.get_webview_window(window.label()).is_none() {
            state(app).discard(id)?;
        }
        let after = size(&file)?;
        Ok(CompactedCopy { id, before, after })
    })
    .await
}

/// Writes copy `id` to `out`, where nothing may be (else `Exists`, and the copy still waits), and
/// drops it.
#[tauri::command]
pub async fn compact_save<R: Runtime>(
    app: AppHandle<R>,
    id: u64,
    out: WirePath,
) -> Result<(), WireError> {
    let out = out.to_path_buf().map_err(WireError::from)?;
    blocking(move || {
        let file = state(&app).file_of(id)?;
        let mut copy = File::open(&file).map_err(|e| io_error(&file, &e))?;
        write_atomic(&out, Expect::Nothing, |to| {
            io::copy(&mut copy, to).map(|_| ())
        })
        .map_err(|e: FsError| WireError::from(e))?;
        // The user has the copy: one that cannot be removed here goes with the folder's next use.
        if let Err(e) = state(&app).discard(id) {
            eprintln!("kern: {e:?}");
        }
        Ok(())
    })
    .await
}

/// Drops copy `id`; one that is gone already is no error.
#[tauri::command]
pub async fn compact_discard<R: Runtime>(app: AppHandle<R>, id: u64) -> Result<(), WireError> {
    blocking(move || state(&app).discard(id)).await
}
