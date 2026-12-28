// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

//! What the packages say they need, read from the real tauri.conf.json.

/// Slides are drawn with Skia, which is built against the system's fontconfig
/// and FreeType.
#[test]
fn the_deb_depends_on_the_libraries_skia_is_built_against() {
    let conf: serde_json::Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
    let depends = conf["bundle"]["linux"]["deb"]["depends"]
        .as_array()
        .expect("the deb names what it depends on");
    for library in ["libfontconfig1", "libfreetype6"] {
        assert!(
            depends.iter().any(|d| d == library),
            "the deb does not depend on {library}"
        );
    }
}
