// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

//! The window of a slide show. There is one show at a time: the window that
//! holds a deck starts it, and it ends with that window. The show itself is the
//! engine's (kernkraft's `slides_show`); this opens its window on the right
//! screen and tells it which deck to show.

use std::sync::{Mutex, MutexGuard, PoisonError};

use gtk::prelude::{GtkWindowExt, WidgetExt};
use kernkraft_tauri::WireError;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, Runtime, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use crate::windows::{window_error, window_kind, wire_error, WindowKind};

/// The label of the window the audience sees.
pub const SHOW: &str = "show";

/// What the show window is told. The slides are passed through as the deck
/// lists them.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ShowConfig {
    handle: i64,
    from: Option<u32>,
    presenter: bool,
    width: f64,
    height: f64,
    slides: serde_json::Value,
}

struct Active {
    /// The window that holds the deck.
    owner: String,
    config: ShowConfig,
}

#[derive(Default)]
pub struct Shows(Mutex<Option<Active>>);

impl Shows {
    fn lock(&self) -> MutexGuard<'_, Option<Active>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

/// The screen the show covers, of `count` screens of which `primary` is the
/// person's own: the first other one, where there is one, as a projector is.
pub fn show_screen(count: usize, primary: usize) -> usize {
    (0..count).find(|&n| n != primary).unwrap_or(0)
}

#[tauri::command]
pub async fn show_start<R: Runtime>(
    app: AppHandle<R>,
    window: WebviewWindow<R>,
    config: ShowConfig,
) -> Result<(), WireError> {
    if !matches!(
        window_kind(window.label()),
        Some(WindowKind::Main | WindowKind::Document | WindowKind::Editor)
    ) {
        return Err(wire_error(
            "Denied",
            "only a window that holds a deck starts a show",
            None,
        ));
    }
    {
        let shows = app.state::<Shows>();
        let mut active = shows.lock();
        if active.is_some() {
            return Err(wire_error("Busy", "a slide show is already running", None));
        }
        *active = Some(Active {
            owner: window.label().to_owned(),
            config,
        });
    }
    let built = WebviewWindowBuilder::new(&app, SHOW, WebviewUrl::default())
        .title("Kern Slide Show")
        .disable_drag_drop_handler()
        .fullscreen(true)
        .build();
    match built {
        Ok(show) => {
            cover_screen(&app, show);
            Ok(())
        }
        Err(e) => {
            *app.state::<Shows>().lock() = None;
            Err(window_error(e))
        }
    }
}

/// Moves a full screen window to the screen a show belongs on. Where there is
/// no GTK window to move it stays where the compositor put it, still full
/// screen.
fn cover_screen<R: Runtime>(app: &AppHandle<R>, window: WebviewWindow<R>) {
    let done = app.run_on_main_thread(move || {
        if !gtk::is_initialized_main_thread() {
            return;
        }
        let Ok(gtk_window) = window.gtk_window() else {
            return;
        };
        let (Some(display), Some(screen)) =
            (gtk::gdk::Display::default(), WidgetExt::screen(&gtk_window))
        else {
            return;
        };
        let count = display.n_monitors();
        let primary = (0..count)
            .find(|&n| {
                display
                    .monitor(n)
                    .is_some_and(|m| gtk::gdk::prelude::MonitorExt::is_primary(&m))
            })
            .unwrap_or(0);
        let at = show_screen(count.max(0) as usize, primary.max(0) as usize);
        gtk_window.fullscreen_on_monitor(&screen, at as i32);
    });
    if let Err(e) = done {
        eprintln!("kern: the show could not be moved to its screen: {e}");
    }
}

#[tauri::command]
pub fn show_info<R: Runtime>(
    app: AppHandle<R>,
    window: WebviewWindow<R>,
) -> Result<ShowConfig, WireError> {
    if window.label() != SHOW {
        return Err(wire_error(
            "Denied",
            "only the show's window asks what it shows",
            None,
        ));
    }
    app.state::<Shows>()
        .lock()
        .as_ref()
        .map(|a| a.config.clone())
        .ok_or_else(|| wire_error("NotFound", "no slide show is running", None))
}

/// Ends the show of deck `handle`, asked by the show or by the window holding
/// the deck.
#[tauri::command]
pub fn show_end<R: Runtime>(
    app: AppHandle<R>,
    window: WebviewWindow<R>,
    handle: i64,
) -> Result<(), WireError> {
    let asked = window.label();
    let ends = app
        .state::<Shows>()
        .lock()
        .as_ref()
        .is_some_and(|a| a.config.handle == handle && (asked == SHOW || asked == a.owner));
    if ends {
        end(&app)?;
    }
    Ok(())
}

fn end<R: Runtime>(app: &AppHandle<R>) -> Result<(), WireError> {
    *app.state::<Shows>().lock() = None;
    match app.get_webview_window(SHOW) {
        Some(show) => show.destroy().map_err(window_error),
        None => Ok(()),
    }
}

/// A window is gone: the show goes with its own window or the deck's.
pub fn window_gone<R: Runtime>(app: &AppHandle<R>, label: &str) {
    let Some(shows) = app.try_state::<Shows>() else {
        return;
    };
    let ends = shows
        .lock()
        .as_ref()
        .is_some_and(|a| label == SHOW || label == a.owner);
    if ends {
        if let Err(e) = end(app) {
            eprintln!("kern: the show's window did not close: {}", e.message);
        }
    }
}
