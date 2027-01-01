// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

//! The window of a slide show. There is one show at a time: the window that
//! holds a deck starts it, and it ends with that window. The show itself is the
//! engine's (kernkraft's `slides_show`); this opens its window on the right
//! screen and tells it which deck to show.

use std::sync::{Mutex, MutexGuard, PoisonError};

use gtk::prelude::{GtkWindowExt, WidgetExt};
use kernkraft_tauri::{KernkraftExt, WireError};
use serde::{Deserialize, Serialize};
use tauri::{
    AppHandle, Emitter, Manager, Runtime, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
};

use crate::windows::{blocking, window_error, window_kind, wire_error, WindowKind};

/// The label of the window the audience sees.
pub const SHOW: &str = "show";
/// The label of the speaker's window, where there is one.
pub const PRESENTER: &str = "presenter";
/// Tells the window that holds the deck that its show is over.
const EVENT_ENDED: &str = "kern://show-ended";
const PRESENTER_SIZE: (f64, f64) = (1100.0, 700.0);

/// Whether `label` is one of the show's own windows.
pub fn is_show_window(label: &str) -> bool {
    label == SHOW || label == PRESENTER
}

/// What the show window is told. The slides are passed through as the deck
/// lists them.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ShowConfig {
    handle: i64,
    from: Option<u32>,
    /// The custom show to play, by its id; none plays the deck.
    #[serde(default)]
    custom: Option<u32>,
    /// The show is a rehearsal, which times each slide.
    #[serde(default)]
    rehearse: bool,
    presenter: bool,
    /// The window that holds the deck.
    #[serde(default)]
    owner: String,
    read_only: bool,
    /// The person agreed to run the deck's macros since it was opened.
    #[serde(default)]
    macros_allowed: bool,
    width: f64,
    height: f64,
    slides: serde_json::Value,
}

struct Active {
    config: ShowConfig,
    /// The two windows have changed places.
    swapped: bool,
}

#[derive(Default)]
pub struct Shows(Mutex<Option<Active>>);

impl Shows {
    fn lock(&self) -> MutexGuard<'_, Option<Active>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

/// The screens of the show and of the presenter view, of `count` screens of
/// which `primary` is the person's own. The show takes the first other one, as
/// a projector is, and the presenter view the person's own; `swapped` changes
/// them round. With one screen the show has it and the presenter view is a
/// window like any other.
pub fn screens(count: usize, primary: usize, swapped: bool) -> (usize, Option<usize>) {
    match (0..count).find(|&n| n != primary) {
        None => (0, None),
        Some(other) if swapped => (primary, Some(other)),
        Some(other) => (other, Some(primary)),
    }
}

#[tauri::command]
pub async fn show_start<R: Runtime>(
    app: AppHandle<R>,
    window: WebviewWindow<R>,
    mut config: ShowConfig,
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
        config.owner = window.label().to_owned();
        *active = Some(Active {
            config: config.clone(),
            swapped: false,
        });
    }
    if let Err(e) = build(&app, config.presenter) {
        if let Err(left) = end(&app) {
            eprintln!("kern: the show's window did not close: {}", left.message);
        }
        return Err(window_error(e));
    }
    cover_screens(&app, false);
    Ok(())
}

fn build<R: Runtime>(app: &AppHandle<R>, presenter: bool) -> tauri::Result<()> {
    WebviewWindowBuilder::new(app, SHOW, WebviewUrl::default())
        .title("Kern Slide Show")
        .disable_drag_drop_handler()
        .fullscreen(true)
        .build()?;
    if presenter {
        WebviewWindowBuilder::new(app, PRESENTER, WebviewUrl::default())
            .title("Kern Presenter View")
            .disable_drag_drop_handler()
            .inner_size(PRESENTER_SIZE.0, PRESENTER_SIZE.1)
            .build()?;
    }
    Ok(())
}

/// Puts each of the show's windows on its screen. Where there is no GTK window
/// to move, it stays where the compositor put it.
fn cover_screens<R: Runtime>(app: &AppHandle<R>, swapped: bool) {
    let windows = [SHOW, PRESENTER].map(|label| app.get_webview_window(label));
    let done = app.run_on_main_thread(move || {
        if !gtk::is_initialized_main_thread() {
            return;
        }
        let Some(display) = gtk::gdk::Display::default() else {
            return;
        };
        let count = display.n_monitors().max(0);
        let primary = (0..count)
            .find(|&n| {
                display
                    .monitor(n)
                    .is_some_and(|m| gtk::gdk::prelude::MonitorExt::is_primary(&m))
            })
            .unwrap_or(0);
        let (show, presenter) = screens(count as usize, primary as usize, swapped);
        for (window, at) in windows.into_iter().zip([Some(show), presenter]) {
            let (Some(window), Some(at)) = (window, at) else {
                continue;
            };
            let Ok(gtk_window) = window.gtk_window() else {
                continue;
            };
            if let Some(screen) = WidgetExt::screen(&gtk_window) {
                gtk_window.fullscreen_on_monitor(&screen, at as i32);
            }
        }
    });
    if let Err(e) = done {
        eprintln!("kern: the show could not be moved to its screens: {e}");
    }
}

