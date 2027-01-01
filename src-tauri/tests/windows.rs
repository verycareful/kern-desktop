// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

//! The window commands through Tauri's mock runtime: routing effects,
//! queued directives, adoption and closing.

mod common;

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::time::Duration;

use common::{env, env_with, invoke, tab, wait_for, wp, Answer, QUIET};
use kern_lib::open::{FileId, Location, Stat};
use kern_lib::windows::{
    page_reloading, WindowState, EVENT_ADOPT_CANCELLED, EVENT_ADOPT_DOC, EVENT_CLOSE_REQUESTED,
    EVENT_DOC_MOVED, EVENT_DOC_MOVED_ONTO_OPEN, EVENT_DOC_RELEASED, EVENT_OPEN, EVENT_OPEN_ERROR,
    MAX_SWEEPS,
};
use serde_json::{json, Value};
use tauri::test::MockRuntime;
use tauri::{Listener, Manager};

#[test]
fn outside_text_opens_a_doc_window_once() {
    let e = env(Duration::from_secs(5));
    let f = e.text("a.txt");
    let out = e.open(&[&f], "outside", "default");
    assert_eq!(out[0]["action"], json!("doc_window"));
    assert_eq!(
        out[0]["location"],
        json!({"kind": "window", "label": "doc-1"})
    );
    assert!(e.exists("doc-1"));
    assert!(!e.exists("main"));
    // The directive waited for the window to ask.
    let q = e.take("doc-1");
    assert_eq!(q.len(), 1);
    assert_eq!(q[0]["event"], json!(EVENT_OPEN));
    assert_eq!(q[0]["payload"], json!({"kind": "load_doc", "path": wp(&f)}));
    // Opened again: focus, no second window.
    let again = e.open(&[&f], "outside", "default");
    assert_eq!(again[0]["action"], json!("focus"));
    assert!(!e.exists("doc-2"));
}

#[test]
fn outside_pdf_opens_a_doc_window_that_is_told_it_is_a_pdf() {
    let e = env(Duration::from_secs(5));
    let f = e.pdf("a.pdf");
    let out = e.open(&[&f], "outside", "default");
    assert_eq!(out[0]["action"], json!("doc_window"), "{out:?}");
    let q = e.take("doc-1");
    assert_eq!(
        q[0]["payload"],
        json!({"kind": "load_doc", "path": wp(&f), "format": "pdf"})
    );
    // Opened again: focus, no second window.
    assert_eq!(
        e.open(&[&f], "outside", "default")[0]["action"],
        json!("focus")
    );
}

#[test]
fn inside_pdf_is_a_tab_that_is_told_it_is_a_pdf() {
    let e = env(Duration::from_secs(5));
    let f = e.pdf("a.pdf");
    assert_eq!(
        e.open(&[&f], "inside", "default")[0]["action"],
        json!("doc_tab")
    );
    let q = e.take("main");
    assert_eq!(
        q[0]["payload"],
        json!({"kind": "doc_tab", "path": wp(&f), "format": "pdf"})
    );
}

#[test]
fn folder_from_outside_creates_main_with_a_folder_tab() {
    let e = env(Duration::from_secs(5));
    let out = e.open(&[&e.files], "outside", "default");
    assert_eq!(out[0]["action"], json!("folder_tab"));
    assert!(e.exists("main"));
    let q = e.take("main");
    assert_eq!(
        q[0]["payload"],
        json!({"kind": "folder_tab", "path": wp(&e.files)})
    );
}

#[test]
fn inside_text_is_a_tab_and_ctrl_click_a_window() {
    let e = env(Duration::from_secs(5));
    let a = e.text("a.txt");
    let b = e.text("b.txt");
    assert_eq!(
        e.open(&[&a], "inside", "default")[0]["action"],
        json!("doc_tab")
    );
    assert_eq!(
        e.open(&[&b], "inside", "new_window")[0]["action"],
        json!("doc_window")
    );
    let q = e.take("main");
    assert_eq!(q[0]["payload"], json!({"kind": "doc_tab", "path": wp(&a)}));
}

#[test]
fn registered_tab_is_focused_not_reopened() {
    let e = env(Duration::from_secs(5));
    let a = e.text("a.txt");
    e.open(&[&e.files], "outside", "default");
    e.take("main");
    e.call_from(
        "main",
        "doc_opened",
        json!({"path": wp(&a), "location": tab("main", "t7")}),
    )
    .unwrap();
    let out = e.open(&[&a], "outside", "default");
    assert_eq!(out[0]["action"], json!("focus"));
    assert_eq!(out[0]["location"], tab("main", "t7"));
    // `main` is ready now, so the directive was emitted, not queued.
    assert!(e.take("main").is_empty());
    e.call_from(
        "main",
        "doc_closed",
        json!({"path": wp(&a), "location": tab("main", "t7")}),
    )
    .unwrap();
    assert_eq!(
        e.open(&[&a], "outside", "default")[0]["action"],
        json!("doc_window")
    );
}

#[test]
fn missing_path_is_reported_not_dropped() {
    let e = env(Duration::from_secs(5));
    let gone = e.files.join("gone.txt");
    let out = e.open(&[&gone], "outside", "default");
    assert_eq!(out[0]["action"], json!("failed"));
    assert_eq!(out[0]["error"]["kind"], json!("NotFound"));
    let rel = e.call(
        "open_paths",
        json!({"paths": [{"k": "Utf8", "v": "rel.txt"}], "origin": "outside", "gesture": "default"}),
    );
    assert_eq!(rel.unwrap()[0]["error"]["kind"], json!("NotAbsolute"));
}

#[test]
fn doc_window_labels_are_not_reused() {
    env(Duration::from_secs(5)).run(|e| {
        let (a, b, c) = (e.text("a.txt"), e.text("b.txt"), e.text("c.txt"));
        e.open(&[&a], "outside", "default");
        e.call_from("doc-1", "confirm_close", json!({})).unwrap();
        e.open(&[&b], "outside", "default");
        assert!(e.exists("doc-2"));
        e.call(
            "doc_opened",
            json!({"path": wp(&c), "location": tab("probe", "t1")}),
        )
        .unwrap();
        let label = e
            .detach("probe", "t1", &c, Value::Null, "doc-3", Answer::Holds)
            .unwrap();
        assert_eq!(label, json!("doc-3"));
        // The wrong tab id is refused.
        let d = e.text("d.txt");
        e.call(
            "doc_opened",
            json!({"path": wp(&d), "location": tab("probe", "t2")}),
        )
        .unwrap();
        let err = e
            .call("detach_doc", json!({"tabId": "t9", "path": wp(&d)}))
            .unwrap_err();
        assert_eq!(err["kind"], json!("TabMismatch"));
    });
}

#[test]
fn close_request_reaches_the_frontend_and_confirm_destroys() {
    let e = env(Duration::from_secs(5));
    let (tx, rx) = std::sync::mpsc::channel();
    e.handle.listen_any(EVENT_CLOSE_REQUESTED, move |_| {
        let _ = tx.send(());
    });
    e.run(move |e| {
        let f = e.text("a.txt");
        e.open(&[&f], "outside", "default");
        e.take("doc-1");
        // The mock runtime does not deliver CloseRequested to window event
        // handlers, so the part after the prevention is driven directly.
        let wv = e.handle.get_webview_window("doc-1").unwrap();
        kern_lib::windows::ask_to_close(
            &AsRef::<tauri::Webview<MockRuntime>>::as_ref(&wv).window(),
        );
        rx.recv_timeout(Duration::from_secs(30)).unwrap();
        e.call_from("doc-1", "confirm_close", json!({})).unwrap();
    });
}

#[test]
fn move_to_main_closes_the_window_only_after_adopted() {
    env(Duration::from_secs(30)).run(|e| {
        let f = e.text("a.txt");
        e.open(&[&f], "outside", "default");
        std::thread::scope(|s| {
            let handle = e.handle.clone();
            let mover = s.spawn(move || {
                invoke(
                    &handle,
                    "probe",
                    "move_doc_to_main",
                    json!({"label": "doc-1", "textState": {"dirty": "unsaved"}}),
                )
            });
            wait_for("main to be created", || e.exists("main"));
            let q = e.take_until("main", EVENT_ADOPT_DOC);
            assert_eq!(q[0]["payload"], json!({"kind": "home_tab"}));
            assert_eq!(q[1]["event"], json!(EVENT_ADOPT_DOC));
            assert_eq!(
                q[1]["payload"],
                json!({"path": wp(&f), "text_state": {"dirty": "unsaved"}, "from": "doc-1"})
            );
            std::thread::sleep(QUIET);
            assert!(!mover.is_finished(), "returns only after main acknowledges");
            e.call_from(
                "main",
                "doc_opened",
                json!({"path": wp(&f), "location": tab("main", "t1"), "adoptingFrom": "doc-1"}),
            )
            .unwrap();
            // Only main may acknowledge.
            let denied = e.call("adopted", json!({"label": "doc-1"})).unwrap_err();
            assert_eq!(denied["kind"], json!("Denied"));
            e.call_from("main", "adopted", json!({"label": "doc-1"}))
                .unwrap();
            assert_eq!(mover.join().unwrap().unwrap(), Value::Null);
        });
        // The path now belongs to the tab: opening it focuses, not reopens.
        assert_eq!(
            e.open(&[&f], "outside", "default")[0]["action"],
            json!("focus")
        );
    });
}

#[test]
fn a_destroyed_window_is_forgotten() {
    let e = env(Duration::from_secs(5));
    let f = e.text("a.txt");
    e.open(&[&f], "outside", "default");
    // The mock runtime sends no Destroyed event, so deliver it.
    let wv = e.handle.get_webview_window("doc-1").unwrap();
    let w = AsRef::<tauri::Webview<MockRuntime>>::as_ref(&wv).window();
    kern_lib::windows::on_window_event(&w, &tauri::WindowEvent::Destroyed);
    let again = e.open(&[&f], "outside", "default");
    assert_eq!(again[0]["action"], json!("doc_window"));
    assert_eq!(again[0]["location"]["label"], json!("doc-2"));
}

#[test]
fn move_to_main_without_an_answer_keeps_the_window() {
    let e = env(Duration::from_millis(300));
    let f = e.text("a.txt");
    e.open(&[&f], "outside", "default");
    let err = e
        .call(
            "move_doc_to_main",
            json!({"label": "doc-1", "textState": null}),
        )
        .unwrap_err();
    assert_eq!(err["kind"], json!("AdoptTimeout"));
    assert!(e.exists("doc-1"));
    // Main is told to drop the tab, and a late answer is refused.
    let q = e.take("main");
    assert_eq!(q.last().unwrap()["event"], json!(EVENT_ADOPT_CANCELLED));
    let late = e
        .call_from("main", "adopted", json!({"label": "doc-1"}))
        .unwrap_err();
    assert_eq!(late["kind"], json!("NoAdoption"));
}

