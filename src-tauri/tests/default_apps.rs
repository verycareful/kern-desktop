// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

//! Setting default applications and giving them back. Everything is in a temporary XDG tree
//! and `xdg-mime` is stood in for by a closure that rewrites that tree's `mimeapps.list`: no
//! real default is read or changed.

use std::collections::BTreeMap;
use std::fs;
use std::path::PathBuf;

use kern_lib::default_apps::{
    chosen_elsewhere, explicit, handled_types, make_default, overview, record, restore, set,
    targets, types, Group, Inside,
};
use kern_lib::handled::KERN_DESKTOP_ID as KERN;
use kern_lib::store::Store;
use kernkraft_fs::BaseDirs;
use kernkraft_xdg_apps::{AppsError, MimeDb};

struct Env {
    _tmp: tempfile::TempDir,
    base: BaseDirs,
    store: Store,
}

fn env() -> Env {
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
    let mime = root.join("system/mime");
    for d in [&base.config, &apps, &mime] {
        fs::create_dir_all(d).unwrap();
    }
    for (id, types) in [
        (KERN, "inode/directory;application/pdf;text/plain;"),
        ("reader.desktop", "application/pdf;"),
        ("pad.desktop", "text/plain;text/rust;"),
    ] {
        fs::write(
            apps.join(id),
            format!(
                "[Desktop Entry]\nType=Application\nName={id}\nExec=true %F\nMimeType={types}\n"
            ),
        )
        .unwrap();
    }
    fs::write(
        mime.join("types"),
        "application/pdf\napplication/zip\ntext/html\ntext/plain\ntext/rust\n",
    )
    .unwrap();
    Env {
        store: Store::new(root.join("config/kern"), root.join("state/kern")),
        base,
        _tmp: tmp,
    }
}

impl Env {
    fn list(&self) -> PathBuf {
        self.base.config.join("mimeapps.list")
    }

    fn choose(&self, lines: &[(&str, &str)]) {
        write_list(&self.list(), lines);
    }

    fn chosen(&self, mime: &str) -> Option<String> {
        explicit(&self.base, mime).unwrap()
    }

    /// What `xdg-mime default` does to the list.
    fn setter(&self) -> impl Fn(&str, &[&str]) -> Result<(), AppsError> {
        let list = self.list();
        move |id, mimes| {
            let mut lines = read_list(&list);
            for mime in mimes {
                lines.insert((*mime).to_owned(), id.to_owned());
            }
            let lines: Vec<(&str, &str)> = lines.iter().map(|(a, b)| (&**a, &**b)).collect();
            write_list(&list, &lines);
            Ok(())
        }
    }

    fn backups(&self) -> Vec<String> {
        let mut out: Vec<String> = fs::read_dir(&self.base.config)
            .unwrap()
            .filter_map(|e| e.unwrap().file_name().into_string().ok())
            .filter(|n| n.starts_with("mimeapps.list.backup-"))
            .collect();
        out.sort();
        out
    }

    fn db(&self) -> MimeDb {
        MimeDb::load(&self.base.data_dirs).unwrap()
    }
}

fn read_list(path: &PathBuf) -> BTreeMap<String, String> {
    fs::read_to_string(path)
        .unwrap_or_default()
        .lines()
        .filter_map(|l| l.split_once('='))
        .map(|(k, v)| (k.to_owned(), v.to_owned()))
        .collect()
}

fn write_list(path: &PathBuf, lines: &[(&str, &str)]) {
    let mut text = "[Default Applications]\n".to_owned();
    for (mime, id) in lines {
        text.push_str(&format!("{mime}={id}\n"));
    }
    fs::write(path, text).unwrap();
}

#[test]
fn the_handled_types_of_this_machine() {
    let e = env();
    assert_eq!(
        handled_types(&e.db()),
        [
            "application/epub+zip",
            "application/pdf",
            "application/vnd.ms-powerpoint",
            "application/vnd.ms-powerpoint.presentation.macroEnabled.12",
            "application/vnd.ms-powerpoint.slideshow.macroEnabled.12",
            "application/vnd.ms-powerpoint.template.macroEnabled.12",
            "application/vnd.openxmlformats-officedocument.presentationml.presentation",
            "application/vnd.openxmlformats-officedocument.presentationml.slideshow",
            "application/vnd.openxmlformats-officedocument.presentationml.template",
            "inode/directory",
            "text/plain",
            "text/rust"
        ]
    );
}

