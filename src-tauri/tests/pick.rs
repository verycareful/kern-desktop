// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

//! The size read from a chosen picture (pick.rs).

use kern_lib::pick::picture_size;

/// A GIF's signature and screen size, 3 by 2 pixels, with one black and one white colour
/// (GIF89a, sections 17 and 18).
const SMALL_GIF: &[u8] = b"GIF89a\x03\x00\x02\x00\x80\x00\x00\x00\x00\x00\xff\xff\xff\
,\x00\x00\x00\x00\x03\x00\x02\x00\x00\x02\x02\x84\x5f\x00;";

fn written(name: &str, bytes: &[u8]) -> std::path::PathBuf {
    let path = std::path::Path::new(env!("CARGO_TARGET_TMPDIR")).join(name);
    std::fs::write(&path, bytes).unwrap();
    path
}

#[test]
fn a_picture_gives_its_size_in_pixels() {
    assert_eq!(
        picture_size(&written("small.gif", SMALL_GIF)).unwrap(),
        (3, 2)
    );
}

#[test]
fn a_file_that_is_no_picture_is_refused() {
    let err = picture_size(&written("not-a-picture.png", b"plain words")).unwrap_err();
    assert_eq!(err.kind, "BadPicture");
}