/// Changes the show and the presenter view round.
#[tauri::command]
pub fn show_swap<R: Runtime>(app: AppHandle<R>, window: WebviewWindow<R>) -> Result<(), WireError> {
    if !is_show_window(window.label()) {
        return Err(wire_error(
            "Denied",
            "only the show changes its screens",
            None,
        ));
    }
    let swapped = app.state::<Shows>().lock().as_mut().map(|a| {
        a.swapped = !a.swapped;
        a.swapped
    });
    if let Some(swapped) = swapped {
        cover_screens(&app, swapped);
    }
    Ok(())
}

#[tauri::command]
pub fn show_info<R: Runtime>(
    app: AppHandle<R>,
    window: WebviewWindow<R>,
) -> Result<ShowConfig, WireError> {
    if !is_show_window(window.label()) {
        return Err(wire_error(
            "Denied",
            "only the show's windows ask what it shows",
            None,
        ));
    }
    app.state::<Shows>()
        .lock()
        .as_ref()
        .map(|a| a.config.clone())
        .ok_or_else(|| wire_error("NotFound", "no slide show is running", None))
}

/// Writes what was typed into the text box `shape` of `slide`. It is the one
/// edit a show's window makes itself, which is why it is not granted the
/// engine's editing command: that one makes every edit.
#[tauri::command]
pub async fn show_type<R: Runtime>(
    app: AppHandle<R>,
    window: WebviewWindow<R>,
    slide: u32,
    shape: u32,
    text: String,
) -> Result<serde_json::Value, WireError> {
    if !is_show_window(window.label()) {
        return Err(wire_error(
            "Denied",
            "only the show types in its slide",
            None,
        ));
    }
    let handle = match app.state::<Shows>().lock().as_ref() {
        Some(active) if !active.config.read_only => active.config.handle,
        Some(_) => {
            return Err(wire_error(
                "Denied",
                "the presentation is read-only, so it is not changed",
                None,
            ))
        }
        None => return Err(wire_error("NotFound", "no slide show is running", None)),
    };
    let request = serde_json::json!({
        "handle": handle,
        "edits": [{
            "type": "object",
            "slide": slide,
            "op": { "type": "setControl", "shape": shape, "change": { "text": text } },
        }],
    });
    blocking(move || {
        let request = serde_json::from_value(request)
            .map_err(|e| wire_error("BadValue", e.to_string(), None))?;
        let changed = app.kernkraft().slides_edit(request)?;
        Ok(serde_json::Value::Object(changed))
    })
    .await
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
    let ends = app.state::<Shows>().lock().as_ref().is_some_and(|a| {
        a.config.handle == handle && (is_show_window(asked) || asked == a.config.owner)
    });
    if ends {
        end(&app)?;
    }
    Ok(())
}

fn end<R: Runtime>(app: &AppHandle<R>) -> Result<(), WireError> {
    // Taken first, so that the windows' going finds nothing to end again.
    let Some(ended) = app.state::<Shows>().lock().take() else {
        return Ok(());
    };
    let told = app.emit_to(
        ended.config.owner.as_str(),
        EVENT_ENDED,
        serde_json::json!({ "handle": ended.config.handle }),
    );
    if let Err(e) = told {
        eprintln!("kern: the deck's window was not told the show ended: {e}");
    }
    for label in [PRESENTER, SHOW] {
        if let Some(window) = app.get_webview_window(label) {
            window.destroy().map_err(window_error)?;
        }
    }
    Ok(())
}

/// A window is gone: the show goes with its own windows or the deck's.
pub fn window_gone<R: Runtime>(app: &AppHandle<R>, label: &str) {
    let Some(shows) = app.try_state::<Shows>() else {
        return;
    };
    let ends = shows
        .lock()
        .as_ref()
        .is_some_and(|a| is_show_window(label) || label == a.config.owner);
    if ends {
        if let Err(e) = end(app) {
            eprintln!("kern: the show's window did not close: {}", e.message);
        }
    }
}
