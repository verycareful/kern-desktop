// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

//! `kern --print-settings`: the current settings for the install script's walk
//! (installer/settings.sh), which an update starts on them.
//!
//! One `key=value` line per setting the walk asks about, the value in exactly the form the walk
//! writes it, so the script compares text and reads no JSON. `follow` is four lines
//! (`follow.colours` and the three after it), and `scan_roots` has one more line per folder
//! (`scan_roots.0`). A path or the terminal has a second line, `show.<key>`, with the text to
//! show for it: no line holds a control character. A setting this version cannot parse is
//! left out, so the walk neither asks about it nor replaces it. Nothing is written.

use serde::Serialize;

use crate::store::{Settings, Store};

/// The walked keys printed as their JSON value. The rest of installer/settings.sh
/// `SETTING_KEYS` have lines of their own in [`settings_lines`].
const PLAIN_KEYS: [&str; 23] = [
    "theme_mode",
    "interface_size",
    "accent",
    "new_tab_default",
    "tab_after_close",
    "view_mode",
    "show_hidden",
    "single_click_left",
    "single_click_right",
    "single_click_centre",
    "single_click_editor",
    "time_format",
    "scan_documents",
    "scan_downloads",
    "word_wrap",
    "show_errors",
    "error_log",
    "panel_order",
    "editor_panel_order",
    "folder_menu",
    "service_menus",
    "spelling",
    "spelling_language",
];

fn json<T: Serialize + ?Sized>(value: &T) -> Result<String, String> {
    serde_json::to_string(value).map_err(|e| format!("serialising the settings: {e}"))
}

/// `text` with every control character replaced, safe to print on a terminal.
fn shown(text: &str) -> String {
    text.chars()
        .map(|c| if c.is_control() { '?' } else { c })
        .collect()
}

/// The zoom factor as installer/settings.sh `zoom_factor` writes it: 1, 1.5, 1.05.
fn zoom(factor: f32) -> String {
    // f32's own Display is the shortest text that reads back as the same value.
    format!("{factor}")
}

/// The lines for the settings in `store`.
pub fn settings_lines(store: &Store) -> Result<Vec<String>, String> {
    let settings: Settings = store.settings_peek().map_err(|e| e.message)?;
    let unreadable = |key: &str| settings.extra.contains_key(key);
    let all = serde_json::to_value(&settings).map_err(|e| e.to_string())?;
    let mut lines = Vec::new();
    for key in PLAIN_KEYS {
        if !unreadable(key) {
            let value = all.get(key).ok_or_else(|| format!("no setting {key}"))?;
            lines.push(format!("{key}={}", json(value)?));
        }
    }
    if !unreadable("editor_zoom") {
        lines.push(format!("editor_zoom={}", zoom(settings.editor_zoom)));
    }
    if !unreadable("follow") {
        let follow = settings.follow;
        for (name, on) in [
            ("colours", follow.colours),
            ("accent", follow.accent),
            ("fonts", follow.fonts),
            ("radius", follow.radius),
        ] {
            lines.push(format!("follow.{name}={on}"));
        }
    }
    if !unreadable("terminal") {
        lines.push(format!("terminal={}", json(&settings.terminal)?));
        if let Some(terminal) = &settings.terminal {
            lines.push(format!("show.terminal={}", shown(terminal)));
        }
    }
    if !unreadable("new_tab_folder") {
        lines.push(format!(
            "new_tab_folder={}",
            json(&settings.new_tab_folder)?
        ));
        if let Some(folder) = &settings.new_tab_folder {
            let path = folder.to_path_buf().map_err(|e| e.to_string())?;
            lines.push(format!(
                "show.new_tab_folder={}",
                shown(&path.to_string_lossy())
            ));
        }
    }
    if !unreadable("scan_roots") {
        lines.push(format!("scan_roots={}", json(&settings.scan_roots)?));
        for (index, root) in settings.scan_roots.iter().enumerate() {
            let path = root.to_path_buf().map_err(|e| e.to_string())?;
            lines.push(format!("scan_roots.{index}={}", json(root)?));
            lines.push(format!(
                "show.scan_roots.{index}={}",
                shown(&path.to_string_lossy())
            ));
        }
    }
    Ok(lines)
}