#[test]
fn concurrent_opens_of_one_file_make_one_window() {
    let e = env(Duration::from_secs(5));
    for n in 0..12 {
        let f = e.text(&format!("c{n}.txt"));
        let barrier = std::sync::Arc::new(std::sync::Barrier::new(2));
        let results: Vec<Value> = std::thread::scope(|s| {
            let threads: Vec<_> = (0..2)
                .map(|_| {
                    let (h, b, f) = (e.handle.clone(), barrier.clone(), f.clone());
                    s.spawn(move || {
                        b.wait();
                        invoke(
                            &h,
                            "probe",
                            "open_paths",
                            json!({"paths": [wp(&f)], "origin": "outside", "gesture": "default"}),
                        )
                        .unwrap()[0]
                            .clone()
                    })
                })
                .collect();
            threads.into_iter().map(|t| t.join().unwrap()).collect()
        });
        let windows = results
            .iter()
            .filter(|r| r["action"] == json!("doc_window"))
            .count();
        let focuses = results
            .iter()
            .filter(|r| r["action"] == json!("focus"))
            .count();
        assert_eq!((windows, focuses), (1, 1), "round {n}: {results:?}");
        assert_eq!(results[0]["location"], results[1]["location"]);
    }
}

#[test]
fn old_tab_closing_after_detach_keeps_the_window() {
    let e = env(Duration::from_secs(5));
    let f = e.text("a.txt");
    let tab = tab("probe", "t1");
    e.call("doc_opened", json!({"path": wp(&f), "location": tab}))
        .unwrap();
    let label = e
        .detach("probe", "t1", &f, Value::Null, "doc-1", Answer::Holds)
        .unwrap();
    // The tab is closed after the window took the document over.
    e.call("doc_closed", json!({"path": wp(&f), "location": tab}))
        .unwrap();
    let out = e.open(&[&f], "outside", "default");
    assert_eq!(out[0]["action"], json!("focus"));
    assert_eq!(
        out[0]["location"],
        json!({"kind": "window", "label": label})
    );
}

#[test]
fn detach_hands_the_tab_state_to_the_window_untouched() {
    let e = env(Duration::from_secs(5));
    let f = e.text("a.txt");
    let tab = tab("probe", "t1");
    e.call("doc_opened", json!({"path": wp(&f), "location": tab}))
        .unwrap();
    let state = json!({"text": "unsaved", "saved": "as opened", "stamp": "s"});
    let label = e
        .detach("probe", "t1", &f, state.clone(), "doc-1", Answer::Holds)
        .unwrap();
    let label = label.as_str().unwrap();
    let queued = e.call_from(label, "open_pending_take", json!({})).unwrap();
    // The window is asked to answer once it holds the document.
    assert_eq!(
        queued,
        json!([{"event": "kern://open", "payload":
            {"kind": "load_doc", "path": wp(&f), "text_state": state, "ack": true}}])
    );
}

#[test]
fn detach_tells_the_window_the_format_of_the_tab() {
    let e = env(Duration::from_secs(5));
    let f = e.pdf("a.pdf");
    let tab = tab("probe", "t1");
    e.call("doc_opened", json!({"path": wp(&f), "location": tab}))
        .unwrap();
    let label = e
        .detach_as(
            "probe",
            "t1",
            &f,
            Value::Null,
            json!("pdf"),
            "doc-1",
            Answer::Holds,
        )
        .unwrap();
    let queued = e
        .call_from(label.as_str().unwrap(), "open_pending_take", json!({}))
        .unwrap();
    assert_eq!(
        queued,
        json!([{"event": "kern://open", "payload":
            {"kind": "load_doc", "path": wp(&f), "format": "pdf", "ack": true}}])
    );
}

#[test]
fn a_pdf_moved_to_main_is_adopted_with_its_format() {
    env(Duration::from_secs(30)).run(|e| {
        let f = e.pdf("a.pdf");
        e.open(&[&f], "outside", "default");
        std::thread::scope(|s| {
            let handle = e.handle.clone();
            let mover = s.spawn(move || {
                invoke(
                    &handle,
                    "probe",
                    "move_doc_to_main",
                    json!({"label": "doc-1", "textState": null, "format": "pdf"}),
                )
            });
            wait_for("main to be created", || e.exists("main"));
            let q = e.take_until("main", EVENT_ADOPT_DOC);
            assert_eq!(
                q[1]["payload"],
                json!({"path": wp(&f), "text_state": null, "format": "pdf", "from": "doc-1"})
            );
            e.call_from(
                "main",
                "doc_opened",
                json!({"path": wp(&f), "location": tab("main", "n1"), "adoptingFrom": "doc-1"}),
            )
            .unwrap();
            e.call_from("main", "adopted", json!({"label": "doc-1"}))
                .unwrap();
            mover.join().unwrap().unwrap();
        });
    });
}

#[test]
fn adopt_timeout_gives_the_document_back_to_its_window() {
    let e = env(Duration::from_millis(600));
    let f = e.text("a.txt");
    e.open(&[&f], "outside", "default");
    std::thread::scope(|s| {
        let handle = e.handle.clone();
        let mover = s.spawn(move || {
            invoke(
                &handle,
                "probe",
                "move_doc_to_main",
                json!({"label": "doc-1", "textState": null}),
            )
        });
        wait_for("main to be created", || e.exists("main"));
        // Main registers the tab it made, then never answers.
        e.call_from(
            "main",
            "doc_opened",
            json!({"path": wp(&f), "location": tab("main", "t1"), "adoptingFrom": "doc-1"}),
        )
        .unwrap();
        assert_eq!(
            mover.join().unwrap().unwrap_err()["kind"],
            json!("AdoptTimeout")
        );
    });
    let out = e.open(&[&f], "outside", "default");
    assert_eq!(
        out[0]["location"],
        json!({"kind": "window", "label": "doc-1"})
    );
}

// ---- a document handed to the editor window that asked for it ----

#[test]
fn a_tab_is_handed_to_the_editor_that_asked_and_only_that_editor_takes_it() {
    // Long enough that only an answer can end the move in time.
    let e = env(Duration::from_secs(30));
    let a = e.text("a.txt");
    editor(&e);
    register(&e, "main", "t5", &a);
    let state = json!({"text": "unsaved", "saved": "hello"});
    std::thread::scope(|s| {
        let handle = e.handle.clone();
        let st = state.clone();
        let path = wp(&a);
        let mover = s.spawn(move || {
            invoke(
                &handle,
                "main",
                "hand_doc",
                json!({"tabId": "t5", "path": path, "textState": st, "to": "editor-1"}),
            )
        });
        // The editor registers the tab it made for the move once the move is waiting.
        let registered = || {
            e.call_from(
                "editor-1",
                "doc_opened",
                json!({"path": wp(&a), "location": tab("editor-1", "n1"), "adoptingFrom": "main#t5"}),
            )
        };
        wait_for("the move to wait for the editor", || registered().is_ok());
        // A window the move does not go to cannot answer it.
        assert_eq!(
            e.call_from("main", "adopted", json!({"label": "main#t5"}))
                .unwrap_err()["kind"],
            json!("Denied")
        );
        e.call_from("editor-1", "adopted", json!({"label": "main#t5"}))
            .unwrap();
        mover.join().unwrap().unwrap();
    });
    // The editor was sent the document with its text, under the move's key.
    let sent = e.take("editor-1");
    assert!(
        sent.iter().any(|q| q["event"] == json!("kern://adopt-doc")
            && q["payload"] == json!({"path": wp(&a), "text_state": state, "from": "main#t5"})),
        "{sent:?}"
    );
    // The editor's tab holds it now.
    assert_eq!(inside(&e, "main", &a)["location"], tab("editor-1", "n1"));
}

#[test]
fn a_refused_hand_over_leaves_the_document_where_it_was() {
    let e = env(Duration::from_secs(30));
    let a = e.text("a.txt");
    editor(&e);
    register(&e, "main", "t5", &a);
    std::thread::scope(|s| {
        let handle = e.handle.clone();
        let path = wp(&a);
        let mover = s.spawn(move || {
            invoke(
                &handle,
                "main",
                "hand_doc",
                json!({"tabId": "t5", "path": path, "textState": null, "to": "editor-1"}),
            )
        });
        let refused = || {
            e.call_from(
                "editor-1",
                "refuse_adoption",
                json!({"label": "main#t5", "reason": "this window is closing"}),
            )
        };
        wait_for("the move to wait for the editor", || refused().is_ok());
        let err = mover.join().unwrap().unwrap_err();
        assert_eq!(err["kind"], json!("AdoptRefused"));
    });
    assert_eq!(inside(&e, "main", &a)["location"], tab("main", "t5"));
    // The editor is told to drop whatever tab it had begun.
    assert!(e
        .take("editor-1")
        .iter()
        .any(|q| q["event"] == json!("kern://adopt-cancelled")
            && q["payload"] == json!({"label": "main#t5"})));
}

#[test]
fn only_what_is_registered_at_the_caller_is_handed_and_only_to_another_editor() {
    let e = env(Duration::from_secs(5));
    let (a, b) = (e.text("a.txt"), e.text("b.txt"));
    editor(&e);
    register(&e, "main", "t5", &a);
    let hand = |tab_id: &str, path: &std::path::Path, to: &str| {
        e.call_from(
            "main",
            "hand_doc",
            json!({"tabId": tab_id, "path": wp(path), "textState": null, "to": to}),
        )
        .unwrap_err()["kind"]
            .clone()
    };
    assert_eq!(hand("t6", &a, "editor-1"), json!("TabMismatch"));
    assert_eq!(hand("t5", &b, "editor-1"), json!("NotRegistered"));
    assert_eq!(hand("t5", &a, "main"), json!("Denied"));
    assert_eq!(hand("t5", &a, "editor-9"), json!("NoWindow"));
    // Nothing moved.
    assert_eq!(inside(&e, "main", &a)["location"], tab("main", "t5"));
}

#[test]
fn a_document_that_cannot_be_handed_is_said_in_the_editor() {
    let e = env(Duration::from_secs(5));
    let a = e.text("a.txt");
    editor(&e);
    e.call_from(
        "main",
        "hand_refused",
        json!({"path": wp(&a), "to": "editor-1", "reason": "it was still being saved or moved"}),
    )
    .unwrap();
    let said = e.take("editor-1");
    assert!(
        said.iter().any(|q| q["event"] == json!("kern://open-error")
            && q["payload"]["kind"] == json!("NotMoved")
            && q["payload"]["message"]
                .as_str()
                .unwrap()
                .contains("it was still being saved or moved")),
        "{said:?}"
    );
}

