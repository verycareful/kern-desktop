// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

//! Which screen a slide show covers.

use kern_lib::show::screens;

#[test]
fn the_show_takes_the_other_screen_and_swapping_changes_them_round() {
    assert_eq!(screens(2, 0, false), (1, Some(0)));
    assert_eq!(screens(2, 0, true), (0, Some(1)));
    assert_eq!(screens(3, 1, false), (0, Some(1)));
}

#[test]
fn unplugging_the_screen_keeps_the_show() {
    // With one screen left the show is on it, whichever way round they were.
    assert_eq!(screens(1, 0, false), (0, None));
    assert_eq!(screens(1, 0, true), (0, None));
    assert_eq!(screens(0, 0, false), (0, None));
}

#[test]
fn a_clip_is_served_by_range_and_never_past_its_end() {
    use kern_lib::media::range;
    assert_eq!(range("bytes=0-", 10), Some((0, 9)));
    assert_eq!(range("bytes=4-6", 10), Some((4, 6)));
    assert_eq!(range("bytes=8-100", 10), Some((8, 9)));
    assert_eq!(range("bytes=-3", 10), Some((7, 9)));
    assert_eq!(range("bytes=10-", 10), None);
    assert_eq!(range("bytes=0-", 0), None);
    assert_eq!(range("items=0-1", 10), None);
    assert_eq!(range("bytes=0-", 9_000_000), Some((0, 2 * 1024 * 1024 - 1)));
}
