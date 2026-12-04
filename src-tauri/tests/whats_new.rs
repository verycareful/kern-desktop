// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

//! The record of the version that last ran (`last-run.json`), which What's new reads: when it is
//! written, that it only rises, and `kern --record-previous-version`.

use std::ffi::OsString;
use std::fs;
use std::path::PathBuf;

use kern_lib::cli::{plan, Plan, RECORD_PREVIOUS_VERSION};
use kern_lib::store::Store;
use kern_lib::whats_new::{at_launch, VERSION_LABEL};

struct Env {
    _tmp: tempfile::TempDir,
    state: PathBuf,
    store: Store,
}

fn env() -> Env {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().to_path_buf();
    let state = root.join("state");
    Env {
        store: Store::new(root.join("config"), state.clone()),
        state,
        _tmp: tmp,
    }
}

impl Env {
    fn record(&self) -> Option<String> {
        self.store.last_run_get().unwrap().value.version
    }

    fn leave(&self, name: &str) {
        fs::create_dir_all(&self.state).unwrap();
        fs::write(self.state.join(name), "{}").unwrap();
    }
}

#[test]
fn the_label_is_the_version_file() {
    assert_eq!(VERSION_LABEL.trim(), VERSION_LABEL);
    assert_eq!(VERSION_LABEL, include_str!("../../VERSION").trim());
}

#[test]
fn a_first_ever_launch_records_the_current_version() {
    let e = env();
    at_launch(&e.store, "0.2.2.0").unwrap();
    assert_eq!(e.record().as_deref(), Some("0.2.2.0"));
}

#[test]
fn a_launch_after_kern_has_run_leaves_the_record_missing() {
    for name in [
        "session.json",
        "closed-session.json",
        "layout.json",
        "pins.json",
        "recents.json",
    ] {
        let e = env();
        e.leave(name);
        at_launch(&e.store, "0.2.2.0").unwrap();
        assert_eq!(e.record(), None, "after {name}");
    }
}

#[test]
fn settings_alone_do_not_mean_kern_has_run() {
    let e = env();
    let patch = serde_json::json!({"word_wrap": true});
    e.store
        .settings_set(patch.as_object().unwrap().clone())
        .unwrap();
    at_launch(&e.store, "0.2.2.0").unwrap();
    assert_eq!(e.record().as_deref(), Some("0.2.2.0"));
}

#[test]
fn a_launch_never_moves_an_existing_record() {
    let e = env();
    e.store.last_run_set_missing("0.2.1.0").unwrap();
    at_launch(&e.store, "0.2.2.0").unwrap();
    assert_eq!(e.record().as_deref(), Some("0.2.1.0"));
}

#[test]
fn seen_raises_the_record_and_never_lowers_it() {
    let e = env();
    e.store.last_run_raise("0.2.1.0").unwrap();
    assert_eq!(e.record().as_deref(), Some("0.2.1.0"));
    e.store.last_run_raise("0.2.10.0").unwrap();
    assert_eq!(e.record().as_deref(), Some("0.2.10.0"));
    e.store.last_run_raise("0.2.9.0").unwrap();
    assert_eq!(e.record().as_deref(), Some("0.2.10.0"));
}

#[test]
fn a_missing_part_counts_as_zero() {
    let e = env();
    e.store.last_run_raise("0.2.2.0.0.1").unwrap();
    e.store.last_run_raise("0.2.2.0").unwrap();
    assert_eq!(e.record().as_deref(), Some("0.2.2.0.0.1"));
    e.store.last_run_raise("0.2.2.1").unwrap();
    assert_eq!(e.record().as_deref(), Some("0.2.2.1"));
}

#[test]
fn something_that_is_not_a_version_label_is_refused() {
    let e = env();
    for bad in [
        "",
        "1",
        "0.2.",
        ".2.0",
        "0..2",
        "0.2.x",
        "0.2.2.0\n",
        " 0.2",
    ] {
        assert!(e.store.last_run_raise(bad).is_err(), "{bad:?}");
        assert!(e.store.last_run_set_missing(bad).is_err(), "{bad:?}");
    }
    assert_eq!(e.record(), None);
}

#[test]
fn an_unreadable_record_is_moved_aside_and_reported() {
    let e = env();
    fs::create_dir_all(&e.state).unwrap();
    fs::write(e.state.join("last-run.json"), "not json").unwrap();
    let loaded = e.store.last_run_get().unwrap();
    assert_eq!(loaded.value.version, None);
    assert_eq!(loaded.corrupt.len(), 1);
    assert!(loaded.corrupt[0].moved_to.is_some());
}

fn args(a: &[&str]) -> Vec<OsString> {
    a.iter().map(OsString::from).collect()
}

#[test]
fn plan_record_previous_version() {
    assert_eq!(
        plan(
            &args(&[RECORD_PREVIOUS_VERSION, "0.2.1.2"]),
            &PathBuf::from("/work")
        ),
        Plan::RecordPreviousVersion("0.2.1.2".to_owned())
    );
}

#[test]
fn plan_record_previous_version_refuses_the_wrong_number_of_arguments() {
    for a in [
        &[RECORD_PREVIOUS_VERSION][..],
        &[RECORD_PREVIOUS_VERSION, "0.2.1.2", "0.2.1.3"][..],
    ] {
        match plan(&args(a), &PathBuf::from("/work")) {
            Plan::Open(p) => {
                assert!(p.paths.is_empty());
                assert_eq!(p.errors.len(), 1);
            }
            other => panic!("expected an argument error, got {other:?}"),
        }
    }
}
