// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

//! Which screen a slide show covers.

use kern_lib::show::show_screen;

#[test]
fn the_show_takes_a_screen_other_than_the_persons_own() {
    assert_eq!(show_screen(2, 0), 1);
    assert_eq!(show_screen(3, 1), 0);
}

#[test]
fn unplugging_the_screen_keeps_the_show() {
    // With one screen left the show is on it, wherever the primary was.
    assert_eq!(show_screen(1, 0), 0);
    assert_eq!(show_screen(1, 1), 0);
    assert_eq!(show_screen(0, 0), 0);
}
