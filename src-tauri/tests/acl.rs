// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

//! Commands through Tauri's access control with the application's own
//! context: the capabilities in `capabilities/main.json` and the permission
//! manifests of the plugin and of Kern's commands, as the real app loads
//! them. A plugin invoked under a name its permissions are not filed under,
//! or a command no capability grants, is refused here.

use std::fs;

use kern_lib::store::Store;
use kern_lib::store_cmds::StoreState;
use kern_lib::windows::WindowState;
use kern_lib::zoom;
use serde_json::{json, Value};
use tauri::ipc::{CallbackFn, InvokeBody};
use tauri::test::{get_ipc_response, mock_builder, MockRuntime, INVOKE_KEY};
use tauri::webview::InvokeRequest;
use tauri::{App, WebviewWindow, WebviewWindowBuilder};

struct Env {
    _tmp: tempfile::TempDir,
    app: App<MockRuntime>,
    window: WebviewWindow<MockRuntime>,
}

/// An app built from `generate_context!`, with the kernkraft plugin and the
/// store command registered as the real app does, and a `label` window.
fn env(label: &str) -> Env {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().canonicalize().unwrap();
    let (config, state) = (root.join("config"), root.join("state"));
    fs::create_dir_all(&config).unwrap();
    fs::create_dir_all(&state).unwrap();
    let app = mock_builder()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(kernkraft_tauri::init())
        .plugin(zoom::plugin())
        .manage(kern_lib::linked_file::HeadingState::default())
        .manage(kern_lib::compact::CompactState::default())
        .manage(kern_lib::show::Shows::default())
        .manage(StoreState::new(Store::new(config, state)))
        // Focus through Tauri only: the mock runtime has no GTK window.
        .manage(WindowState::new(kern_lib::windows::ADOPT_TIMEOUT))
        .invoke_handler(tauri::generate_handler![
            kern_lib::store_cmds::settings_get,
            kern_lib::store_cmds::settings_set,
            kern_lib::store_cmds::spelling_word,
            kern_lib::date_format::system_date_format,
            kern_lib::store_cmds::layout_get,
            kern_lib::store_cmds::layout_set,
            kern_lib::store_cmds::binds_get,
            kern_lib::store_cmds::binds_set,
            kern_lib::store_cmds::binds_clear,
            kern_lib::error_log::log_error,
            kern_lib::windows::open_pending_take,
            kern_lib::identity::file_identity,
            kern_lib::identity::link_target,
            kern_lib::windows::doc_opened,
            kern_lib::windows::doc_closed,
            kern_lib::windows::doc_moved,
            kern_lib::windows::doc_open_elsewhere,
            kern_lib::windows::detach_doc,
            kern_lib::windows::detached,
            kern_lib::windows::refuse_detach,
            kern_lib::windows::open_editor,
            kern_lib::windows::open_settings,
            kern_lib::restart::restart_request,
            kern_lib::restart::restart_abandon,
            kern_lib::windows::move_doc_to_main,
            kern_lib::windows::adopted,
            kern_lib::windows::refuse_adoption,
            kern_lib::clipboard::clip_get,
            kern_lib::clipboard::clip_paste_image,
            kern_lib::clipboard::clip_set,
            kern_lib::clipboard::clip_text,
            kern_lib::clipboard::clip_clear_if,
            kern_lib::dnd::drag_out,
            kern_lib::filemanager1::fm1_status,
            kern_lib::default_apps::default_apps_overview,
            kern_lib::default_apps::default_apps_types,
            kern_lib::default_apps::default_apps_replaced,
            kern_lib::default_apps::default_apps_set_group,
            kern_lib::default_apps::default_apps_set_type,
            kern_lib::default_apps::default_apps_record,
            kern_lib::dnd::dnd_target,
            kern_lib::dnd::drop_start_op,
            kern_lib::remove::remove_start_op,
            kern_lib::pick::pick_pdfs,
            kern_lib::pick::pick_picture,
            kern_lib::pick::pick_captions,
            kern_lib::pick::pick_model,
            kern_lib::pick::pick_media,
            kern_lib::pick::pick_theme,
            kern_lib::slide_picture::paste_picture_stage,
            kern_lib::slide_picture::paste_picture_discard,
            kern_lib::slide_picture::picture_size,
            kern_lib::pick::pick_folder,
            kern_lib::pick::pick_save_pdf,
            kern_lib::pick::pick_save_file,
            kern_lib::print::slides_print,
            kern_lib::compact::compact_stage,
            kern_lib::compact::compact_save,
            kern_lib::compact::compact_discard,
            kern_lib::linked_file::linked_file,
            kern_lib::linked_file::heading_ask,
            kern_lib::linked_file::heading_take,
            kern_lib::show::show_start,
            kern_lib::show::show_info,
            kern_lib::show::show_end,
            kern_lib::show::show_type,
        ])
        .build(tauri::generate_context!())
        .unwrap();
    let window = WebviewWindowBuilder::new(&app, label, Default::default())
        .build()
        .unwrap();
    Env {
        _tmp: tmp,
        app,
        window,
    }
}

fn invoke(env: &Env, cmd: &str, args: Value) -> Result<Value, Value> {
    let request = InvokeRequest {
        cmd: cmd.to_string(),
        callback: CallbackFn(0),
        error: CallbackFn(1),
        url: "tauri://localhost".parse().unwrap(),
        body: InvokeBody::Json(args),
        headers: Default::default(),
        invoke_key: INVOKE_KEY.to_string(),
    };
    get_ipc_response(&env.window, request).map(|body| body.deserialize::<Value>().unwrap())
}

/// The command string the frontend sends for a kernkraft command.
fn kernkraft(cmd: &str) -> String {
    format!("plugin:{}|{cmd}", kernkraft_tauri::PLUGIN_NAME)
}

#[test]
fn a_kernkraft_command_is_allowed_by_the_main_capability() {
    let e = env("main");
    invoke(&e, &kernkraft("user_dirs"), json!({})).unwrap();
}

#[test]
fn a_kern_command_is_allowed_by_the_main_capability() {
    let e = env("main");
    invoke(&e, "settings_get", json!({})).unwrap();
}

#[test]
fn every_window_kind_may_write_the_error_log_and_the_line_is_kept() {
    // The log is one per process, so this test starts it and the windows below share it.
    let log_dir = tempfile::tempdir().unwrap();
    assert!(kern_lib::error_log::init_at(log_dir.path().to_path_buf()));
    for (n, label) in ["main", "doc-1", "editor-1", "settings"]
        .into_iter()
        .enumerate()
    {
        let e = env(label);
        invoke(
            &e,
            "log_error",
            json!({"source": "open", "message": format!("window {n} said this")}),
        )
        .unwrap();
    }
    let text = fs::read_to_string(log_dir.path().join("kern.log")).unwrap();
    assert_eq!(text.lines().count(), 4);
    for n in 0..4 {
        assert!(
            text.contains(&format!("[open] window {n} said this")),
            "window {n}"
        );
    }
}

#[test]
fn the_interface_size_needs_no_permission_beyond_the_settings_commands() {
    // The zoom is set from the backend when the setting changes, so the
    // window's capability grants settings_set and nothing else for it.
    let e = env("main");
    invoke(
        &e,
        "settings_set",
        json!({"patch": {"interface_size": 125}}),
    )
    .unwrap();
    assert_eq!(zoom::current(e.app.handle()), 125);
    assert_eq!(zoom::applied(e.app.handle())["main"], 1.25);
}

#[test]
fn the_main_window_may_take_what_was_queued_for_it() {
    // The command the main window's frontend calls to receive its queued
    // directives; without the grant they would stay queued forever.
    let e = env("main");
    assert_eq!(
        invoke(&e, "open_pending_take", json!({})).unwrap(),
        json!([])
    );
}

#[test]
fn a_window_the_capability_does_not_name_is_refused() {
    let e = env("stranger");
    for cmd in [
        kernkraft("user_dirs"),
        "settings_get".to_string(),
        "open_pending_take".to_string(),
    ] {
        let err = invoke(&e, &cmd, json!({})).unwrap_err();
        assert!(
            err.as_str().unwrap().contains("not allowed"),
            "{cmd}: {err}"
        );
    }
}

#[test]
fn a_command_no_capability_grants_is_refused() {
    let e = env("main");
    let err = invoke(&e, &kernkraft("no_such_command"), json!({})).unwrap_err();
    assert!(err.as_str().unwrap().contains("not allowed"), "{err}");
}

#[test]
fn the_main_window_may_clear_the_clipboard_if_it_still_holds_a_cut() {
    // Reached: the command refuses a path with a dot segment before it looks at the clipboard,
    // and that refusal is the command's own error, not the access control's.
    let e = env("main");
    let err = invoke(
        &e,
        "clip_clear_if",
        json!({"op": "cut", "paths": [{"k": "Utf8", "v": "/a/../b"}]}),
    )
    .unwrap_err();
    assert_eq!(err["kind"], "BadPath", "{err}");
}

#[test]
fn a_window_the_capability_does_not_name_may_not_clear_the_clipboard() {
    let e = env("stranger");
    let err = invoke(
        &e,
        "clip_clear_if",
        json!({"op": "cut", "paths": [{"k": "Utf8", "v": "/a/b"}]}),
    )
    .unwrap_err();
    assert!(err.as_str().unwrap().contains("not allowed"), "{err}");
}

/// A picture on the clipboard is pasted into a folder by the windows that show folders: the main
/// window and the editor's tree.
#[test]
fn the_main_and_editor_windows_may_paste_a_picture_and_no_other_window_may() {
    let dest = json!({"dest": {"k": "Utf8", "v": "/a"}});
    for label in ["main", "editor-1"] {
        // Reached, so refused or answered by the command (it wants a focused window), never by
        // the access control.
        if let Err(err) = invoke(&env(label), "clip_paste_image", dest.clone()) {
            assert!(
                !err.as_str().is_some_and(|s| s.contains("not allowed")),
                "{label}: {err}"
            );
        }
    }
    for label in ["settings", "stranger"] {
        let err = invoke(&env(label), "clip_paste_image", dest.clone()).unwrap_err();
        assert!(
            err.as_str().unwrap().contains("not allowed"),
            "{label}: {err}"
        );
    }
}

