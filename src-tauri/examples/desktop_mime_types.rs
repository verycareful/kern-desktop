// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

//! Prints the `MimeType=` line of Kern's desktop entry.
//!
//! The entry claims the types Kern takes: `inode/directory`, [`PDF_MIME`], [`EPUB_MIME`],
//! [`DECK_MIMES`], and every type in the database's `mime/types` list that is text and that
//! [`is_usually_another_app_s`] does not leave to another application. Kern
//! opens more than it claims: a web page opens in the editor when asked for.
//!
//! `mime/types` is the one-type-per-line list `update-mime-database` writes
//! beside `globs2`, `subclasses` and `aliases`. Only the system data
//! directory is read (default `/usr/share`, or the first argument), never a
//! user's own, because the output is committed and installed for everyone.
//!
//! Run with `cargo run --example desktop_mime_types [data_dir]`.

use std::path::PathBuf;
use std::process::ExitCode;

use kern_lib::handled::{is_usually_another_app_s, DIRECTORY_MIME};
use kern_lib::open::{DECK_MIMES, EPUB_MIME, PDF_MIME};
use kernkraft_xdg_apps::MimeDb;

const DEFAULT_DATA_DIR: &str = "/usr/share";

fn main() -> ExitCode {
    let data_dir = std::env::args_os()
        .nth(1)
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(DEFAULT_DATA_DIR));
    let types_path = data_dir.join("mime").join("types");
    let listed = match std::fs::read_to_string(&types_path) {
        Ok(text) => text,
        Err(e) => {
            eprintln!("cannot read {}: {e}", types_path.display());
            return ExitCode::FAILURE;
        }
    };
    let db = match MimeDb::load(std::slice::from_ref(&data_dir)) {
        Ok(db) => db,
        Err(e) => {
            eprintln!(
                "cannot load the MIME database in {}: {e}",
                data_dir.display()
            );
            return ExitCode::FAILURE;
        }
    };
    let mut text: Vec<&str> = listed
        .lines()
        .map(str::trim)
        .filter(|mime| !mime.is_empty() && db.is_text(mime) && !is_usually_another_app_s(mime))
        .collect();
    if text.is_empty() {
        eprintln!("{} lists no text type", types_path.display());
        return ExitCode::FAILURE;
    }
    text.extend([PDF_MIME, EPUB_MIME]);
    text.extend(DECK_MIMES);
    text.sort_unstable();
    text.dedup();
    let mut line = format!("MimeType={DIRECTORY_MIME};");
    for mime in text {
        line.push_str(mime);
        line.push(';');
    }
    println!("{line}");
    ExitCode::SUCCESS
}
