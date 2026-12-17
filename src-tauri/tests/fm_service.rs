// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

//! The D-Bus service file that lets other applications start Kern to show a folder: written
//! while Kern is the default for folders, removed when it is not or when the defaults are given
//! back, and never written over or removed when Kern did not write it. Everything is in a
//! temporary XDG tree, and `xdg-mime` is stood in for by a closure that rewrites its
//! `mimeapps.list`.

use std::cell::Cell;
use std::collections::BTreeMap;
use std::ffi::OsString;
use std::fs;
use std::path::{Path, PathBuf};

use kern_lib::default_apps::{make_default, restore, set};
use kern_lib::fm_service::{launcher, service_path};
use kern_lib::handled::KERN_DESKTOP_ID as KERN;
use kern_lib::store::Store;
use kernkraft_fs::BaseDirs;
use kernkraft_xdg_apps::{AppRegistry, AppsError};

struct Env {
    tmp: tempfile::TempDir,
    base: BaseDirs,
    store: Store,
    /// Whether the last choice changed the file, so that the bus is told.
    told: Cell<bool>,
}

/// Kern (started by `program`) and another file manager are installed.
fn env_with(program: &str) -> Env {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().to_path_buf();
    let base = BaseDirs {
        home: root.join("home"),
        config: root.join("config"),
        cache: root.join("cache"),
        state: root.join("state"),
        data: root.join("data"),
        config_dirs: Vec::new(),
        data_dirs: vec![root.join("system")],
        current_desktop: Vec::new(),
    };
    let apps = base.data.join("applications");
    for d in [&base.config, &apps, &root.join("system/mime")] {
        fs::create_dir_all(d).unwrap();
    }
    fs::write(root.join("system/mime/types"), "application/pdf\n").unwrap();
    let entry = |name: &str, exec: &str| {
        format!("[Desktop Entry]\nType=Application\nName={name}\nExec={exec}\nMimeType=inode/directory;application/pdf;\n")
    };
    fs::write(apps.join(KERN), entry("Kern", &format!("{program} %F"))).unwrap();
    fs::write(apps.join("other-fm.desktop"), entry("Other", "true %U")).unwrap();
    Env {
        store: Store::new(root.join("config/kern"), root.join("state/kern")),
        base,
        tmp,
        told: Cell::new(false),
    }
}

/// Kern's launcher is a file in the tree, named as an absolute path.
fn env() -> (Env, PathBuf) {
    let e = env_with("/placeholder");
    let program = e.tmp.path().join("bin dir/kern");
    install_launcher(&e, &program);
    (e, program)
}

fn install_launcher(e: &Env, program: &Path) {
    fs::create_dir_all(program.parent().unwrap()).unwrap();
    fs::write(program, "").unwrap();
    let entry = e.base.data.join("applications").join(KERN);
    let text = fs::read_to_string(&entry).unwrap();
    let text = text.replace("/placeholder", &format!("\"{}\"", program.display()));
    fs::write(entry, text).unwrap();
}

impl Env {
    fn setter(&self) -> impl Fn(&str, &[&str]) -> Result<(), AppsError> {
        let list = self.base.config.join("mimeapps.list");
        move |id, mimes| {
            let mut lines: BTreeMap<String, String> = fs::read_to_string(&list)
                .unwrap_or_default()
                .lines()
                .filter_map(|l| l.split_once('='))
                .map(|(k, v)| (k.to_owned(), v.to_owned()))
                .collect();
            for mime in mimes {
                lines.insert((*mime).to_owned(), id.to_owned());
            }
            let mut text = String::from("[Default Applications]\n");
            for (k, v) in &lines {
                if !k.starts_with('[') {
                    text.push_str(&format!("{k}={v}\n"));
                }
            }
            fs::write(&list, text).unwrap();
            Ok(())
        }
    }

    /// Makes `id` the default for `mime`: what is said about the service file, if anything.
    fn choose(&self, id: &str, mime: &str) -> Result<(), String> {
        let done = set(
            &self.base,
            &self.store,
            &self.setter(),
            id,
            &[mime.to_owned()],
        )
        .unwrap();
        assert!(done.not_taken.is_empty(), "{:?}", done.not_taken);
        self.told.set(done.service_changed);
        done.fm_service.map_or(Ok(()), |e| Err(e.message))
    }

    fn service(&self) -> Option<String> {
        fs::read_to_string(service_path(&self.base)).ok()
    }
}

#[test]
fn the_file_is_in_the_person_s_own_services_folder() {
    let (e, _) = env();
    assert_eq!(
        service_path(&e.base),
        e.base
            .data
            .join("dbus-1/services/org.freedesktop.FileManager1.service")
    );
}