#[test]
fn a_refused_adoption_ends_at_once_with_the_reason_and_the_window_keeps_it() {
    // Long enough that only the refusal can end the move in time.
    let e = env(Duration::from_secs(30));
    let f = e.text("a.txt");
    e.open(&[&f], "outside", "default");
    std::thread::scope(|s| {
        let handle = e.handle.clone();
        let mover = s.spawn(move || {
            invoke(
                &handle,
                "probe",
                "move_doc_to_main",
                json!({"label": "doc-1", "textState": null}),
            )
        });
        wait_for("main to be created", || e.exists("main"));
        let refused = || {
            e.call_from(
                "main",
                "refuse_adoption",
                json!({"label": "doc-1", "reason": "it is already open in a tab"}),
            )
        };
        wait_for("the move to wait for an answer", || refused().is_ok());
        let err = mover.join().unwrap().unwrap_err();
        assert_eq!(err["kind"], json!("AdoptRefused"));
        assert_eq!(err["message"], json!("it is already open in a tab"));
    });
    let out = e.open(&[&f], "outside", "default");
    assert_eq!(
        out[0]["location"],
        json!({"kind": "window", "label": "doc-1"})
    );
    // The move is over: nothing is waiting for an answer.
    assert_eq!(
        e.call_from(
            "doc-1",
            "refuse_adoption",
            json!({"label": "doc-1", "reason": "x"})
        )
        .unwrap_err()["kind"],
        json!("NoAdoption")
    );
}

#[test]
fn a_window_is_built_outside_the_gate_so_a_second_open_focuses_it() {
    use std::sync::mpsc;
    // A plugin that holds the creation of doc-1 until told to go on.
    let (started_tx, started_rx) = mpsc::channel::<()>();
    let (go_tx, go_rx) = mpsc::channel::<()>();
    let started_tx = std::sync::Mutex::new(started_tx);
    let go_rx = std::sync::Mutex::new(go_rx);
    let hold = tauri::plugin::Builder::<MockRuntime>::new("hold")
        .on_window_ready(move |w| {
            if w.label() == "doc-1" {
                started_tx.lock().unwrap().send(()).unwrap();
                go_rx
                    .lock()
                    .unwrap()
                    .recv_timeout(Duration::from_secs(30))
                    .unwrap();
            }
        })
        .build();
    let e = env_with(Duration::from_secs(5), Some(hold));
    let f = e.text("a.txt");
    let (first, second) = std::thread::scope(|s| {
        let h = e.handle.clone();
        let fp = f.clone();
        let first = s.spawn(move || {
            invoke(
                &h,
                "probe",
                "open_paths",
                json!({"paths": [wp(&fp)], "origin": "outside", "gesture": "default"}),
            )
            .unwrap()
        });
        started_rx.recv_timeout(Duration::from_secs(30)).unwrap();
        // doc-1 is mid-creation. A second open has to finish now: with the
        // gate held through creation it would wait for the first.
        let h = e.handle.clone();
        let second = invoke(
            &h,
            "probe",
            "open_paths",
            json!({"paths": [wp(&f)], "origin": "outside", "gesture": "default"}),
        )
        .unwrap();
        go_tx.send(()).unwrap();
        (first.join().unwrap(), second)
    });
    assert_eq!(second[0]["action"], json!("focus"));
    assert_eq!(
        second[0]["location"],
        json!({"kind": "window", "label": "doc-1"})
    );
    assert_eq!(first[0]["action"], json!("doc_window"));
    assert!(!e.exists("doc-2"));
}

// ---- editor windows and the registry that spans every window ----

/// An editor window rooted at `e.files`, opened from `main`.
fn editor(e: &common::Ctx) -> String {
    e.with_main();
    let label = e
        .call_from("main", "open_editor", json!({"root": wp(&e.files)}))
        .unwrap();
    label.as_str().unwrap().to_owned()
}

#[test]
fn open_as_editor_makes_editor_window() {
    let e = env(Duration::from_secs(5));
    let label = editor(&e);
    assert_eq!(label, "editor-1");
    assert!(e.exists("editor-1"));
    // The window is told its root, once it asks.
    let q = e.take("editor-1");
    assert_eq!(q.len(), 1);
    assert_eq!(q[0]["event"], json!(EVENT_OPEN));
    assert_eq!(
        q[0]["payload"],
        json!({"kind": "editor_root", "path": wp(&e.files)})
    );
    // The same folder again: the editor window it has comes forward, no second one is made.
    let again = e
        .call_from("main", "open_editor", json!({"root": wp(&e.files)}))
        .unwrap();
    assert_eq!(again, json!("editor-1"));
    assert!(!e.exists("editor-2"));
    // Through a link to it, too: the folder is compared as the link leads.
    let link = e.files.parent().unwrap().join("files-link");
    std::os::unix::fs::symlink(&e.files, &link).unwrap();
    let linked = e
        .call_from("main", "open_editor", json!({"root": wp(&link)}))
        .unwrap();
    assert_eq!(linked, json!("editor-1"));
    // Another folder is another window; the label is not reused.
    let sub = e.files.join("sub");
    std::fs::create_dir(&sub).unwrap();
    let second = e
        .call_from("main", "open_editor", json!({"root": wp(&sub)}))
        .unwrap();
    assert_eq!(second, json!("editor-2"));
}

#[test]
fn open_as_editor_wants_a_folder_and_a_window_that_may_ask() {
    let e = env(Duration::from_secs(5));
    e.with_main();
    let f = e.text("a.txt");
    let err = e
        .call_from("main", "open_editor", json!({"root": wp(&f)}))
        .unwrap_err();
    assert_eq!(err["kind"], json!("NotAFolder"));
    let gone = e
        .call_from(
            "main",
            "open_editor",
            json!({"root": wp(&e.files.join("gone"))}),
        )
        .unwrap_err();
    assert_eq!(gone["kind"], json!("NotFound"));
    assert!(!e.exists("editor-1"));
    // A window that is neither main nor an editor window may not.
    let denied = e
        .call("open_editor", json!({"root": wp(&e.files)}))
        .unwrap_err();
    assert_eq!(denied["kind"], json!("Denied"));
    // A link to a folder is a folder.
    let link = e.files.join("link");
    std::os::unix::fs::symlink(&e.files, &link).unwrap();
    e.call_from("main", "open_editor", json!({"root": wp(&link)}))
        .unwrap();
    assert!(e.exists("editor-1"));
}

#[test]
fn file_open_twice_focuses_across_windows() {
    let e = env(Duration::from_secs(5));
    let a = e.text("a.txt");
    editor(&e);
    // The editor window holds a tab on the file.
    e.call_from(
        "editor-1",
        "doc_opened",
        json!({"path": wp(&a), "location": tab("editor-1", "t1")}),
    )
    .unwrap();
    // The main window opens it: the editor window is focused, no tab is made in main.
    let out = e
        .call_from(
            "main",
            "open_paths",
            json!({"paths": [wp(&a)], "origin": "inside", "gesture": "default"}),
        )
        .unwrap();
    assert_eq!(out[0]["action"], json!("focus"));
    assert_eq!(out[0]["location"], tab("editor-1", "t1"));
    // The directive went to the window that holds the tab (after the one that gave it its root),
    // and main was told nothing but the folder it was made for.
    let q = e.take("editor-1");
    assert_eq!(q.len(), 2, "{q:?}");
    assert_eq!(
        q[1]["payload"],
        json!({"kind": "focus_tab", "tab_id": "t1"})
    );
    assert_eq!(e.take("main").len(), 1);
    // And so does a launch from outside, and a Ctrl+double-click.
    for (origin, gesture) in [("outside", "default"), ("inside", "new_window")] {
        let again = e.open(&[&a], origin, gesture);
        assert_eq!(again[0]["action"], json!("focus"), "{origin} {gesture}");
        assert_eq!(again[0]["location"], tab("editor-1", "t1"));
    }
    assert!(!e.exists("doc-1"));
}

#[test]
fn a_reloaded_page_no_longer_holds_the_tabs_it_registered() {
    let e = env(Duration::from_secs(5));
    let a = e.text("a.txt");
    let label = editor(&e);
    e.call_from(
        &label,
        "doc_opened",
        json!({"path": wp(&a), "location": tab(&label, "t1")}),
    )
    .unwrap();
    let open_here = |e: &common::Ctx| {
        e.call_from(
            &label,
            "open_paths",
            json!({"paths": [wp(&a)], "origin": "inside", "gesture": "default"}),
        )
        .unwrap()
    };
    let out = open_here(&e);
    assert_eq!(out[0]["action"], json!("focus"));
    assert_eq!(out[0]["location"], tab(&label, "t1"));
    // The page reloads: its tabs are gone with it, so the file is opened in a new tab and not
    // focused in one that no longer exists.
    page_reloading(&e.handle, &label);
    let out = open_here(&e);
    assert_eq!(out[0]["action"], json!("doc_tab"), "{out:?}");
}

#[test]
fn a_reloaded_page_keeps_another_windows_tabs_and_a_document_window_being_built() {
    let e = env(Duration::from_secs(5));
    let a = e.text("a.txt");
    let b = e.text("b.txt");
    let label = editor(&e);
    e.call_from(
        "main",
        "doc_opened",
        json!({"path": wp(&a), "location": tab("main", "t1")}),
    )
    .unwrap();
    // A document window made for b, whose page has not asked for its directive yet.
    e.open(&[&b], "outside", "new_window");
    assert!(e.exists("doc-1"));
    page_reloading(&e.handle, &label);
    page_reloading(&e.handle, "doc-1");
    // main's tab is still main's, and the document window still holds b.
    let out = e.open(&[&a], "outside", "default");
    assert_eq!(out[0]["action"], json!("focus"));
    assert_eq!(out[0]["location"], tab("main", "t1"));
    let out = e.open(&[&b], "outside", "default");
    assert_eq!(out[0]["action"], json!("focus"));
    assert_eq!(
        out[0]["location"],
        json!({"kind": "window", "label": "doc-1"})
    );
}

/// The `doc_tab` directives of `queue`, by path.
fn doc_tabs(queue: &[Value]) -> Vec<Value> {
    queue
        .iter()
        .filter(|q| q["payload"]["kind"] == json!("doc_tab"))
        .map(|q| q["payload"]["path"].clone())
        .collect()
}

#[test]
fn a_reloaded_page_is_sent_again_the_files_it_had_not_opened_yet() {
    let e = env(Duration::from_secs(5));
    let a = e.text("a.txt");
    let b = e.text("b.txt");
    e.with_main();
    e.take("main");
    // Both files are sent to main's page as it is ready: a is in the backlog, b is emitted.
    page_reloading(&e.handle, "main");
    e.open(&[&a], "inside", "default");
    e.take("main");
    e.open(&[&b], "inside", "default");
    // The page reloads before either tab registered: both are sent again, once, in order.
    page_reloading(&e.handle, "main");
    assert_eq!(doc_tabs(&e.take("main")), vec![wp(&a), wp(&b)]);
    // And again on a second reload, since neither tab has answered yet.
    page_reloading(&e.handle, "main");
    assert_eq!(doc_tabs(&e.take("main")), vec![wp(&a), wp(&b)]);
    // The file opens there: the hold leads to the tab and is not a dead end.
    e.call_from(
        "main",
        "doc_opened",
        json!({"path": wp(&a), "location": tab("main", "t1")}),
    )
    .unwrap();
    let out = e.open(&[&a], "outside", "default");
    assert_eq!(out[0]["location"], tab("main", "t1"));
}