#[test]
fn the_main_window_may_say_where_a_drag_is() {
    // Reached: the command refuses a path with a dot segment before it looks for a drag, and
    // that refusal is the command's own error, not the access control's.
    let e = env("main");
    let err = invoke(
        &e,
        "dnd_target",
        json!({"drag": 1, "target": {"state": "folder", "path": {"k": "Utf8", "v": "/a/../b"}}}),
    )
    .unwrap_err();
    assert_eq!(err["kind"], "BadPath", "{err}");
}

#[test]
fn a_window_the_capability_does_not_name_may_not_say_where_a_drag_is() {
    let e = env("stranger");
    let err = invoke(
        &e,
        "dnd_target",
        json!({"drag": 1, "target": {"state": "refused", "reason": "x"}}),
    )
    .unwrap_err();
    assert!(err.as_str().unwrap().contains("not allowed"), "{err}");
}

/// What `capabilities/editor.json` grants to editor windows, read from the file the application is
/// built from: the commands of kernkraft's plugin and Kern's own, by name. (That the page asks for
/// nothing else is checked where the page is run, `src/shell/editor-grants.test.tsx`, against this
/// same file; here every grant is checked against Tauri's access control as the application loads it.)
fn granted_to_editors() -> (Vec<String>, Vec<String>) {
    granted("editor.json", "editor-*")
}

/// What the capability file `name` grants to the windows `windows`: the commands of kernkraft's
/// plugin and Kern's own, by name.
fn granted(name: &str, windows: &str) -> (Vec<String>, Vec<String>) {
    let file = format!("{}/capabilities/{name}", env!("CARGO_MANIFEST_DIR"));
    let json: Value = serde_json::from_str(&fs::read_to_string(file).unwrap()).unwrap();
    assert_eq!(json["windows"], json!([windows]));
    let (mut kernkraft_cmds, mut kern_cmds) = (Vec::new(), Vec::new());
    for permission in json["permissions"].as_array().unwrap() {
        // A grant with a scope is an object; its identifier names the permission.
        let permission = permission
            .as_str()
            .or_else(|| permission["identifier"].as_str())
            .unwrap();
        if permission.starts_with("core:") || permission.starts_with("opener:") {
            continue;
        }
        let prefix = format!("{}:allow-", kernkraft_tauri::PLUGIN_NAME);
        if let Some(name) = permission.strip_prefix(&prefix) {
            kernkraft_cmds.push(name.replace('-', "_"));
        } else {
            let name = permission
                .strip_prefix("allow-")
                .unwrap_or_else(|| panic!("{permission}: not a grant of one command"));
            kern_cmds.push(name.replace('-', "_"));
        }
    }
    (kernkraft_cmds, kern_cmds)
}

/// Every command of Kern's own that only the main window (or a document window) needs, each
/// refused to an editor window by its capability: moving a document Home, answering for a
/// document window, drags out of the file manager, the default applications, the stored layout.
const NOT_FOR_EDITORS: [&str; 14] = [
    "binds_set",
    "binds_clear",
    "detached",
    "refuse_detach",
    "move_doc_to_main",
    "drag_out",
    "fm1_status",
    "default_apps_overview",
    "default_apps_types",
    "default_apps_replaced",
    "default_apps_set_group",
    "default_apps_set_type",
    "default_apps_record",
    "layout_set",
];

/// The kernkraft commands that the editor window's page does not send: the Trash's own (its
/// listing, restore and purge), undo and redo (they are a folder tab's), volumes changed,
/// applications launched or made defaults, service menu actions, the theme's preferences, the Documents scan. `start_op`
/// is among them: it takes the kind of operation as a string, a capability cannot look at an
/// argument, and so granting it would let the page empty the Trash. The page copies or moves
/// through `drop_start_op`, which takes only those two, and trashes or deletes given items through
/// `remove_start_op`, which takes only those two (see `EDITOR_DROP_GRANTS`).
const KERNKRAFT_NOT_FOR_EDITORS: [&str; 15] = [
    "service_actions",
    "run_service_action",
    "start_op",
    "trash_purge",
    "trash_restore",
    "trash_list",
    "undo",
    "redo",
    "volume_mount",
    "volume_unmount",
    "volume_eject",
    "launch_app",
    "set_default_app",
    "theme_set_prefs",
    "documents",
];

#[test]
fn an_editor_window_is_granted_every_command_its_capability_names() {
    let e = env("editor-1");
    let (kernkraft_cmds, kern_cmds) = granted_to_editors();
    // The page needs at least the commands of its tabs, its tree and its text.
    for needed in [
        "list_dir",
        "text_open",
        "text_save",
        "text_check",
        "same_file",
        "mime_of",
        "watch_dir",
    ] {
        assert!(kernkraft_cmds.iter().any(|c| c == needed), "{needed}");
    }
    for needed in ["doc_opened", "doc_closed", "detach_doc", "confirm_close"] {
        assert!(kern_cmds.iter().any(|c| c == needed), "{needed}");
    }
    for cmd in &kern_cmds {
        // Reached or refused by the command itself, never by the access control.
        if let Err(err) = invoke(&e, cmd, json!({"path": {"k": "Utf8", "v": "/a"}})) {
            assert!(
                !err.as_str().is_some_and(|s| s.contains("not allowed")),
                "{cmd}: {err}"
            );
        }
    }
    for cmd in &kernkraft_cmds {
        if let Err(err) = invoke(&e, &kernkraft(cmd), json!({})) {
            assert!(
                !err.as_str().is_some_and(|s| s.contains("not allowed")),
                "{cmd}: {err}"
            );
        }
    }
    // What the grants are for is reachable: the listing of a folder answers.
    invoke(&e, &kernkraft("user_dirs"), json!({})).unwrap();
    invoke(
        &e,
        &kernkraft("list_dir"),
        json!({"path": {"k": "Utf8", "v": "/"}, "hidden": false}),
    )
    .unwrap();
    // And what is refused is not among them.
    for cmd in KERNKRAFT_NOT_FOR_EDITORS {
        assert!(!kernkraft_cmds.iter().any(|c| c == cmd), "{cmd}");
    }
    for cmd in NOT_FOR_EDITORS {
        assert!(!kern_cmds.iter().any(|c| c == cmd), "{cmd}");
    }
}

#[test]
fn an_editor_window_has_no_file_operation_of_kernkraft() {
    let e = env("editor-1");
    for cmd in KERNKRAFT_NOT_FOR_EDITORS {
        let err = invoke(&e, &kernkraft(cmd), json!({})).unwrap_err();
        assert!(
            err.as_str().unwrap().contains("not allowed"),
            "{cmd}: {err}"
        );
    }
    // The main window has them: the same calls are not refused there.
    let main = env("main");
    for cmd in [
        "trash_purge",
        "rename",
        "create_dir",
        "volume_unmount",
        "launch_app",
        "set_default_app",
    ] {
        if let Err(err) = invoke(&main, &kernkraft(cmd), json!({})) {
            assert!(
                !err.as_str().is_some_and(|s| s.contains("not allowed")),
                "{cmd}: {err}"
            );
        }
    }
}

/// What an editor window is granted so that a file dropped on its tree is copied or moved with
/// the progress, the conflict question and the report of any other operation, and so that the
/// pointer can be told where the drop would land.
const EDITOR_DROP_GRANTS: [(&str, bool); 7] = [
    ("same_filesystem", true),
    ("drop_start_op", false),
    ("remove_start_op", false),
    ("cancel_op", true),
    ("answer_conflict", true),
    ("undo_state", true),
    ("dnd_target", false),
];

#[test]
fn an_editor_window_is_granted_what_a_drop_on_its_tree_needs() {
    let (kernkraft_cmds, kern_cmds) = granted_to_editors();
    for (cmd, in_kernkraft) in EDITOR_DROP_GRANTS {
        let list = if in_kernkraft {
            &kernkraft_cmds
        } else {
            &kern_cmds
        };
        assert!(list.iter().any(|c| c == cmd), "{cmd}");
    }
    // Reached, not refused by the access control: the command's own answer to an empty call.
    let e = env("editor-1");
    for (cmd, in_kernkraft) in EDITOR_DROP_GRANTS {
        let name = if in_kernkraft {
            kernkraft(cmd)
        } else {
            cmd.to_owned()
        };
        if let Err(err) = invoke(&e, &name, json!({})) {
            assert!(
                !err.as_str().is_some_and(|s| s.contains("not allowed")),
                "{cmd}: {err}"
            );
        }
    }
    // A window the capability does not name still has none of them.
    let stranger = env("stranger");
    for (cmd, in_kernkraft) in EDITOR_DROP_GRANTS {
        let name = if in_kernkraft {
            kernkraft(cmd)
        } else {
            cmd.to_owned()
        };
        let err = invoke(&stranger, &name, json!({})).unwrap_err();
        assert!(
            err.as_str().unwrap().contains("not allowed"),
            "{cmd}: {err}"
        );
    }
}

#[test]
fn an_editor_window_starts_a_copy_or_move_and_no_other_operation() {
    let e = env("editor-1");
    let dest = json!({"k": "Utf8", "v": "/no/such/folder"});
    let source = json!([{"k": "Utf8", "v": "/no/such/file"}]);
    // The general command is refused by the access control, whatever it is asked to do.
    for kind in ["copy", "move", "delete", "empty_trash"] {
        let err = invoke(
            &e,
            &kernkraft("start_op"),
            json!({"kind": kind, "sources": source, "dest": null}),
        )
        .unwrap_err();
        assert!(
            err.as_str().unwrap().contains("not allowed"),
            "{kind}: {err}"
        );
    }
    // The narrow one is reached for a copy or a move: the answer is the operation's own refusal
    // of a destination that is not there, not the access control's and not a bad argument.
    for kind in ["copy", "move"] {
        let err = invoke(
            &e,
            "drop_start_op",
            json!({"kind": kind, "sources": source, "dest": dest}),
        )
        .unwrap_err();
        let text = err.to_string();
        assert!(!text.contains("not allowed"), "{kind}: {text}");
        assert!(!text.contains("invalid args"), "{kind}: {text}");
    }
    // Any other kind is refused before the command runs, by the kind not being one it takes.
    for kind in ["delete", "empty_trash", "trash", "Copy", ""] {
        let err = invoke(
            &e,
            "drop_start_op",
            json!({"kind": kind, "sources": source, "dest": dest}),
        )
        .unwrap_err();
        let text = err.as_str().unwrap();
        assert!(text.contains("invalid args `kind`"), "{kind}: {text}");
    }
    // A window the capability does not name has neither.
    let stranger = env("stranger");
    let err = invoke(
        &stranger,
        "drop_start_op",
        json!({"kind": "copy", "sources": source, "dest": dest}),
    )
    .unwrap_err();
    assert!(err.as_str().unwrap().contains("not allowed"), "{err}");
}