#[test]
fn everything_makes_kern_the_default_and_giving_back_restores_each_choice() {
    let e = env();
    e.choose(&[
        ("application/pdf", "reader.desktop"),
        ("text/rust", "pad.desktop"),
    ]);
    let before = fs::read_to_string(e.list()).unwrap();
    let set = e.setter();

    let done = make_default(&e.base, &e.store, &set).unwrap();
    assert!(done.not_taken.is_empty(), "{:?}", done.not_taken);
    for mime in handled_types(&e.db()) {
        assert_eq!(e.chosen(&mime).as_deref(), Some(KERN), "{mime}");
    }
    assert_eq!(e.chosen("text/html"), None, "a web page is not Kern's");
    let backups = e.backups();
    assert_eq!(backups.len(), 1);
    assert_eq!(
        fs::read_to_string(e.base.config.join(&backups[0])).unwrap(),
        before
    );

    let back = restore(&e.base, &e.store, &set).unwrap();
    assert_eq!((back.restored, back.failed.len()), (2, 0));
    assert_eq!(
        e.chosen("application/pdf").as_deref(),
        Some("reader.desktop")
    );
    assert_eq!(e.chosen("text/rust").as_deref(), Some("pad.desktop"));
    // Nothing was chosen before for these, so the lines stay for the system to skip.
    assert_eq!(e.chosen("text/plain").as_deref(), Some(KERN));
}

#[test]
fn taking_a_type_again_does_not_forget_what_was_there_before_kern() {
    let e = env();
    e.choose(&[("application/pdf", "reader.desktop")]);
    let setter = e.setter();
    let pdf = ["application/pdf".to_owned()];
    set(&e.base, &e.store, &setter, KERN, &pdf).unwrap();
    set(&e.base, &e.store, &setter, KERN, &pdf).unwrap();
    restore(&e.base, &e.store, &setter).unwrap();
    assert_eq!(
        e.chosen("application/pdf").as_deref(),
        Some("reader.desktop")
    );
}

#[test]
fn a_later_choice_is_what_comes_back() {
    let e = env();
    let setter = e.setter();
    let rust = ["text/rust".to_owned()];
    e.choose(&[("text/rust", "reader.desktop")]);
    set(&e.base, &e.store, &setter, KERN, &rust).unwrap();
    set(&e.base, &e.store, &setter, "pad.desktop", &rust).unwrap();
    set(&e.base, &e.store, &setter, KERN, &rust).unwrap();
    restore(&e.base, &e.store, &setter).unwrap();
    assert_eq!(e.chosen("text/rust").as_deref(), Some("pad.desktop"));
}

#[test]
fn a_type_kern_no_longer_holds_is_left_alone() {
    let e = env();
    e.choose(&[("application/pdf", "reader.desktop")]);
    let setter = e.setter();
    set(
        &e.base,
        &e.store,
        &setter,
        KERN,
        &["application/pdf".to_owned()],
    )
    .unwrap();
    e.choose(&[("application/pdf", "pad.desktop")]);
    let back = restore(&e.base, &e.store, &setter).unwrap();
    assert_eq!(back.restored, 0);
    assert_eq!(e.chosen("application/pdf").as_deref(), Some("pad.desktop"));
}

#[test]
fn one_type_alone_needs_no_backup() {
    let e = env();
    e.choose(&[("application/pdf", "reader.desktop")]);
    set(
        &e.base,
        &e.store,
        &e.setter(),
        KERN,
        &["application/pdf".to_owned()],
    )
    .unwrap();
    assert!(e.backups().is_empty());
}

