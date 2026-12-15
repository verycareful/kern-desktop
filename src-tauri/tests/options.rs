// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

//! `kern --version`, `kern --help`, and an option Kern does not take: each is
//! finished by the launching process, and an argument that starts with `-` is
//! a path only after `--`.

use std::ffi::OsString;
use std::path::{Path, PathBuf};

use kern_lib::cli::{plan, Plan, HELP, HELP_TEXT, MAKE_DEFAULT, VERSION};
use kern_lib::instance::Invocation;
use kern_lib::prelaunch::{self, USAGE_STATUS};

fn args(a: &[&str]) -> Vec<OsString> {
    a.iter().map(OsString::from).collect()
}

fn cwd() -> &'static Path {
    Path::new("/work")
}

fn usage(argv: &[&str]) -> String {
    match plan(&args(argv), cwd()) {
        Plan::Usage(reason) => reason,
        other => panic!("{argv:?}: expected a refusal, got {other:?}"),
    }
}

#[test]
fn version_and_help_alone_are_answered() {
    assert_eq!(plan(&args(&[VERSION]), cwd()), Plan::Version);
    assert_eq!(plan(&args(&[HELP]), cwd()), Plan::Help);
}

#[test]
fn version_or_help_with_anything_else_is_refused() {
    assert_eq!(
        usage(&[VERSION, "a.txt"]),
        "--version takes no other argument"
    );
    assert_eq!(usage(&["a.txt", HELP]), "--help takes no other argument");
    assert_eq!(usage(&[HELP, VERSION]), "--help takes no other argument");
}

#[test]
fn an_unknown_option_is_refused_wherever_it_is_before_the_double_dash() {
    assert_eq!(usage(&["--verison"]), "unknown option --verison");
    assert_eq!(usage(&["a.txt", "-x", "b.txt"]), "unknown option -x");
    assert_eq!(usage(&["-"]), "unknown option -");
}

#[test]
fn an_option_of_the_installer_is_taken_only_first() {
    assert_eq!(plan(&args(&[MAKE_DEFAULT]), cwd()), Plan::MakeDefault);
    assert_eq!(
        usage(&["a.txt", MAKE_DEFAULT]),
        "--make-default must be the first argument"
    );
}

#[test]
fn after_the_double_dash_a_dash_name_is_a_path() {
    match plan(&args(&["a.txt", "--", "--version", "-x"]), cwd()) {
        Plan::Open(p) => assert_eq!(
            p.paths,
            vec![
                PathBuf::from("/work/a.txt"),
                PathBuf::from("/work/--version"),
                PathBuf::from("/work/-x"),
            ]
        ),
        other => panic!("expected three paths, got {other:?}"),
    }
    match plan(&args(&["./-x"]), cwd()) {
        Plan::Open(p) => assert_eq!(p.paths, vec![PathBuf::from("/work/-x")]),
        other => panic!("expected a path, got {other:?}"),
    }
}

#[test]
fn the_help_names_every_option_a_person_gives() {
    for option in [HELP, VERSION, "--  "] {
        assert!(HELP_TEXT.contains(option), "{option}");
    }
}

fn launch(argv: &[&str]) -> Option<i32> {
    prelaunch::run(&Invocation {
        argv: args(argv),
        cwd: cwd().to_path_buf(),
        activation_token: String::new(),
    })
}

#[test]
fn the_launching_process_answers_and_exits_without_a_window() {
    assert_eq!(launch(&[VERSION]), Some(0));
    assert_eq!(launch(&[HELP]), Some(0));
    assert_eq!(launch(&["--verison"]), Some(USAGE_STATUS));
    // A refused option is not sent on with the paths beside it.
    assert_eq!(launch(&["/work/folder", "-x"]), Some(USAGE_STATUS));
}
