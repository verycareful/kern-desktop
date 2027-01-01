// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

//! Printing against a print portal of the test's own, on a bus of its own, so the session's
//! desktop is never asked. Skipped, with the reason printed, where dbus-daemon is missing.

use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{BufRead, BufReader, Read};
use std::process::{Child, Command, Stdio};
use std::sync::mpsc;
use std::thread;

use kern_lib::print::{print_copy, PrintEnd};
use zbus::blocking::connection::Builder;
use zbus::blocking::Connection;
use zbus::message::Header;
use zbus::zvariant::{OwnedFd, OwnedObjectPath, OwnedValue, Value};

/// A bus, ended with the test.
struct Bus {
    daemon: Child,
    address: String,
}

impl Drop for Bus {
    fn drop(&mut self) {
        let _ = self.daemon.kill();
        let _ = self.daemon.wait();
    }
}

impl Bus {
    fn start() -> Option<Bus> {
        let daemon = Command::new("dbus-daemon")
            .args(["--session", "--nofork", "--print-address=1"])
            .stdout(Stdio::piped())
            .spawn();
        let mut daemon = match daemon {
            Ok(daemon) => daemon,
            Err(e) => {
                eprintln!("skipped: no dbus-daemon ({e})");
                return None;
            }
        };
        let mut address = String::new();
        BufReader::new(daemon.stdout.take().unwrap())
            .read_line(&mut address)
            .unwrap();
        Some(Bus {
            daemon,
            address: address.trim().to_owned(),
        })
    }

    fn connect(&self) -> Result<Connection, kernkraft_bus::BusError> {
        Ok(Builder::address(self.address.as_str())
            .unwrap()
            .build()
            .unwrap())
    }
}

/// What the portal was asked: the title and the bytes of the file it was handed.
struct Asked {
    title: String,
    bytes: Vec<u8>,
    sender: String,
    request: String,
}

struct FakePrint(mpsc::Sender<Asked>);

#[zbus::interface(name = "org.freedesktop.portal.Print")]
impl FakePrint {
    fn print(
        &self,
        _parent_window: &str,
        title: &str,
        fd: OwnedFd,
        options: HashMap<String, OwnedValue>,
        #[zbus(header)] header: Header<'_>,
    ) -> OwnedObjectPath {
        let token: String = options["handle_token"]
            .try_clone()
            .unwrap()
            .try_into()
            .unwrap();
        let sender = header.sender().unwrap().to_string();
        let request = format!(
            "/org/freedesktop/portal/desktop/request/{}/{token}",
            sender.trim_start_matches(':').replace('.', "_")
        );
        let mut bytes = Vec::new();
        File::from(std::os::fd::OwnedFd::from(fd))
            .read_to_end(&mut bytes)
            .unwrap();
        self.0
            .send(Asked {
                title: title.to_owned(),
                bytes,
                sender,
                request: request.clone(),
            })
            .unwrap();
        OwnedObjectPath::try_from(request).unwrap()
    }
}

/// A portal on `bus` that leaves its dialog with `response`; what it was asked is passed on.
fn portal(bus: &Bus, response: u32) -> mpsc::Receiver<(String, Vec<u8>)> {
    let (asked, taken) = mpsc::channel::<Asked>();
    let (seen, result) = mpsc::channel();
    let connection = Builder::address(bus.address.as_str())
        .unwrap()
        .name("org.freedesktop.portal.Desktop")
        .unwrap()
        .serve_at("/org/freedesktop/portal/desktop", FakePrint(asked))
        .unwrap()
        .build()
        .unwrap();
    thread::spawn(move || {
        for asked in taken {
            connection
                .emit_signal(
                    Some(asked.sender.as_str()),
                    asked.request.as_str(),
                    "org.freedesktop.portal.Request",
                    "Response",
                    &(response, HashMap::<&str, Value<'_>>::new()),
                )
                .unwrap();
            seen.send((asked.title, asked.bytes)).unwrap();
        }
    });
    result
}

#[test]
fn the_print_copy_is_deleted_after() {
    for (response, end) in [(0, PrintEnd::Sent), (1, PrintEnd::Cancelled)] {
        let Some(bus) = Bus::start() else { return };
        let asked = portal(&bus, response);
        let dir = tempfile::tempdir().unwrap();
        let copy = dir.path().join("1.pdf");
        let answer = print_copy(
            copy.clone(),
            "talk.pptx",
            |path| {
                fs::write(path, b"%PDF the slides").unwrap();
                Ok(())
            },
            || bus.connect(),
        );
        assert_eq!(answer.unwrap(), end);
        assert!(!copy.exists(), "{response}");
        let (title, bytes) = asked.recv().unwrap();
        assert_eq!(title, "talk.pptx");
        assert_eq!(bytes, b"%PDF the slides");
    }
}

#[test]
fn a_dialog_that_ends_otherwise_is_an_error_and_leaves_no_copy() {
    let Some(bus) = Bus::start() else { return };
    let _asked = portal(&bus, 2);
    let dir = tempfile::tempdir().unwrap();
    let copy = dir.path().join("1.pdf");
    let answer = print_copy(
        copy.clone(),
        "talk.pptx",
        |path| {
            fs::write(path, b"%PDF").unwrap();
            Ok(())
        },
        || bus.connect(),
    );
    assert!(answer.unwrap_err().message.contains("without printing"));
    assert!(!copy.exists());
}

#[test]
fn a_desktop_with_no_print_portal_is_said_and_leaves_no_copy() {
    let Some(bus) = Bus::start() else { return };
    let dir = tempfile::tempdir().unwrap();
    let copy = dir.path().join("1.pdf");
    let answer = print_copy(
        copy.clone(),
        "talk.pptx",
        |path| {
            fs::write(path, b"%PDF").unwrap();
            Ok(())
        },
        || bus.connect(),
    );
    assert_eq!(answer.unwrap_err().kind, "NoPrintPortal");
    assert!(!copy.exists());
}
