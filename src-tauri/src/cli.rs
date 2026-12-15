// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

//! Command-line arguments as paths, and the options.
//!
//! `--version` and `--help`, each alone, print and exit. `--apply-settings FILE`,
//! as the first argument with exactly one more, merges the JSON object in FILE
//! into the settings and exits, with no window (the installer uses it); the
//! other options of the installer and of updates are read the same way.
//! Before the first `--`, any other argument that starts with `-` is refused,
//! so a mistyped option is never opened as a file; after it every argument is
//! a path, so a file of any name still opens (as does `./-name`).
//!
//! The arguments are the ones after the program name, as raw bytes: a file
//! name need not be UTF-8 and must reach the router unchanged. The desktop
//! entry's `%F` (Desktop Entry Specification 1.5, "The Exec key") arrives
//! as plain paths or, from some file managers, as `file:` URIs (RFC 8089,
//! sections 2 and 3: an authority that is empty or `localhost`, a path, and
//! `%XX` escapes decoded as bytes per RFC 3986, section 2.1). A relative
//! path is taken against the working directory of the process that was
//! launched, not the running instance's.

use std::ffi::{OsStr, OsString};
use std::fmt;
use std::os::unix::ffi::{OsStrExt, OsStringExt};
use std::path::{Path, PathBuf};

/// An argument that names no usable path. It is reported to the user, never
/// dropped.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ArgError {
    pub arg: OsString,
    pub reason: String,
}

impl fmt::Display for ArgError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}: {:?}", self.reason, self.arg)
    }
}

/// The paths of a command line, and the arguments that were refused.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct ParsedArgs {
    pub paths: Vec<PathBuf>,
    pub errors: Vec<ArgError>,
}

/// What a launch asks for.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Plan {
    /// No arguments (a lone `--` included): the main window, with a Home
    /// folder tab.
    Home,
    /// Open these.
    Open(ParsedArgs),
    /// Merge the JSON object in this file into the settings, then exit.
    ApplySettings(PathBuf),
    /// Record this version label as the one that last ran, when none is recorded, then
    /// exit.
    RecordPreviousVersion(String),
    /// Print the current settings for the installer's walk, then exit.
    PrintSettings,
    /// Make Kern the default for every type it takes, then exit.
    MakeDefault,
    /// Give back the defaults Kern took the place of, then exit.
    RestoreDefaults,
    /// Print the version label, then exit.
    Version,
    /// Print [`HELP_TEXT`], then exit.
    Help,
    /// The command line is not one Kern takes: say why, then exit.
    Usage(String),
}

/// The option that prints the version label.
pub const VERSION: &str = "--version";

/// The option that prints [`HELP_TEXT`].
pub const HELP: &str = "--help";

/// What `kern --help` prints.
pub const HELP_TEXT: &str = "\
Usage: kern [PATH]...
Opens each PATH in Kern: a folder in a folder tab, a text file or a PDF in the
editor, and any other file in its default application. With no PATH, Kern opens
your Home folder, or brings forward the window that is open.

Options:
  --help     Print this help and exit.
  --version  Print the version and exit.
  --         Take every argument after it as a path, also one that starts with -.
";

/// The option that applies a settings patch from a file.
pub const APPLY_SETTINGS: &str = "--apply-settings";

/// The option an update uses to say which version it replaced.
pub const RECORD_PREVIOUS_VERSION: &str = "--record-previous-version";

/// The option an update reads the current settings with.
pub const PRINT_SETTINGS: &str = "--print-settings";

/// The option that makes Kern the default for every type it takes.
pub const MAKE_DEFAULT: &str = "--make-default";

/// The option the uninstaller gives the earlier defaults back with.
pub const RESTORE_DEFAULTS: &str = "--restore-defaults";

/// Decides what a command line asks for. Every argument but the first `--`
/// gives a path or an error, so a command line that gives neither had no
/// arguments.
pub fn plan(argv: &[OsString], cwd: &Path) -> Plan {
    if argv
        .first()
        .is_some_and(|a| a.as_bytes() == APPLY_SETTINGS.as_bytes())
    {
        return apply_settings_plan(argv, cwd);
    }
    if argv
        .first()
        .is_some_and(|a| a.as_bytes() == RECORD_PREVIOUS_VERSION.as_bytes())
    {
        return record_previous_version_plan(argv);
    }
    for (option, planned) in [
        (PRINT_SETTINGS, Plan::PrintSettings),
        (MAKE_DEFAULT, Plan::MakeDefault),
        (RESTORE_DEFAULTS, Plan::RestoreDefaults),
    ] {
        if argv
            .first()
            .is_some_and(|a| a.as_bytes() == option.as_bytes())
        {
            return match argv {
                [_] => planned,
                _ => refused(&argv[0], &format!("{option} takes no argument")),
            };
        }
    }
    if let Some(planned) = option_plan(argv) {
        return planned;
    }
    let parsed = parse_args_report(argv, cwd);
    if parsed.paths.is_empty() && parsed.errors.is_empty() {
        Plan::Home
    } else {
        Plan::Open(parsed)
    }
}

