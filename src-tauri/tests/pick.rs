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

#[test]
fn a_drawing_gives_its_size_from_its_own_header() {
    // MS-EMF 2.3.4.2: record type 1, the frame in 0.01 mm at byte 24, " EMF" at byte 40.
    let mut emf = vec![0u8; 88];
    emf[0] = 1;
    emf[32..36].copy_from_slice(&5080i32.to_le_bytes());
    emf[36..40].copy_from_slice(&2540i32.to_le_bytes());
    emf[40..44].copy_from_slice(b" EMF");
    assert_eq!(
        picture_size(&written("frame.emf", &emf)).unwrap(),
        (192, 96)
    );
    // MS-WMF 2.3.2.3: the placeable key, the box at byte 6 and its units to the inch at byte 14.
    let mut wmf = vec![0u8; 40];
    wmf[0..4].copy_from_slice(&[0xd7, 0xcd, 0xc6, 0x9a]);
    wmf[10..12].copy_from_slice(&2880i16.to_le_bytes());
    wmf[12..14].copy_from_slice(&1440i16.to_le_bytes());
    wmf[14..16].copy_from_slice(&1440u16.to_le_bytes());
    assert_eq!(
        picture_size(&written("placed.wmf", &wmf)).unwrap(),
        (192, 96)
    );
    let svg = br#"<svg xmlns="http://www.w3.org/2000/svg" width="30" height="20"/>"#;
    assert_eq!(picture_size(&written("drawn.svg", svg)).unwrap(), (30, 20));
}