/// `xdg-mime` reports success even when it could not write the list.
#[test]
fn a_type_that_did_not_take_is_named() {
    let e = env();
    let nothing = |_: &str, _: &[&str]| Ok(());
    let done = make_default(&e.base, &e.store, &nothing).unwrap();
    assert_eq!(done.not_taken, handled_types(&e.db()));
}

#[test]
fn an_application_that_is_not_installed_is_refused_with_nothing_run() {
    let e = env();
    let never = |_: &str, _: &[&str]| -> Result<(), AppsError> { panic!("ran") };
    let err = set(
        &e.base,
        &e.store,
        &never,
        "gone.desktop",
        &["text/plain".to_owned()],
    );
    assert!(err.is_err());
    fs::remove_file(e.base.data.join("applications").join(KERN)).unwrap();
    assert!(make_default(&e.base, &e.store, &never).is_err());
}

#[test]
fn choosing_another_app_for_text_takes_plain_text_and_what_it_declares() {
    let e = env();
    assert_eq!(
        targets(&e.base, Group::Text, "pad.desktop").unwrap(),
        ["text/plain", "text/rust"]
    );
    assert_eq!(
        targets(&e.base, Group::Text, KERN).unwrap(),
        ["text/plain", "text/rust"]
    );
    assert_eq!(
        targets(&e.base, Group::Text, "reader.desktop").unwrap(),
        ["text/plain"]
    );
    assert_eq!(
        targets(&e.base, Group::Pdf, KERN).unwrap(),
        ["application/pdf"]
    );
    assert_eq!(
        targets(&e.base, Group::Folders, KERN).unwrap(),
        ["inode/directory"]
    );
    // Kern takes the six PowerPoint types and the old binary one; another application takes
    // `.pptx` and what it declares.
    let kerns = targets(&e.base, Group::Slides, KERN).unwrap();
    assert_eq!(kerns.len(), 7);
    assert!(kerns.iter().any(|m| m == "application/vnd.ms-powerpoint"));
    assert_eq!(
        targets(&e.base, Group::Slides, "pad.desktop").unwrap(),
        ["application/vnd.openxmlformats-officedocument.presentationml.presentation"]
    );
    assert_eq!(
        targets(&e.base, Group::Books, KERN).unwrap(),
        ["application/epub+zip"]
    );
    assert!(targets(&e.base, Group::Text, KERN)
        .unwrap()
        .iter()
        .all(|m| !kerns.contains(m)));
}

#[test]
fn the_overview_names_what_opens_each_group_and_what_could() {
    let e = env();
    e.choose(&[
        ("inode/directory", KERN),
        ("application/pdf", "reader.desktop"),
        ("text/plain", "pad.desktop"),
        ("text/rust", KERN),
    ]);
    let o = overview(&e.base).unwrap();
    let ids = |slot: &kern_lib::default_apps::Slot| {
        slot.choices
            .iter()
            .map(|a| a.id.clone())
            .collect::<Vec<_>>()
    };
    assert_eq!(o.folders.current.as_ref().unwrap().id, KERN);
    assert!(!o.folders.mixed);
    assert_eq!(o.pdf.current.as_ref().unwrap().name, "reader.desktop");
    assert_eq!(ids(&o.pdf), [KERN, "reader.desktop"]);
    assert_eq!(o.text.current.as_ref().unwrap().id, "pad.desktop");
    assert!(o.text.mixed, "rust has another default than plain text");
    assert_eq!(ids(&o.text), [KERN, "pad.desktop"]);
}

#[test]
fn every_text_type_and_pdf_is_listed_with_kern_always_a_choice() {
    let e = env();
    let t = types(&e.base).unwrap();
    let mimes: Vec<&str> = t.rows.iter().map(|r| r.mime.as_str()).collect();
    assert_eq!(
        mimes,
        [
            "application/epub+zip",
            "application/pdf",
            "application/vnd.ms-powerpoint",
            "application/vnd.ms-powerpoint.presentation.macroEnabled.12",
            "application/vnd.ms-powerpoint.slideshow.macroEnabled.12",
            "application/vnd.ms-powerpoint.template.macroEnabled.12",
            "application/vnd.openxmlformats-officedocument.presentationml.presentation",
            "application/vnd.openxmlformats-officedocument.presentationml.slideshow",
            "application/vnd.openxmlformats-officedocument.presentationml.template",
            "text/html",
            "text/plain",
            "text/rust"
        ]
    );
    let row = |mime: &str| t.rows.iter().find(|r| r.mime == mime).unwrap();
    let html = row("text/html");
    assert!(!html.handled);
    assert!(
        html.choices.contains(&KERN.to_owned()),
        "{:?}",
        html.choices
    );
    assert!(row("text/plain").handled);
    assert!(t.apps.iter().any(|a| a.id == "pad.desktop"));
}