#[test]
fn an_editor_window_trashes_or_deletes_given_items_and_empties_nothing() {
    let e = env("editor-1");
    let source = json!([{"k": "Utf8", "v": "/no/such/file"}]);
    // Reached for the two kinds it takes: the operation's own answer, not the access control's and
    // not a bad argument.
    for kind in ["trash", "delete"] {
        let outcome = invoke(
            &e,
            "remove_start_op",
            json!({"kind": kind, "sources": source}),
        );
        if let Err(err) = outcome {
            let text = err.to_string();
            assert!(!text.contains("not allowed"), "{kind}: {text}");
            assert!(!text.contains("invalid args"), "{kind}: {text}");
        }
    }
    // Any other kind is refused before the command runs, by the kind not being one it takes.
    for kind in ["empty_trash", "purge", "copy", "move", "Trash", ""] {
        let err = invoke(
            &e,
            "remove_start_op",
            json!({"kind": kind, "sources": source}),
        )
        .unwrap_err();
        let text = err.as_str().unwrap();
        assert!(text.contains("invalid args `kind`"), "{kind}: {text}");
    }
    // A window the capability does not name has none of it.
    let stranger = env("stranger");
    let err = invoke(
        &stranger,
        "remove_start_op",
        json!({"kind": "trash", "sources": source}),
    )
    .unwrap_err();
    assert!(err.as_str().unwrap().contains("not allowed"), "{err}");
}

#[test]
fn an_editor_window_may_say_where_a_drag_is() {
    // Reached: the command's own refusal of a path with a dot segment, not the access control's.
    let e = env("editor-1");
    let err = invoke(
        &e,
        "dnd_target",
        json!({"drag": 1, "target": {"state": "folder", "path": {"k": "Utf8", "v": "/a/../b"}}}),
    )
    .unwrap_err();
    assert_eq!(err["kind"], "BadPath", "{err}");
    // The document area is a target of its own, with no path.
    invoke(
        &e,
        "dnd_target",
        json!({"drag": 1, "target": {"state": "open"}}),
    )
    .unwrap();
}

#[test]
fn a_document_window_may_say_a_slide_is_under_a_drag_and_never_name_a_folder() {
    let e = env("doc-1");
    for target in [
        json!({"state": "open"}),
        json!({"state": "refused", "reason": "x"}),
    ] {
        invoke(&e, "dnd_target", json!({"drag": 1, "target": target})).unwrap();
    }
    let err = invoke(
        &e,
        "dnd_target",
        json!({"drag": 1, "target": {"state": "folder", "path": {"k": "Utf8", "v": "/a"}}}),
    )
    .unwrap_err();
    assert_eq!(err["kind"], "Denied", "{err}");
}

#[test]
fn an_editor_window_is_refused_what_only_the_main_window_needs() {
    let e = env("editor-1");
    for cmd in NOT_FOR_EDITORS {
        let err = invoke(&e, cmd, json!({})).unwrap_err();
        assert!(
            err.as_str().unwrap().contains("not allowed"),
            "{cmd}: {err}"
        );
    }
}

#[test]
fn the_main_window_and_document_windows_are_granted_the_window_commands() {
    for label in ["main", "doc-1"] {
        let e = env(label);
        for cmd in ["detached", "refuse_detach", "doc_open_elsewhere"] {
            // Reached: the command refuses a window that answers for another, which is its own error.
            if let Err(err) = invoke(
                &e,
                cmd,
                json!({"label": "x", "reason": "r", "path": {"k": "Utf8", "v": "/a"}, "own": {"kind": "window", "label": "x"}}),
            ) {
                assert!(
                    !err.as_str().is_some_and(|s| s.contains("not allowed")),
                    "{label} {cmd}: {err}"
                );
            }
        }
    }
}

#[test]
fn an_editor_window_registers_its_own_tabs_and_not_another_windows() {
    let e = env("editor-1");
    let path = json!({"k": "Utf8", "v": "/no/such/file.txt"});
    invoke(
        &e,
        "doc_opened",
        json!({"path": path, "location": {"kind": "tab", "window": "editor-1", "tab_id": "t"}}),
    )
    .unwrap();
    let err = invoke(
        &e,
        "doc_opened",
        json!({"path": path, "location": {"kind": "tab", "window": "main", "tab_id": "t"}}),
    )
    .unwrap_err();
    assert_eq!(err["kind"], "Denied", "{err}");
}

#[test]
fn every_window_that_holds_documents_may_report_a_rename_and_a_stranger_may_not() {
    let pairs = json!({"pairs": [{"from": {"k": "Utf8", "v": "/no/a.txt"}, "to": {"k": "Utf8", "v": "/no/b.txt"}}]});
    for label in ["main", "editor-1", "doc-1"] {
        let e = env(label);
        let out = invoke(&e, "doc_moved", pairs.clone()).unwrap();
        assert_eq!(
            out,
            json!({"kept": [], "places": null, "untold": null}),
            "{label}"
        );
    }
    let e = env("stranger");
    let err = invoke(&e, "doc_moved", pairs).unwrap_err();
    assert!(err.as_str().unwrap().contains("not allowed"), "{err}");
}

/// What a document window's page has no use for, each refused to it by its capability: the layout,
/// the settings window, the changes to binds, pins and recents, the file manager's own commands
/// (drags out, the clipboard of files, drops, the default file manager), moving a tab to a window
/// or taking a document in, and the files of other places. It does write the settings, for a PDF's
/// panels and page layout.
const NOT_FOR_DOCUMENT_WINDOWS: [&str; 25] = [
    "binds_set",
    "binds_clear",
    "layout_get",
    "layout_set",
    "pins_clear",
    "recents_clear",
    "open_settings",
    "restart_request",
    "detach_doc",
    "adopted",
    "refuse_adoption",
    "open_editor",
    "file_identity",
    "drag_out",
    "remove_start_op",
    "clip_get",
    "clip_paste_image",
    "clip_set",
    "fm1_status",
    "default_apps_overview",
    "default_apps_types",
    "default_apps_replaced",
    "default_apps_set_group",
    "default_apps_set_type",
    "default_apps_record",
];

/// The kernkraft commands a document window's page does not send: every file operation, the
/// Trash, the volumes, applications and the listing of folders. `start_op` takes the kind of
/// operation as a string, which a capability cannot look at, so granting it would let the page
/// empty the Trash.
const KERNKRAFT_NOT_FOR_DOCUMENT_WINDOWS: [&str; 16] = [
    "service_actions",
    "run_service_action",
    "start_op",
    "list_dir",
    "rename",
    "create_dir",
    "create_file",
    "search",
    "trash_purge",
    "trash_list",
    "undo",
    "volume_mount",
    "launch_app",
    "set_default_app",
    "documents",
    "open_terminal",
];

#[test]
fn a_document_window_is_granted_every_command_its_capability_names() {
    let e = env("doc-1");
    let (kernkraft_cmds, kern_cmds) = granted("doc.json", "doc-*");
    // The page needs at least its document's text, its registration, and the hand-over.
    for needed in [
        "text_open",
        "text_save",
        "text_check",
        "same_file",
        "watch_dir",
    ] {
        assert!(kernkraft_cmds.iter().any(|c| c == needed), "{needed}");
    }
    for needed in [
        "doc_opened",
        "doc_closed",
        "doc_moved",
        "detached",
        "refuse_detach",
        "move_doc_to_main",
        "hand_doc",
        "hand_refused",
        "confirm_close",
        "log_error",
    ] {
        assert!(kern_cmds.iter().any(|c| c == needed), "{needed}");
    }
    for cmd in &kern_cmds {
        // Reached or refused by the command itself, never by the access control.
        if let Err(err) = invoke(&e, cmd, json!({"path": {"k": "Utf8", "v": "/a"}})) {
            assert!(
                !err.as_str().is_some_and(|s| s.contains("not allowed")),
                "{cmd}: {err}"
            );
        }
    }
    for cmd in &kernkraft_cmds {
        if let Err(err) = invoke(&e, &kernkraft(cmd), json!({})) {
            assert!(
                !err.as_str().is_some_and(|s| s.contains("not allowed")),
                "{cmd}: {err}"
            );
        }
    }
    // What is refused is not among the grants.
    for cmd in KERNKRAFT_NOT_FOR_DOCUMENT_WINDOWS {
        assert!(!kernkraft_cmds.iter().any(|c| c == cmd), "{cmd}");
    }
    for cmd in NOT_FOR_DOCUMENT_WINDOWS {
        assert!(!kern_cmds.iter().any(|c| c == cmd), "{cmd}");
    }
}

/// A PDF in a tab of the main window asks before its first change whether to keep a copy, and the
/// copy is made with the same operation a document window uses (`drop_start_op`), so the main
/// window holds it, and the answer to the name question and the cancel that go with it.
#[test]
fn the_main_window_may_copy_a_pdf_beside_itself() {
    let main = env("main");
    let source = json!([{"k": "Utf8", "v": "/does-not-exist/a.pdf"}]);
    let dest = json!({"k": "Utf8", "v": "/does-not-exist"});
    let err = invoke(
        &main,
        "drop_start_op",
        json!({"kind": "copy", "sources": source, "dest": dest}),
    )
    .unwrap_err();
    let text = err.to_string();
    assert!(!text.contains("not allowed"), "{text}");
    assert!(!text.contains("invalid args"), "{text}");
    for cmd in ["cancel_op", "answer_conflict"] {
        if let Err(err) = invoke(&main, &kernkraft(cmd), json!({})) {
            assert!(
                !err.as_str().is_some_and(|s| s.contains("not allowed")),
                "main {cmd}: {err}"
            );
        }
    }
}