/// The options that are taken only as the first argument (see [`plan`]).
const FIRST_ONLY: [&str; 5] = [
    APPLY_SETTINGS,
    RECORD_PREVIOUS_VERSION,
    PRINT_SETTINGS,
    MAKE_DEFAULT,
    RESTORE_DEFAULTS,
];

/// The plan for the first argument before `--` that starts with `-`, if there is one:
/// `--version` or `--help` given alone, or why the command line is refused.
fn option_plan(argv: &[OsString]) -> Option<Plan> {
    let arg = argv
        .iter()
        .take_while(|a| a.as_bytes() != b"--")
        .find(|a| a.as_bytes().starts_with(b"-"))?;
    let words = arg.to_string_lossy();
    let alone = argv.len() == 1;
    Some(match words.as_ref() {
        VERSION if alone => Plan::Version,
        HELP if alone => Plan::Help,
        VERSION | HELP => Plan::Usage(format!("{words} takes no other argument")),
        option if FIRST_ONLY.contains(&option) => {
            Plan::Usage(format!("{option} must be the first argument"))
        }
        _ => Plan::Usage(format!("unknown option {words}")),
    })
}

/// `--record-previous-version` takes exactly one version label.
fn record_previous_version_plan(argv: &[OsString]) -> Plan {
    match argv {
        [_, label] => match label.to_str() {
            Some(label) => Plan::RecordPreviousVersion(label.to_owned()),
            None => refused(label, "not a version label"),
        },
        [first] => refused(first, "--record-previous-version needs a version label"),
        _ => refused(
            &argv[0],
            "--record-previous-version takes exactly one version label",
        ),
    }
}

/// A launch that only reports `reason` about `arg`.
fn refused(arg: &OsString, reason: &str) -> Plan {
    Plan::Open(ParsedArgs {
        paths: Vec::new(),
        errors: vec![ArgError {
            arg: arg.clone(),
            reason: reason.to_owned(),
        }],
    })
}

/// `--apply-settings` takes exactly one file, a path like any argument.
fn apply_settings_plan(argv: &[OsString], cwd: &Path) -> Plan {
    match argv {
        [_, file] => match one(file, cwd) {
            Ok(p) => Plan::ApplySettings(p),
            Err(reason) => refused(file, &reason),
        },
        [first] => refused(first, "--apply-settings needs the settings file"),
        _ => refused(&argv[0], "--apply-settings takes exactly one file"),
    }
}

/// The paths of `argv` (the arguments without the program name). Arguments
/// that cannot be paths are left out; [`parse_args_report`] returns them
/// too, and is what the application uses. A lone `--` is skipped.
pub fn parse_args(argv: &[OsString], cwd: &Path) -> Vec<PathBuf> {
    parse_args_report(argv, cwd).paths
}

/// Like [`parse_args`], keeping the refused arguments.
pub fn parse_args_report(argv: &[OsString], cwd: &Path) -> ParsedArgs {
    let mut out = ParsedArgs::default();
    let mut options_ended = false;
    for arg in argv {
        // The first `--` ends the options; a later one is a path.
        if !options_ended && arg.as_bytes() == b"--" {
            options_ended = true;
            continue;
        }
        match one(arg, cwd) {
            Ok(p) => out.paths.push(p),
            Err(reason) => out.errors.push(ArgError {
                arg: arg.clone(),
                reason,
            }),
        }
    }
    out
}

/// The path of a `file://` URI, decoded as for a command-line argument.
/// Only the `file` scheme with an authority part is taken (RFC 8089,
/// section 2): the host must be empty or `localhost`. Anything else, such
/// as `file:/x`, another scheme or a plain path, is refused with the
/// reason.
pub fn file_uri_path(uri: &OsStr) -> Result<PathBuf, String> {
    let bytes = uri.as_bytes();
    if bytes.len() < 7 || !bytes[..7].eq_ignore_ascii_case(b"file://") {
        return Err("not a file:// URI".to_owned());
    }
    let path = PathBuf::from(OsString::from_vec(file_uri(bytes)?));
    if path.as_os_str().as_bytes().contains(&0) {
        return Err("path contains a NUL byte".to_owned());
    }
    Ok(path.components().collect())
}