#[test]
fn a_file_whose_tab_answered_is_not_sent_again_after_a_reload() {
    let e = env(Duration::from_secs(5));
    let a = e.text("a.txt");
    let b = e.text("b.txt");
    e.with_main();
    e.take("main");
    e.open(&[&a], "inside", "default");
    e.open(&[&b], "inside", "default");
    // a's tab registered it; b's tab could not open it and let it go.
    e.call_from(
        "main",
        "doc_opened",
        json!({"path": wp(&a), "location": tab("main", "t1")}),
    )
    .unwrap();
    e.call_from(
        "main",
        "doc_closed",
        json!({"path": wp(&b), "location": tab("main", "t2"), "tabClosed": true}),
    )
    .unwrap();
    page_reloading(&e.handle, "main");
    assert_eq!(doc_tabs(&e.take("main")), Vec::<Value>::new());
}

#[test]
fn a_file_open_in_main_is_asked_for_by_an_editor_window() {
    let e = env(Duration::from_secs(5));
    let a = e.text("a.txt");
    editor(&e);
    e.call_from(
        "main",
        "doc_opened",
        json!({"path": wp(&a), "location": tab("main", "t5")}),
    )
    .unwrap();
    let out = e
        .call_from(
            "editor-1",
            "open_paths",
            json!({"paths": [wp(&a)], "origin": "inside", "gesture": "default"}),
        )
        .unwrap();
    // Opened from inside the editor, the document is to come to it: main is asked to hand it
    // over, and is not brought forward.
    assert_eq!(out[0]["action"], json!("moving"));
    assert_eq!(out[0]["location"], tab("main", "t5"));
    // After the folder tab main was made for.
    assert_eq!(
        e.take("main")[1]["payload"],
        json!({"kind": "hand_to", "path": wp(&a), "to": "editor-1"})
    );
}

#[test]
fn a_text_file_opened_inside_an_editor_window_opens_a_tab_there() {
    let e = env(Duration::from_secs(5));
    let (a, b) = (e.text("a.txt"), e.text("b.txt"));
    editor(&e);
    let out = e
        .call_from(
            "editor-1",
            "open_paths",
            json!({"paths": [wp(&a)], "origin": "inside", "gesture": "default"}),
        )
        .unwrap();
    assert_eq!(out[0]["action"], json!("doc_tab"));
    let q = e.take("editor-1");
    assert_eq!(q[1]["payload"], json!({"kind": "doc_tab", "path": wp(&a)}));
    // From the main window the same click is a tab of main, as for any click inside a window that holds tabs.
    e.call_from(
        "main",
        "open_paths",
        json!({"paths": [wp(&b)], "origin": "inside", "gesture": "default"}),
    )
    .unwrap();
    assert_eq!(
        e.take("main")[1]["payload"],
        json!({"kind": "doc_tab", "path": wp(&b)})
    );
    // A launch from outside still gets a window of its own.
    let c = e.text("c.txt");
    assert_eq!(
        e.open(&[&c], "outside", "default")[0]["action"],
        json!("doc_window")
    );
}

#[test]
fn a_closed_editor_window_forgets_its_own_tabs_and_main_keeps_its_own() {
    let e = env(Duration::from_secs(5));
    let (a, b) = (e.text("a.txt"), e.text("b.txt"));
    editor(&e);
    e.call_from(
        "main",
        "doc_opened",
        json!({"path": wp(&a), "location": tab("main", "t1")}),
    )
    .unwrap();
    e.call_from(
        "editor-1",
        "doc_opened",
        json!({"path": wp(&b), "location": tab("editor-1", "t1")}),
    )
    .unwrap();
    // The mock runtime sends no Destroyed event, so deliver it.
    let wv = e.handle.get_webview_window("editor-1").unwrap();
    let w = AsRef::<tauri::Webview<MockRuntime>>::as_ref(&wv).window();
    kern_lib::windows::on_window_event(&w, &tauri::WindowEvent::Destroyed);
    // b is open nowhere now; a is still in main.
    let held = |p: &std::path::Path| {
        e.call_from(
            "main",
            "doc_open_elsewhere",
            json!({"path": wp(p), "own": tab("main", "t9")}),
        )
        .unwrap()
    };
    assert_eq!(held(&b), json!({"state": "free"}));
    assert_eq!(
        held(&a),
        json!({"state": "elsewhere", "location": tab("main", "t1")})
    );
}

#[test]
fn a_window_registers_only_its_own_places() {
    let e = env(Duration::from_secs(5));
    let a = e.text("a.txt");
    editor(&e);
    for (from, location) in [
        ("editor-1", tab("main", "t1")),
        ("main", tab("editor-1", "t1")),
        ("main", json!({"kind": "window", "label": "doc-1"})),
    ] {
        let err = e
            .call_from(
                from,
                "doc_opened",
                json!({"path": wp(&a), "location": location}),
            )
            .unwrap_err();
        assert_eq!(err["kind"], json!("Denied"), "{from} {location}");
        let err = e
            .call_from(
                from,
                "doc_closed",
                json!({"path": wp(&a), "location": location}),
            )
            .unwrap_err();
        assert_eq!(err["kind"], json!("Denied"), "{from} {location}");
        let err = e
            .call_from(
                from,
                "doc_open_elsewhere",
                json!({"path": wp(&a), "own": location}),
            )
            .unwrap_err();
        assert_eq!(err["kind"], json!("Denied"), "{from} {location}");
    }
    // Nothing was registered.
    assert_eq!(
        e.open(&[&a], "outside", "default")[0]["action"],
        json!("doc_window")
    );
}

#[test]
fn the_same_file_under_another_name_is_focused_not_opened_again() {
    let e = env(Duration::from_secs(5));
    let a = e.text("a.txt");
    let hard = e.files.join("hard.txt");
    let soft = e.files.join("soft.txt");
    std::fs::hard_link(&a, &hard).unwrap();
    std::os::unix::fs::symlink(&a, &soft).unwrap();
    editor(&e);
    e.call_from(
        "editor-1",
        "doc_opened",
        json!({"path": wp(&a), "location": tab("editor-1", "t1")}),
    )
    .unwrap();
    for other in [&hard, &soft] {
        let out = e.open(&[other], "outside", "default");
        assert_eq!(out[0]["action"], json!("focus"), "{other:?}");
        assert_eq!(out[0]["location"], tab("editor-1", "t1"));
    }
    assert!(!e.exists("doc-1"));
}

#[test]
fn save_as_into_a_document_open_elsewhere_is_refused_across_windows() {
    let e = env(Duration::from_secs(5));
    let (a, b, free) = (e.text("a.txt"), e.text("b.txt"), e.files.join("new.txt"));
    let hard = e.files.join("hard.txt");
    let soft = e.files.join("soft.txt");
    std::fs::hard_link(&b, &hard).unwrap();
    std::os::unix::fs::symlink(&b, &soft).unwrap();
    editor(&e);
    // The main window has a.txt in tab t1; the editor window has b.txt in tab t2.
    e.call_from(
        "main",
        "doc_opened",
        json!({"path": wp(&a), "location": tab("main", "t1")}),
    )
    .unwrap();
    e.call_from(
        "editor-1",
        "doc_opened",
        json!({"path": wp(&b), "location": tab("editor-1", "t2")}),
    )
    .unwrap();
    let ask = |from: &str, own: Value, path: &std::path::Path| {
        e.call_from(
            from,
            "doc_open_elsewhere",
            json!({"path": wp(path), "own": own}),
        )
        .unwrap()
    };
    let there = json!({"state": "elsewhere", "location": tab("editor-1", "t2")});
    // From main's tab: b.txt, by its own name and by a hard and a symbolic link, is open in the editor window.
    for target in [&b, &hard, &soft] {
        assert_eq!(ask("main", tab("main", "t1"), target), there, "{target:?}");
    }
    // Its own file is its own, under any name; an unused name is free.
    assert_eq!(ask("main", tab("main", "t1"), &a), json!({"state": "own"}));
    assert_eq!(
        ask("main", tab("main", "t1"), &free),
        json!({"state": "free"})
    );
    // The other way round: the editor window's tab asks about a.txt.
    assert_eq!(
        ask("editor-1", tab("editor-1", "t2"), &a),
        json!({"state": "elsewhere", "location": tab("main", "t1")})
    );
    assert_eq!(
        ask("editor-1", tab("editor-1", "t2"), &hard),
        json!({"state": "own"})
    );
    // A document window is asked the same way.
    e.open(&[&e.text("w.txt")], "outside", "default");
    assert_eq!(
        ask("doc-1", json!({"kind": "window", "label": "doc-1"}), &b),
        there
    );
}

// ---- a tab's move to a new window is acknowledged ----

#[test]
fn the_tab_is_given_up_only_when_the_new_window_answers() {
    env(Duration::from_secs(30)).run(|e| {
        let f = e.text("a.txt");
        e.call(
            "doc_opened",
            json!({"path": wp(&f), "location": tab("probe", "t1")}),
        )
        .unwrap();
        std::thread::scope(|s| {
            let handle = e.handle.clone();
            let args = json!({"tabId": "t1", "path": wp(&f), "textState": null});
            let call = s.spawn(move || invoke(&handle, "probe", "detach_doc", args));
            wait_for("the new window", || e.exists("doc-1"));
            std::thread::sleep(QUIET);
            assert!(!call.is_finished(), "returns only after the window answers");
            // Only the window itself answers for itself.
            let denied = e.call("detached", json!({"label": "doc-1"})).unwrap_err();
            assert_eq!(denied["kind"], json!("Denied"));
            assert!(!call.is_finished());
            e.call_from("doc-1", "detached", json!({"label": "doc-1"}))
                .unwrap();
            assert_eq!(call.join().unwrap().unwrap(), json!("doc-1"));
        });
        // The window owns the file; the tab's own release leaves that alone.
        e.call(
            "doc_closed",
            json!({"path": wp(&f), "location": tab("probe", "t1")}),
        )
        .unwrap();
        let out = e.open(&[&f], "outside", "default");
        assert_eq!(
            out[0]["location"],
            json!({"kind": "window", "label": "doc-1"})
        );
    });
}

#[test]
fn a_refused_move_keeps_the_tab_and_closes_the_half_made_window() {
    env(Duration::from_secs(30)).run(|e| {
        let f = e.text("a.txt");
        e.call(
            "doc_opened",
            json!({"path": wp(&f), "location": tab("probe", "t1")}),
        )
        .unwrap();
        let err = e
            .detach(
                "probe",
                "t1",
                &f,
                json!({"text": "unsaved"}),
                "doc-1",
                Answer::Refuses("the text did not arrive"),
            )
            .unwrap_err();
        assert_eq!(err["kind"], json!("DetachRefused"));
        assert_eq!(err["message"], json!("the text did not arrive"));
        // The tab still owns the file. (The mock runtime keeps a destroyed window in its
        // list, so the closing of the half-made window is not observable here.)
        let held = e
            .call(
                "doc_open_elsewhere",
                json!({"path": wp(&f), "own": tab("probe", "t9")}),
            )
            .unwrap();
        assert_eq!(
            held,
            json!({"state": "elsewhere", "location": tab("probe", "t1")})
        );
        // The label is not reused by the next window.
        let g = e.text("b.txt");
        e.open(&[&g], "outside", "default");
        assert!(e.exists("doc-2"));
    });
}

