// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

//! The file that lets the session bus start Kern for another application's "Show in
//! folder" (filemanager1.rs) when Kern is not running, kept while Kern is the person's
//! default file manager.
//!
//! The bus starts a service that has no owner from a service file named after it in a
//! `dbus-1/services` folder of the XDG data directories, the person's own first (D-Bus
//! Specification, "Message Bus Starting Services (Activation)"). Other file managers ship one
//! for the same name in the system's folders, so the person's own file decides. It is written
//! when Kern is made the default for folders and taken away when another application is, or
//! when the defaults are given back. A file there that Kern did not write is never changed or
//! removed: one that is there already is reported, and Kern is still the default for folders.
//!
//! `Exec` is the program of Kern's desktop entry as an absolute path, since the bus searches
//! no `PATH`: the installer's launcher, which stays the same across updates.
//!
//! A running bus may not see the change by itself: dbus-broker does not watch a services
//! folder that was not there when it started. So the bus is asked to read its service files
//! again after each change ([`reload_bus`]).

use std::ffi::{OsStr, OsString};
use std::fs::{self, File};
use std::io::{ErrorKind, Read};
use std::os::unix::ffi::OsStrExt;
use std::path::{Path, PathBuf};

use kernkraft_fs::{write_bytes_atomic, BaseDirs, Expect, FileStamp};
use kernkraft_tauri::WireError;
use kernkraft_xdg_apps::{expand_exec, AppRegistry, Targets};

use crate::filemanager1::BUS_NAME;
use crate::handled::KERN_DESKTOP_ID as KERN;
use crate::windows::wire_error;

/// The first line of the file Kern writes, by which it knows the file as its own.
const MARKER: &str = "# Written by Kern while it is the default file manager.";

/// Where the person's service file for [`BUS_NAME`] is.
pub fn service_path(base: &BaseDirs) -> PathBuf {
    base.data
        .join("dbus-1/services")
        .join(format!("{BUS_NAME}.service"))
}

/// The program Kern's desktop entry starts, as an absolute path: the first word of its
/// `Exec`, looked up in `search` (a `PATH` value) when it names no folder. `None` when the
/// entry is not installed, its `Exec` cannot be read, or the program is not a file there.
pub fn launcher(registry: &AppRegistry, search: Option<&OsStr>) -> Option<PathBuf> {
    let entry = registry.get(KERN)?;
    let argv = expand_exec(entry, Targets::Files(&[])).ok()?;
    let program = PathBuf::from(argv.first()?.first()?);
    if program.as_os_str().as_bytes().contains(&b'/') {
        return (program.is_absolute() && program.is_file()).then_some(program);
    }
    std::env::split_paths(search?)
        .filter(|dir| dir.is_absolute())
        .map(|dir| dir.join(&program))
        .find(|candidate| candidate.is_file())
}

/// The file's text for `program`. `Exec` is split by the bus as a shell would: the path is
/// double-quoted, with the characters special inside double quotes escaped.
fn contents(program: &Path) -> Vec<u8> {
    let mut quoted = Vec::from(b"\"".as_slice());
    for &b in program.as_os_str().as_bytes() {
        if matches!(b, b'"' | b'\\' | b'$' | b'`') {
            quoted.push(b'\\');
        }
        quoted.push(b);
    }
    quoted.push(b'"');
    let mut out = format!("{MARKER}\n[D-BUS Service]\nName={BUS_NAME}\nExec=").into_bytes();
    out.extend(quoted);
    out.push(b'\n');
    out
}

/// The file at `path` as it is now, read through one handle: its stamp and its bytes. `None`
/// when there is none.
fn current(path: &Path) -> Result<Option<(FileStamp, Vec<u8>)>, WireError> {
    let failed =
        |e: std::io::Error| wire_error("Io", format!("{}: {e}", path.display()), Some(path));
    let mut file = match File::open(path) {
        Ok(file) => file,
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(failed(e)),
    };
    let meta = file.metadata().map_err(failed)?;
    let stamp = FileStamp::from_metadata(path, &meta)
        .map_err(|e| wire_error("Io", e.to_string(), Some(path)))?;
    let mut bytes = Vec::new();
    file.read_to_end(&mut bytes).map_err(failed)?;
    Ok(Some((stamp, bytes)))
}

fn is_kerns(bytes: &[u8]) -> bool {
    bytes.starts_with(MARKER.as_bytes())
}

/// Writes the service file for Kern's launcher, or brings Kern's file up to date. Refused,
/// with nothing written, when a file Kern did not write is there or the launcher is not found.
/// Answers whether the file changed.
pub fn write(
    base: &BaseDirs,
    registry: &AppRegistry,
    search: Option<&OsStr>,
) -> Result<bool, WireError> {
    let path = service_path(base);
    let program = launcher(registry, search).ok_or_else(|| {
        wire_error(
            "NoLauncher",
            "Kern's desktop entry names no program that can be found",
            None,
        )
    })?;
    let want = contents(&program);
    let found = current(&path)?;
    let expect = match &found {
        None => Expect::Nothing,
        Some((_, bytes)) if !is_kerns(bytes) => {
            return Err(wire_error(
                "NotKerns",
                format!(
                    "{} was not written by Kern and is left as it is",
                    path.display()
                ),
                Some(&path),
            ))
        }
        Some((_, bytes)) if *bytes == want => return Ok(false),
        Some((stamp, _)) => Expect::Unchanged(stamp),
    };
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir)
            .map_err(|e| wire_error("Io", format!("{}: {e}", dir.display()), Some(dir)))?;
    }
    write_bytes_atomic(&path, expect, &want)
        .map(|_| true)
        .map_err(|e| wire_error("Io", e.to_string(), Some(&path)))
}

/// Removes the service file if Kern wrote it. Answers whether there was one to remove.
pub fn remove(base: &BaseDirs) -> Result<bool, WireError> {
    let path = service_path(base);
    match current(&path)? {
        Some((_, bytes)) if is_kerns(&bytes) => match fs::remove_file(&path) {
            Ok(()) => Ok(true),
            Err(e) if e.kind() == ErrorKind::NotFound => Ok(false),
            Err(e) => Err(wire_error(
                "Io",
                format!("{}: {e}", path.display()),
                Some(&path),
            )),
        },
        _ => Ok(false),
    }
}

/// Asks the session bus to read its service files again (D-Bus Specification,
/// `org.freedesktop.DBus.ReloadConfig`). With no session bus running there is nothing to ask:
/// the next one reads the files as it starts.
pub fn reload_bus() -> Result<(), WireError> {
    let failed = |e: String| {
        wire_error(
            "Bus",
            format!("the session bus could not be asked to read its service files again, so this takes effect at the next login: {e}"),
            None,
        )
    };
    let conn = match kernkraft_bus::session() {
        Ok(conn) => conn,
        Err(e) if e.is_absent() => return Ok(()),
        Err(e) => return Err(failed(e.to_string())),
    };
    conn.call_method(
        Some("org.freedesktop.DBus"),
        "/org/freedesktop/DBus",
        Some("org.freedesktop.DBus"),
        "ReloadConfig",
        &(),
    )
    .map(|_| ())
    .map_err(|e| failed(e.to_string()))
}

/// The `PATH` of this process.
pub fn own_search() -> Option<OsString> {
    std::env::var_os("PATH")
}