/// The `file://` URI of an absolute path: every byte outside the unreserved
/// set (RFC 3986, section 2.3: letters, digits, `-`, `.`, `_`, `~`) and the
/// separator `/` is written `%XX` with upper-case hex (section 2.1). It works
/// on bytes, so a name that is not UTF-8 is exact, and
/// [`file_uri_path`] reads it back.
pub fn file_uri_encode(path: &Path) -> String {
    const HEX: &[u8; 16] = b"0123456789ABCDEF";
    let mut out = String::from("file://");
    for &b in path.as_os_str().as_bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'.' | b'_' | b'~' | b'/') {
            out.push(char::from(b));
        } else {
            out.push('%');
            out.push(char::from(HEX[usize::from(b >> 4)]));
            out.push(char::from(HEX[usize::from(b & 0xF)]));
        }
    }
    out
}

fn one(arg: &OsStr, cwd: &Path) -> Result<PathBuf, String> {
    let bytes = arg.as_bytes();
    if bytes.is_empty() {
        return Err("empty path".to_owned());
    }
    let path = if has_file_scheme(bytes) {
        PathBuf::from(OsString::from_vec(file_uri(bytes)?))
    } else if Path::new(arg).is_absolute() {
        PathBuf::from(arg)
    } else if cwd.is_absolute() {
        cwd.join(arg)
    } else {
        return Err("relative path, and the launching directory is unknown".to_owned());
    };
    if path.as_os_str().as_bytes().contains(&0) {
        return Err("path contains a NUL byte".to_owned());
    }
    // `.` components go; `..` stays, as resolving it textually would be
    // wrong across a symlink.
    Ok(path.components().collect())
}

fn has_file_scheme(b: &[u8]) -> bool {
    b.len() >= 5 && b[..5].eq_ignore_ascii_case(b"file:")
}

fn file_uri(b: &[u8]) -> Result<Vec<u8>, String> {
    let mut rest = &b[5..];
    if rest.starts_with(b"//") {
        let after = &rest[2..];
        let end = after.iter().position(|&c| c == b'/').unwrap_or(after.len());
        let host = &after[..end];
        if !(host.is_empty() || host.eq_ignore_ascii_case(b"localhost")) {
            return Err(format!(
                "file URI names another host ({}), which cannot be opened",
                String::from_utf8_lossy(host)
            ));
        }
        rest = &after[end..];
    }
    if !rest.starts_with(b"/") {
        return Err("file URI has no absolute path".to_owned());
    }
    // `?` and `#` begin a query and a fragment; a file name holding them
    // has them escaped.
    let end = rest
        .iter()
        .position(|&c| c == b'?' || c == b'#')
        .unwrap_or(rest.len());
    let path = &rest[..end];
    // An escaped `/` is data inside a segment, not a separator (RFC 3986,
    // sections 2.2 and 3.3), and a file name cannot hold one.
    if path
        .split(|&c| c == b'/')
        .any(|seg| percent_decode(seg).contains(&b'/'))
    {
        return Err("file URI has an escaped slash inside a name".to_owned());
    }
    Ok(percent_decode(&remove_dot_segments(path)))
}

/// The segment with each `%2E` or `%2e` as ".".
fn decode_dots(seg: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(seg.len());
    let mut i = 0;
    while i < seg.len() {
        if seg[i..].len() >= 3 && seg[i] == b'%' && seg[i + 1] == b'2' && seg[i + 2] | 0x20 == b'e'
        {
            out.push(b'.');
            i += 3;
        } else {
            out.push(seg[i]);
            i += 1;
        }
    }
    out
}

/// RFC 3986 section 5.2.4 on an absolute path: `.` segments go and `..`
/// removes the segment before it (never the root).
fn remove_dot_segments(path: &[u8]) -> Vec<u8> {
    let mut out: Vec<&[u8]> = Vec::new();
    let mut segs = path.split(|&c| c == b'/').skip(1).peekable();
    let mut trailing = false;
    while let Some(seg) = segs.next() {
        let last = segs.peek().is_none();
        // `%2E` is the unreserved "." (RFC 3986 section 6.2.2.2).
        let plain = decode_dots(seg);
        match plain.as_slice() {
            b"." => trailing = last,
            b".." => {
                out.pop();
                trailing = last;
            }
            _ => {
                out.push(seg);
                trailing = false;
            }
        }
    }
    let mut r = Vec::with_capacity(path.len());
    for s in &out {
        r.push(b'/');
        r.extend_from_slice(s);
    }
    if r.is_empty() || trailing {
        r.push(b'/');
    }
    r
}

/// `%XX` becomes that byte; a `%` not followed by two hex digits stays as it
/// is.
fn percent_decode(b: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        let hex = |c: u8| char::from(c).to_digit(16);
        if b[i] == b'%' {
            if let (Some(h), Some(l)) = (
                b.get(i + 1).copied().and_then(hex),
                b.get(i + 2).copied().and_then(hex),
            ) {
                // Both digits are below 16, so the byte fits.
                out.push((h * 16 + l) as u8);
                i += 3;
                continue;
            }
        }
        out.push(b[i]);
        i += 1;
    }
    out
}
