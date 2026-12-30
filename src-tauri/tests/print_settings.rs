// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

//! `kern --print-settings`: the current settings as the installer's walk reads them
//! (installer/settings.sh), one `key=<json>` line per walked setting.

use std::collections::BTreeMap;
use std::ffi::OsString;
use std::fs;
use std::path::PathBuf;

use kern_lib::cli::{plan, Plan, PRINT_SETTINGS};
use kern_lib::print_settings::settings_lines;
use kern_lib::store::Store;
use serde_json::json;

struct Env {
    _tmp: tempfile::TempDir,
    config: PathBuf,
    store: Store,
}

fn env() -> Env {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().to_path_buf();
    let config = root.join("config");
    Env {
        store: Store::new(config.clone(), root.join("state")),
        config,
        _tmp: tmp,
    }
}

impl Env {
    fn set(&self, patch: serde_json::Value) {
        self.store
            .settings_set(patch.as_object().unwrap().clone())
            .unwrap();
    }

    fn write(&self, text: &str) {
        fs::create_dir_all(&self.config).unwrap();
        fs::write(self.config.join("settings.json"), text).unwrap();
    }

    fn lines(&self) -> BTreeMap<String, String> {
        settings_lines(&self.store)
            .unwrap()
            .iter()
            .map(|l| {
                assert!(!l.contains('\n'), "{l:?}");
                let (k, v) = l.split_once('=').unwrap();
                (k.to_owned(), v.to_owned())
            })
            .collect()
    }
}

/// With no settings file, the defaults in exactly the form the walk writes them.
#[test]
fn the_defaults_in_the_walk_s_forms() {
    let e = env();
    let want = [
        ("accent", "\"slate\""),
        ("editor_panel_order", "[\"places\",\"pinned\"]"),
        ("editor_zoom", "1"),
        ("error_log", "true"),
        ("folder_menu", "\"standard\""),
        ("follow.accent", "true"),
        ("follow.colours", "true"),
        ("follow.fonts", "true"),
        ("follow.radius", "true"),
        ("interface_size", "90"),
        ("new_tab_default", "\"folder\""),
        ("new_tab_folder", "null"),
        ("tab_after_close", "\"recent\""),
        ("panel_order", "[\"places\",\"folder\",\"pinned\"]"),
        ("scan_documents", "true"),
        ("scan_downloads", "true"),
        ("scan_roots", "[]"),
        ("service_menus", "false"),
        ("show_errors", "true"),
        ("show_hidden", "false"),
        ("single_click_centre", "false"),
        ("single_click_editor", "false"),
        ("single_click_left", "true"),
        ("single_click_right", "false"),
        ("spelling", "true"),
        ("spelling_language", "null"),
        ("terminal", "null"),
        ("theme_mode", "\"system\""),
        ("time_format", "\"system\""),
        ("view_mode", "\"list\""),
        ("word_wrap", "false"),
    ];
    let want: BTreeMap<String, String> = want
        .iter()
        .map(|(k, v)| ((*k).to_owned(), (*v).to_owned()))
        .collect();
    assert_eq!(e.lines(), want);
    assert!(!e.config.exists(), "printing writes nothing");
}

#[test]
fn zoom_factors_are_written_as_the_walk_writes_them() {
    let e = env();
    for (zoom, want) in [
        (1.25, "1.25"),
        (1.5, "1.5"),
        (1.05, "1.05"),
        (1.1, "1.1"),
        (5.0, "5"),
        (0.25, "0.25"),
    ] {
        e.set(json!({ "editor_zoom": zoom }));
        assert_eq!(e.lines()["editor_zoom"], want, "{zoom}");
    }
}

/// Paths and the terminal come in their JSON form, and again as plain text to show.
#[test]
fn paths_and_the_terminal_have_a_line_to_show_them_by() {
    let e = env();
    e.set(json!({
        "terminal": "foot \u{1b}[31m",
        "new_tab_folder": {"k": "Utf8", "v": "/a b"},
        "scan_roots": [{"k": "Utf8", "v": "/one"}, {"k": "Bytes", "v": "L3RtcC/m"}],
    }));
    let lines = e.lines();
    assert_eq!(lines["new_tab_folder"], r#"{"k":"Utf8","v":"/a b"}"#);
    assert_eq!(lines["show.new_tab_folder"], "/a b");
    assert_eq!(lines["scan_roots.0"], r#"{"k":"Utf8","v":"/one"}"#);
    assert_eq!(lines["show.scan_roots.0"], "/one");
    assert_eq!(lines["scan_roots.1"], r#"{"k":"Bytes","v":"L3RtcC/m"}"#);
    assert_eq!(lines["show.scan_roots.1"], "/tmp/\u{fffd}");
    assert_eq!(
        lines["scan_roots"],
        r#"[{"k":"Utf8","v":"/one"},{"k":"Bytes","v":"L3RtcC/m"}]"#
    );
    // No control character reaches the terminal.
    assert_eq!(lines["show.terminal"], "foot ?[31m");
}

#[test]
fn a_field_that_cannot_be_read_is_not_printed() {
    let e = env();
    e.write(r#"{"theme_mode":"sepia","follow":7,"word_wrap":true}"#);
    let lines = e.lines();
    assert_eq!(lines.get("theme_mode"), None);
    assert!(lines.keys().all(|k| !k.starts_with("follow")));
    assert_eq!(lines["word_wrap"], "true");
}

#[test]
fn a_file_that_cannot_be_read_is_an_error_and_is_left_where_it_is() {
    for bad in ["not json", "[1]"] {
        let e = env();
        e.write(bad);
        assert!(settings_lines(&e.store).is_err(), "{bad}");
        let names: Vec<_> = fs::read_dir(&e.config)
            .unwrap()
            .map(|d| d.unwrap().file_name())
            .collect();
        assert_eq!(names, [OsString::from("settings.json")]);
        assert_eq!(
            fs::read_to_string(e.config.join("settings.json")).unwrap(),
            bad
        );
    }
}

/// Every setting the walk asks about is printed, and nothing else.
#[test]
fn the_printed_keys_are_the_walk_s() {
    let e = env();
    let script = include_str!("../../installer/settings.sh");
    let walk: std::collections::BTreeSet<&str> = script
        .lines()
        .find_map(|l| l.strip_prefix("SETTING_KEYS=\""))
        .and_then(|l| l.strip_suffix('"'))
        .expect("installer/settings.sh has a SETTING_KEYS=\"...\" line")
        .split_whitespace()
        .collect();
    let lines = e.lines();
    let printed: std::collections::BTreeSet<&str> = lines
        .keys()
        .map(|k| k.split('.').next().unwrap_or(k))
        .collect();
    assert_eq!(printed, walk);
}

#[test]
fn plan_print_settings() {
    let cwd = PathBuf::from("/work");
    let args = [OsString::from(PRINT_SETTINGS)];
    assert_eq!(plan(&args, &cwd), Plan::PrintSettings);
    let extra = [OsString::from(PRINT_SETTINGS), OsString::from("x")];
    match plan(&extra, &cwd) {
        Plan::Open(p) => assert_eq!(p.errors.len(), 1),
        other => panic!("expected an argument error, got {other:?}"),
    }
}
