// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

//! The backend of What's new: which version's changes the user was last shown
//! (`last-run.json`, `store.rs`). The changes themselves are built into the interface from
//! CHANGELOG.md, and it decides what to show.
//!
//! At the first launch there ever was, the current version is recorded, so a new user is shown
//! nothing. A user who ran Kern before a record was kept has none, and the interface then shows
//! the current version's changes. An update by the install script records the version it
//! replaced (`kern --record-previous-version`).

use std::cmp::Ordering;

use kernkraft_tauri::WireError;
use serde::Serialize;
use tauri::{AppHandle, Manager, Runtime};

use crate::store::Store;
use crate::store_cmds::{announce_corrupt, blocking, StoreState};

/// This build's version label, as the repository's VERSION file holds it.
pub const VERSION_LABEL: &str = {
    let with_newline = include_str!("../../VERSION");
    with_newline.trim_ascii()
};

/// A version label is two or more numbers separated by dots (installer/common.sh `is_label`).
pub(crate) fn check_label(label: &str) -> Result<(), WireError> {
    let numbers = label.split('.');
    let well_formed = numbers.clone().count() >= 2
        && numbers
            .into_iter()
            .all(|n| !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit()));
    if well_formed {
        Ok(())
    } else {
        Err(WireError {
            kind: "InvalidArgument".to_owned(),
            message: format!("{label:?} is not a version label"),
            path: None,
            details: None,
        })
    }
}

/// Orders two well-formed labels part by part as numbers, a missing part counting as zero.
pub(crate) fn compare_labels(a: &str, b: &str) -> Ordering {
    // Digits without leading zeros order by length and then by text, with no limit on size.
    fn number(part: Option<&str>) -> (usize, &str) {
        let digits = part.unwrap_or("").trim_start_matches('0');
        (digits.len(), digits)
    }
    let (mut a, mut b) = (a.split('.'), b.split('.'));
    loop {
        let (x, y) = (a.next(), b.next());
        if x.is_none() && y.is_none() {
            return Ordering::Equal;
        }
        match number(x).cmp(&number(y)) {
            Ordering::Equal => {}
            unequal => return unequal,
        }
    }
}

/// Records `current` when this is the first launch there ever was.
pub fn at_launch(store: &Store, current: &str) -> Result<(), WireError> {
    if !store.has_run_before()? {
        store.last_run_set_missing(current)?;
    }
    Ok(())
}

/// [`at_launch`] for the application, before it creates a window.
pub(crate) fn record_first_launch<R: Runtime>(app: &AppHandle<R>) {
    let recorded = app
        .state::<StoreState>()
        .store()
        .and_then(|store| at_launch(&store, VERSION_LABEL));
    if let Err(e) = recorded {
        // No window is there to show it yet; stderr is what a terminal or the journal shows.
        eprintln!("kern: recording the first launch failed: {}", e.message);
    }
}

/// What the interface needs to choose the changes to show.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct WhatsNew {
    /// The recorded version; none for a user who ran Kern before one was kept.
    pub previous: Option<String>,
}

#[tauri::command]
pub async fn whats_new_get<R: Runtime>(app: AppHandle<R>) -> Result<WhatsNew, WireError> {
    let store = app.state::<StoreState>().store()?;
    let loaded = blocking(move || store.last_run_get()).await?;
    announce_corrupt(&app, &loaded.corrupt);
    Ok(WhatsNew {
        previous: loaded.value.version,
    })
}

/// The changes up to `version` have been shown, or there were none to show.
#[tauri::command]
pub async fn whats_new_seen<R: Runtime>(
    app: AppHandle<R>,
    version: String,
) -> Result<(), WireError> {
    let store = app.state::<StoreState>().store()?;
    let loaded = blocking(move || store.last_run_raise(&version)).await?;
    announce_corrupt(&app, &loaded.corrupt);
    Ok(())
}
