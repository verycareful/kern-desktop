// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

//! Tauri commands over [`Store`](crate::store::Store), and the events that
//! tell every window a store changed.
//!
//! Events go to all windows: `kern://settings-changed` (the new
//! [`Settings`]), `kern://pins-changed` ([`Pins`]), `kern://recents-changed`
//! ([`Recents`]), `kern://binds-changed` ([`Binds`]) and `kern://store-error` ([`CorruptReport`]). A corrupt
//! file is reported once; because a window may not be listening yet when it
//! is found (the settings are read at startup), the report is also queued
//! and `store_errors_take` hands the queue over. A report reaches a window
//! by both routes when it was listening, so the UI shows each `moved_to`
//! once.
//!
//! Every read or write of the settings also applies the interface size to
//! the windows (`zoom.rs`), which covers startup and a change from any window.

use std::sync::{Arc, Mutex, PoisonError};

use kernkraft_fs::base_dirs;
use kernkraft_tauri::{KernkraftExt, WireError, WirePath};
use kernkraft_theme::UserChoice;
use serde_json::{Map, Value};
use tauri::{AppHandle, Emitter, Manager, Runtime, WebviewWindow};

use crate::spelling_language::starting_language;
use crate::store::{
    Binds, BindsPatch, CorruptReport, Loaded, Pins, Place, PruneReport, Recents, Settings, Store,
    WindowLayout,
};

pub const EVENT_SETTINGS_CHANGED: &str = "kern://settings-changed";
pub const EVENT_PINS_CHANGED: &str = "kern://pins-changed";
pub const EVENT_RECENTS_CHANGED: &str = "kern://recents-changed";
pub const EVENT_BINDS_CHANGED: &str = "kern://binds-changed";
pub const EVENT_STORE_ERROR: &str = "kern://store-error";

/// The managed state: the store, or why there is none (no usable `HOME`).
pub struct StoreState {
    store: Result<Arc<Store>, WireError>,
    pending: Mutex<Vec<CorruptReport>>,
}

impl StoreState {
    /// State over a given store.
    pub fn new(store: Store) -> StoreState {
        StoreState {
            store: Ok(Arc::new(store)),
            pending: Mutex::new(Vec::new()),
        }
    }

    /// The store under the user's XDG directories.
    pub fn from_env() -> StoreState {
        let store = match base_dirs() {
            Some(base) => Ok(Arc::new(Store::from_base_dirs(&base))),
            None => Err(WireError {
                kind: "NoHome".to_owned(),
                message: "HOME is not set to an absolute path; the settings, pins and recents \
                          directories are unknown"
                    .to_owned(),
                path: None,
                details: None,
            }),
        };
        StoreState {
            store,
            pending: Mutex::new(Vec::new()),
        }
    }

    pub(crate) fn store(&self) -> Result<Arc<Store>, WireError> {
        self.store.clone()
    }

    fn queue(&self, reports: &[CorruptReport]) {
        self.pending
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .extend(reports.iter().cloned());
    }
}

/// Runs `f` on the blocking pool, as file access must not hold a Tauri
/// worker.
pub(crate) async fn blocking<T, F>(f: F) -> Result<T, WireError>
where
    T: Send + 'static,
    F: FnOnce() -> Result<T, WireError> + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| WireError {
            kind: "Internal".to_owned(),
            message: format!("internal error: {e}"),
            path: None,
            details: None,
        })?
}

/// Queues and emits the corrupt-file reports, if any.
pub(crate) fn announce_corrupt<R: Runtime>(app: &AppHandle<R>, reports: &[CorruptReport]) {
    if reports.is_empty() {
        return;
    }
    app.state::<StoreState>().queue(reports);
    for report in reports {
        // Emit fails only when serialising the payload fails; the queue
        // still holds the report.
        let _ = app.emit(EVENT_STORE_ERROR, report);
    }
}