/// Save a copy first, in a document window, copies the file into its own folder with the copy
/// operation the editor windows use for a drop, and answers the name question of that copy. It is
/// not granted the general start_op, nor the removal commands.
#[test]
fn a_document_window_may_copy_its_file_and_start_nothing_else() {
    let e = env("doc-1");
    let (kernkraft_cmds, kern_cmds) = granted("doc.json", "doc-*");
    for cmd in ["cancel_op", "answer_conflict"] {
        assert!(kernkraft_cmds.iter().any(|c| c == cmd), "{cmd}");
    }
    assert!(kern_cmds.iter().any(|c| c == "drop_start_op"));
    let source = json!([{"k": "Utf8", "v": "/does-not-exist/a.pdf"}]);
    let dest = json!({"k": "Utf8", "v": "/does-not-exist"});
    let err = invoke(
        &e,
        "drop_start_op",
        json!({"kind": "copy", "sources": source, "dest": dest}),
    )
    .unwrap_err();
    let text = err.to_string();
    assert!(!text.contains("not allowed"), "{text}");
    assert!(!text.contains("invalid args"), "{text}");
    let err = invoke(
        &e,
        "remove_start_op",
        json!({"kind": "trash", "sources": source}),
    )
    .unwrap_err();
    assert!(err.as_str().unwrap().contains("not allowed"), "{err}");
    let err = invoke(
        &e,
        &kernkraft("start_op"),
        json!({"kind": "copy", "sources": source, "dest": null}),
    )
    .unwrap_err();
    assert!(err.as_str().unwrap().contains("not allowed"), "{err}");
}

/// Copy of a selection in a PDF puts text on the clipboard from a document window. The clipboard
/// of files stays the file manager's.
#[test]
fn a_document_window_may_put_text_on_the_clipboard_and_not_touch_the_clipboard_of_files() {
    let e = env("doc-1");
    let (_, kern_cmds) = granted("doc.json", "doc-*");
    assert!(kern_cmds.iter().any(|c| c == "clip_text"));
    // Reached, so refused or answered by the command (it wants a focused window), never by the
    // access control.
    if let Err(err) = invoke(&e, "clip_text", json!({"text": "a"})) {
        assert!(
            !err.as_str().is_some_and(|s| s.contains("not allowed")),
            "{err}"
        );
    }
    for cmd in ["clip_get", "clip_paste_image", "clip_set", "clip_clear_if"] {
        assert!(!kern_cmds.iter().any(|c| c == cmd), "{cmd}");
        let err = invoke(&e, cmd, json!({})).unwrap_err();
        assert!(
            err.as_str().unwrap().contains("not allowed"),
            "{cmd}: {err}"
        );
    }
}

/// The grants of the opener plugin in a capability file: each identifier with its allowed URL
/// patterns (empty when the grant has no scope).
fn opener_grants(name: &str) -> Vec<(String, Vec<String>)> {
    let file = format!("{}/capabilities/{name}", env!("CARGO_MANIFEST_DIR"));
    let json: Value = serde_json::from_str(&fs::read_to_string(file).unwrap()).unwrap();
    json["permissions"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|p| {
            let id = p.as_str().or_else(|| p["identifier"].as_str()).unwrap();
            id.starts_with("opener:").then(|| {
                let allowed = p["allow"]
                    .as_array()
                    .map(|a| {
                        a.iter()
                            .map(|e| e["url"].as_str().unwrap().to_owned())
                            .collect()
                    })
                    .unwrap_or_default();
                (id.to_owned(), allowed)
            })
        })
        .collect()
}

/// No window may start a program through the opener plugin, which would hand it Kern's whole
/// environment: a PDF's link is opened through kernkraft, like every other launch.
#[test]
fn no_window_may_open_anything_through_the_opener_plugin() {
    for (file, window) in [
        ("doc.json", "doc-1"),
        ("editor.json", "editor-1"),
        ("main.json", "main"),
        ("settings.json", "settings"),
    ] {
        assert!(opener_grants(file).is_empty(), "{file}");
        let e = env(window);
        for (cmd, args) in [
            ("open_path", json!({"path": "/etc/hostname"})),
            ("reveal_item_in_dir", json!({"path": "/etc/hostname"})),
            ("open_url", json!({"url": "https://example.org"})),
        ] {
            let err = invoke(&e, &format!("plugin:opener|{cmd}"), args.clone()).unwrap_err();
            assert!(
                err.as_str().unwrap().contains("not allowed"),
                "{window} {cmd} {args}: {err}"
            );
        }
    }
}

/// The windows that show a PDF reach kernkraft's `open_url`, which takes web, mail and phone
/// addresses only and refuses anything else itself.
#[test]
fn the_windows_that_show_a_pdf_may_open_an_address_through_kernkraft() {
    for window in ["doc-1", "editor-1", "main"] {
        let e = env(window);
        for url in [
            "file:///etc/hostname",
            "ftp://example.org/a",
            "javascript:alert(1)",
        ] {
            let err = invoke(
                &e,
                &kernkraft("open_url"),
                json!({"url": url, "terminal": null}),
            )
            .unwrap_err();
            assert_eq!(err["kind"], "InvalidArgument", "{window} {url}: {err}");
        }
    }
}

/// Every window that shows text renders its Markdown and checks its syntax through kernkraft; the
/// settings window does neither.
#[test]
fn the_windows_that_show_text_may_render_markdown_and_check_syntax() {
    for window in ["doc-1", "editor-1", "main"] {
        let e = env(window);
        let found = invoke(
            &e,
            &kernkraft("syntax_check"),
            json!({"format": "json", "text": "[1,]"}),
        )
        .unwrap();
        assert_eq!(found.as_array().map(Vec::len), Some(1), "{window}: {found}");
        let err = invoke(
            &e,
            &kernkraft("markdown_render"),
            json!({"path": {"k": "Utf8", "v": "/does-not-exist/a.md"}, "source": "# A"}),
        )
        .unwrap_err();
        assert_eq!(err["kind"], "Io", "{window}: {err}");
    }
    let settings = env("settings");
    for cmd in ["syntax_check", "markdown_render"] {
        let err = invoke(&settings, &kernkraft(cmd), json!({})).unwrap_err();
        assert!(
            err.as_str().is_some_and(|s| s.contains("not allowed")),
            "{cmd}: {err}"
        );
    }
}

/// Every window that shows text opens it in kernkraft for its colours and syntax errors, passes on
/// its edits and closes it; the settings window may do none of it.
#[test]
fn the_windows_that_show_text_may_keep_a_code_document_open() {
    for window in ["doc-1", "editor-1", "main"] {
        let e = env(window);
        let call = |cmd: &str, args| invoke(&e, &kernkraft(cmd), args).unwrap();
        let open = call(
            "code_open",
            json!({"language": "rust", "text": "fn a() {}"}),
        );
        let handle = &open["handle"];
        let changes = json!([{"from": 0, "to": 2, "text": "let"}]);
        let edit = json!({"handle": handle, "revision": 0, "changes": changes});
        assert_eq!(call("code_edit", edit), json!(1), "{window}");
        let range = json!({"handle": handle, "revision": 1, "from": 0, "to": 3});
        assert_eq!(
            call("code_highlight", range)["spans"][0]["class"],
            "keyword",
            "{window}"
        );
        let errors = call("code_check", json!({"handle": handle, "revision": 1}));
        assert_ne!(errors["errors"], json!([]), "{window}");
        call("code_close", json!({"handle": handle}));
    }
    let settings = env("settings");
    for cmd in [
        "code_open",
        "code_edit",
        "code_highlight",
        "code_check",
        "code_close",
    ] {
        let err = invoke(&settings, &kernkraft(cmd), json!({})).unwrap_err();
        assert!(
            err.as_str().is_some_and(|s| s.contains("not allowed")),
            "{cmd}: {err}"
        );
    }
}

#[test]
fn a_document_window_may_write_the_settings_for_its_panels_and_the_value_is_kept() {
    let e = env("doc-1");
    let panels = json!({
        "thumbnails": {"side": "left", "collapsed": false},
        "tools": {"side": "bottom", "collapsed": true},
    });
    let out = invoke(&e, "settings_set", json!({"patch": {"pdf_panels": panels}})).unwrap();
    assert_eq!(out["pdf_panels"], panels);
    let read = invoke(&e, "settings_get", json!({})).unwrap();
    assert_eq!(read["pdf_panels"], panels);
    // The store's own rules hold for it as for any window: thumbnails never go on top.
    let err = invoke(
        &e,
        "settings_set",
        json!({"patch": {"pdf_panels": {
            "thumbnails": {"side": "top", "collapsed": false},
            "tools": {"side": "left", "collapsed": false},
        }}}),
    )
    .unwrap_err();
    assert!(!err.as_str().unwrap_or("").contains("not allowed"), "{err}");
    let read = invoke(&e, "settings_get", json!({})).unwrap();
    assert_eq!(read["pdf_panels"], panels);
}

#[test]
fn a_document_window_is_refused_what_only_the_main_window_needs() {
    let e = env("doc-1");
    for cmd in NOT_FOR_DOCUMENT_WINDOWS {
        let err = invoke(&e, cmd, json!({})).unwrap_err();
        assert!(
            err.as_str().unwrap().contains("not allowed"),
            "{cmd}: {err}"
        );
    }
    for cmd in KERNKRAFT_NOT_FOR_DOCUMENT_WINDOWS {
        let err = invoke(&e, &kernkraft(cmd), json!({})).unwrap_err();
        assert!(
            err.as_str().unwrap().contains("not allowed"),
            "{cmd}: {err}"
        );
    }
}

#[test]
fn the_main_and_editor_windows_may_ask_for_a_files_identity_and_a_stranger_may_not() {
    for label in ["main", "editor-1"] {
        let e = env(label);
        let out = invoke(
            &e,
            "file_identity",
            json!({"paths": [{"k": "Utf8", "v": "/"}]}),
        )
        .unwrap();
        assert_eq!(out[0]["state"], "known", "{label}");
    }
    let e = env("stranger");
    let err = invoke(&e, "file_identity", json!({"paths": []})).unwrap_err();
    assert!(err.as_str().unwrap().contains("not allowed"), "{err}");
}