#[test]
fn a_move_nobody_answers_times_out_and_keeps_the_tab() {
    env(Duration::from_millis(400)).run(|e| {
        let f = e.text("a.txt");
        e.call(
            "doc_opened",
            json!({"path": wp(&f), "location": tab("probe", "t1")}),
        )
        .unwrap();
        let err = e
            .detach("probe", "t1", &f, Value::Null, "doc-1", Answer::Silent)
            .unwrap_err();
        assert_eq!(err["kind"], json!("DetachTimeout"));
        // A late answer finds no move waiting.
        let late = e.call("detached", json!({"label": "probe"})).unwrap_err();
        assert_eq!(late["kind"], json!("NoDetach"));
        let held = e
            .call(
                "doc_open_elsewhere",
                json!({"path": wp(&f), "own": tab("probe", "t9")}),
            )
            .unwrap();
        assert_eq!(
            held,
            json!({"state": "elsewhere", "location": tab("probe", "t1")})
        );
    });
}

#[test]
fn a_new_window_closed_before_it_answers_ends_the_move() {
    env(Duration::from_secs(30)).run(|e| {
        let f = e.text("a.txt");
        e.call(
            "doc_opened",
            json!({"path": wp(&f), "location": tab("probe", "t1")}),
        )
        .unwrap();
        let err = std::thread::scope(|s| {
            let handle = e.handle.clone();
            let args = json!({"tabId": "t1", "path": wp(&f), "textState": null});
            let call = s.spawn(move || invoke(&handle, "probe", "detach_doc", args));
            wait_for("the new window", || e.exists("doc-1"));
            let wv = e.handle.get_webview_window("doc-1").unwrap();
            let w = AsRef::<tauri::Webview<MockRuntime>>::as_ref(&wv).window();
            kern_lib::windows::on_window_event(&w, &tauri::WindowEvent::Destroyed);
            call.join().unwrap().unwrap_err()
        });
        assert_eq!(err["kind"], json!("DetachRefused"));
        let held = e
            .call(
                "doc_open_elsewhere",
                json!({"path": wp(&f), "own": tab("probe", "t9")}),
            )
            .unwrap();
        assert_eq!(
            held,
            json!({"state": "elsewhere", "location": tab("probe", "t1")})
        );
    });
}

#[test]
fn a_tab_of_another_window_is_not_detached_by_this_one() {
    let e = env(Duration::from_secs(5));
    let f = e.text("a.txt");
    editor(&e);
    e.call_from(
        "editor-1",
        "doc_opened",
        json!({"path": wp(&f), "location": tab("editor-1", "t1")}),
    )
    .unwrap();
    let err = e
        .call_from("main", "detach_doc", json!({"tabId": "t1", "path": wp(&f)}))
        .unwrap_err();
    assert_eq!(err["kind"], json!("TabMismatch"));
    assert!(!e.exists("doc-1"));
}

// ---- a late registration after a taken-back move ----

#[test]
fn a_late_registration_after_a_taken_back_move_is_refused() {
    let e = env(Duration::from_millis(300));
    let f = e.text("a.txt");
    e.open(&[&f], "outside", "default");
    // The move times out before main registers its tab.
    let err = e
        .call(
            "move_doc_to_main",
            json!({"label": "doc-1", "textState": null}),
        )
        .unwrap_err();
    assert_eq!(err["kind"], json!("AdoptTimeout"));
    // Main's registration of the tab it made arrives now: refused.
    let late = e
        .call_from(
            "main",
            "doc_opened",
            json!({"path": wp(&f), "location": tab("main", "t1"), "adoptingFrom": "doc-1"}),
        )
        .unwrap_err();
    assert_eq!(late["kind"], json!("AdoptionOver"));
    // The window's registration stands; main dropping its tab leaves it.
    e.call_from(
        "main",
        "doc_closed",
        json!({"path": wp(&f), "location": tab("main", "t1")}),
    )
    .unwrap();
    let out = e.open(&[&f], "outside", "default");
    assert_eq!(out[0]["action"], json!("focus"));
    assert_eq!(
        out[0]["location"],
        json!({"kind": "window", "label": "doc-1"})
    );
}

#[test]
fn a_registration_for_a_move_that_is_waiting_is_accepted() {
    let e = env(Duration::from_secs(30));
    let f = e.text("a.txt");
    e.open(&[&f], "outside", "default");
    std::thread::scope(|s| {
        let handle = e.handle.clone();
        let mover = s.spawn(move || {
            invoke(
                &handle,
                "probe",
                "move_doc_to_main",
                json!({"label": "doc-1", "textState": null}),
            )
        });
        wait_for("main to be created", || e.exists("main"));
        let register = || {
            e.call_from(
                "main",
                "doc_opened",
                json!({"path": wp(&f), "location": tab("main", "t1"), "adoptingFrom": "doc-1"}),
            )
        };
        wait_for("the move to wait", || register().is_ok());
        // A move that names no waiting window is over.
        let other = e
            .call_from(
                "main",
                "doc_opened",
                json!({"path": wp(&f), "location": tab("main", "t2"), "adoptingFrom": "doc-9"}),
            )
            .unwrap_err();
        assert_eq!(other["kind"], json!("AdoptionOver"));
        e.call_from("main", "adopted", json!({"label": "doc-1"}))
            .unwrap();
        mover.join().unwrap().unwrap();
    });
}

// ---- a path is held for the tab it was routed to ----

fn inside(e: &common::Ctx, from: &str, f: &std::path::Path) -> Value {
    e.call_from(
        from,
        "open_paths",
        json!({"paths": [wp(f)], "origin": "inside", "gesture": "default"}),
    )
    .unwrap()[0]
        .clone()
}

fn opening(window: &str) -> Value {
    json!({"kind": "opening", "window": window})
}

#[test]
fn a_text_file_is_held_for_its_window_until_the_tab_registers_so_a_second_open_is_focused() {
    let e = env(Duration::from_secs(5));
    let a = e.text("a.txt");
    let hard = e.files.join("hard.txt");
    std::fs::hard_link(&a, &hard).unwrap();
    editor(&e);
    // main and editor-1 open the same file one after the other, before either tab registered.
    let first = inside(&e, "main", &a);
    assert_eq!(first["action"], json!("doc_tab"));
    // The editor asks main for it: main hands it over once its tab holds it.
    for name in [&a, &hard] {
        let second = inside(&e, "editor-1", name);
        assert_eq!(second["action"], json!("moving"), "{name:?}");
        assert_eq!(second["location"], opening("main"));
    }
    // Only one tab was asked for.
    let asked = |label: &str| {
        e.take(label)
            .iter()
            .filter(|q| q["payload"]["kind"] == json!("doc_tab"))
            .count()
    };
    assert_eq!((asked("main"), asked("editor-1")), (1, 0));
    // The tab registers: the hold becomes its place.
    e.call_from(
        "main",
        "doc_opened",
        json!({"path": wp(&a), "location": tab("main", "t1")}),
    )
    .unwrap();
    assert_eq!(inside(&e, "editor-1", &hard)["location"], tab("main", "t1"));
}

#[test]
fn two_windows_opening_one_file_at_once_make_one_tab() {
    let e = env(Duration::from_secs(5));
    editor(&e);
    for n in 0..12 {
        let f = e.text(&format!("race{n}.txt"));
        let barrier = std::sync::Arc::new(std::sync::Barrier::new(2));
        let results: Vec<Value> = std::thread::scope(|s| {
            ["main", "editor-1"]
                .map(|from| {
                    let (h, b, f) = (e.handle.clone(), barrier.clone(), f.clone());
                    s.spawn(move || {
                        b.wait();
                        invoke(
                            &h,
                            from,
                            "open_paths",
                            json!({"paths": [wp(&f)], "origin": "inside", "gesture": "default"}),
                        )
                        .unwrap()[0]
                            .clone()
                    })
                })
                .into_iter()
                .map(|t| t.join().unwrap())
                .collect()
        });
        let tabs = results
            .iter()
            .filter(|r| r["action"] == json!("doc_tab"))
            .count();
        // The loser is focused (main lost) or asks main for the document (the editor lost).
        let others = results
            .iter()
            .filter(|r| r["action"] == json!("focus") || r["action"] == json!("moving"))
            .count();
        assert_eq!((tabs, others), (1, 1), "round {n}: {results:?}");
    }
}

#[test]
fn a_registration_for_a_file_open_at_another_place_is_refused_and_unseats_nothing() {
    let e = env(Duration::from_secs(5));
    let a = e.text("a.txt");
    editor(&e);
    e.call_from(
        "editor-1",
        "doc_opened",
        json!({"path": wp(&a), "location": tab("editor-1", "t1")}),
    )
    .unwrap();
    let err = e
        .call_from(
            "main",
            "doc_opened",
            json!({"path": wp(&a), "location": tab("main", "t9")}),
        )
        .unwrap_err();
    assert_eq!(err["kind"], json!("AlreadyOpen"));
    assert_eq!(
        err["message"],
        json!("this file is already open in a tab of an editor window")
    );
    // The editor window's tab is still the place.
    assert_eq!(inside(&e, "main", &a)["location"], tab("editor-1", "t1"));
    // The same place registering again (after a save, say) is not a conflict.
    e.call_from(
        "editor-1",
        "doc_opened",
        json!({"path": wp(&a), "location": tab("editor-1", "t1")}),
    )
    .unwrap();
}

#[test]
fn a_tab_that_never_registers_lets_go_of_the_path_it_was_held_for() {
    let e = env(Duration::from_secs(5));
    let a = e.text("a.txt");
    e.with_main();
    assert_eq!(inside(&e, "main", &a)["action"], json!("doc_tab"));
    assert_eq!(inside(&e, "main", &a)["action"], json!("focus"));
    // The file could not be opened, and its tab went: it releases what was held for it.
    e.call_from(
        "main",
        "doc_closed",
        json!({"path": wp(&a), "location": tab("main", "t1")}),
    )
    .unwrap();
    assert_eq!(inside(&e, "main", &a)["action"], json!("doc_tab"));
}

#[test]
fn a_hold_goes_with_its_window() {
    let e = env(Duration::from_secs(5));
    let a = e.text("a.txt");
    editor(&e);
    assert_eq!(inside(&e, "editor-1", &a)["action"], json!("doc_tab"));
    let wv = e.handle.get_webview_window("editor-1").unwrap();
    let w = AsRef::<tauri::Webview<MockRuntime>>::as_ref(&wv).window();
    kern_lib::windows::on_window_event(&w, &tauri::WindowEvent::Destroyed);
    assert_eq!(inside(&e, "main", &a)["action"], json!("doc_tab"));
}