/// Announces a corrupt file and, when the call rewrote the file or reset it
/// to defaults, the change.
fn finish<R: Runtime, T: serde::Serialize + Clone>(
    app: &AppHandle<R>,
    loaded: Loaded<T>,
    event: &str,
) -> T {
    // A file moved aside leaves defaults in its place; a field that could
    // not be read leaves the file as it is.
    let reset = loaded.corrupt.iter().any(|r| r.moved_to.is_some());
    announce_corrupt(app, &loaded.corrupt);
    if loaded.changed || reset {
        let _ = app.emit(event, &loaded.value);
    }
    loaded.value
}

/// [`finish`] for the settings: the language nobody picked is answered as the system's, and the
/// file keeps saying that nobody did.
fn finish_settings<R: Runtime>(app: &AppHandle<R>, mut loaded: Loaded<Settings>) -> Settings {
    if loaded.value.spelling_language.is_none() {
        let tags: Vec<String> = app
            .kernkraft()
            .spell_languages()
            .languages
            .into_iter()
            .map(|l| l.tag)
            .collect();
        loaded.value.spelling_language = Some(starting_language(|n| std::env::var_os(n), &tags));
    }
    finish(app, loaded, EVENT_SETTINGS_CHANGED)
}

/// Reads the stored settings for startup, reports a corrupt file and puts the
/// stored interface size in force. Runs on the calling thread, before any
/// window is created, so the first window is zoomed from the start.
pub fn load_startup_settings<R: Runtime>(app: &AppHandle<R>) -> Option<Settings> {
    let state = app.state::<StoreState>();
    match state.store().and_then(|store| store.settings_get()) {
        Ok(loaded) => {
            let settings = finish_settings(app, loaded);
            crate::zoom::apply(app, settings.interface_size);
            crate::error_log::set_enabled(settings.error_log);
            Some(settings)
        }
        Err(e) => {
            // No window can be listening yet and there is no log; stderr is
            // what a terminal launch or the journal shows.
            eprintln!("kern: reading the stored settings failed: {e}");
            None
        }
    }
}

/// Gives the checker the user's own words.
fn apply_words<R: Runtime>(app: &AppHandle<R>, words: &[String]) {
    app.kernkraft().spell_set_words(words);
}

/// Applies the stored settings at startup: the interface size at once (see
/// [`load_startup_settings`]), the user's words to the spelling checker, the theme preferences through kernkraft-tauri
/// on another thread, since theming gathers system sources.
pub fn apply_at_startup<R: Runtime>(app: &AppHandle<R>) {
    let Some(s) = load_startup_settings(app) else {
        return;
    };
    apply_words(app, &s.spelling_words);
    let app = app.clone();
    std::thread::spawn(move || {
        let user = UserChoice {
            mode: s.theme_mode,
            accent: s.accent,
            density: crate::store::THEME_DENSITY,
        };
        if let Err(e) = app.kernkraft().theme_set_prefs(s.follow, user) {
            eprintln!("kern: applying the stored theme settings failed: {e}");
        }
    });
}

#[tauri::command]
pub async fn settings_get<R: Runtime>(app: AppHandle<R>) -> Result<Settings, WireError> {
    let store = app.state::<StoreState>().store()?;
    let loaded = blocking(move || store.settings_get()).await?;
    let settings = finish_settings(&app, loaded);
    crate::zoom::apply(&app, settings.interface_size);
    Ok(settings)
}

#[tauri::command]
pub async fn settings_set<R: Runtime>(
    app: AppHandle<R>,
    patch: Map<String, Value>,
) -> Result<Settings, WireError> {
    let store = app.state::<StoreState>().store()?;
    let loaded = blocking(move || store.settings_set(patch)).await?;
    apply_words(&app, &loaded.value.spelling_words);
    let settings = finish_settings(&app, loaded);
    crate::zoom::apply(&app, settings.interface_size);
    crate::error_log::set_enabled(settings.error_log);
    Ok(settings)
}

/// Adds a word to the user's dictionary, or takes one out. The checker has the new list before
/// any window hears of the change, so that what they check again is checked against it.
#[tauri::command]
pub async fn spelling_word<R: Runtime>(
    app: AppHandle<R>,
    word: String,
    add: bool,
) -> Result<Settings, WireError> {
    let store = app.state::<StoreState>().store()?;
    let loaded = blocking(move || store.spelling_word(&word, add)).await?;
    apply_words(&app, &loaded.value.spelling_words);
    Ok(finish_settings(&app, loaded))
}

