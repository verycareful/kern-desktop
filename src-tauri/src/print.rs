// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

//! Printing a presentation: the engine writes it as a PDF in Kern's private staging folder, the
//! desktop's print portal (`org.freedesktop.portal.Print`, over `kernkraft-bus`) shows its dialog
//! and takes the file, and the copy is removed. A desktop with no such portal is said.
//!
//! No window is named to the portal, which then puts its dialog where it likes: a Wayland window
//! has no name another process knows without the compositor's export protocol.

use std::collections::HashMap;
use std::fs::{self, File};
use std::io;
use std::os::fd::AsFd;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

use kernkraft_tauri::{KernkraftExt, WireError, WirePath};
use serde::Serialize;
use serde_json::{json, Map, Value};
use tauri::{Manager, Runtime, WebviewWindow};
use zbus::blocking::fdo::DBusProxy;
use zbus::blocking::{Connection, MessageIterator};
use zbus::message::Type;
use zbus::zvariant::{Fd, OwnedObjectPath, OwnedValue, Value as BusValue};
use zbus::MatchRule;

use crate::compact::CompactState;
use crate::windows::{blocking, io_error, wire_error};

const PORTAL: &str = "org.freedesktop.portal.Desktop";
const PORTAL_PATH: &str = "/org/freedesktop/portal/desktop";
const PRINT: &str = "org.freedesktop.portal.Print";
const REQUEST: &str = "org.freedesktop.portal.Request";

/// The errors a bus gives where nothing provides the Print portal.
const NO_PORTAL: [&str; 4] = [
    "org.freedesktop.DBus.Error.ServiceUnknown",
    "org.freedesktop.DBus.Error.UnknownObject",
    "org.freedesktop.DBus.Error.UnknownInterface",
    "org.freedesktop.DBus.Error.UnknownMethod",
];

/// Numbers this process's requests, so each has a path of its own.
static REQUESTS: AtomicU64 = AtomicU64::new(1);

/// How the person left the print dialog.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum PrintEnd {
    Sent,
    Cancelled,
}

fn no_portal() -> WireError {
    wire_error(
        "NoPrintPortal",
        "nothing on this desktop provides a print dialog (the xdg-desktop-portal Print portal); \
         export the presentation as a PDF and print that",
        None,
    )
}

fn bus_failed(e: impl std::fmt::Display) -> WireError {
    wire_error("Print", format!("the print portal failed: {e}"), None)
}

fn call_failed(e: zbus::Error) -> WireError {
    match &e {
        zbus::Error::MethodError(name, _, _) if NO_PORTAL.contains(&name.as_str()) => no_portal(),
        _ => bus_failed(e),
    }
}