#[test]
fn replacing_counts_the_types_another_application_was_chosen_for() {
    let e = env();
    e.choose(&[("text/plain", "pad.desktop"), ("text/rust", KERN)]);
    let all = targets(&e.base, Group::Text, KERN).unwrap();
    assert_eq!(chosen_elsewhere(&e.base, &all, KERN).unwrap(), 1);
    assert_eq!(chosen_elsewhere(&e.base, &all, "pad.desktop").unwrap(), 1);
}

/// The record is what uninstalling gives back from: losing it is never silent.
#[test]
fn a_record_that_cannot_be_read_is_reported_by_whatever_meets_it() {
    let e = env();
    let state = e.base.state.join("kern");
    let spoil = || {
        fs::create_dir_all(&state).unwrap();
        fs::write(state.join("previous-defaults.json"), "not json").unwrap();
    };
    spoil();
    let back = restore(&e.base, &e.store, &e.setter()).unwrap();
    assert_eq!(back.corrupt.len(), 1);
    assert!(back.corrupt[0].moved_to.is_some());
    spoil();
    let done = set(
        &e.base,
        &e.store,
        &e.setter(),
        KERN,
        &["application/pdf".to_owned()],
    )
    .unwrap();
    assert_eq!(done.corrupt.len(), 1);
}

/// A distribution's or an administrator's list is not the person's choice: it is not counted
/// as one, and there is nothing of theirs to give back after Kern takes the type.
#[test]
fn a_default_named_only_by_the_system_is_not_the_persons_choice() {
    let mut e = env();
    let system_config = e._tmp.path().join("system-config");
    let system_data = e.base.data_dirs[0].join("applications");
    fs::create_dir_all(&system_config).unwrap();
    fs::create_dir_all(&system_data).unwrap();
    write_list(
        &system_config.join("mimeapps.list"),
        &[("application/pdf", "reader.desktop")],
    );
    write_list(
        &system_data.join("mimeapps.list"),
        &[("text/rust", "pad.desktop")],
    );
    e.base.config_dirs = vec![system_config];

    let mimes = ["application/pdf".to_owned(), "text/rust".to_owned()];
    for mime in &mimes {
        assert_eq!(e.chosen(mime), None, "{mime}");
    }
    assert_eq!(chosen_elsewhere(&e.base, &mimes, KERN).unwrap(), 0);

    set(&e.base, &e.store, &e.setter(), KERN, &mimes).unwrap();
    let recorded = e.store.previous_defaults_get().unwrap().value.types;
    assert_eq!(recorded.len(), 2);
    assert!(recorded.values().all(Option::is_none), "{recorded:?}");
}

/// The application an open from inside Kern leaves `mime` to; `None` is Kern.
fn other_app(e: &Env, mime: &str) -> Option<String> {
    Inside::load(&e.base).unwrap().other_app(mime)
}

/// An application that declares web pages, so the system has one to resolve to.
fn install_browser(e: &Env) {
    fs::write(
        e.base.data.join("applications/browser.desktop"),
        "[Desktop Entry]\nType=Application\nName=Browser\nExec=true %F\nMimeType=text/html;\n",
    )
    .unwrap();
}

#[test]
fn inside_kern_a_type_nobody_chose_for_is_kern_s() {
    let e = env();
    for mime in ["text/plain", "text/rust", "application/pdf"] {
        assert_eq!(other_app(&e, mime), None, "{mime}");
    }
}

