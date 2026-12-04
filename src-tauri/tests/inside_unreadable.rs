// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

//! Opening from inside Kern when the person's `mimeapps.list` cannot be read: Kern opens the
//! file and the window it opens in is told why.
//!
//! A test binary of its own, since the XDG variables of one process name one tree. Nothing is
//! started: the tree holds no program.

mod common;

use std::fs;
use std::time::Duration;

use common::env;
use serde_json::{json, Value};

#[test]
fn the_file_opens_in_kern_and_its_window_is_told_which_list_and_line() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().canonicalize().unwrap();
    let (data, config, empty) = (root.join("data"), root.join("config"), root.join("empty"));
    for d in [&data.join("mime"), &config, &empty] {
        fs::create_dir_all(d).unwrap();
    }
    fs::write(data.join("mime/globs2"), "50:text/plain:*.txt\n").unwrap();
    // The third line is not `type=application`.
    fs::write(
        config.join("mimeapps.list"),
        "[Default Applications]\ntext/plain=pad.desktop\nnot a line\n",
    )
    .unwrap();
    for (var, value) in [
        ("HOME", &empty),
        ("XDG_DATA_HOME", &data),
        ("XDG_CONFIG_HOME", &config),
        ("XDG_DATA_DIRS", &empty),
        ("XDG_CONFIG_DIRS", &empty),
    ] {
        std::env::set_var(var, value);
    }
    common::own_xdg();

    let e = env(Duration::from_secs(5));
    let file = e.files.join("a.txt");
    fs::write(&file, b"text\n").unwrap();
    let out = e.open(&[&file], "inside", "default");
    assert_eq!(out[0]["action"], json!("doc_tab"), "{out:?}");
    // The open succeeded: the reason is not an error of the open.
    assert_eq!(out[0]["error"], Value::Null, "{out:?}");

    let queued = e.take("main");
    let said: Vec<&Value> = queued
        .iter()
        .filter(|q| q["event"] == json!("kern://open-error"))
        .collect();
    assert_eq!(said.len(), 1, "{queued:?}");
    assert_eq!(said[0]["payload"]["kind"], json!("UnreadableDefaults"));
    let message = said[0]["payload"]["message"].as_str().unwrap_or_default();
    assert!(message.contains("mimeapps.list:3:"), "{message}");
    assert!(message.contains("a.txt"), "{message}");
}
