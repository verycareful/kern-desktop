// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

//! The language spelling is checked in until the user picks one: the system's, where there is a
//! dictionary for it, else British English. The choice is never written down, so it follows the
//! system until the user makes one.

use std::ffi::OsString;

/// Bundled with Kern, so it is always there.
pub const FALLBACK: &str = "en-GB";

/// The variables that name the locale of messages, the first set one winning (POSIX, XBD 8.2).
const LOCALE_VARIABLES: [&str; 3] = ["LC_ALL", "LC_MESSAGES", "LANG"];

/// The tag to check spelling in, given the environment and the tags of the dictionaries there
/// are, such as `en-GB` or `de-DE-frami`.
pub fn starting_language(
    var: impl Fn(&str) -> Option<OsString>,
    dictionaries: &[String],
) -> String {
    let locale = LOCALE_VARIABLES
        .iter()
        .filter_map(|name| var(name))
        .find(|value| !value.is_empty())
        .and_then(|value| value.into_string().ok());
    locale
        .and_then(|locale| tag_of(&locale))
        .filter(|tag| dictionaries.iter().any(|d| covers(d, tag)))
        .unwrap_or_else(|| FALLBACK.to_owned())
}

/// The language tag of a locale name `language[_TERRITORY][.codeset][@modifier]`; `None` for
/// the C and POSIX locales, which name no language.
fn tag_of(locale: &str) -> Option<String> {
    let name = locale.split(['.', '@']).next()?;
    if name == "C" || name == "POSIX" || name.is_empty() {
        return None;
    }
    Some(name.replace('_', "-"))
}

/// Whether the checker takes the dictionary `dictionary` for `tag`: a tag naming a language
/// alone takes any dictionary of it, and one naming a territory too needs the same language,
/// script and territory, as kernkraft-spell chooses.
fn covers(dictionary: &str, tag: &str) -> bool {
    let wanted: Vec<&str> = tag.split('-').collect();
    let have: Vec<&str> = dictionary.split('-').collect();
    let same = |a: &str, b: &str| a.eq_ignore_ascii_case(b);
    if wanted.len() == 1 {
        return same(wanted[0], have[0]);
    }
    // The language, a script (four letters) and a territory (two letters or three digits),
    // without the variants a file name may add (RFC 5646, 2.1).
    let mut end = 1;
    if have.get(end).is_some_and(|p| p.len() == 4) {
        end += 1;
    }
    if have
        .get(end)
        .is_some_and(|p| p.len() == 2 || (p.len() == 3 && p.bytes().all(|b| b.is_ascii_digit())))
    {
        end += 1;
    }
    let main = &have[..end.min(have.len())];
    main.len() == wanted.len() && main.iter().zip(&wanted).all(|(a, b)| same(a, b))
}
