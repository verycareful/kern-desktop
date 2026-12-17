// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

//! A running dbus-broker learns of a service file in a folder that was not there when it started, once
//! it is asked to read its files again. On a bus of its own, with its own XDG tree, so the
//! session's bus is never asked. Skipped, with the reason printed, where dbus-broker or
//! systemd-socket-activate, which hands it its socket, is missing: dbus-daemon notices the folder
//! by itself. One test alone in this file, since it sets the environment.

use std::fs;
use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant};

use kern_lib::fm_service::reload_bus;

/// The bus, ended with the test.
struct Bus(Child);

impl Drop for Bus {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

fn can_start(name: &str) -> bool {
    let names: Vec<String> = kernkraft_bus::session()
        .unwrap()
        .call_method(
            Some("org.freedesktop.DBus"),
            "/org/freedesktop/DBus",
            Some("org.freedesktop.DBus"),
            "ListActivatableNames",
            &(),
        )
        .unwrap()
        .body()
        .deserialize()
        .unwrap();
    names.iter().any(|n| n == name)
}

#[test]
fn a_running_dbus_broker_reads_a_new_services_folder_when_asked() {
    let tmp = tempfile::tempdir().unwrap();
    let data = tmp.path().join("data");
    fs::create_dir(&data).unwrap();
    for program in ["dbus-broker-launch", "systemd-socket-activate"] {
        if Command::new(program)
            .arg("--version")
            .stdout(Stdio::null())
            .status()
            .is_err()
        {
            eprintln!("skipped: no {program}");
            return;
        }
    }
    // The launcher asks the session's own bus for systemd, which it needs only to start a service.
    if let Err(e) = kernkraft_bus::session() {
        eprintln!("skipped: no session bus: {e}");
        return;
    }
    let socket = tmp.path().join("bus");
    let bus = Bus(Command::new("systemd-socket-activate")
        .args(["-E", "XDG_DATA_HOME", "-E", "XDG_DATA_DIRS"])
        .args(["-E", "XDG_RUNTIME_DIR", "-E", "DBUS_SESSION_BUS_ADDRESS"])
        .arg("-l")
        .arg(&socket)
        .args(["dbus-broker-launch", "--scope", "user"])
        .env("XDG_DATA_HOME", &data)
        .env("XDG_DATA_DIRS", tmp.path().join("system"))
        .spawn()
        .unwrap());
    let started = Instant::now();
    while !socket.exists() {
        assert!(started.elapsed() < Duration::from_secs(5), "no socket");
        std::thread::sleep(Duration::from_millis(20));
    }
    std::env::set_var(
        "DBUS_SESSION_BUS_ADDRESS",
        format!("unix:path={}", socket.display()),
    );

    let name = "io.github.verycareful.kern.TestService";
    // The first connection starts the bus, with no services folder yet.
    assert!(!can_start(name));
    let services = data.join("dbus-1/services");
    fs::create_dir_all(&services).unwrap();
    fs::write(
        services.join(format!("{name}.service")),
        format!("[D-BUS Service]\nName={name}\nExec=/bin/true\n"),
    )
    .unwrap();
    assert!(!can_start(name));

    reload_bus().unwrap();
    let asked = Instant::now();
    while !can_start(name) {
        assert!(asked.elapsed() < Duration::from_secs(5), "never read");
        std::thread::sleep(Duration::from_millis(20));
    }

    // With the bus gone and no address for another, there is nothing to ask and nothing fails.
    drop(bus);
    std::env::remove_var("DBUS_SESSION_BUS_ADDRESS");
    std::env::set_var("XDG_RUNTIME_DIR", &data);
    reload_bus().unwrap();
}