#[test]
fn only_the_main_window_stores_its_layout_and_every_window_that_has_one_may_read_it() {
    let patch = json!({"patch": {"left_width": 300}});
    let main = env("main");
    let stored = invoke(&main, "layout_set", patch.clone()).unwrap();
    assert_eq!(stored["left_width"], 300);
    // An editor window may read it, for the width to start with, and not write it.
    let editor = env("editor-1");
    assert!(invoke(&editor, "layout_get", json!({})).is_ok());
    let err = invoke(&editor, "layout_set", patch.clone()).unwrap_err();
    assert!(err.as_str().unwrap().contains("not allowed"), "{err}");
    // A document window has no layout of its own: its capability grants neither the read nor the write.
    let doc = env("doc-1");
    for cmd in ["layout_get", "layout_set"] {
        let err = invoke(&doc, cmd, patch.clone()).unwrap_err();
        assert!(
            err.as_str().unwrap().contains("not allowed"),
            "{cmd}: {err}"
        );
    }
    let stranger = env("stranger");
    let err = invoke(&stranger, "layout_get", json!({})).unwrap_err();
    assert!(err.as_str().unwrap().contains("not allowed"), "{err}");
}

/// What the Settings window's page has no use for, refused to it by its capability: anything
/// that lists, opens, changes or launches files, and every window and store command beside the
/// settings' own.
const NOT_FOR_SETTINGS: [&str; 12] = [
    "open_paths",
    "doc_opened",
    "open_editor",
    "layout_set",
    "pin",
    "recent_touch",
    "place_get",
    "place_put",
    "clip_set",
    "drag_out",
    "drop_start_op",
    "open_settings",
];
const KERNKRAFT_NOT_FOR_SETTINGS: [&str; 10] = [
    "run_service_action",
    "list_dir",
    "text_open",
    "text_save",
    "start_op",
    "rename",
    "trash_purge",
    "launch_app",
    "open_terminal",
    "volume_mount",
];

#[test]
fn the_settings_window_is_granted_what_its_capability_names_and_nothing_of_the_files() {
    let e = env("settings");
    let (kernkraft_cmds, kern_cmds) = granted("settings.json", "settings");
    for needed in [
        "settings_get",
        "settings_set",
        "binds_get",
        "binds_set",
        "binds_clear",
        "pins_clear",
        "recents_clear",
        "restart_request",
        "confirm_close",
    ] {
        assert!(kern_cmds.iter().any(|c| c == needed), "{needed}");
    }
    for cmd in &kern_cmds {
        if let Err(err) = invoke(&e, cmd, json!({})) {
            assert!(
                !err.as_str().is_some_and(|s| s.contains("not allowed")),
                "{cmd}: {err}"
            );
        }
    }
    for cmd in &kernkraft_cmds {
        if let Err(err) = invoke(&e, &kernkraft(cmd), json!({})) {
            assert!(
                !err.as_str().is_some_and(|s| s.contains("not allowed")),
                "{cmd}: {err}"
            );
        }
    }
    invoke(&e, "settings_get", json!({})).unwrap();
    for cmd in NOT_FOR_SETTINGS {
        let err = invoke(&e, cmd, json!({})).unwrap_err();
        assert!(
            err.as_str().unwrap().contains("not allowed"),
            "{cmd}: {err}"
        );
    }
    for cmd in KERNKRAFT_NOT_FOR_SETTINGS {
        let err = invoke(&e, &kernkraft(cmd), json!({})).unwrap_err();
        assert!(
            err.as_str().unwrap().contains("not allowed"),
            "{cmd}: {err}"
        );
    }
}

#[test]
fn the_main_and_editor_windows_may_open_settings_and_a_document_window_may_not() {
    for label in ["main", "editor-1"] {
        let e = env(label);
        if let Err(err) = invoke(&e, "open_settings", json!({"section": null})) {
            assert!(
                !err.as_str().is_some_and(|s| s.contains("not allowed")),
                "{label}: {err}"
            );
        }
    }
    let doc = env("doc-1");
    let err = invoke(&doc, "open_settings", json!({"section": null})).unwrap_err();
    assert!(err.as_str().unwrap().contains("not allowed"), "{err}");
}

#[test]
fn only_the_settings_window_asks_a_restart_and_every_window_that_may_be_closed_calls_it_off() {
    for label in ["main", "doc-1", "editor-1"] {
        let e = env(label);
        let err = invoke(&e, "restart_request", json!({})).unwrap_err();
        assert!(
            err.as_str().unwrap().contains("not allowed"),
            "{label}: {err}"
        );
        // A window kept open when a restart asked it to close calls the restart off.
        invoke(&e, "restart_abandon", json!({})).unwrap();
    }
}

#[test]
fn every_window_reads_the_binds_and_only_the_settings_window_changes_them() {
    for label in ["main", "editor-1", "doc-1", "settings"] {
        let e = env(label);
        assert_eq!(
            invoke(&e, "binds_get", json!({})).unwrap()["binds"],
            json!({}),
            "{label}"
        );
    }
    for label in ["main", "editor-1", "doc-1"] {
        let e = env(label);
        for (cmd, args) in [
            ("binds_set", json!({"patch": {"tab.close": ["Middle"]}})),
            ("binds_clear", json!({})),
        ] {
            let err = invoke(&e, cmd, args).unwrap_err();
            assert!(
                err.as_str().unwrap().contains("not allowed"),
                "{label} {cmd}: {err}"
            );
        }
    }
    let e = env("stranger");
    let err = invoke(&e, "binds_get", json!({})).unwrap_err();
    assert!(err.as_str().unwrap().contains("not allowed"), "{err}");
}

/// The kernkraft PDF commands a window that shows a PDF sends: opening and closing it, a page's
/// size, picture, text, search hits, links and annotations, an edit with its undo and redo, the
/// save, the jobs, and the font list read once at
/// start. Merge, extract and split are in PDF_FILE_COMMANDS.
const PDF_VIEW_COMMANDS: [&str; 16] = [
    "pdf_open",
    "pdf_close",
    "pdf_page_info",
    "pdf_render_size",
    "pdf_render",
    "pdf_text",
    "pdf_search",
    "pdf_links",
    "pdf_annotations",
    "pdf_apply",
    "pdf_undo",
    "pdf_redo",
    "pdf_save",
    "pdf_cancel_job",
    "pdf_job_progress",
    "pdf_set_system_fonts",
];

/// What a PDF's Merge, Extract and Split send: each writes a new file and never replaces one.
const PDF_FILE_COMMANDS: [&str; 3] = ["pdf_merge", "pdf_extract", "pdf_split"];

/// Kern's own file chooser commands (pick.rs), which the page operations use to name files.
const PICK_COMMANDS: [&str; 9] = [
    "pick_pdfs",
    "pick_folder",
    "pick_save_pdf",
    "pick_save_file",
    "pick_picture",
    "pick_captions",
    "pick_model",
    "pick_media",
    "pick_theme",
];

/// What putting a picture on a slide calls beyond the chooser: the clipboard's picture, staged and
/// dropped again, and the size of a dropped one.
const SLIDE_PICTURE_COMMANDS: [&str; 3] = [
    "paste_picture_stage",
    "paste_picture_discard",
    "picture_size",
];

#[test]
fn every_window_that_shows_decks_may_put_a_picture_on_a_slide() {
    for (file, windows) in [
        ("doc.json", "doc-*"),
        ("editor.json", "editor-*"),
        ("main.json", "main"),
    ] {
        let text = fs::read_to_string(format!(
            "{}/capabilities/{file}",
            env!("CARGO_MANIFEST_DIR")
        ))
        .unwrap();
        assert!(text.contains(windows), "{file}");
        for cmd in SLIDE_PICTURE_COMMANDS {
            let grant = format!("\"allow-{}\"", cmd.replace('_', "-"));
            assert!(text.contains(&grant), "{file}: {grant}");
        }
    }
    let e = env("settings");
    for cmd in SLIDE_PICTURE_COMMANDS {
        let err = invoke(&e, cmd, json!({})).unwrap_err();
        assert!(
            err.as_str().unwrap().contains("not allowed"),
            "settings {cmd}: {err}"
        );
    }
}

/// Discarding a staged picture removes nothing that Kern did not stage.
#[test]
fn a_file_outside_the_staging_folder_is_not_discarded() {
    let e = env("doc-1");
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("mine.png");
    fs::write(&file, b"mine").unwrap();
    let err = invoke(
        &e,
        "paste_picture_discard",
        json!({"path": {"k": "Utf8", "v": file.to_str().unwrap()}}),
    )
    .unwrap_err();
    assert_eq!(err["kind"], "Denied", "{err}");
    assert_eq!(fs::read(&file).unwrap(), b"mine");
}

#[test]
fn doc_and_editor_windows_may_open_and_save_a_pdf() {
    for (file, windows, label) in [
        ("doc.json", "doc-*", "doc-1"),
        ("editor.json", "editor-*", "editor-1"),
    ] {
        let (kernkraft_cmds, _) = granted(file, windows);
        for cmd in PDF_VIEW_COMMANDS {
            assert!(kernkraft_cmds.iter().any(|c| c == cmd), "{file}: {cmd}");
        }
        // The access control lets the command through; what the command then says about a handle
        // nobody opened is its own answer.
        let e = env(label);
        for cmd in PDF_VIEW_COMMANDS {
            if let Err(err) = invoke(&e, &kernkraft(cmd), json!({})) {
                assert!(
                    !err.as_str().is_some_and(|s| s.contains("not allowed")),
                    "{label} {cmd}: {err}"
                );
            }
        }
    }
    // The Settings window shows no PDF.
    let (kernkraft_cmds, _) = granted("settings.json", "settings");
    let e = env("settings");
    for cmd in PDF_VIEW_COMMANDS {
        assert!(!kernkraft_cmds.iter().any(|c| c == cmd), "settings: {cmd}");
        let err = invoke(&e, &kernkraft(cmd), json!({})).unwrap_err();
        assert!(
            err.as_str().unwrap().contains("not allowed"),
            "settings {cmd}: {err}"
        );
    }
}