#[test]
fn kern_chosen_for_folders_can_be_started_by_the_bus_and_another_choice_takes_it_away() {
    let (e, program) = env();
    e.choose(KERN, "inode/directory").unwrap();
    let text = e.service().expect("written");
    assert!(text.starts_with("# Written by Kern"), "{text}");
    assert!(
        text.contains("\n[D-BUS Service]\nName=org.freedesktop.FileManager1\n"),
        "{text}"
    );
    // The bus splits Exec as a shell would: the path with a space is one word.
    assert!(
        text.ends_with(&format!("\nExec=\"{}\"\n", program.display())),
        "{text}"
    );
    // Chosen again: the same file.
    e.choose(KERN, "inode/directory").unwrap();
    assert_eq!(e.service().as_deref(), Some(text.as_str()));
    e.choose("other-fm.desktop", "inode/directory").unwrap();
    assert_eq!(e.service(), None);
}

#[test]
fn making_kern_the_default_for_everything_includes_folders() {
    let (e, _) = env();
    make_default(&e.base, &e.store, &e.setter()).unwrap();
    assert!(e.service().is_some());
}

#[test]
fn another_type_leaves_the_file_as_it_is() {
    let (e, _) = env();
    e.choose(KERN, "application/pdf").unwrap();
    assert_eq!(e.service(), None);
    e.choose(KERN, "inode/directory").unwrap();
    e.choose("other-fm.desktop", "application/pdf").unwrap();
    assert!(e.service().is_some());
}

#[test]
fn a_file_kern_did_not_write_is_kept_and_said_while_kern_is_still_the_default() {
    let (e, _) = env();
    let path = service_path(&e.base);
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    let theirs = "[D-BUS Service]\nName=org.freedesktop.FileManager1\nExec=/usr/bin/thunar --gapplication-service\n";
    fs::write(&path, theirs).unwrap();
    // The default is Kern's all the same: only the file is said.
    let said = e.choose(KERN, "inode/directory").unwrap_err();
    assert!(
        said.starts_with("Kern is the default file manager, but"),
        "{said}"
    );
    assert!(said.contains("was not written by Kern"), "{said}");
    assert_eq!(e.service().as_deref(), Some(theirs));
    // Another choice, and giving back, leave it too.
    e.choose("other-fm.desktop", "inode/directory").unwrap();
    assert!(restore(&e.base, &e.store, &e.setter())
        .unwrap()
        .service_left
        .is_none());
    assert_eq!(e.service().as_deref(), Some(theirs));
}

#[test]
fn a_launcher_that_cannot_be_found_writes_nothing_and_is_said() {
    let e = env_with("/no/such/kern");
    let said = e.choose(KERN, "inode/directory").unwrap_err();
    assert!(
        said.contains("names no program that can be found"),
        "{said}"
    );
    assert_eq!(e.service(), None);
}

#[test]
fn the_bus_is_told_only_when_the_file_changed() {
    let (e, _) = env();
    e.choose(KERN, "application/pdf").unwrap();
    assert!(!e.told.get());
    e.choose(KERN, "inode/directory").unwrap();
    assert!(e.told.get());
    e.choose(KERN, "inode/directory").unwrap();
    assert!(!e.told.get());
    e.choose("other-fm.desktop", "inode/directory").unwrap();
    assert!(e.told.get());
    e.choose(KERN, "inode/directory").unwrap();
    let back = restore(&e.base, &e.store, &e.setter()).unwrap();
    assert!(back.service_removed);
    let again = restore(&e.base, &e.store, &e.setter()).unwrap();
    assert!(!again.service_removed);
}

#[test]
fn giving_the_defaults_back_removes_the_file() {
    let (e, _) = env();
    e.choose(KERN, "inode/directory").unwrap();
    let back = restore(&e.base, &e.store, &e.setter()).unwrap();
    assert!(back.service_left.is_none());
    assert_eq!(e.service(), None);
}

#[test]
fn a_program_named_without_a_folder_is_looked_up_in_the_search_path() {
    let e = env_with("kern");
    let dir = e.tmp.path().join("bin");
    fs::create_dir_all(&dir).unwrap();
    let registry = AppRegistry::load(&e.base).unwrap();
    let search = OsString::from(format!("relative:{}", dir.display()));
    assert_eq!(launcher(&registry, Some(&search)), None);
    fs::write(dir.join("kern"), "").unwrap();
    assert_eq!(launcher(&registry, Some(&search)), Some(dir.join("kern")));
    assert_eq!(launcher(&registry, None), None);
}