#[test]
fn inside_kern_a_chosen_application_wins_for_exactly_that_type() {
    let e = env();
    e.choose(&[
        ("text/plain", "pad.desktop"),
        ("application/pdf", "reader.desktop"),
    ]);
    assert_eq!(other_app(&e, "text/plain").as_deref(), Some("pad.desktop"));
    assert_eq!(
        other_app(&e, "application/pdf").as_deref(),
        Some("reader.desktop")
    );
    assert_eq!(
        other_app(&e, "text/rust"),
        None,
        "a parent's choice does not carry"
    );
}

#[test]
fn inside_kern_a_type_for_another_kind_of_app_goes_to_the_system_s_default() {
    let e = env();
    install_browser(&e);
    assert_eq!(
        other_app(&e, "text/html").as_deref(),
        Some("browser.desktop")
    );
}

#[test]
fn inside_kern_choosing_kern_wins_over_the_kind_of_the_type() {
    let e = env();
    install_browser(&e);
    e.choose(&[("text/html", KERN)]);
    assert_eq!(other_app(&e, "text/html"), None);
}

#[test]
fn inside_kern_a_type_for_another_app_with_none_to_resolve_to_stays() {
    let e = env();
    for id in [KERN, "pad.desktop", "reader.desktop"] {
        fs::remove_file(e.base.data.join("applications").join(id)).unwrap();
    }
    assert_eq!(other_app(&e, "text/html"), None);
}

/// A system configuration file ranks above the person's list in their data directory, so what
/// the system would start differs from what they chose: the choice is what counts.
#[test]
fn inside_kern_the_person_s_choice_is_started_not_what_ranks_above_it() {
    let mut e = env();
    let system = e._tmp.path().join("system-config");
    fs::create_dir_all(&system).unwrap();
    write_list(&system.join("mimeapps.list"), &[("text/plain", KERN)]);
    write_list(
        &e.base.data.join("applications/mimeapps.list"),
        &[("text/plain", "pad.desktop")],
    );
    e.base.config_dirs = vec![system];
    assert_eq!(other_app(&e, "text/plain").as_deref(), Some("pad.desktop"));
}

/// A list with a line that is not `type=application` (MIME Applications Associations 1.0.1,
/// section 2): the whole file is left out, so what it chooses is not seen.
const BROKEN: &str = "[Default Applications]\ntext/plain=pad.desktop\nnot a line\n";

fn unseen(e: &Env, mime: &str) -> Vec<String> {
    Inside::load(&e.base).unwrap().unreadable(mime)
}

#[test]
fn inside_kern_a_list_of_the_person_that_cannot_be_read_leaves_the_file_to_kern() {
    let e = env();
    install_browser(&e);
    fs::write(e.list(), BROKEN).unwrap();
    // Another list of theirs is readable and names an application: still not followed.
    write_list(
        &e.base.data.join("applications/mimeapps.list"),
        &[("text/rust", "pad.desktop")],
    );
    for mime in ["text/rust", "text/html"] {
        assert_eq!(other_app(&e, mime), None, "{mime}");
        let said = unseen(&e, mime);
        assert_eq!(said.len(), 1, "{mime}: {said:?}");
        assert!(said[0].contains("mimeapps.list:3:"), "{said:?}");
    }
}

/// A system list is only asked about a type another kind of application is for.
#[test]
fn inside_kern_a_system_list_that_cannot_be_read_matters_only_where_it_is_asked() {
    let mut e = env();
    install_browser(&e);
    let system = e._tmp.path().join("system-config");
    fs::create_dir_all(&system).unwrap();
    fs::write(system.join("mimeapps.list"), BROKEN).unwrap();
    e.base.config_dirs = vec![system];
    assert!(unseen(&e, "text/plain").is_empty());
    assert_eq!(unseen(&e, "text/html").len(), 1);
    assert_eq!(other_app(&e, "text/html"), None);
}

