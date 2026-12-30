// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

//! The system's file chooser, for the operations that name files: the files Merge joins, the
//! folder Split writes into, where Extract and Merge write, and the picture, captions or 3-D model
//! put on a slide.
//!
//! The chooser is the `dialog` plugin's builder, called from Kern's own commands and not through
//! the plugin's `open` and `save` commands. Those two add every file and folder they return to the
//! asset protocol's scope for the rest of the run, so the webview could read each one as a picture;
//! the builder itself does not. No window holds a `dialog:*` permission, so the plugin's commands
//! are refused everywhere (tests/acl.rs pins it).
//!
//! The answer is a [`WirePath`], so a name that is not UTF-8 reaches the page unchanged. A chooser
//! that is closed answers `None`. Nothing here creates or writes a file: the chooser may offer to
//! replace a file, and the operation that then writes (kernkraft's merge, extract, split) refuses
//! a file that exists.

use std::path::{Path, PathBuf};

use kernkraft_tauri::{WireError, WirePath};
use tauri::{Runtime, WebviewWindow};
use tauri_plugin_dialog::{DialogExt, FilePath};

use crate::windows::wire_error;

/// The extension the chooser's filter offers.
const PDF_EXTENSIONS: &[&str] = &["pdf", "PDF"];

/// The kinds of picture a presentation takes as they are.
const PICTURE_EXTENSIONS: &[&str] = &[
    "png", "PNG", "jpg", "JPG", "jpeg", "JPEG", "gif", "GIF", "bmp", "BMP", "tif", "TIF", "tiff",
    "TIFF",
];

const THEME_EXTENSIONS: &[&str] = &[
    "thmx", "pptx", "potx", "ppsx", "pptm", "THMX", "PPTX", "POTX", "PPSX", "PPTM",
];

/// The kinds of video and sound a presentation takes, as kernkraft names a format by its ending.
const MEDIA_EXTENSIONS: &[&str] = &[
    "mp4", "MP4", "m4v", "M4V", "mov", "MOV", "wmv", "WMV", "avi", "AVI", "webm", "WEBM", "mkv",
    "MKV", "mp3", "MP3", "wav", "WAV", "m4a", "M4A", "aac", "AAC", "wma", "WMA", "ogg", "OGG",
];

/// A chosen picture and its size in pixels, which gives the object its proportion.
#[derive(Debug, serde::Serialize)]
pub struct PickedPicture {
    pub path: WirePath,
    pub width: i32,
    pub height: i32,
}

/// The size of the picture at `path`, read from its header without decoding it.
pub fn picture_size(path: &Path) -> Result<(i32, i32), WireError> {
    match gtk::gdk_pixbuf::Pixbuf::file_info(path) {
        Some((_, width, height)) if width > 0 && height > 0 => Ok((width, height)),
        _ => Err(wire_error(
            "BadPicture",
            "the file could not be read as a picture".to_string(),
            None,
        )),
    }
}

/// Asks for one picture. `None` when the chooser is closed.
#[tauri::command]
pub async fn pick_picture<R: Runtime>(
    window: WebviewWindow<R>,
    title: String,
) -> Result<Option<PickedPicture>, WireError> {
    let builder = start_in(&window, &title, &None)?.add_filter("Pictures", PICTURE_EXTENSIONS);
    let Some(picked) = builder.blocking_pick_file() else {
        return Ok(None);
    };
    let path = path_of(picked)?;
    let (width, height) = picture_size(&path)?;
    Ok(Some(PickedPicture {
        path: WirePath::from(path.as_path()),
        width,
        height,
    }))
}

fn path_of(picked: FilePath) -> Result<PathBuf, WireError> {
    picked.into_path().map_err(|e| {
        wire_error(
            "BadPath",
            format!("the file chooser answered with something that is not a path: {e}"),
            None,
        )
    })
}

fn start_in<R: Runtime>(
    window: &WebviewWindow<R>,
    title: &str,
    folder: &Option<WirePath>,
) -> Result<tauri_plugin_dialog::FileDialogBuilder<R>, WireError> {
    let mut builder = window.dialog().file().set_parent(window).set_title(title);
    if let Some(folder) = folder {
        builder = builder.set_directory(folder.to_path_buf().map_err(WireError::from)?);
    }
    Ok(builder)
}

