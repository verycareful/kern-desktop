// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

//! The system's short date pattern, read from how its locale writes 5 April 2003.

use kern_lib::date_format::pattern_of;

/// April, as the locale names it in full and in short.
const APRIL: [&str; 2] = ["April", "Apr"];

#[test]
fn numeric_dates_give_their_pattern() {
    for (written, pattern) in [
        ("04/05/03", "MM/dd/yy"),
        ("05/04/2003", "dd/MM/yyyy"),
        ("05.04.03", "dd.MM.yy"),
        ("5.4.2003", "d.M.yyyy"),
        ("2003-04-05", "yyyy-MM-dd"),
        ("2003. 04. 05.", "yyyy. MM. dd."),
    ] {
        assert_eq!(
            pattern_of(written, &APRIL).as_deref(),
            Some(pattern),
            "{written}"
        );
    }
}

#[test]
fn words_that_are_not_the_month_are_quoted() {
    assert_eq!(
        pattern_of("2003年04月05日", &["4月"]).as_deref(),
        Some("yyyy'年'MM'月'dd'日'")
    );
}

#[test]
fn a_date_the_pattern_cannot_say_gives_none() {
    for written in [
        "05 Apr 2003",
        "April 5, 2003",
        "٠٥/٠٤/٠٣",
        "05/04",
        "d'05/04/03",
    ] {
        assert_eq!(pattern_of(written, &APRIL), None, "{written}");
    }
}