#[test]
fn nothing_is_changed_while_a_list_of_the_person_cannot_be_read() {
    for list in ["config/mimeapps.list", "data/applications/mimeapps.list"] {
        let e = env();
        fs::write(e._tmp.path().join(list), BROKEN).unwrap();
        let never = |_: &str, _: &[&str]| -> Result<(), AppsError> { panic!("ran") };
        let mimes = ["application/pdf".to_owned(), "text/plain".to_owned()];
        for id in [KERN, "pad.desktop"] {
            let err = set(&e.base, &e.store, &never, id, &mimes).unwrap_err();
            assert_eq!(err.kind, "UnreadableDefaults", "{list} {id}");
            assert!(err.message.contains("mimeapps.list:3:"), "{}", err.message);
        }
        assert!(make_default(&e.base, &e.store, &never).is_err());
        assert!(record(&e.base, &e.store, &mimes[..1], KERN).is_err());
        assert!(record(&e.base, &e.store, &mimes[..1], "pad.desktop").is_err());
        assert!(chosen_elsewhere(&e.base, &mimes, KERN).is_err());
        assert!(e.backups().is_empty());
        let recorded = e.store.previous_defaults_get().unwrap().value.types;
        assert!(recorded.is_empty(), "{recorded:?}");
        assert_eq!(
            fs::read_to_string(e._tmp.path().join(list)).unwrap(),
            BROKEN
        );
    }
}

#[test]
fn a_system_list_that_cannot_be_read_stops_no_change() {
    let mut e = env();
    let system = e._tmp.path().join("system-config");
    fs::create_dir_all(&system).unwrap();
    fs::write(system.join("mimeapps.list"), BROKEN).unwrap();
    e.base.config_dirs = vec![system];
    set(
        &e.base,
        &e.store,
        &e.setter(),
        KERN,
        &["application/pdf".to_owned()],
    )
    .unwrap();
}

#[test]
fn giving_back_says_why_it_cannot_and_keeps_the_record() {
    let e = env();
    e.choose(&[("application/pdf", "reader.desktop")]);
    let pdf = ["application/pdf".to_owned()];
    set(&e.base, &e.store, &e.setter(), KERN, &pdf).unwrap();
    fs::write(e.list(), BROKEN).unwrap();
    let never = |_: &str, _: &[&str]| -> Result<(), AppsError> { panic!("ran") };
    let err = restore(&e.base, &e.store, &never).unwrap_err();
    assert_eq!(err.kind, "UnreadableDefaults");
    let recorded = e.store.previous_defaults_get().unwrap().value.types;
    assert_eq!(recorded.len(), 1);
}

#[test]
fn giving_back_with_nothing_recorded_has_nothing_to_refuse() {
    let e = env();
    fs::write(e.list(), BROKEN).unwrap();
    let back = restore(&e.base, &e.store, &e.setter()).unwrap();
    assert_eq!((back.restored, back.failed.len()), (0, 0));
}

/// Only Kern taking a type has something to give back later.
#[test]
fn another_application_taking_a_type_records_nothing() {
    let e = env();
    e.choose(&[("application/pdf", "reader.desktop")]);
    let pdf = ["application/pdf".to_owned()];
    record(&e.base, &e.store, &pdf, "pad.desktop").unwrap();
    assert!(e
        .store
        .previous_defaults_get()
        .unwrap()
        .value
        .types
        .is_empty());
}

/// Settings shows what resolves without the files that could not be read, so it is told which.
#[test]
fn settings_is_told_which_lists_could_not_be_read() {
    let mut e = env();
    assert!(overview(&e.base).unwrap().unreadable.is_empty());
    let system = e._tmp.path().join("system-config");
    fs::create_dir_all(&system).unwrap();
    fs::write(system.join("mimeapps.list"), BROKEN).unwrap();
    e.base.config_dirs = vec![system];
    fs::write(e.list(), BROKEN).unwrap();
    for told in [
        overview(&e.base).unwrap().unreadable,
        types(&e.base).unwrap().unreadable,
    ] {
        let mut own: Vec<bool> = told.iter().map(|list| list.own).collect();
        own.sort_unstable();
        assert_eq!(own, [false, true]);
        assert!(told
            .iter()
            .all(|list| list.why.contains("mimeapps.list:3:")));
    }
}