/// Asks for a file of captions (WebVTT). `None` when the chooser is closed.
#[tauri::command]
pub async fn pick_captions<R: Runtime>(
    window: WebviewWindow<R>,
    title: String,
) -> Result<Option<WirePath>, WireError> {
    let builder = start_in(&window, &title, &None)?.add_filter("WebVTT captions", &["vtt"]);
    builder
        .blocking_pick_file()
        .map(|picked| path_of(picked).map(|path| WirePath::from(path.as_path())))
        .transpose()
}

/// Asks for a 3-D model in binary glTF. `None` when the chooser is closed.
#[tauri::command]
pub async fn pick_model<R: Runtime>(
    window: WebviewWindow<R>,
    title: String,
) -> Result<Option<WirePath>, WireError> {
    let builder = start_in(&window, &title, &None)?.add_filter("3D models", &["glb", "GLB"]);
    builder
        .blocking_pick_file()
        .map(|picked| path_of(picked).map(|path| WirePath::from(path.as_path())))
        .transpose()
}

/// Asks for one video or sound file. `None` when the chooser is closed.
#[tauri::command]
pub async fn pick_media<R: Runtime>(
    window: WebviewWindow<R>,
    title: String,
) -> Result<Option<WirePath>, WireError> {
    let builder = start_in(&window, &title, &None)?.add_filter("Video and sound", MEDIA_EXTENSIONS);
    builder
        .blocking_pick_file()
        .map(|picked| path_of(picked).map(|path| WirePath::from(path.as_path())))
        .transpose()
}

/// Asks for a theme file, or a presentation or template to take the theme of. `None` when the
/// chooser is closed. The answer is text, since the engine's theme edit takes a path as text.
#[tauri::command]
pub async fn pick_theme<R: Runtime>(
    window: WebviewWindow<R>,
    title: String,
) -> Result<Option<String>, WireError> {
    let builder =
        start_in(&window, &title, &None)?.add_filter("Themes and presentations", THEME_EXTENSIONS);
    let Some(picked) = builder.blocking_pick_file() else {
        return Ok(None);
    };
    path_of(picked)?
        .into_os_string()
        .into_string()
        .map(Some)
        .map_err(|name| {
            wire_error(
                "BadPath",
                format!(
                    "a theme is not read from a file whose name is not UTF-8: {}",
                    name.to_string_lossy()
                ),
                None,
            )
        })
}

/// Asks for one or more PDF files. `None` when the chooser is closed.
#[tauri::command]
pub async fn pick_pdfs<R: Runtime>(
    window: WebviewWindow<R>,
    title: String,
    folder: Option<WirePath>,
) -> Result<Option<Vec<WirePath>>, WireError> {
    let builder = start_in(&window, &title, &folder)?.add_filter("PDF", PDF_EXTENSIONS);
    let Some(picked) = builder.blocking_pick_files() else {
        return Ok(None);
    };
    picked
        .into_iter()
        .map(|p| Ok(WirePath::from(path_of(p)?.as_path())))
        .collect::<Result<Vec<_>, WireError>>()
        .map(Some)
}

/// Asks for a folder. `None` when the chooser is closed.
#[tauri::command]
pub async fn pick_folder<R: Runtime>(
    window: WebviewWindow<R>,
    title: String,
    folder: Option<WirePath>,
) -> Result<Option<WirePath>, WireError> {
    let builder = start_in(&window, &title, &folder)?;
    match builder.blocking_pick_folder() {
        Some(p) => Ok(Some(WirePath::from(path_of(p)?.as_path()))),
        None => Ok(None),
    }
}

/// Asks where to write a PDF, starting in `folder` with the name `file_name`. `None` when the
/// chooser is closed.
#[tauri::command]
pub async fn pick_save_pdf<R: Runtime>(
    window: WebviewWindow<R>,
    title: String,
    folder: Option<WirePath>,
    file_name: Option<String>,
) -> Result<Option<WirePath>, WireError> {
    let mut builder = start_in(&window, &title, &folder)?.add_filter("PDF", PDF_EXTENSIONS);
    if let Some(name) = file_name {
        builder = builder.set_file_name(name);
    }
    match builder.blocking_save_file() {
        Some(p) => Ok(Some(WirePath::from(path_of(p)?.as_path()))),
        None => Ok(None),
    }
}
