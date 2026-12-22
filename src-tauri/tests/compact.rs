// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

//! A compacted copy through the commands as the webview sends them: made in the private staging
//! folder with its sizes known, then written only where nothing is, or dropped.

use std::fs;
use std::path::{Path, PathBuf};

use kern_lib::compact::{self, CompactState};
use serde_json::{json, Value};
use tauri::ipc::{CallbackFn, InvokeBody};
use tauri::test::{get_ipc_response, mock_builder, MockRuntime, INVOKE_KEY};
use tauri::webview::InvokeRequest;
use tauri::{App, Manager, WebviewWindow, WebviewWindowBuilder};

/// Zeros in the page's content: deflated, they take a few hundred bytes.
const CONTENT_LEN: usize = 100_000;

struct Env {
    dir: tempfile::TempDir,
    _app: App<MockRuntime>,
    window: WebviewWindow<MockRuntime>,
}

impl Env {
    fn new() -> Env {
        let dir = tempfile::tempdir().unwrap();
        let app = mock_builder()
            .plugin(kernkraft_tauri::init())
            .manage(CompactState::new(Some(dir.path().join("cache"))))
            .invoke_handler(tauri::generate_handler![
                compact::compact_stage,
                compact::compact_save,
                compact::compact_discard,
            ])
            .build(tauri::generate_context!())
            .unwrap();
        let window = WebviewWindowBuilder::new(&app, "main", Default::default())
            .build()
            .unwrap();
        Env {
            dir,
            _app: app,
            window,
        }
    }

    fn invoke(&self, cmd: &str, args: Value) -> Result<Value, Value> {
        let request = InvokeRequest {
            cmd: cmd.to_owned(),
            callback: CallbackFn(0),
            error: CallbackFn(1),
            url: "tauri://localhost".parse().unwrap(),
            body: InvokeBody::Json(args),
            headers: Default::default(),
            invoke_key: INVOKE_KEY.to_string(),
        };
        get_ipc_response(&self.window, request).map(|body| body.deserialize::<Value>().unwrap())
    }

    fn path(&self, name: &str) -> PathBuf {
        self.dir.path().join(name)
    }

    /// `book.pdf`, open: its size and its handle.
    fn open_book(&self) -> (u64, Value) {
        let file = self.path("book.pdf");
        let bytes = pdf();
        fs::write(&file, &bytes).unwrap();
        let opened = self
            .invoke(
                "plugin:kernkraft-tauri|pdf_open",
                json!({ "path": wire(&file) }),
            )
            .unwrap();
        (bytes.len() as u64, opened["handle"].clone())
    }

    fn stage(&self, handle: &Value) -> Result<Value, Value> {
        let path = wire(&self.path("book.pdf"));
        self.invoke("compact_stage", json!({ "handle": handle, "path": path }))
    }

    /// What waits in the staging folder.
    fn staged(&self) -> Vec<PathBuf> {
        let dir = self.path("cache/kern/staging");
        let entries = fs::read_dir(dir).unwrap();
        entries.map(|e| e.unwrap().path()).collect()
    }
}

/// A path as the webview sends it.
fn wire(path: &Path) -> Value {
    json!({ "k": "Utf8", "v": path.to_str().unwrap() })
}

/// A one-page PDF whose content is stored uncompressed.
fn pdf() -> Vec<u8> {
    let content = " ".repeat(CONTENT_LEN);
    let objects = [
        "<< /Type /Catalog /Pages 2 0 R >>".to_owned(),
        "<< /Type /Pages /Kids [3 0 R] /Count 1 >>".to_owned(),
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 4 0 R >>".to_owned(),
        format!("<< /Length {CONTENT_LEN} >>\nstream\n{content}\nendstream"),
    ];
    let mut out = b"%PDF-1.4\n".to_vec();
    let mut offsets = Vec::new();
    for (n, body) in objects.iter().enumerate() {
        offsets.push(out.len());
        out.extend_from_slice(format!("{} 0 obj\n{body}\nendobj\n", n + 1).as_bytes());
    }
    let xref = out.len();
    let size = objects.len() + 1;
    out.extend_from_slice(format!("xref\n0 {size}\n0000000000 65535 f \n").as_bytes());
    for offset in offsets {
        out.extend_from_slice(format!("{offset:010} 00000 n \n").as_bytes());
    }
    let trailer = format!("trailer\n<< /Size {size} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n");
    out.extend_from_slice(trailer.as_bytes());
    out
}