/// How the main window is laid out, as last stored. Any window may read it (an editor window
/// starts with the column width the main window ended with).
#[tauri::command]
pub async fn layout_get<R: Runtime>(app: AppHandle<R>) -> Result<WindowLayout, WireError> {
    let store = app.state::<StoreState>().store()?;
    let loaded = blocking(move || store.layout_get()).await?;
    announce_corrupt(&app, &loaded.corrupt);
    Ok(loaded.value)
}

/// Stores a change to the main window's layout. Only the main window writes it: an editor window
/// has the editor layout by kind and no layout of its own to remember.
#[tauri::command]
pub async fn layout_set<R: Runtime>(
    app: AppHandle<R>,
    window: WebviewWindow<R>,
    patch: Map<String, Value>,
) -> Result<WindowLayout, WireError> {
    if window.label() != crate::windows::MAIN {
        return Err(WireError {
            kind: "Denied".to_owned(),
            message: "only the main window stores its layout".to_owned(),
            path: None,
            details: None,
        });
    }
    let store = app.state::<StoreState>().store()?;
    let loaded = blocking(move || store.layout_set(patch)).await?;
    announce_corrupt(&app, &loaded.corrupt);
    Ok(loaded.value)
}

#[tauri::command]
pub async fn pins_get<R: Runtime>(app: AppHandle<R>) -> Result<Pins, WireError> {
    let store = app.state::<StoreState>().store()?;
    let loaded = blocking(move || store.pins_get()).await?;
    Ok(finish(&app, loaded, EVENT_PINS_CHANGED))
}

#[tauri::command]
pub async fn pin<R: Runtime>(
    app: AppHandle<R>,
    path: WirePath,
    as_editor: bool,
) -> Result<Pins, WireError> {
    let store = app.state::<StoreState>().store()?;
    let loaded = blocking(move || store.pin(&path, as_editor)).await?;
    Ok(finish(&app, loaded, EVENT_PINS_CHANGED))
}

#[tauri::command]
pub async fn pin_editor_set<R: Runtime>(
    app: AppHandle<R>,
    path: WirePath,
    on: bool,
) -> Result<Pins, WireError> {
    let store = app.state::<StoreState>().store()?;
    let loaded = blocking(move || store.pin_editor_set(&path, on)).await?;
    Ok(finish(&app, loaded, EVENT_PINS_CHANGED))
}

#[tauri::command]
pub async fn unpin<R: Runtime>(app: AppHandle<R>, path: WirePath) -> Result<Pins, WireError> {
    let store = app.state::<StoreState>().store()?;
    let loaded = blocking(move || store.unpin(&path)).await?;
    Ok(finish(&app, loaded, EVENT_PINS_CHANGED))
}

/// Unpins everything: the Settings window's Clear pins.
#[tauri::command]
pub async fn pins_clear<R: Runtime>(app: AppHandle<R>) -> Result<Pins, WireError> {
    let store = app.state::<StoreState>().store()?;
    let loaded = blocking(move || store.pins_clear()).await?;
    Ok(finish(&app, loaded, EVENT_PINS_CHANGED))
}

#[tauri::command]
pub async fn pins_reorder<R: Runtime>(
    app: AppHandle<R>,
    paths: Vec<WirePath>,
) -> Result<Pins, WireError> {
    let store = app.state::<StoreState>().store()?;
    let loaded = blocking(move || store.pins_reorder(&paths)).await?;
    Ok(finish(&app, loaded, EVENT_PINS_CHANGED))
}

#[tauri::command]
pub async fn recents_get<R: Runtime>(app: AppHandle<R>) -> Result<Recents, WireError> {
    let store = app.state::<StoreState>().store()?;
    let loaded = blocking(move || store.recents_get()).await?;
    Ok(finish(&app, loaded, EVENT_RECENTS_CHANGED))
}

#[tauri::command]
pub async fn recent_touch<R: Runtime>(
    app: AppHandle<R>,
    path: WirePath,
    as_editor: bool,
) -> Result<Recents, WireError> {
    let store = app.state::<StoreState>().store()?;
    let loaded = blocking(move || store.recent_touch(&path, as_editor)).await?;
    Ok(finish(&app, loaded, EVENT_RECENTS_CHANGED))
}