#[test]
fn save_as_holds_its_target_so_an_open_in_between_is_focused_and_a_failed_save_lets_go() {
    let e = env(Duration::from_secs(5));
    let (a, target) = (e.text("a.txt"), e.files.join("target.txt"));
    e.with_main();
    let own = tab("main", "t1");
    e.call_from(
        "main",
        "doc_opened",
        json!({"path": wp(&a), "location": own}),
    )
    .unwrap();
    let ask = |from: &str, own: &Value, reserve: bool| {
        e.call_from(
            from,
            "doc_open_elsewhere",
            json!({"path": wp(&target), "own": own, "reserve": reserve}),
        )
        .unwrap()
    };
    assert_eq!(ask("main", &own, true), json!({"state": "free"}));
    // Held for the tab: a window opening the file meanwhile is sent to it, and another Save As is refused.
    std::fs::write(&target, "x").unwrap();
    assert_eq!(inside(&e, "main", &target)["action"], json!("focus"));
    editor(&e);
    let other = tab("editor-1", "t5");
    assert_eq!(
        ask("editor-1", &other, true),
        json!({"state": "elsewhere", "location": own})
    );
    // The save did not happen: the tab lets go, and the file is free again.
    e.call_from(
        "main",
        "doc_closed",
        json!({"path": wp(&target), "location": own}),
    )
    .unwrap();
    assert_eq!(ask("editor-1", &other, false), json!({"state": "free"}));
    // A check that does not reserve holds nothing.
    assert_eq!(inside(&e, "main", &target)["action"], json!("doc_tab"));
}

#[test]
fn save_as_through_a_dangling_link_finds_a_document_deleted_on_disk() {
    let e = env(Duration::from_secs(5));
    let a = e.text("a.txt");
    e.with_main();
    e.call_from(
        "main",
        "doc_opened",
        json!({"path": wp(&a), "location": tab("main", "t1")}),
    )
    .unwrap();
    // The file is deleted under its open document, and a link to where it was dangles.
    std::fs::remove_file(&a).unwrap();
    let link = e.files.join("link.txt");
    std::os::unix::fs::symlink(&a, &link).unwrap();
    editor(&e);
    let held = e
        .call_from(
            "editor-1",
            "doc_open_elsewhere",
            json!({"path": wp(&link), "own": tab("editor-1", "t2")}),
        )
        .unwrap();
    assert_eq!(
        held,
        json!({"state": "elsewhere", "location": tab("main", "t1")})
    );
}

#[test]
fn a_file_replaced_by_a_save_is_still_found_by_a_hard_link_made_after() {
    let e = env(Duration::from_secs(5));
    let a = e.text("a.txt");
    editor(&e);
    e.call_from(
        "editor-1",
        "doc_opened",
        json!({"path": wp(&a), "location": tab("editor-1", "t1")}),
    )
    .unwrap();
    // A save replaces the file by rename: a new inode.
    let tmp = e.files.join(".a.txt.tmp");
    std::fs::write(&tmp, "saved").unwrap();
    std::fs::rename(&tmp, &a).unwrap();
    let link = e.files.join("after.txt");
    std::fs::hard_link(&a, &link).unwrap();
    let out = e.open(&[&link], "outside", "default");
    assert_eq!(out[0]["action"], json!("focus"));
    assert_eq!(out[0]["location"], tab("editor-1", "t1"));
}

// ---- who may call what ----

#[test]
fn a_moved_tab_registers_only_while_its_move_waits_and_only_the_holder_detaches() {
    let e = env(Duration::from_secs(5));
    let (a, b) = (e.text("a.txt"), e.text("b.txt"));
    editor(&e);
    let over = e
        .call_from(
            "editor-1",
            "doc_opened",
            json!({"path": wp(&a), "location": tab("editor-1", "t1"), "adoptingFrom": "doc-1"}),
        )
        .unwrap_err();
    assert_eq!(over["kind"], json!("AdoptionOver"));
    // A path no tab registered cannot be detached by whoever asks.
    for from in ["main", "editor-1"] {
        let err = e
            .call_from(from, "detach_doc", json!({"tabId": "t1", "path": wp(&b)}))
            .unwrap_err();
        assert_eq!(err["kind"], json!("NotRegistered"), "{from}");
    }
    assert!(!e.exists("doc-1"));
}

#[test]
fn a_document_window_may_not_open_an_editor_window_and_each_window_answers_only_for_itself() {
    let e = env(Duration::from_secs(5));
    let a = e.text("a.txt");
    e.open(&[&a], "outside", "default");
    assert!(e.exists("doc-1"));
    let denied = e
        .call_from("doc-1", "open_editor", json!({"root": wp(&e.files)}))
        .unwrap_err();
    assert_eq!(denied["kind"], json!("Denied"));
    for (cmd, args) in [
        ("detached", json!({"label": "doc-9"})),
        ("refuse_detach", json!({"label": "doc-9", "reason": "x"})),
    ] {
        let err = e.call_from("doc-1", cmd, args).unwrap_err();
        assert_eq!(err["kind"], json!("Denied"), "{cmd}");
    }
}

// ---- Move to new window from an editor window ----

#[test]
fn a_tab_of_an_editor_window_moves_to_a_new_window_once_that_window_answers() {
    env(Duration::from_secs(30)).run(|e| {
        let f = e.text("a.txt");
        let label = editor(&e);
        e.call_from(
            &label,
            "doc_opened",
            json!({"path": wp(&f), "location": tab(&label, "t1")}),
        )
        .unwrap();
        std::thread::scope(|s| {
            let handle = e.handle.clone();
            let args = json!({"tabId": "t1", "path": wp(&f), "textState": {"text": "unsaved"}});
            let from = label.clone();
            let call = s.spawn(move || invoke(&handle, &from, "detach_doc", args));
            wait_for("the new window", || e.exists("doc-1"));
            std::thread::sleep(QUIET);
            assert!(!call.is_finished(), "returns only after the window answers");
            e.call_from("doc-1", "detached", json!({"label": "doc-1"}))
                .unwrap();
            assert_eq!(call.join().unwrap().unwrap(), json!("doc-1"));
        });
        // The window owns the file; the editor tab releasing its registration leaves that alone.
        e.call_from(
            &label,
            "doc_closed",
            json!({"path": wp(&f), "location": tab(&label, "t1")}),
        )
        .unwrap();
        let out = e.open(&[&f], "outside", "default");
        assert_eq!(
            out[0]["location"],
            json!({"kind": "window", "label": "doc-1"})
        );
    });
}

#[test]
fn a_move_from_an_editor_window_that_is_refused_or_unanswered_keeps_the_tab() {
    env(Duration::from_millis(400)).run(|e| {
        let (f, g) = (e.text("a.txt"), e.text("b.txt"));
        let label = editor(&e);
        for (path, tab_id) in [(&f, "t1"), (&g, "t2")] {
            e.call_from(
                &label,
                "doc_opened",
                json!({"path": wp(path), "location": tab(&label, tab_id)}),
            )
            .unwrap();
        }
        let refused = e
            .detach(
                &label,
                "t1",
                &f,
                json!({"text": "unsaved"}),
                "doc-1",
                Answer::Refuses("the text did not arrive"),
            )
            .unwrap_err();
        assert_eq!(refused["kind"], json!("DetachRefused"));
        let silent = e
            .detach(&label, "t2", &g, Value::Null, "doc-2", Answer::Silent)
            .unwrap_err();
        assert_eq!(silent["kind"], json!("DetachTimeout"));
        // Both tabs still hold their files.
        for (path, tab_id) in [(&f, "t1"), (&g, "t2")] {
            assert_eq!(inside(&e, "main", path)["location"], tab(&label, tab_id));
        }
    });
}

// ---- registered paths that do not answer: no lock is held while a stat waits ----

/// What a test does before each look at a path.
type Hook = Arc<dyn Fn(&Path) + Send + Sync>;

/// A stat for the registry: the disk's answer, except that paths in `hung` block until `release`,
/// and `on_call` (when set) runs before each look at a path.
struct Stuck {
    hung: Mutex<HashSet<PathBuf>>,
    open: (Mutex<bool>, Condvar),
    calls: Mutex<HashMap<PathBuf, usize>>,
    /// How many looks are blocked now.
    waiting: AtomicUsize,
    on_call: Mutex<Option<Hook>>,
}

impl Stuck {
    fn new(hung: &[&Path]) -> Arc<Stuck> {
        Arc::new(Stuck {
            hung: Mutex::new(hung.iter().map(|p| p.to_path_buf()).collect()),
            open: (Mutex::new(false), Condvar::new()),
            calls: Mutex::default(),
            waiting: AtomicUsize::new(0),
            on_call: Mutex::default(),
        })
    }

    /// The look the registry makes, through this.
    fn stat(self: &Arc<Self>) -> Stat {
        let me = Arc::clone(self);
        Arc::new(move |p: &Path| {
            *me.calls.lock().unwrap().entry(p.to_path_buf()).or_default() += 1;
            let hook = me.on_call.lock().unwrap().clone();
            if let Some(h) = hook {
                h(p);
            }
            if me.hung.lock().unwrap().contains(p) {
                let (m, cv) = &me.open;
                let mut released = m.lock().unwrap();
                me.waiting.fetch_add(1, Ordering::SeqCst);
                while !*released {
                    released = cv.wait(released).unwrap();
                }
                me.waiting.fetch_sub(1, Ordering::SeqCst);
            }
            FileId::of(p)
        })
    }

    fn calls(&self, p: &Path) -> usize {
        self.calls.lock().unwrap().get(p).copied().unwrap_or(0)
    }

    /// Lets every blocked look finish.
    fn release(&self) {
        *self.open.0.lock().unwrap() = true;
        self.open.1.notify_all();
    }
}

fn main_tab(id: &str) -> Location {
    Location::Tab {
        window: "main".to_owned(),
        tab_id: id.to_owned(),
    }
}

fn env_looking(stuck: &Arc<Stuck>, bound: Duration) -> common::Env {
    common::env_state(
        WindowState::new(Duration::from_secs(5)).with_stat(stuck.stat(), bound),
        None,
    )
}

/// Registers `path` as open in tab `id` of `window`.
fn register(e: &common::Ctx, window: &str, id: &str, path: &Path) {
    e.call_from(
        window,
        "doc_opened",
        json!({"path": wp(path), "location": tab(window, id)}),
    )
    .unwrap();
}

fn save_as_to(
    e: &common::Ctx,
    from: &str,
    target: &Path,
    own: &Value,
    reserve: bool,
) -> Result<Value, Value> {
    e.call_from(
        from,
        "doc_open_elsewhere",
        json!({"path": wp(target), "own": own, "reserve": reserve}),
    )
}

