// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

//! The language spelling starts in, from the locale variables and the dictionaries there are.

use std::ffi::OsString;

use kern_lib::spelling_language::starting_language;

const DICTIONARIES: [&str; 4] = ["en-GB", "en-US", "de-DE-frami", "sr-Latn-RS"];

fn starting(vars: &[(&str, &str)]) -> String {
    let vars: Vec<(String, OsString)> = vars
        .iter()
        .map(|(k, v)| ((*k).to_owned(), OsString::from(v)))
        .collect();
    let tags: Vec<String> = DICTIONARIES.iter().map(|t| (*t).to_owned()).collect();
    starting_language(
        |name| vars.iter().find(|(k, _)| k == name).map(|(_, v)| v.clone()),
        &tags,
    )
}

#[test]
fn the_system_language_is_taken_where_there_is_a_dictionary_for_it() {
    assert_eq!(starting(&[("LANG", "en_US.UTF-8")]), "en-US");
    assert_eq!(starting(&[("LANG", "de_DE.UTF-8@euro")]), "de-DE");
    assert_eq!(starting(&[("LANG", "de")]), "de");
}

#[test]
fn a_language_without_a_dictionary_starts_in_british_english() {
    for locale in ["en_IN.UTF-8", "fr_FR.UTF-8", "de_AT", "sr_RS@latin", "fr"] {
        assert_eq!(starting(&[("LANG", locale)]), "en-GB", "{locale}");
    }
}

#[test]
fn a_locale_that_names_no_language_starts_in_british_english() {
    for locale in ["C", "POSIX", "C.UTF-8", ""] {
        assert_eq!(starting(&[("LANG", locale)]), "en-GB", "{locale:?}");
    }
    assert_eq!(starting(&[]), "en-GB");
}

#[test]
fn lc_all_then_lc_messages_then_lang_name_the_language() {
    let all = [
        ("LC_ALL", "de_DE"),
        ("LC_MESSAGES", "en_US"),
        ("LANG", "en_GB"),
    ];
    assert_eq!(starting(&all), "de-DE");
    assert_eq!(starting(&all[1..]), "en-US");
    assert_eq!(starting(&[("LC_ALL", ""), ("LANG", "en_US")]), "en-US");
}