#[test]
fn merge_extract_and_split_are_allowed_in_doc_and_editor_windows() {
    for (file, windows, label) in [
        ("doc.json", "doc-*", "doc-1"),
        ("editor.json", "editor-*", "editor-1"),
    ] {
        let (kernkraft_cmds, kern_cmds) = granted(file, windows);
        let e = env(label);
        for cmd in PDF_FILE_COMMANDS {
            assert!(kernkraft_cmds.iter().any(|c| c == cmd), "{file}: {cmd}");
            if let Err(err) = invoke(&e, &kernkraft(cmd), json!({})) {
                assert!(
                    !err.as_str().is_some_and(|s| s.contains("not allowed")),
                    "{label} {cmd}: {err}"
                );
            }
        }
        for cmd in PICK_COMMANDS {
            assert!(kern_cmds.iter().any(|c| c == cmd), "{file}: {cmd}");
        }
    }
}

/// A Markdown file's links are followed from every window that shows one, and from no other.
#[test]
fn the_windows_that_show_text_may_follow_a_link_to_a_file() {
    for (label, allowed) in [
        ("main", true),
        ("doc-1", true),
        ("editor-1", true),
        ("settings", false),
    ] {
        let e = env(label);
        for cmd in ["linked_file", "heading_ask", "heading_take"] {
            let err = invoke(&e, cmd, json!({})).unwrap_err();
            let refused = err.as_str().is_some_and(|s| s.contains("not allowed"));
            assert_eq!(refused, !allowed, "{label} {cmd}: {err}");
        }
    }
}

/// Kern's own commands for a compacted copy (compact.rs).
const COMPACT_COMMANDS: [&str; 3] = ["compact_stage", "compact_save", "compact_discard"];

/// A compacted copy is made from the open document through Kern's own commands, which make it in
/// a private folder first. No window that shows a PDF has kernkraft write one straight to a path.
#[test]
fn a_compacted_copy_is_made_through_kerns_own_commands() {
    for label in ["doc-1", "editor-1"] {
        let e = env(label);
        for cmd in ["pdf_compact", "pdf_compact_file"] {
            let err = invoke(&e, &kernkraft(cmd), json!({})).unwrap_err();
            assert!(
                err.as_str().unwrap().contains("not allowed"),
                "{label} {cmd}: {err}"
            );
        }
    }
    for (label, allowed) in [
        ("main", true),
        ("doc-1", true),
        ("editor-1", true),
        ("settings", false),
    ] {
        let e = env(label);
        for cmd in COMPACT_COMMANDS {
            let err = invoke(&e, cmd, json!({})).unwrap_err();
            let refused = err.as_str().is_some_and(|s| s.contains("not allowed"));
            assert_eq!(refused, !allowed, "{label} {cmd}: {err}");
        }
    }
}

/// The window that holds a PDF in a tab (main) holds the same page operations and choosers; the
/// Settings window shows no PDF and holds none.
#[test]
fn the_main_window_may_pick_files_and_the_settings_window_may_not() {
    let main = env("main");
    for cmd in PDF_FILE_COMMANDS {
        if let Err(err) = invoke(&main, &kernkraft(cmd), json!({})) {
            assert!(
                !err.as_str().is_some_and(|s| s.contains("not allowed")),
                "main {cmd}: {err}"
            );
        }
    }
    for cmd in PICK_COMMANDS {
        if let Err(err) = invoke(&main, cmd, json!({})) {
            assert!(
                !err.as_str().is_some_and(|s| s.contains("not allowed")),
                "main {cmd}: {err}"
            );
        }
    }
    let settings = env("settings");
    for cmd in PICK_COMMANDS {
        let err = invoke(&settings, cmd, json!({})).unwrap_err();
        assert!(
            err.as_str().unwrap().contains("not allowed"),
            "settings {cmd}: {err}"
        );
    }
    for cmd in PDF_FILE_COMMANDS {
        let err = invoke(&settings, &kernkraft(cmd), json!({})).unwrap_err();
        assert!(
            err.as_str().unwrap().contains("not allowed"),
            "settings {cmd}: {err}"
        );
    }
}

/// The dialog plugin's own `open` and `save` add what they return to the asset protocol's scope,
/// so no window may call them; Kern's choosers do not.
#[test]
fn no_window_may_call_the_dialog_plugins_own_commands() {
    for label in ["main", "doc-1", "editor-1", "settings"] {
        let e = env(label);
        for cmd in ["open", "save", "message", "ask", "confirm"] {
            let err = invoke(&e, &format!("plugin:dialog|{cmd}"), json!({})).unwrap_err();
            assert!(
                err.as_str().unwrap().to_lowercase().contains("not allowed"),
                "{label} {cmd}: {err}"
            );
        }
    }
    for file in ["main.json", "doc.json", "editor.json", "settings.json"] {
        let text = fs::read_to_string(format!(
            "{}/capabilities/{file}",
            env!("CARGO_MANIFEST_DIR")
        ))
        .unwrap();
        assert!(
            !text.contains("dialog:"),
            "{file} names a dialog permission"
        );
    }
}

/// The kernkraft commands a window that shows a PowerPoint deck sends: opening and closing it, a
/// slide's layers, their pictures and thumbnails, find, cancelling, the font list read once at
/// start, and taking the GPU again after painting fell back to the processor.
const SLIDES_VIEW_COMMANDS: [&str; 9] = [
    "slides_open",
    "slides_close",
    "slides_slide",
    "slides_render",
    "slides_thumbnail",
    "slides_search",
    "slides_cancel",
    "slides_set_system_fonts",
    "slides_try_gpu_again",
];

/// What typing and selecting on a slide adds: the edits and undo, composition, the caret and
/// selection queries, the format painter, replace's ranges and saving.
const SLIDES_TEXT_COMMANDS: [&str; 15] = [
    "slides_edit",
    "slides_undo",
    "slides_redo",
    "slides_compose",
    "slides_commit",
    "slides_paragraphs",
    "slides_caret",
    "slides_hit",
    "slides_hit_layer",
    "slides_selection",
    "slides_move_caret",
    "slides_selection_style",
    "slides_copy_style",
    "slides_find",
    "slides_save",
];

/// What working with the objects of a slide adds: copying them, putting a picture on one and the
/// lines a dragged object snaps to.
const SLIDES_OBJECT_COMMANDS: [&str; 3] = ["slides_copy", "slides_insert_picture", "slides_guides"];

/// What the slide list adds: the layouts a slide can be given.
const SLIDES_LIST_COMMANDS: [&str; 3] =
    ["slides_layouts", "slides_objects", "slides_object_details"];

/// What the panels and dialogs of a deck's rich content read.
const SLIDES_RICH_COMMANDS: [&str; 7] = [
    "slides_chart_data",
    "slides_design",
    "slides_comments",
    "slides_header_footer",
    "slides_diagram",
    "slides_diagram_gallery",
    "slides_diagram_picture",
];

/// What a deck's 3-D models add: putting one on a slide, asking what it carries and drawing it
/// turned or partway through an animation.
const SLIDES_MODEL_COMMANDS: [&str; 3] = [
    "slides_insert_model",
    "slides_model_info",
    "slides_model_picture",
];

#[test]
fn the_windows_that_edit_decks_may_work_with_3d_models_and_the_show_may_only_draw_them() {
    for (label, allowed) in [
        ("doc-1", &SLIDES_MODEL_COMMANDS[..]),
        ("editor-1", &SLIDES_MODEL_COMMANDS[..]),
        ("show", &SLIDES_MODEL_COMMANDS[1..]),
        ("settings", &[]),
    ] {
        let e = env(label);
        for cmd in SLIDES_MODEL_COMMANDS {
            let answered = invoke(&e, &kernkraft(cmd), json!({}));
            let refused = answered
                .err()
                .and_then(|err| err.as_str().map(|s| s.contains("not allowed")))
                .unwrap_or(false);
            assert_eq!(!refused, allowed.contains(&cmd), "{label} {cmd}");
        }
    }
}

/// What New presentation in a folder calls.
const SLIDES_NEW_COMMANDS: [&str; 2] = ["slides_themes", "slides_new"];

#[test]
fn the_windows_that_browse_folders_may_make_a_presentation_and_document_windows_may_not() {
    // A document window lists the themes for its master view, and makes no new file.
    let allowed = |label: &str, cmd: &str| {
        matches!(label, "main" | "editor-1") || (label == "doc-1" && cmd == "slides_themes")
    };
    for label in ["main", "editor-1", "doc-1", "settings"] {
        let e = env(label);
        for cmd in SLIDES_NEW_COMMANDS {
            let refused = invoke(&e, &kernkraft(cmd), json!({}))
                .err()
                .and_then(|err| err.as_str().map(|s| s.contains("not allowed")))
                .unwrap_or(false);
            assert_eq!(!refused, allowed(label, cmd), "{label} {cmd}");
        }
    }
}

/// `new_never_replaces_a_file`: the engine refuses a name that is taken and leaves the file.
#[test]
fn new_never_replaces_a_file() {
    let e = env("main");
    let dir = tempfile::tempdir().unwrap();
    let taken = dir.path().join("talk.pptx");
    std::fs::write(&taken, b"mine").unwrap();
    let answer = invoke(&e, &kernkraft("slides_themes"), json!({})).unwrap();
    let theme = answer["themes"][0]["name"].clone();
    let made = invoke(
        &e,
        &kernkraft("slides_new"),
        json!({
            "path": { "k": "Utf8", "v": taken.to_str().unwrap() },
            "theme": theme,
            "width": 960.0,
            "height": 540.0,
        }),
    );
    assert!(made.is_err(), "{made:?}");
    assert_eq!(std::fs::read(&taken).unwrap(), b"mine");
}

/// What taking a deck out of the app and protecting it adds.
const SLIDES_OUTPUT_COMMANDS: [&str; 3] = [
    "slides_set_password",
    "slides_export_pdf",
    "slides_export_picture",
];

/// The engine writes the files itself: a taken name is answered `Exists` and left alone until the
/// request says to replace it.
#[test]
fn the_windows_that_show_decks_may_print_them() {
    for (label, allowed) in [("doc-1", true), ("editor-1", true), ("settings", false)] {
        let e = env(label);
        let answered = invoke(&e, "slides_print", json!({}));
        let refused = answered
            .err()
            .and_then(|err| err.as_str().map(|s| s.contains("not allowed")))
            .unwrap_or(false);
        assert_eq!(!refused, allowed, "{label}");
    }
}