#[test]
fn no_lock_is_held_while_a_stat_waits_on_a_registered_path() {
    let t = tempfile::tempdir().unwrap();
    let hung = t.path().join("never-mind");
    let stuck = Stuck::new(&[&hung]);
    let e = env_looking(&stuck, Duration::from_secs(60));
    let (a, b, target) = (e.text("a.txt"), e.text("b.txt"), e.files.join("new.txt"));
    e.with_main();
    editor(&e);
    // Both are registered; the look at a.txt blocks.
    register(&e, "main", "t1", &a);
    register(&e, "main", "t2", &b);
    stuck.hung.lock().unwrap().insert(a.clone());
    std::thread::scope(|s| {
        let handle = e.handle.clone();
        let t = target.clone();
        let asker = s.spawn(move || {
            common::invoke(
                &handle,
                "editor-1",
                "doc_open_elsewhere",
                json!({"path": wp(&t), "own": tab("editor-1", "t9"), "reserve": true}),
            )
        });
        wait_for("the look at a.txt to block", || {
            stuck.waiting.load(Ordering::SeqCst) >= 1
        });
        // The Save As is waiting on the stat. Everything that needs the registry or the gate and no
        // look goes on: an open of a registered file, a release.
        let again = inside(&e, "main", &b);
        assert_eq!(again["action"], json!("focus"));
        e.call_from(
            "main",
            "doc_closed",
            json!({"path": wp(&b), "location": tab("main", "t2")}),
        )
        .unwrap();
        if asker.is_finished() {
            stuck.release();
            panic!("the Save As did not wait: {:?}", asker.join().unwrap());
        }
        stuck.release();
        // Answered now: nothing else has the new file, so it is held for the asker.
        assert_eq!(asker.join().unwrap().unwrap(), json!({"state": "free"}));
    });
}

#[test]
fn a_path_that_did_not_answer_refuses_save_as_by_name_and_is_said_by_an_open_that_goes_on() {
    let t = tempfile::tempdir().unwrap();
    let hung = t.path().join("never-mind");
    let stuck = Stuck::new(&[&hung]);
    let e = env_looking(&stuck, Duration::from_millis(300));
    let (a, c, target) = (e.text("a.txt"), e.text("c.txt"), e.files.join("new.txt"));
    e.with_main();
    editor(&e);
    register(&e, "main", "t1", &a);
    stuck.hung.lock().unwrap().insert(a.clone());
    let own = tab("editor-1", "t9");
    // Save As is refused, naming what did not answer and what was asked, and nothing is held.
    let err = save_as_to(&e, "editor-1", &target, &own, true).unwrap_err();
    assert_eq!(err["kind"], json!("OpenCheck"));
    let words = err["message"].as_str().unwrap();
    assert!(
        words.contains("could not check whether")
            && words.contains(target.to_str().unwrap())
            && words.contains("is open elsewhere")
            && words.contains(a.to_str().unwrap())
            && words.contains("did not answer"),
        "{words}"
    );
    // The same refusal while the stat is still stuck: the look is not started again.
    let before = stuck.calls(&a);
    assert!(save_as_to(&e, "editor-1", &target, &own, true).is_err());
    assert_eq!(stuck.calls(&a), before);
    // An open goes on by the path's text: it did not fail, and says what it could not check,
    // in its answer and in the window that shows the file.
    let out = inside(&e, "main", &c);
    assert_eq!(out["action"], json!("doc_tab"));
    assert_eq!(out["error"], Value::Null, "{out}");
    assert_eq!(out["warning"]["kind"], json!("OpenCheck"));
    assert!(
        out["warning"]["message"]
            .as_str()
            .unwrap()
            .contains(a.to_str().unwrap()),
        "{out}"
    );
    assert_eq!(
        events_for(&e, "main", EVENT_OPEN_ERROR),
        vec![out["warning"].clone()]
    );
    // A link to the file that did not answer resolves to its path, which is registered by that
    // text: focused. A hard link cannot be told without the look: it goes on, and says so.
    let (soft, hard) = (e.files.join("soft.txt"), e.files.join("hard.txt"));
    std::os::unix::fs::symlink(&a, &soft).unwrap();
    std::fs::hard_link(&a, &hard).unwrap();
    let by_link = inside(&e, "main", &soft);
    assert_eq!(by_link["action"], json!("focus"));
    assert_eq!(by_link["location"], tab("main", "t1"));
    let by_hard = inside(&e, "main", &hard);
    assert_eq!(by_hard["action"], json!("doc_tab"));
    assert_eq!(by_hard["warning"]["kind"], json!("OpenCheck"));
    // Nothing was held for the refused Save As: once the mount answers the target is free.
    stuck.release();
    wait_for("the stuck look to finish", || {
        save_as_to(&e, "editor-1", &target, &own, false).is_ok()
    });
    assert_eq!(
        save_as_to(&e, "editor-1", &target, &own, false).unwrap(),
        json!({"state": "free"})
    );
    std::fs::write(&target, "x").unwrap();
    assert_eq!(inside(&e, "main", &target)["action"], json!("doc_tab"));
}

#[test]
fn save_as_of_a_document_on_a_stuck_mount_is_not_held_up_by_its_own_file() {
    let t = tempfile::tempdir().unwrap();
    let hung = t.path().join("never-mind");
    let stuck = Stuck::new(&[&hung]);
    let e = env_looking(&stuck, Duration::from_millis(300));
    let (a, b, target) = (e.text("a.txt"), e.text("b.txt"), e.files.join("rescue.txt"));
    e.with_main();
    editor(&e);
    register(&e, "editor-1", "t1", &a);
    register(&e, "main", "t2", &b);
    let own = tab("editor-1", "t1");
    // The document's own file has stopped answering: the rescue copy to another place goes on.
    stuck.hung.lock().unwrap().insert(a.clone());
    assert_eq!(
        save_as_to(&e, "editor-1", &target, &own, true).unwrap(),
        json!({"state": "free"})
    );
    // The target is held for the document, as for any Save As that is allowed.
    assert_eq!(
        save_as_to(&e, "main", &target, &tab("main", "t2"), false).unwrap(),
        json!({"state": "elsewhere", "location": own})
    );
    e.call_from(
        "editor-1",
        "doc_closed",
        json!({"path": wp(&target), "location": own}),
    )
    .unwrap();
    // Any other registered file that does not answer still refuses, and the message names it and
    // not the document's own file.
    stuck.hung.lock().unwrap().insert(b.clone());
    let err = save_as_to(&e, "editor-1", &target, &own, true).unwrap_err();
    assert_eq!(err["kind"], json!("OpenCheck"));
    let words = err["message"].as_str().unwrap();
    assert!(words.contains(b.to_str().unwrap()), "{words}");
    assert!(!words.contains(a.to_str().unwrap()), "{words}");
    stuck.release();
}

#[test]
fn a_path_that_does_not_answer_is_neither_registered_nor_moved_nor_waited_for_twice() {
    let t = tempfile::tempdir().unwrap();
    let stuck = Stuck::new(&[]);
    let e = env_looking(&stuck, Duration::from_millis(300));
    let target = e.files.join("on-a-dead-mount.txt");
    std::fs::write(&target, "x").unwrap();
    e.with_main();
    editor(&e);
    let own = tab("editor-1", "t9");
    stuck.hung.lock().unwrap().insert(target.clone());
    // Save As to it: refused, naming it, after one bounded wait.
    let err = save_as_to(&e, "editor-1", &target, &own, true).unwrap_err();
    assert_eq!(err["kind"], json!("OpenCheck"), "{err}");
    let words = err["message"].as_str().unwrap();
    assert!(
        words.contains(target.to_str().unwrap()) && words.contains("did not answer"),
        "{words}"
    );
    // Registering a tab for it is refused the same way, and nothing is registered.
    let err = e
        .call_from(
            "editor-1",
            "doc_opened",
            json!({"path": wp(&target), "location": own}),
        )
        .unwrap_err();
    assert_eq!(err["kind"], json!("OpenCheck"), "{err}");
    // One look was started for all of that, however many times it was asked.
    assert_eq!(stuck.calls(&target), 1);
    // The mount answers: the same calls go through.
    stuck.release();
    drop(t);
    wait_for("the stuck look to finish", || {
        save_as_to(&e, "editor-1", &target, &own, false).is_ok()
    });
    e.call_from(
        "editor-1",
        "doc_opened",
        json!({"path": wp(&target), "location": own}),
    )
    .unwrap();
}

#[test]
fn a_look_made_stale_by_a_change_is_made_again_not_used() {
    let stuck = Stuck::new(&[]);
    let e = env_looking(&stuck, Duration::from_secs(5));
    let a = e.text("a.txt");
    let hard = e.files.join("hard.txt");
    std::fs::hard_link(&a, &hard).unwrap();
    e.with_main();
    register(&e, "main", "t1", &a);
    // Registering a.txt looked at it once, as the asked path.
    let registered = stuck.calls(&a);
    // While the first look at a.txt is made, its tab closes: the look says the file is open, and
    // the registry no longer does.
    let handle = e.handle.clone();
    let path = a.clone();
    let once = std::sync::atomic::AtomicBool::new(false);
    *stuck.on_call.lock().unwrap() = Some(Arc::new(move |p: &Path| {
        if p == path && !once.swap(true, std::sync::atomic::Ordering::SeqCst) {
            handle
                .state::<WindowState>()
                .open
                .remove_if(&path, &main_tab("t1"));
        }
    }));
    let out = inside(&e, "main", &hard);
    // Not a focus on a tab that is gone: the look was taken again, on a registry that holds the
    // path for the open that is making a tab now.
    assert_eq!(out["action"], json!("doc_tab"), "{out}");
    assert_eq!(
        stuck.calls(&a) - registered,
        1,
        "the second look had nothing to look at"
    );
}

