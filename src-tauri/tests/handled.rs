// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

//! The types Kern takes: what "everything" means, and what its desktop entry claims.

use std::fs;

use kern_lib::handled::{is_handled, is_usually_another_app_s};
use kernkraft_xdg_apps::MimeDb;

fn db() -> (tempfile::TempDir, MimeDb) {
    let tmp = tempfile::tempdir().unwrap();
    let mime = tmp.path().join("mime");
    fs::create_dir_all(&mime).unwrap();
    fs::write(
        mime.join("subclasses"),
        "application/json text/plain\napplication/xml text/plain\n\
         image/svg+xml application/xml\napplication/x-desktop text/plain\n\
         message/rfc822 text/plain\n",
    )
    .unwrap();
    let db = MimeDb::load(&[tmp.path().to_path_buf()]).unwrap();
    (tmp, db)
}

#[test]
fn folders_pdf_decks_text_and_code_are_handled() {
    let (_tmp, db) = db();
    for mime in [
        "inode/directory",
        "application/pdf",
        "application/epub+zip",
        "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        "application/vnd.ms-powerpoint.template.macroEnabled.12",
        "application/vnd.ms-powerpoint",
        "text/plain",
        "text/x-python",
        "text/markdown",
        "application/json",
        "application/xml",
    ] {
        assert!(is_handled(&db, mime), "{mime}");
    }
}

#[test]
fn files_another_kind_of_app_is_for_are_not_handled() {
    let (_tmp, db) = db();
    for mime in [
        "text/html",
        "application/xhtml+xml",
        "image/svg+xml",
        "message/rfc822",
        "text/calendar",
        "text/vcard",
        "text/csv",
        "application/x-desktop",
        "application/x-openvpn-profile",
        "application/rtf",
    ] {
        assert!(is_usually_another_app_s(mime), "{mime}");
        assert!(!is_handled(&db, mime), "{mime}");
    }
}

#[test]
fn whole_classes_are_left_to_other_apps() {
    for class in ["image", "audio", "video", "model", "message", "chemical"] {
        assert!(is_usually_another_app_s(&format!("{class}/x-anything")));
    }
    assert!(!is_usually_another_app_s("text/x-anything"));
}

#[test]
fn a_file_that_is_not_text_is_not_handled() {
    let (_tmp, db) = db();
    assert!(!is_handled(&db, "application/zip"));
}