#[test]
fn a_deck_is_exported_and_never_over_a_file_unasked() {
    let e = env("editor-1");
    let dir = tempfile::tempdir().unwrap();
    let file = |name: &str| dir.path().join(name).to_str().unwrap().to_owned();
    let wire = |name: &str| json!({ "k": "Utf8", "v": file(name) });
    let themes = invoke(&e, &kernkraft("slides_themes"), json!({})).unwrap();
    invoke(
        &e,
        &kernkraft("slides_new"),
        json!({
            "path": wire("talk.pptx"),
            "theme": themes["themes"][0]["name"],
            "width": 960.0,
            "height": 540.0,
        }),
    )
    .unwrap();
    let deck = invoke(
        &e,
        &kernkraft("slides_open"),
        json!({ "path": wire("talk.pptx") }),
    )
    .unwrap();
    let (handle, slide) = (&deck["handle"], &deck["slides"][0]["id"]);
    // The request a print writes its private copy by is one the engine takes.
    let copy = dir.path().join("print-copy.pdf");
    let request =
        kern_lib::print::export_request(Default::default(), handle.as_i64().unwrap(), &copy);
    invoke(
        &e,
        &kernkraft("slides_export_pdf"),
        json!({ "request": request }),
    )
    .unwrap();
    assert!(fs::read(&copy).unwrap().starts_with(b"%PDF"));
    fs::write(file("talk.pdf"), b"mine").unwrap();
    fs::write(file("talk.png"), b"mine").unwrap();
    for (command, mut request, name, magic) in [
        (
            "slides_export_pdf",
            json!({ "handle": handle }),
            "talk.pdf",
            &b"%PDF"[..],
        ),
        (
            "slides_export_picture",
            json!({ "handle": handle, "slide": slide, "width": 320 }),
            "talk.png",
            &b"\x89PNG"[..],
        ),
    ] {
        request["path"] = wire(name);
        let refused = invoke(&e, &kernkraft(command), json!({ "request": request })).unwrap_err();
        assert_eq!(refused["kind"], "Exists", "{command}: {refused}");
        assert_eq!(fs::read(file(name)).unwrap(), b"mine");
        request["replace"] = json!(true);
        invoke(&e, &kernkraft(command), json!({ "request": request })).unwrap();
        assert!(
            fs::read(file(name)).unwrap().starts_with(magic),
            "{command}"
        );
    }
}

#[test]
fn every_window_that_shows_documents_may_open_and_edit_a_deck() {
    for (file, windows, label) in [
        ("doc.json", "doc-*", Some("doc-1")),
        ("editor.json", "editor-*", Some("editor-1")),
        ("main.json", "main", None),
    ] {
        if label.is_some() {
            let (kernkraft_cmds, _) = granted(file, windows);
            for cmd in SLIDES_VIEW_COMMANDS
                .into_iter()
                .chain(SLIDES_TEXT_COMMANDS)
                .chain(SLIDES_OBJECT_COMMANDS)
                .chain(SLIDES_LIST_COMMANDS)
                .chain(SLIDES_RICH_COMMANDS)
                .chain(SLIDES_OUTPUT_COMMANDS)
            {
                assert!(kernkraft_cmds.iter().any(|c| c == cmd), "{file}: {cmd}");
            }
        }
        // The access control lets the command through; what the command then says about a handle
        // nobody opened is its own answer.
        let label = label.unwrap_or("main");
        let e = env(label);
        for cmd in SLIDES_VIEW_COMMANDS
            .into_iter()
            .chain(SLIDES_TEXT_COMMANDS)
            .chain(SLIDES_OBJECT_COMMANDS)
            .chain(SLIDES_RICH_COMMANDS)
            .chain(SLIDES_OUTPUT_COMMANDS)
        {
            if let Err(err) = invoke(&e, &kernkraft(cmd), json!({})) {
                assert!(
                    !err.as_str().is_some_and(|s| s.contains("not allowed")),
                    "{label} {cmd}: {err}"
                );
            }
        }
    }
    // The Settings window shows no deck.
    let e = env("settings");
    for cmd in SLIDES_VIEW_COMMANDS
        .into_iter()
        .chain(SLIDES_TEXT_COMMANDS)
        .chain(SLIDES_OBJECT_COMMANDS)
        .chain(SLIDES_RICH_COMMANDS)
        .chain(SLIDES_OUTPUT_COMMANDS)
    {
        let err = invoke(&e, &kernkraft(cmd), json!({})).unwrap_err();
        assert!(
            err.as_str().unwrap().contains("not allowed"),
            "settings {cmd}: {err}"
        );
    }
}

/// What a window that edits prose asks of the spelling checker.
const SPELLING_COMMANDS: [&str; 3] = ["spell_check", "spell_suggest", "slides_spelling"];

#[test]
fn the_windows_that_edit_may_check_spelling_and_add_a_word() {
    for label in ["main", "editor-1", "doc-1"] {
        let e = env(label);
        for cmd in SPELLING_COMMANDS {
            if let Err(err) = invoke(&e, &kernkraft(cmd), json!({})) {
                assert!(
                    !err.as_str().is_some_and(|s| s.contains("not allowed")),
                    "{label} {cmd}: {err}"
                );
            }
        }
        invoke(&e, "spelling_word", json!({"word": "kern", "add": true})).unwrap();
    }
}

#[test]
fn the_settings_window_lists_the_dictionaries_and_checks_no_text() {
    let e = env("settings");
    let languages = invoke(&e, &kernkraft("spell_languages"), json!({})).unwrap();
    assert!(languages["languages"].as_array().unwrap().len() >= 2);
    invoke(&e, "spelling_word", json!({"word": "kern", "add": false})).unwrap();
    for cmd in SPELLING_COMMANDS {
        let err = invoke(&e, &kernkraft(cmd), json!({})).unwrap_err();
        assert!(
            err.as_str().unwrap().contains("not allowed"),
            "{cmd}: {err}"
        );
    }
}

#[test]
fn a_stranger_is_refused_spelling() {
    let e = env("stranger");
    for cmd in ["spelling_word", "plugin:kernkraft-tauri|spell_check"] {
        let err = invoke(&e, cmd, json!({"word": "kern", "add": true})).unwrap_err();
        assert!(
            err.as_str().unwrap().contains("not allowed"),
            "{cmd}: {err}"
        );
    }
}

#[test]
fn the_windows_that_show_decks_may_read_the_date_pattern() {
    for label in ["main", "editor-1", "doc-1"] {
        let e = env(label);
        invoke(&e, "system_date_format", json!({})).unwrap();
    }
    for label in ["settings", "stranger"] {
        let e = env(label);
        let err = invoke(&e, "system_date_format", json!({})).unwrap_err();
        assert!(
            err.as_str().unwrap().contains("not allowed"),
            "{label}: {err}"
        );
    }
}

/// What a window that shows a book sends.
const BOOK_COMMANDS: [&str; 11] = [
    "epub_open",
    "epub_close",
    "epub_blocks",
    "epub_image",
    "epub_edit",
    "epub_undo",
    "epub_redo",
    "epub_find",
    "epub_replace",
    "epub_save",
    "epub_cancel",
];

/// What New EPUB and New PDF in a folder call.
const NEW_DOCUMENT_COMMANDS: [&str; 2] = ["epub_create", "pdf_new"];

fn refused(e: &Env, cmd: &str) -> bool {
    match invoke(e, &kernkraft(cmd), json!({})) {
        Ok(_) => false,
        Err(err) => err.as_str().is_some_and(|s| s.contains("not allowed")),
    }
}

#[test]
fn the_windows_that_show_books_may_read_and_edit_them() {
    for label in ["main", "editor-1", "doc-1"] {
        let e = env(label);
        for cmd in BOOK_COMMANDS {
            assert!(!refused(&e, cmd), "{label} {cmd}");
        }
    }
    let e = env("settings");
    for cmd in BOOK_COMMANDS {
        assert!(refused(&e, cmd), "settings {cmd}");
    }
}

#[test]
fn only_the_windows_that_browse_folders_may_make_a_book_or_a_pdf() {
    for label in ["main", "editor-1"] {
        let e = env(label);
        for cmd in NEW_DOCUMENT_COMMANDS {
            assert!(!refused(&e, cmd), "{label} {cmd}");
        }
    }
    for label in ["doc-1", "settings"] {
        let e = env(label);
        for cmd in NEW_DOCUMENT_COMMANDS {
            assert!(refused(&e, cmd), "{label} {cmd}");
        }
    }
}

/// A show is started by a window that holds a deck, is one at a time, and its
/// own window may draw the deck and do nothing to it.
#[test]
fn a_show_is_started_by_a_deck_window_and_reads_only() {
    let env = env("editor-1");
    let config = json!({ "config": {
        "handle": 7, "from": null, "presenter": false, "readOnly": false,
        "width": 960.0, "height": 540.0, "slides": []
    } });
    invoke(&env, "show_start", config.clone()).unwrap();
    let again = invoke(&env, "show_start", config).unwrap_err();
    assert_eq!(again["kind"], "Busy");
    let show = tauri::Manager::get_webview_window(&env.app, "show").unwrap();
    let ask = |cmd: &str, args: Value| {
        get_ipc_response(
            &show,
            InvokeRequest {
                cmd: cmd.to_string(),
                callback: CallbackFn(0),
                error: CallbackFn(1),
                url: "tauri://localhost".parse().unwrap(),
                body: InvokeBody::Json(args),
                headers: Default::default(),
                invoke_key: INVOKE_KEY.to_string(),
            },
        )
        .map(|body| body.deserialize::<Value>().unwrap())
    };
    assert_eq!(ask("show_info", json!({})).unwrap()["handle"], 7);
    // A text box of the show is typed in through Kern's own command, which makes that one change.
    let typed = ask(
        "show_type",
        json!({ "slide": 256, "shape": 2, "text": "typed" }),
    )
    .unwrap_err()
    .to_string();
    assert!(!typed.contains("not allowed"), "{typed}");
    let elsewhere = invoke(
        &env,
        "show_type",
        json!({ "slide": 256, "shape": 2, "text": "typed" }),
    )
    .unwrap_err()
    .to_string();
    assert!(elsewhere.contains("not allowed"), "{elsewhere}");
    for denied in ["slides_edit", "slides_save", "slides_open", "show_start"] {
        let cmd = if denied.starts_with("slides_") {
            format!("plugin:kernkraft-tauri|{denied}")
        } else {
            denied.to_owned()
        };
        let refused = ask(&cmd, json!({})).unwrap_err().to_string();
        assert!(refused.contains("not allowed"), "{denied}: {refused}");
    }
    // The engine answers for itself: no such deck is open here.
    // The deck's own window lists what the show will play.
    for read in ["slides_animations", "slides_transition"] {
        let refused = invoke(&env, &format!("plugin:kernkraft-tauri|{read}"), json!({}))
            .unwrap_err()
            .to_string();
        assert!(!refused.contains("not allowed"), "{read}: {refused}");
    }
    let drawn = ask(
        "plugin:kernkraft-tauri|slides_show",
        json!({ "request": { "handle": 7, "op": { "type": "next" } } }),
    )
    .unwrap_err()
    .to_string();
    assert!(!drawn.contains("not allowed"), "{drawn}");
    // The window that holds the deck ends it too.
    invoke(&env, "show_end", json!({ "handle": 7 })).unwrap();
}