#[test]
fn a_registry_that_keeps_changing_is_given_up_and_answered_as_for_a_timeout() {
    let stuck = Stuck::new(&[]);
    let e = env_looking(&stuck, Duration::from_secs(5));
    let (a, c, target) = (e.text("a.txt"), e.text("c.txt"), e.files.join("new.txt"));
    e.with_main();
    editor(&e);
    register(&e, "main", "t1", &a);
    // Every look at a.txt is overtaken by a registration, so no look is ever current.
    let handle = e.handle.clone();
    let n = std::sync::atomic::AtomicUsize::new(0);
    let path = a.clone();
    *stuck.on_call.lock().unwrap() = Some(Arc::new(move |p: &Path| {
        if p == path {
            let k = n.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
            handle.state::<WindowState>().open.insert(
                Path::new(&format!("/churn-{k}")),
                main_tab(&format!("churn-{k}")),
            );
        }
    }));
    // Save As is refused, as when a stat does not answer. The registry was looked at the most
    // times a call may look at it, no more, and then it was decided as for a timeout.
    let before = stuck.calls(&a);
    let err = save_as_to(&e, "editor-1", &target, &tab("editor-1", "t9"), true).unwrap_err();
    assert_eq!(stuck.calls(&a) - before, MAX_SWEEPS);
    assert_eq!(err["kind"], json!("OpenCheck"), "{err}");
    // Nothing was asked of the disk and nothing was silent: the words say the paths could not be
    // checked, and not that they did not answer.
    let words = err["message"].as_str().unwrap();
    assert!(words.contains("could not be checked"), "{words}");
    assert!(!words.contains("did not answer"), "{words}");
    // An open goes on by the path's text.
    let out = inside(&e, "main", &c);
    assert_eq!(out["action"], json!("doc_tab"), "{out}");
    assert_eq!(out["error"], Value::Null, "{out}");
    assert_eq!(out["warning"]["kind"], json!("OpenCheck"), "{out}");
    let words = out["warning"]["message"].as_str().unwrap();
    assert!(words.contains("could not be checked"), "{words}");
    assert!(!words.contains("did not answer"), "{words}");
    // A file opened in a window of its own is told in that window.
    let d = e.text("d.txt");
    let own = e.open(&[&d], "inside", "new_window")[0].clone();
    assert_eq!(own["action"], json!("doc_window"), "{own}");
    assert_eq!(own["error"], Value::Null, "{own}");
    assert_eq!(own["warning"]["kind"], json!("OpenCheck"), "{own}");
    let label = own["location"]["label"].as_str().unwrap();
    assert_eq!(
        events_for(&e, label, EVENT_OPEN_ERROR),
        vec![own["warning"].clone()]
    );
}

// ---- a tab that closes holds nothing ----

#[test]
fn a_closed_tab_holds_neither_its_file_nor_a_save_as_target_nor_the_path_it_was_routed_with() {
    let e = env(Duration::from_secs(5));
    let (a, target, routed) = (e.text("a.txt"), e.files.join("new.txt"), e.text("r.txt"));
    e.with_main();
    editor(&e);
    let own = tab("main", "t1");
    register(&e, "main", "t1", &a);
    // A Save As of the tab has reserved a target and not written yet; another path was routed to
    // the window and its tab has not registered.
    assert_eq!(
        save_as_to(&e, "main", &target, &own, true).unwrap(),
        json!({"state": "free"})
    );
    assert_eq!(inside(&e, "main", &routed)["action"], json!("doc_tab"));
    // Releasing one path, as a Save As does for the path it left, keeps what else the tab holds.
    e.call_from(
        "main",
        "doc_closed",
        json!({"path": wp(&a), "location": own}),
    )
    .unwrap();
    std::fs::write(&target, "x").unwrap();
    assert_eq!(inside(&e, "main", &target)["action"], json!("focus"));
    // The tab itself closes: everything held at it goes, the routed path (by name) too.
    e.call_from(
        "main",
        "doc_closed",
        json!({"path": wp(&routed), "location": own, "tabClosed": true}),
    )
    .unwrap();
    assert_eq!(inside(&e, "editor-1", &target)["action"], json!("doc_tab"));
    assert_eq!(inside(&e, "editor-1", &routed)["action"], json!("doc_tab"));
    assert_eq!(inside(&e, "editor-1", &a)["action"], json!("doc_tab"));
}

#[test]
fn a_closing_tab_leaves_the_places_of_other_tabs_and_windows_alone() {
    let e = env(Duration::from_secs(5));
    let (a, b, c) = (e.text("a.txt"), e.text("b.txt"), e.text("c.txt"));
    e.with_main();
    editor(&e);
    register(&e, "main", "t1", &a);
    register(&e, "main", "t2", &b);
    register(&e, "editor-1", "t1", &c);
    e.call_from(
        "main",
        "doc_closed",
        json!({"path": wp(&a), "location": tab("main", "t1"), "tabClosed": true}),
    )
    .unwrap();
    assert_eq!(inside(&e, "main", &a)["action"], json!("doc_tab"));
    // Another tab of the window, and the editor window's tab with the same id.
    assert_eq!(inside(&e, "main", &b)["action"], json!("focus"));
    assert_eq!(inside(&e, "main", &c)["action"], json!("focus"));
}

// ---- a document let go is announced to every window ----

#[test]
fn a_document_that_is_let_go_is_announced_so_a_refused_tab_can_try_again() {
    let e = env(Duration::from_secs(5));
    let released = Arc::new(AtomicUsize::new(0));
    let seen = Arc::clone(&released);
    e.handle.listen_any(EVENT_DOC_RELEASED, move |_| {
        seen.fetch_add(1, Ordering::SeqCst);
    });
    let a = e.text("a.txt");
    e.with_main();
    register(&e, "main", "t1", &a);
    assert_eq!(released.load(Ordering::SeqCst), 0);
    // The tab closes: its document is let go and the windows are told.
    e.call_from(
        "main",
        "doc_closed",
        json!({"path": wp(&a), "location": tab("main", "t1")}),
    )
    .unwrap();
    wait_for("the announcement", || released.load(Ordering::SeqCst) == 1);
    // Letting go of what is not held says nothing.
    e.call_from(
        "main",
        "doc_closed",
        json!({"path": wp(&a), "location": tab("main", "t1")}),
    )
    .unwrap();
    std::thread::sleep(Duration::from_millis(100));
    assert_eq!(released.load(Ordering::SeqCst), 1);
}

// ---- a rename or a move of an open document ----

/// The `doc_moved` events waiting for window `label`.
fn moves_for(e: &common::Ctx, label: &str) -> Vec<Value> {
    events_for(e, label, EVENT_DOC_MOVED)
}

/// The payloads of the `event` events waiting for window `label`; the others are dropped.
fn events_for(e: &common::Ctx, label: &str, event: &str) -> Vec<Value> {
    e.take(label)
        .into_iter()
        .filter(|q| q["event"] == json!(event))
        .map(|q| q["payload"].clone())
        .collect()
}

fn moved(e: &common::Ctx, from: &str, pairs: &[(&Path, &Path)]) -> Value {
    let pairs: Vec<Value> = pairs
        .iter()
        .map(|(a, b)| json!({"from": wp(a), "to": wp(b)}))
        .collect();
    e.call_from(from, "doc_moved", json!({"pairs": pairs}))
        .unwrap()
}

#[test]
fn a_renamed_document_stays_registered_at_its_tab_and_the_tab_is_told() {
    let e = env(Duration::from_secs(5));
    let (a, b) = (e.text("a.txt"), e.text("b.txt"));
    e.with_main();
    register(&e, "main", "t1", &a);
    let out = moved(&e, "main", &[(&a, &b)]);
    assert_eq!(out, json!({"kept": [], "places": null, "untold": null}));
    assert_eq!(
        moves_for(&e, "main"),
        vec![json!({"from": wp(&a), "to": wp(&b)})]
    );
    // The registry now holds the new name at the tab, and the old name is free.
    assert_eq!(inside(&e, "main", &b)["action"], json!("focus"));
    assert_eq!(inside(&e, "main", &a)["action"], json!("doc_tab"));
}

#[test]
fn the_window_that_holds_the_document_is_told_not_the_window_that_renamed_it() {
    let e = env(Duration::from_secs(5));
    let (a, b) = (e.text("a.txt"), e.text("b.txt"));
    e.open(&[&a], "outside", "default");
    assert!(e.exists("doc-1"));
    e.with_main();
    moved(&e, "main", &[(&a, &b)]);
    assert_eq!(
        moves_for(&e, "doc-1"),
        vec![json!({"from": wp(&a), "to": wp(&b)})]
    );
    assert_eq!(moves_for(&e, "main"), Vec::<Value>::new());
}

#[test]
fn a_move_onto_an_open_document_moves_nothing_and_names_the_one_kept() {
    let e = env(Duration::from_secs(5));
    let (a, b) = (e.text("a.txt"), e.text("b.txt"));
    e.with_main();
    register(&e, "main", "t1", &a);
    register(&e, "main", "t2", &b);
    let out = moved(&e, "main", &[(&a, &b)]);
    assert_eq!(
        out,
        json!({"kept": [wp(&a)], "places": null, "untold": null})
    );
    // Only the tab that could not follow is told, with where its file went.
    assert_eq!(
        events_for(&e, "main", EVENT_DOC_MOVED_ONTO_OPEN),
        vec![json!({"from": wp(&a), "to": wp(&b)})]
    );
    assert_eq!(moves_for(&e, "main"), Vec::<Value>::new());
    assert_eq!(inside(&e, "main", &a)["location"], tab("main", "t1"));
    assert_eq!(inside(&e, "main", &b)["location"], tab("main", "t2"));
}

#[test]
fn a_document_kept_in_another_window_is_told_there() {
    let e = env(Duration::from_secs(5));
    let (a, b) = (e.text("a.txt"), e.text("b.txt"));
    e.open(&[&a], "outside", "default");
    assert!(e.exists("doc-1"));
    e.with_main();
    register(&e, "main", "t2", &b);
    let out = moved(&e, "main", &[(&a, &b)]);
    assert_eq!(
        out,
        json!({"kept": [wp(&a)], "places": null, "untold": null})
    );
    assert_eq!(
        events_for(&e, "doc-1", EVENT_DOC_MOVED_ONTO_OPEN),
        vec![json!({"from": wp(&a), "to": wp(&b)})]
    );
    assert_eq!(
        events_for(&e, "main", EVENT_DOC_MOVED_ONTO_OPEN),
        Vec::<Value>::new()
    );
}

fn put_place(e: &common::Ctx, path: &Path, place: &Value) {
    e.call_from(
        "main",
        "place_put",
        json!({"path": wp(path), "place": place}),
    )
    .unwrap();
}

fn place_of(e: &common::Ctx, path: &Path) -> Value {
    e.call_from("main", "place_get", json!({"path": wp(path)}))
        .unwrap()
}

#[test]
fn a_kept_place_moves_with_its_document_and_stays_when_the_move_is_reported_again() {
    let e = env(Duration::from_secs(5));
    let (a, b) = (e.text("a.txt"), e.text("b.txt"));
    e.with_main();
    register(&e, "main", "t1", &a);
    let place = json!({"text": {"top": 7.5, "line": 2, "column": 1}});
    put_place(&e, &a, &place);

    moved(&e, "main", &[(&a, &b)]);
    assert_eq!(place_of(&e, &a), Value::Null);
    assert_eq!(place_of(&e, &b), place);
    assert_eq!(moves_for(&e, "main").len(), 1);

    moved(&e, "main", &[(&a, &b)]);
    assert_eq!(place_of(&e, &b), place);
}

#[test]
fn a_closed_file_with_no_place_leaves_none_where_it_replaces_another() {
    let e = env(Duration::from_secs(5));
    let (a, b) = (e.text("a.txt"), e.text("b.txt"));
    e.with_main();
    put_place(
        &e,
        &b,
        &json!({"text": {"top": 7.5, "line": 2, "column": 1}}),
    );
    moved(&e, "main", &[(&a, &b)]);
    assert_eq!(place_of(&e, &b), Value::Null);
}