#[test]
fn a_copy_is_made_with_both_sizes_and_then_saved_as_a_new_file() {
    let e = Env::new();
    let (before, handle) = e.open_book();
    let copy = e.stage(&handle).unwrap();
    assert_eq!(copy["before"], before);
    let after = copy["after"].as_u64().unwrap();
    assert!(after < before / 10, "{copy}");
    assert_eq!(e.staged().len(), 1);

    let out = e.path("book_compacted.pdf");
    let save = json!({ "id": copy["id"], "out": wire(&out) });
    e.invoke("compact_save", save.clone()).unwrap();
    assert_eq!(fs::metadata(&out).unwrap().len(), after);
    let open = json!({ "path": wire(&out) });
    let opened = e.invoke("plugin:kernkraft-tauri|pdf_open", open).unwrap();
    assert_eq!(opened["pages"], 1);
    assert!(e.staged().is_empty());
    // It was saved once and is gone.
    let err = e.invoke("compact_save", save).unwrap_err();
    assert_eq!(err["kind"], "NoCompactedCopy");
}

/// The document is held open, so its copy is the way to get back a file that was deleted.
#[test]
fn a_copy_of_a_pdf_whose_file_was_deleted_is_made_and_saved() {
    let e = Env::new();
    let (_, handle) = e.open_book();
    fs::remove_file(e.path("book.pdf")).unwrap();
    let copy = e.stage(&handle).unwrap();
    assert_eq!(copy["before"], Value::Null);
    let out = e.path("rescued.pdf");
    let save = json!({ "id": copy["id"], "out": wire(&out) });
    e.invoke("compact_save", save).unwrap();
    assert_eq!(fs::metadata(&out).unwrap().len(), copy["after"]);
    let open = json!({ "path": wire(&out) });
    let opened = e.invoke("plugin:kernkraft-tauri|pdf_open", open).unwrap();
    assert_eq!(opened["pages"], 1);
}

#[test]
fn a_copy_never_replaces_a_file_and_can_then_go_elsewhere() {
    let e = Env::new();
    let (_, handle) = e.open_book();
    let id = e.stage(&handle).unwrap()["id"].clone();
    let taken = e.path("taken.pdf");
    fs::write(&taken, b"not yours").unwrap();
    let err = e
        .invoke("compact_save", json!({ "id": id, "out": wire(&taken) }))
        .unwrap_err();
    assert_eq!(err["kind"], "Exists");
    assert_eq!(fs::read(&taken).unwrap(), b"not yours");
    let free = e.path("free.pdf");
    e.invoke("compact_save", json!({ "id": id, "out": wire(&free) }))
        .unwrap();
    assert!(free.exists());
}

#[test]
fn a_copy_that_is_not_wanted_or_could_not_be_made_leaves_nothing() {
    let e = Env::new();
    let (_, handle) = e.open_book();
    let id = e.stage(&handle).unwrap()["id"].clone();
    e.invoke("compact_discard", json!({ "id": id })).unwrap();
    assert!(e.staged().is_empty());
    e.invoke("compact_discard", json!({ "id": id })).unwrap();
    assert_eq!(e.stage(&json!(999)).unwrap_err()["kind"], "UnknownHandle");
    assert!(e.staged().is_empty());
}

#[test]
fn the_copies_of_a_window_go_with_it_and_those_of_an_earlier_run_at_the_first_copy() {
    let e = Env::new();
    let left = e.path("cache/kern/staging/7.pdf");
    fs::create_dir_all(left.parent().unwrap()).unwrap();
    fs::write(&left, b"left behind").unwrap();
    let (_, handle) = e.open_book();
    e.stage(&handle).unwrap();
    assert!(!left.exists());
    assert_eq!(e.staged().len(), 1);
    compact::window_gone(e.window.app_handle(), Some("other"));
    assert_eq!(e.staged().len(), 1);
    compact::window_gone(e.window.app_handle(), Some("main"));
    assert!(e.staged().is_empty());
}
