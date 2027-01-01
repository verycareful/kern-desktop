// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

//! The system's short date pattern, which a chart's dates follow as they do in a spreadsheet.
//! The locale writes it its own way (`LC_TIME`), so it is read from how 5 April 2003 comes out,
//! a day, month and year that cannot be taken for one another.

use gtk::glib::DateTime;

/// The year, month and day of the date written to read the pattern from.
const SAMPLE: (i32, i32, i32) = (2003, 4, 5);

/// How each part of the sample can be written, longest first so that none is read inside
/// another, with its letters in a pattern.
const PARTS: [(&str, &str); 6] = [
    ("2003", "yyyy"),
    ("05", "dd"),
    ("04", "MM"),
    ("03", "yy"),
    ("5", "d"),
    ("4", "M"),
];

/// The pattern that writes the sample as `written`, in `d`, `M`, `y`, separators and `'quoted'`
/// words; `None` where it names the month in words (one of `month_names`) or writes what the
/// letters cannot say.
pub fn pattern_of(written: &str, month_names: &[&str]) -> Option<String> {
    // A month written as a number and a word (Japanese "4月") is read as its number below.
    let named = month_names
        .iter()
        .any(|m| !m.is_empty() && !m.chars().any(char::is_numeric) && written.contains(m));
    if named || written.contains('\'') {
        return None;
    }
    let mut pattern = String::new();
    let mut words = String::new();
    let mut found = [false; 3];
    let mut rest = written;
    while let Some(c) = rest.chars().next() {
        if let Some((text, letters)) = PARTS.iter().find(|(t, _)| rest.starts_with(t)) {
            quote(&mut pattern, &mut words);
            pattern.push_str(letters);
            let which = match letters.as_bytes()[0] {
                b'y' => 0,
                b'M' => 1,
                _ => 2,
            };
            found[which] = true;
            rest = &rest[text.len()..];
            continue;
        }
        if c.is_numeric() {
            return None;
        }
        if c.is_alphabetic() {
            words.push(c);
        } else {
            quote(&mut pattern, &mut words);
            pattern.push(c);
        }
        rest = &rest[c.len_utf8()..];
    }
    quote(&mut pattern, &mut words);
    found.iter().all(|&f| f).then_some(pattern)
}

/// Moves the letters gathered into the pattern, quoted so that they stand for themselves.
fn quote(pattern: &mut String, words: &mut String) {
    if !words.is_empty() {
        pattern.push('\'');
        pattern.push_str(words);
        pattern.push('\'');
        words.clear();
    }
}

/// The system's short date pattern; `None` where the locale's date is not all in numbers.
#[tauri::command]
pub fn system_date_format() -> Option<String> {
    let (year, month, day) = SAMPLE;
    let sample = DateTime::from_utc(year, month, day, 12, 0, 0.0).ok()?;
    let format = |f: &str| sample.format(f).ok().map(|s| s.to_string());
    let (full, short) = (format("%B")?, format("%b")?);
    pattern_of(&format("%x")?, &[&full, &short])
}