#[tauri::command]
pub async fn recent_remove<R: Runtime>(
    app: AppHandle<R>,
    path: WirePath,
) -> Result<Recents, WireError> {
    let store = app.state::<StoreState>().store()?;
    let loaded = blocking(move || store.recent_remove(&path)).await?;
    Ok(finish(&app, loaded, EVENT_RECENTS_CHANGED))
}

/// Empties the recents: the Settings window's Clear recents.
#[tauri::command]
pub async fn recents_clear<R: Runtime>(app: AppHandle<R>) -> Result<Recents, WireError> {
    let store = app.state::<StoreState>().store()?;
    let loaded = blocking(move || store.recents_clear()).await?;
    Ok(finish(&app, loaded, EVENT_RECENTS_CHANGED))
}

/// Where the user was in the document at `path` when it was last open, or none.
#[tauri::command]
pub async fn place_get<R: Runtime>(
    app: AppHandle<R>,
    path: WirePath,
) -> Result<Option<Place>, WireError> {
    let store = app.state::<StoreState>().store()?;
    let loaded = blocking(move || store.place_get(&path)).await?;
    announce_corrupt(&app, &loaded.corrupt);
    Ok(loaded.value)
}

/// Keeps where the user is in the document at `path`; a part `place` does not have stays as it
/// was. No window shows places, so no event says one changed.
#[tauri::command]
pub async fn place_put<R: Runtime>(
    app: AppHandle<R>,
    path: WirePath,
    place: Place,
) -> Result<(), WireError> {
    let store = app.state::<StoreState>().store()?;
    let loaded = blocking(move || store.place_put(&path, &place)).await?;
    announce_corrupt(&app, &loaded.corrupt);
    Ok(())
}

/// The keys and mouse buttons bound to actions, for every window's shortcuts and menus.
#[tauri::command]
pub async fn binds_get<R: Runtime>(app: AppHandle<R>) -> Result<Binds, WireError> {
    let store = app.state::<StoreState>().store()?;
    let loaded = blocking(move || store.binds_get()).await?;
    Ok(finish(&app, loaded, EVENT_BINDS_CHANGED))
}

/// Sets the binds of some actions and gives others back their defaults: the Settings window's
/// Keys section.
#[tauri::command]
pub async fn binds_set<R: Runtime>(
    app: AppHandle<R>,
    patch: BindsPatch,
) -> Result<Binds, WireError> {
    let store = app.state::<StoreState>().store()?;
    let loaded = blocking(move || store.binds_set(patch)).await?;
    Ok(finish(&app, loaded, EVENT_BINDS_CHANGED))
}

/// Deletes every bind of the user's: the Settings window's Reset all binds.
#[tauri::command]
pub async fn binds_clear<R: Runtime>(app: AppHandle<R>) -> Result<Binds, WireError> {
    let store = app.state::<StoreState>().store()?;
    let loaded = blocking(move || store.binds_clear()).await?;
    Ok(finish(&app, loaded, EVENT_BINDS_CHANGED))
}

#[tauri::command]
pub async fn prune<R: Runtime>(app: AppHandle<R>) -> Result<PruneReport, WireError> {
    let store = app.state::<StoreState>().store()?;
    let report = blocking(move || store.prune()).await?;
    announce_corrupt(&app, &report.corrupt);
    let reset = report.corrupt.iter().any(|r| r.moved_to.is_some());
    if reset || !report.pins_removed.is_empty() {
        let _ = app.emit(EVENT_PINS_CHANGED, &report.pins);
    }
    if reset || !report.recents_removed.is_empty() {
        let _ = app.emit(EVENT_RECENTS_CHANGED, &report.recents);
    }
    Ok(report)
}

/// Hands over, once, the corrupt-file reports found since the last call.
#[tauri::command]
pub fn store_errors_take<R: Runtime>(app: AppHandle<R>) -> Vec<CorruptReport> {
    std::mem::take(
        &mut *app
            .state::<StoreState>()
            .pending
            .lock()
            .unwrap_or_else(PoisonError::into_inner),
    )
}