/// A deck's macros are listed, run, answered and stopped by the windows that
/// hold decks and by the show, and by no other.
#[test]
fn macros_are_run_by_deck_windows_and_the_show() {
    let commands = [
        "slides_macros",
        "slides_run_macro",
        "slides_answer_macro",
        "slides_stop_macro",
    ];
    for label in ["editor-1", "doc-1", "show", "presenter", "settings"] {
        let env = env(label);
        for command in commands {
            let said = invoke(
                &env,
                &format!("plugin:kernkraft-tauri|{command}"),
                json!({}),
            )
            .unwrap_err()
            .to_string();
            assert_eq!(
                said.contains("not allowed"),
                label == "settings",
                "{label} {command}: {said}"
            );
        }
    }
}

/// The show reads a slide's words for a screen reader, and can change nothing by doing so.
#[test]
fn the_show_window_may_read_a_slides_words() {
    let commands = [
        "slides_objects",
        "slides_object_details",
        "slides_paragraphs",
        "slides_diagram",
        "slides_chart_data",
    ];
    for label in ["show", "presenter"] {
        let env = env(label);
        for command in commands {
            let answered = invoke(&env, &kernkraft(command), json!({}));
            let refused = answered
                .err()
                .and_then(|err| err.as_str().map(|s| s.contains("not allowed")))
                .unwrap_or(false);
            assert!(!refused, "{label} may not call {command}");
        }
    }
}

/// What a deck's clips add: putting a video or sound on a slide and giving it a still picture.
const SLIDES_CLIP_COMMANDS: [&str; 7] = [
    "slides_insert_media",
    "slides_set_poster",
    "slides_picture_bullet",
    "slides_picture_fill",
    "slides_embedded_file",
    "slides_save_embedded",
    "slides_apply_theme_file",
];

#[test]
fn only_the_windows_that_edit_decks_may_add_clips() {
    for (label, allowed) in [
        ("doc-1", true),
        ("editor-1", true),
        ("show", false),
        ("settings", false),
    ] {
        let e = env(label);
        for cmd in SLIDES_CLIP_COMMANDS {
            let answered = invoke(&e, &kernkraft(cmd), json!({}));
            let refused = answered
                .err()
                .and_then(|err| err.as_str().map(|s| s.contains("not allowed")))
                .unwrap_or(false);
            assert_eq!(!refused, allowed, "{label} {cmd}");
        }
    }
}

/// What the deck's settings send reaches the engine in the form it reads.
#[test]
fn the_engine_takes_what_the_decks_settings_send() {
    let e = env("editor-1");
    let dir = tempfile::tempdir().unwrap();
    let wire = |name: &str| json!({ "k": "Utf8", "v": dir.path().join(name).to_str().unwrap() });
    let themes = invoke(&e, &kernkraft("slides_themes"), json!({})).unwrap();
    invoke(
        &e,
        &kernkraft("slides_new"),
        json!({
            "path": wire("talk.pptx"),
            "theme": themes["themes"][0]["name"],
            "width": 960.0,
            "height": 540.0,
        }),
    )
    .unwrap();
    let deck = invoke(
        &e,
        &kernkraft("slides_open"),
        json!({ "path": wire("talk.pptx") }),
    )
    .unwrap();
    let (handle, slide) = (&deck["handle"], &deck["slides"][0]["id"]);
    let run = |command: &str, args: Value| {
        invoke(&e, &kernkraft(command), args).unwrap_or_else(|err| panic!("{command}: {err}"))
    };
    let edit = |edit: Value| {
        run(
            "slides_edit",
            json!({ "request": { "handle": handle, "edits": [edit] } }),
        )
    };
    let object = |op: Value| edit(json!({ "type": "object", "slide": slide, "op": op }));
    let added = |op: Value| {
        object(op);
        let objects = run(
            "slides_objects",
            json!({ "request": { "handle": handle, "slide": slide } }),
        );
        objects["objects"].as_array().unwrap().last().unwrap()["shape"].clone()
    };

    let text = added(json!({ "type": "insertTextBox", "at": [10, 10, 300, 100] }));
    object(json!({
        "type": "setTextBox", "shapes": [&text], "change": { "warp": "textArchUp" },
    }));
    let start = json!({ "paragraph": 0, "offset": 0 });
    let range = json!({
        "target": { "slide": slide, "shape": &text, "cell": null },
        "from": start,
        "to": start,
    });
    edit(json!({ "type": "insertText", "range": range, "text": "Words" }));
    let range = json!({
        "target": range["target"],
        "from": start,
        "to": { "paragraph": 0, "offset": 5 },
    });
    edit(json!({
        "type": "setParagraphStyle",
        "range": range,
        "change": { "tabs": [{ "position": 72.0, "align": "decimal" }] },
    }));
    edit(json!({
        "type": "setRunStyle",
        "range": range,
        "style": {
            "underlineStyle": "wavy",
            "strikeStyle": "double",
            "outline": { "colour": { "rgb": "FF0000" }, "width": 1.0 },
            "effects": {
                "shadow": {
                    "colour": { "rgb": "000000" }, "transparency": 0.6,
                    "blur": 3.0, "distance": 3.0, "direction": 45.0,
                },
                "glow": null, "softEdge": null, "reflection": false,
            },
        },
    }));

    let shape = added(json!({
        "type": "insertShape", "geometry": { "preset": "rect" }, "at": [10, 150, 100, 80],
    }));
    object(json!({
        "type": "setEffects",
        "shapes": [&shape],
        "effects": {
            "shadow": null, "glow": null, "softEdge": null, "reflection": false, "blur": 4.0,
        },
    }));
    object(json!({ "type": "makeFreeform", "shape": &shape }));
    object(json!({ "type": "addPoint", "shape": &shape, "path": 0, "command": 1 }));
    object(json!({ "type": "removePoint", "shape": &shape, "path": 0, "command": 1 }));

    let table = added(json!({
        "type": "insertTable", "rows": 2, "columns": 2, "at": [200, 150, 300, 80],
    }));
    let cells = json!({ "row": 0, "column": 0, "rows": 1, "columns": 1 });
    let on_table = |op: Value| object(json!({ "type": "table", "shape": &table, "op": op }));
    on_table(json!({
        "type": "setCellText", "cells": cells, "margins": [2.0, 2.0, 2.0, 2.0],
        "anchor": "bottom", "direction": "horizontal",
    }));
    on_table(json!({ "type": "resizeColumn", "column": 0, "width": 90.0 }));
    on_table(json!({ "type": "resizeRow", "row": 0, "height": 40.0 }));
    on_table(json!({
        "type": "setStyle",
        "id": "{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}",
        "options": {
            "firstRow": true, "lastRow": true, "firstColumn": false, "lastColumn": false,
            "bandedRows": true, "bandedColumns": false,
        },
    }));

    edit(json!({
        "type": "timing",
        "slide": slide,
        "op": {
            "type": "addEffect", "shape": &text, "class": "entrance", "effect": "floatUp",
            "start": "onClick", "byParagraph": true,
        },
    }));
    edit(json!({
        "type": "timing",
        "slide": slide,
        "op": { "type": "setTrigger", "effect": 0, "trigger": &shape },
    }));

    run(
        "slides_export_picture",
        json!({ "request": {
            "handle": handle, "slide": slide, "width": 32, "path": wire("dot.png"),
        } }),
    );
    run(
        "slides_picture_bullet",
        json!({ "handle": handle, "range": range, "path": wire("dot.png") }),
    );
    for shapes in [json!([&shape]), json!([])] {
        run(
            "slides_picture_fill",
            json!({
                "handle": handle, "slide": slide, "shapes": shapes,
                "path": wire("dot.png"), "tile": true,
            }),
        );
    }
    let design = run("slides_design", json!({ "request": { "handle": handle } }));
    fs::copy(dir.path().join("talk.pptx"), dir.path().join("theme.pptx")).unwrap();
    run(
        "slides_apply_theme_file",
        json!({ "request": {
            "handle": handle, "master": design["masters"][0]["page"],
            "path": wire("theme.pptx"),
        } }),
    );

    let connector = added(json!({
        "type": "insertConnector", "preset": "straightConnector1",
        "from": { "at": [20.0, 300.0] }, "to": { "at": [200.0, 320.0] },
    }));
    object(json!({
        "type": "setConnectorEnds", "shape": &connector,
        "to": { "site": { "shape": &shape, "site": 0 } },
    }));
    object(json!({
        "type": "setConnectorEnds", "shape": &connector, "from": { "at": [30.0, 330.0] },
    }));
    let joined = run(
        "slides_object_details",
        json!({ "request": { "handle": handle, "slide": slide, "shape": &connector } }),
    );
    assert_eq!(joined["connector"]["to"]["shape"], shape);
    assert_eq!(joined["connector"]["from"], Value::Null);
    assert_eq!(joined["connector"]["ends"][0][0].as_f64(), Some(30.0));

    // A plain shape embeds nothing: the engine reads both requests and says so.
    for (command, args) in [
        (
            "slides_embedded_file",
            json!({ "handle": handle, "slide": slide, "shape": &shape }),
        ),
        (
            "slides_save_embedded",
            json!({ "request": {
                "handle": handle, "slide": slide, "shape": &shape,
                "path": wire("copy.bin"), "replace": false,
            } }),
        ),
    ] {
        let err = invoke(&e, &kernkraft(command), args).unwrap_err();
        assert!(err["kind"].is_string(), "{command}: {err}");
    }
}
