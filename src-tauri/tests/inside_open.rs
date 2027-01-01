// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

//! Documents opened from inside Kern: which go to another application and which
//! stay, through the open command.
//!
//! Nothing real is started and no real default is read. `PATH` holds one stub that records
//! its arguments, and the XDG variables point at a temp tree: the MIME database, three
//! applications and the person's `mimeapps.list` (MIME Applications Associations 1.0.1).
//! The variables are set once, before any test builds an app or reads them.

mod common;

use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::time::{Duration, Instant};

use common::env;
use serde_json::{json, Value};

const GLOBS2: &str = "50:text/plain:*.txt\n50:text/rust:*.rs\n50:text/markdown:*.md\n\
                      50:image/png:*.png\n\
                      50:application/epub+zip:*.epub\n\
                      50:application/vnd.openxmlformats-officedocument.presentationml.presentation:*.pptx\n\
                      50:application/vnd.ms-powerpoint.presentation.macroEnabled.12:*.pptm\n\
                      50:application/vnd.openxmlformats-officedocument.presentationml.slideshow:*.ppsx\n\
                      50:application/vnd.ms-powerpoint.slideshow.macroEnabled.12:*.ppsm\n\
                      50:application/vnd.openxmlformats-officedocument.presentationml.template:*.potx\n\
                      50:application/vnd.ms-powerpoint.template.macroEnabled.12:*.potm\n";

struct Xdg {
    log: PathBuf,
    _dir: tempfile::TempDir,
}

fn xdg() -> &'static Xdg {
    static ONCE: OnceLock<Xdg> = OnceLock::new();
    ONCE.get_or_init(|| {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().canonicalize().unwrap();
        let (bin, log, home) = (root.join("bin"), root.join("log"), root.join("home"));
        let (data, config, empty) = (root.join("data"), root.join("config"), root.join("empty"));
        for d in [&bin, &log, &home, &empty, &config] {
            fs::create_dir_all(d).unwrap();
        }
        for d in [data.join("mime"), data.join("applications")] {
            fs::create_dir_all(d).unwrap();
        }
        fs::write(data.join("mime/globs2"), GLOBS2).unwrap();
        for (id, program) in [
            ("pad.desktop", "rec-open"),
            ("broken.desktop", "no-such-program-for-kern-tests"),
        ] {
            fs::write(
                data.join("applications").join(id),
                format!("[Desktop Entry]\nType=Application\nName={id}\nExec={program} %F\n"),
            )
            .unwrap();
        }
        fs::write(
            config.join("mimeapps.list"),
            "[Default Applications]\ntext/plain=pad.desktop\ntext/markdown=broken.desktop\n\
             image/png=pad.desktop\n\
             application/vnd.ms-powerpoint.slideshow.macroEnabled.12=pad.desktop\n",
        )
        .unwrap();
        let script = format!(
            "#!/bin/sh\nprintf '%s\\n' \"$@\" END > '{}/rec-open.'$$\n",
            log.display()
        );
        let stub = bin.join("rec-open");
        fs::write(&stub, script).unwrap();
        fs::set_permissions(&stub, fs::Permissions::from_mode(0o755)).unwrap();
        std::env::set_var("PATH", &bin);
        std::env::set_var("HOME", &home);
        std::env::set_var("XDG_DATA_HOME", &data);
        std::env::set_var("XDG_CONFIG_HOME", &config);
        std::env::set_var("XDG_DATA_DIRS", &empty);
        std::env::set_var("XDG_CONFIG_DIRS", &empty);
        std::env::remove_var("XDG_CURRENT_DESKTOP");
        std::env::remove_var("TERMINAL");
        common::own_xdg();
        Xdg { log, _dir: dir }
    })
}

/// The launches recorded whose arguments are under `dir`, each as its argument list, once
/// `count` are complete or the wait is over.
fn launches(dir: &Path, count: usize) -> Vec<Vec<String>> {
    let marker = dir.to_string_lossy().into_owned();
    let end = Instant::now() + Duration::from_secs(30);
    loop {
        let mut found = Vec::new();
        for entry in fs::read_dir(&xdg().log).unwrap() {
            let text = fs::read_to_string(entry.unwrap().path()).unwrap_or_default();
            let lines: Vec<String> = text.lines().map(str::to_owned).collect();
            if lines.last().map(String::as_str) == Some("END")
                && lines.iter().any(|l| l.starts_with(&marker))
            {
                found.push(lines[..lines.len() - 1].to_vec());
            }
        }
        if found.len() >= count || Instant::now() > end {
            found.sort();
            return found;
        }
        std::thread::sleep(Duration::from_millis(20));
    }
}

fn no_launches(dir: &Path) -> bool {
    std::thread::sleep(Duration::from_millis(300));
    launches(dir, 0).is_empty()
}

fn files(dir: &Path, names: &[&str]) -> Vec<PathBuf> {
    fs::create_dir_all(dir).unwrap();
    names
        .iter()
        .map(|name| {
            let p = dir.join(name);
            fs::write(&p, b"text\n").unwrap();
            p
        })
        .collect()
}

fn actions(out: &[Value]) -> Vec<Value> {
    out.iter().map(|o| o["action"].clone()).collect()
}

fn names(paths: &[&PathBuf]) -> Vec<String> {
    paths
        .iter()
        .map(|p| p.to_string_lossy().into_owned())
        .collect()
}

#[test]
fn the_chosen_application_gets_its_files_in_one_launch_and_the_rest_stay() {
    xdg();
    let e = env(Duration::from_secs(5));
    let dir = e.files.join("chosen");
    let f = files(&dir, &["a.txt", "b.rs", "c.txt"]);
    let out = e.open(&[&f[0], &f[1], &f[2]], "inside", "default");
    assert_eq!(
        actions(&out),
        [json!("default_app"), json!("doc_tab"), json!("default_app")],
        "{out:?}"
    );
    assert_eq!(launches(&dir, 1), vec![names(&[&f[0], &f[2]])]);
}