/// Hands `file` to the print portal and waits until its dialog is left.
fn print_file(connection: &Connection, title: &str, file: &File) -> Result<PrintEnd, WireError> {
    let token = format!(
        "kern{}_{}",
        std::process::id(),
        REQUESTS.fetch_add(1, Ordering::Relaxed)
    );
    // The path the portal answers on is known beforehand (Request interface), so the answer is
    // listened for before it can be sent.
    let own = connection
        .unique_name()
        .ok_or_else(|| bus_failed("the bus gave this connection no name"))?;
    let sender = own.trim_start_matches(':').replace('.', "_");
    let expected = format!("{PORTAL_PATH}/request/{sender}/{token}");

    let messages = MessageIterator::from(connection);
    let bus = DBusProxy::new(connection).map_err(bus_failed)?;
    let answers = MatchRule::builder()
        .msg_type(Type::Signal)
        .interface(REQUEST)
        .and_then(|rule| rule.member("Response"))
        .map_err(bus_failed)?
        .build();
    let gone = MatchRule::builder()
        .msg_type(Type::Signal)
        .interface("org.freedesktop.DBus")
        .and_then(|rule| rule.member("NameOwnerChanged"))
        .and_then(|rule| rule.arg(0, PORTAL))
        .map_err(bus_failed)?
        .build();
    for rule in [answers, gone] {
        bus.add_match_rule(rule).map_err(bus_failed)?;
    }

    let options: HashMap<&str, BusValue<'_>> = HashMap::from([
        ("handle_token", BusValue::from(token.as_str())),
        ("modal", BusValue::from(true)),
    ]);
    let handle: OwnedObjectPath = connection
        .call_method(
            Some(PORTAL),
            PORTAL_PATH,
            Some(PRINT),
            "Print",
            &("", title, Fd::from(file.as_fd()), options),
        )
        .map_err(call_failed)?
        .body()
        .deserialize()
        .map_err(bus_failed)?;

    for message in messages {
        let message = message.map_err(bus_failed)?;
        let header = message.header();
        if header.message_type() != Type::Signal {
            continue;
        }
        match header.member().map(|m| m.as_str()) {
            Some("Response")
                if header.path().is_some_and(|path| {
                    path.as_str() == expected || path.as_str() == handle.as_str()
                }) =>
            {
                let (response, _): (u32, HashMap<String, OwnedValue>) =
                    message.body().deserialize().map_err(bus_failed)?;
                // Request::Response: 0 success, 1 cancelled by the user, 2 ended otherwise.
                return match response {
                    0 => Ok(PrintEnd::Sent),
                    1 => Ok(PrintEnd::Cancelled),
                    _ => Err(bus_failed("the print dialog ended without printing")),
                };
            }
            Some("NameOwnerChanged") => {
                let (name, _, new): (String, String, String) =
                    message.body().deserialize().map_err(bus_failed)?;
                if name == PORTAL && new.is_empty() {
                    return Err(bus_failed("it stopped while its dialog was open"));
                }
            }
            _ => {}
        }
    }
    Err(bus_failed("the session bus closed the connection"))
}

/// The copy that is printed, removed when printing is over, however it ended.
struct Copy(PathBuf);

impl Drop for Copy {
    fn drop(&mut self) {
        match fs::remove_file(&self.0) {
            Err(e) if e.kind() != io::ErrorKind::NotFound => {
                // It is in the staging folder, which is emptied when next opened.
                eprintln!(
                    "kern: the print copy {} was not removed: {e}",
                    self.0.display()
                );
            }
            _ => {}
        }
    }
}

/// Has `write` make the copy at `copy`, prints it on the bus `connect` reaches, and removes it.
pub fn print_copy(
    copy: PathBuf,
    title: &str,
    write: impl FnOnce(&Path) -> Result<(), WireError>,
    connect: impl FnOnce() -> Result<Connection, kernkraft_bus::BusError>,
) -> Result<PrintEnd, WireError> {
    let copy = Copy(copy);
    write(&copy.0)?;
    let file = File::open(&copy.0).map_err(|e| io_error(&copy.0, &e))?;
    let connection = connect().map_err(|e| {
        if e.is_absent() {
            no_portal()
        } else {
            bus_failed(e)
        }
    })?;
    print_file(&connection, title, &file)
}

/// The engine's export request for a print: the choice as made, of deck `handle`, to the new
/// file `path`.
pub fn export_request(mut choice: Map<String, Value>, handle: i64, path: &Path) -> Value {
    choice.insert("handle".to_owned(), json!(handle));
    choice.insert("path".to_owned(), json!(WirePath::from(path)));
    choice.insert("replace".to_owned(), json!(false));
    Value::Object(choice)
}

/// Prints the deck `handle` as `choice` lays it out (the fields of the engine's export request
/// but for the handle and the path). `title` names the job.
#[tauri::command]
pub async fn slides_print<R: Runtime>(
    window: WebviewWindow<R>,
    handle: i64,
    choice: Map<String, Value>,
    title: String,
) -> Result<PrintEnd, WireError> {
    blocking(move || {
        let app = window.app_handle();
        let copy = app.state::<CompactState>().scratch_file("pdf")?;
        print_copy(
            copy,
            &title,
            |path| {
                let request = serde_json::from_value(export_request(choice, handle, path))
                    .map_err(|e| wire_error("BadRequest", e.to_string(), None))?;
                app.kernkraft().slides_export_pdf(request).map(drop)
            },
            kernkraft_bus::session,
        )
    })
    .await
}