#[test]
fn from_outside_in_a_new_window_and_with_open_in_kern_it_is_kern() {
    xdg();
    let e = env(Duration::from_secs(5));
    let dir = e.files.join("kern");
    let f = files(&dir, &["a.txt", "b.txt", "c.txt"]);
    for (file, origin, gesture, action) in [
        (&f[0], "outside", "default", "doc_window"),
        (&f[1], "inside", "new_window", "doc_window"),
        (&f[2], "inside", "kern", "doc_tab"),
    ] {
        let out = e.open(&[file], origin, gesture);
        assert_eq!(
            actions(&out),
            [json!(action)],
            "{origin} {gesture}: {out:?}"
        );
    }
    assert!(no_launches(&dir));
}

#[test]
fn a_chosen_application_that_cannot_start_is_reported_and_kern_does_not_open_the_file() {
    xdg();
    let e = env(Duration::from_secs(5));
    let dir = e.files.join("broken");
    let f = files(&dir, &["a.md", "b.txt"]);
    let out = e.open(&[&f[0], &f[1]], "inside", "default");
    assert_eq!(
        actions(&out),
        [json!("failed"), json!("default_app")],
        "{out:?}"
    );
    let message = out[0]["error"]["message"].as_str().unwrap_or_default();
    assert!(message.contains("broken.desktop"), "{out:?}");
    assert_eq!(launches(&dir, 1), vec![names(&[&f[1]])]);
}

#[test]
fn a_deck_of_every_type_kern_reads_opens_in_a_kern_tab() {
    xdg();
    let e = env(Duration::from_secs(5));
    let dir = e.files.join("decks");
    let f = files(&dir, &["a.pptx", "b.pptm", "c.ppsx", "d.potx", "e.potm"]);
    let paths: Vec<&Path> = f.iter().map(PathBuf::as_path).collect();
    let out = e.open(&paths, "inside", "default");
    assert_eq!(actions(&out), vec![json!("doc_tab"); f.len()], "{out:?}");
    assert!(no_launches(&dir));
}

#[test]
fn a_book_opens_in_a_kern_tab() {
    xdg();
    let e = env(Duration::from_secs(5));
    let dir = e.files.join("books");
    let f = files(&dir, &["a.epub"]);
    let out = e.open(&[f[0].as_path()], "inside", "default");
    assert_eq!(actions(&out), vec![json!("doc_tab")], "{out:?}");
    assert!(no_launches(&dir));
}

#[test]
fn a_deck_with_a_chosen_application_goes_to_it_and_open_in_kern_keeps_it() {
    xdg();
    let e = env(Duration::from_secs(5));
    let dir = e.files.join("chosen-deck");
    let f = files(&dir, &["a.ppsm", "b.ppsm"]);
    let out = e.open(&[&f[0]], "inside", "default");
    assert_eq!(actions(&out), [json!("default_app")], "{out:?}");
    assert_eq!(launches(&dir, 1), vec![names(&[&f[0]])]);
    let out = e.open(&[&f[1]], "inside", "kern");
    assert_eq!(actions(&out), [json!("doc_tab")], "{out:?}");
}

#[test]
fn open_in_kern_refuses_a_file_that_is_not_text_or_pdf_and_starts_nothing() {
    xdg();
    let e = env(Duration::from_secs(5));
    let dir = e.files.join("refused");
    fs::create_dir_all(&dir).unwrap();
    let png = dir.join("a.png");
    fs::write(&png, b"\x89PNG\0\0").unwrap();
    let out = e.open(&[&png], "inside", "kern");
    assert_eq!(actions(&out), [json!("failed")], "{out:?}");
    assert_eq!(out[0]["error"]["kind"], json!("NotKerns"), "{out:?}");
    assert!(no_launches(&dir));
}

#[test]
fn a_file_open_in_kern_already_is_brought_forward_whatever_was_chosen() {
    xdg();
    let e = env(Duration::from_secs(5));
    let dir = e.files.join("open");
    let f = files(&dir, &["a.txt"]);
    e.open(&[&f[0]], "inside", "kern");
    let out = e.open(&[&f[0]], "inside", "default");
    assert_eq!(actions(&out), [json!("focus")], "{out:?}");
    assert!(no_launches(&dir));
}

/// An editor window is an editor: what Kern can open there opens there, whatever application
/// is chosen for the type. What Kern cannot open goes to its default application.
#[test]
fn an_editor_window_opens_every_text_file_itself() {
    xdg();
    let e = env(Duration::from_secs(5));
    let dir = e.files.join("editor");
    let f = files(&dir, &["a.txt", "b.md"]);
    let png = dir.join("c.png");
    fs::write(&png, b"\x89PNG\0\0").unwrap();
    e.with_main();
    let editor = e
        .call_from("main", "open_editor", json!({"root": common::wp(&e.files)}))
        .unwrap();
    let editor = editor.as_str().unwrap();
    let paths: Vec<Value> = [&f[0], &f[1], &png].iter().map(|p| common::wp(p)).collect();
    let out = e
        .call_from(
            editor,
            "open_paths",
            json!({"paths": paths, "origin": "inside", "gesture": "default"}),
        )
        .unwrap();
    assert_eq!(
        actions(out.as_array().unwrap()),
        [json!("doc_tab"), json!("doc_tab"), json!("default_app")],
        "{out:?}"
    );
    assert_eq!(launches(&dir, 1), vec![names(&[&png])]);
}
