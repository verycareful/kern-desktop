// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

//! A mock-runtime app with the window commands, shared by the window tests.
#![allow(dead_code)]

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

use kern_lib::instance::Launches;
use kern_lib::store::Store;
use kern_lib::store_cmds::StoreState;
use kern_lib::windows::{WindowState, EVENT_OPEN};
use kernkraft_tauri::WirePath;
use serde_json::{json, Value};
use tauri::ipc::{CallbackFn, InvokeBody};
use tauri::test::{
    get_ipc_response, mock_builder, mock_context, noop_assets, MockRuntime, INVOKE_KEY,
};
use tauri::utils::acl::ExecutionContext;
use tauri::utils::config::WindowConfig;
use tauri::webview::InvokeRequest;
use tauri::{App, AppHandle, EventId, Listener, Manager, RunEvent, WebviewWindowBuilder};

/// How long a test waits to be sure something does not happen.
pub const QUIET: Duration = Duration::from_millis(300);

/// The window [`Env::run`] makes after a driver panics; no test uses it.
const TEARDOWN: &str = "harness-teardown";

pub const COMMANDS: [&str; 25] = [
    "open_paths",
    "doc_opened",
    "doc_closed",
    "doc_moved",
    "place_get",
    "place_put",
    "doc_open_elsewhere",
    "open_pending_take",
    "detach_doc",
    "detached",
    "refuse_detach",
    "open_editor",
    "move_doc_to_main",
    "adopted",
    "refuse_adoption",
    "hand_doc",
    "hand_refused",
    "confirm_close",
    "open_settings",
    "restart_request",
    "restart_abandon",
    "session_put",
    "session_closed_get",
    "session_restore_closed",
    "session_closed_dismiss",
];

/// Set once the user directories this test binary reads are its own.
static OWN_XDG: OnceLock<()> = OnceLock::new();

/// Says the test binary has pointed the XDG variables at a tree of its own, before it builds
/// an app.
pub fn own_xdg() {
    let _ = OWN_XDG.set(());
}

/// Opening a file from inside Kern follows the defaults of whoever runs Kern, and starts the
/// application they name. A test binary without a tree of its own is pointed at directories
/// that do not exist, so nothing of the person running the tests is read or started.
fn private_xdg() {
    OWN_XDG.get_or_init(|| {
        let none = Path::new(env!("CARGO_TARGET_TMPDIR")).join("no-user-files");
        for var in [
            "HOME",
            "XDG_CONFIG_HOME",
            "XDG_DATA_HOME",
            "XDG_CONFIG_DIRS",
        ] {
            std::env::set_var(var, none.join(var));
        }
    });
}

/// The place of a tab of window `window`, as it travels.
pub fn tab(window: &str, id: &str) -> Value {
    json!({"kind": "tab", "window": window, "tab_id": id})
}

/// How the window a tab moves to answers `detach_doc`.
#[derive(Clone, Copy, Debug)]
pub enum Answer {
    /// It holds the document and has registered it.
    Holds,
    /// It will not take it, with this reason.
    Refuses(&'static str),
    /// It never answers.
    Silent,
}

/// What a test drives the app with; it can move to a thread.
#[derive(Clone)]
pub struct Ctx {
    pub files: PathBuf,
    /// The state directory of the app's store, where `session.json` is.
    pub state: PathBuf,
    pub handle: AppHandle<MockRuntime>,
}

pub struct Env {
    _tmp: tempfile::TempDir,
    pub app: App<MockRuntime>,
    pub ctx: Ctx,
    /// The run events seen by [`Env::run`], in order: `exit_requested`,
    /// `cleared` (one turn of the loop done) and `exit`.
    pub run_log: Arc<Mutex<Vec<&'static str>>>,
}

impl std::ops::Deref for Env {
    type Target = Ctx;
    fn deref(&self) -> &Ctx {
        &self.ctx
    }
}

impl Env {
    /// Runs the mock event loop on this thread, which is the only way a
    /// close or destroy takes effect, while `driver` plays the frontend on
    /// another. The driver starts once the loop delivers `Ready`: before
    /// that the mock runtime applies a destroy on the calling thread without
    /// any exit request, and the app's setup has not run. The loop ends when
    /// every window is gone, so the driver's windows are destroyed after it
    /// returns, panic or not.
    ///
    /// A driver that panics may leave the app in a state the loop never
    /// leaves: a pending launch prevents the exit, and with no window left
    /// there is nothing more to destroy. So after a panic the harness lets
    /// the next exit request through and destroys a window of its own as
    /// well as the driver's; the loop ends and the panic is raised here.
    pub fn run(self, driver: impl FnOnce(Ctx) + Send + 'static) {
        let ctx = self.ctx.clone();
        let failed = Arc::new(AtomicBool::new(false));
        let (ready_tx, ready_rx) = mpsc::channel::<()>();
        let t = std::thread::spawn({
            let failed = failed.clone();
            move || {
                // An Err means the loop ended without Ready; destroying the
                // windows below is then harmless.
                let started = ready_rx.recv().is_ok();
                let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                    assert!(started, "the event loop ended before Ready");
                    driver(ctx.clone())
                }));
                // The teardown is what ends the loop, so a panic in it must not end this
                // thread before the windows are destroyed: each step is guarded, and the
                // destroying goes on whatever the building did. (A loop that has no window
                // left and cannot be given one is the one case this cannot end.)
                let guarded = |step: &dyn Fn()| {
                    let _ = std::panic::catch_unwind(std::panic::AssertUnwindSafe(step));
                };
                if r.is_err() {
                    failed.store(true, Ordering::SeqCst);
                    // A runtime window the loop removes, whatever the
                    // driver already destroyed.
                    guarded(&|| {
                        let _ =
                            WebviewWindowBuilder::new(&ctx.handle, TEARDOWN, Default::default())
                                .build();
                    });
                }
                guarded(&|| {
                    for w in ctx.handle.webview_windows().values() {
                        let _ = w.destroy();
                    }
                });
                r
            }
        });
        let log = self.run_log.clone();
        self.app.run_return(move |app, event| {
            let name = match &event {
                RunEvent::ExitRequested { .. } => Some("exit_requested"),
                RunEvent::MainEventsCleared => Some("cleared"),
                RunEvent::Exit => Some("exit"),
                _ => None,
            };
            let ready = matches!(event, RunEvent::Ready);
            let abandon = name == Some("exit_requested") && failed.load(Ordering::SeqCst);
            if !abandon {
                kern_lib::windows::on_run_event(app, event);
            }
            if let Some(n) = name {
                log.lock().unwrap().push(n);
            }
            if ready {
                let _ = ready_tx.send(());
            }
        });
        if let Err(p) = t.join().unwrap() {
            std::panic::resume_unwind(p);
        }
    }
}

pub fn env(adopt_timeout: Duration) -> Env {
    env_with(adopt_timeout, None)
}

/// [`env`] plus a plugin of the test's own, e.g. to hold a window's creation.
pub fn env_with(
    adopt_timeout: Duration,
    extra: Option<tauri::plugin::TauriPlugin<MockRuntime>>,
) -> Env {
    env_state(WindowState::new(adopt_timeout), extra)
}

/// [`env_with`] over a window state of the test's own, e.g. one whose registry looks files up with a
/// stat of the test's choosing.
pub fn env_state(
    state: WindowState,
    extra: Option<tauri::plugin::TauriPlugin<MockRuntime>>,
) -> Env {
    private_xdg();
    let tmp = tempfile::tempdir().unwrap();
    let files = tmp.path().canonicalize().unwrap().join("files");
    fs::create_dir(&files).unwrap();
    let state_dir = tmp.path().canonicalize().unwrap().join("state");
    let config_dir = tmp.path().canonicalize().unwrap().join("config");
    let mut ctx = mock_context(noop_assets());
    ctx.config_mut().app.windows.push(WindowConfig {
        label: "main".to_owned(),
        create: false,
        ..Default::default()
    });
    for cmd in COMMANDS {
        ctx.runtime_authority_mut()
            .__allow_command(cmd.to_owned(), ExecutionContext::Local);
    }
    let mut builder = mock_builder();
    if let Some(p) = extra {
        builder = builder.plugin(p);
    }
    let app = builder
        .plugin(kernkraft_tauri::init())
        .manage(state)
        .manage(Launches::default())
        .manage(StoreState::new(Store::new(config_dir, state_dir.clone())))
        .on_window_event(kern_lib::windows::on_window_event)
        .invoke_handler(tauri::generate_handler![
            kern_lib::windows::open_paths,
            kern_lib::windows::doc_opened,
            kern_lib::windows::doc_closed,
            kern_lib::windows::doc_moved,
            kern_lib::store_cmds::place_get,
            kern_lib::store_cmds::place_put,
            kern_lib::windows::doc_open_elsewhere,
            kern_lib::windows::open_pending_take,
            kern_lib::windows::detach_doc,
            kern_lib::windows::detached,
            kern_lib::windows::refuse_detach,
            kern_lib::windows::open_editor,
            kern_lib::windows::move_doc_to_main,
            kern_lib::windows::adopted,
            kern_lib::windows::refuse_adoption,
            kern_lib::windows::hand_doc,
            kern_lib::windows::hand_refused,
            kern_lib::windows::confirm_close,
            kern_lib::windows::open_settings,
            kern_lib::restart::restart_request,
            kern_lib::restart::restart_abandon,
            kern_lib::session::session_put,
            kern_lib::session::session_closed_get,
            kern_lib::session::session_restore_closed,
            kern_lib::session::session_closed_dismiss,
        ])
        .build(ctx)
        .unwrap();
    // A window to call from that is neither main nor a document.
    WebviewWindowBuilder::new(&app, "probe", Default::default())
        .build()
        .unwrap();
    kern_lib::windows::announce_releases(app.handle()).unwrap();
    kern_lib::session::manage(app.handle());
    let handle = app.handle().clone();
    Env {
        _tmp: tmp,
        app,
        ctx: Ctx {
            files,
            state: state_dir,
            handle,
        },
        run_log: Arc::default(),
    }
}

impl Ctx {
    pub fn call_from(&self, label: &str, cmd: &str, args: Value) -> Result<Value, Value> {
        invoke(&self.handle, label, cmd, args)
    }

    pub fn call(&self, cmd: &str, args: Value) -> Result<Value, Value> {
        self.call_from("probe", cmd, args)
    }

    /// Opens `paths` and returns the outcomes.
    pub fn open(&self, paths: &[&Path], origin: &str, gesture: &str) -> Vec<Value> {
        let paths: Vec<Value> = paths.iter().map(|p| wp(p)).collect();
        let out = self
            .call(
                "open_paths",
                json!({"paths": paths, "origin": origin, "gesture": gesture}),
            )
            .unwrap();
        out.as_array().unwrap().clone()
    }

    /// Calls `detach_doc` from window `from` for tab `tab_id` holding `path`,
    /// and plays the new window `label` answering as `answer` once it exists.
    /// Resolves to the call's result.
    pub fn detach(
        &self,
        from: &str,
        tab_id: &str,
        path: &Path,
        state: Value,
        label: &str,
        answer: Answer,
    ) -> Result<Value, Value> {
        self.detach_as(from, tab_id, path, state, Value::Null, label, answer)
    }

    /// [`Env::detach`] for a tab that shows `format` (`null` for text).
    #[allow(clippy::too_many_arguments)]
    pub fn detach_as(
        &self,
        from: &str,
        tab_id: &str,
        path: &Path,
        state: Value,
        format: Value,
        label: &str,
        answer: Answer,
    ) -> Result<Value, Value> {
        std::thread::scope(|s| {
            let handle = self.handle.clone();
            let args =
                json!({"tabId": tab_id, "path": wp(path), "textState": state, "format": format});
            let from = from.to_owned();
            let call = s.spawn(move || invoke(&handle, &from, "detach_doc", args));
            wait_for("the new window", || self.exists(label));
            match answer {
                Answer::Holds => {
                    self.call_from(label, "detached", json!({"label": label}))
                        .unwrap();
                }
                Answer::Refuses(reason) => {
                    self.call_from(
                        label,
                        "refuse_detach",
                        json!({"label": label, "reason": reason}),
                    )
                    .unwrap();
                }
                Answer::Silent => {}
            }
            call.join().unwrap()
        })
    }

    /// Makes sure `main` exists (a folder opened from outside creates it,
    /// and its folder tab is the first thing queued for it).
    pub fn with_main(&self) {
        if !self.exists("main") {
            self.open(&[&self.files], "outside", "default");
        }
    }

    pub fn take(&self, label: &str) -> Vec<Value> {
        self.call_from(label, "open_pending_take", json!({}))
            .unwrap()
            .as_array()
            .unwrap()
            .clone()
    }

    /// What window `label` is sent up to and with the first `event`, each as `open_pending_take`
    /// gives it. The take makes the window ready, so what is sent after it comes as an event and
    /// not through the queue.
    pub fn take_until(&self, label: &str, event: &'static str) -> Vec<Value> {
        let (tx, rx) = mpsc::channel();
        let mut heard: Vec<EventId> = Vec::new();
        for name in [EVENT_OPEN, event] {
            let tx = tx.clone();
            heard.push(self.handle.listen_any(name, move |e| {
                let payload: Value = serde_json::from_str(e.payload()).unwrap();
                let _ = tx.send(json!({ "event": name, "payload": payload }));
            }));
        }
        let mut sent = self.take(label);
        while !sent.iter().any(|s| s["event"] == event) {
            let next = rx.recv_timeout(WAIT_BOUND);
            sent.push(next.unwrap_or_else(|e| panic!("{event} never came to {label}: {e}")));
        }
        for id in heard {
            self.handle.unlisten(id);
        }
        sent
    }

    pub fn exists(&self, label: &str) -> bool {
        self.handle.get_webview_window(label).is_some()
    }

    pub fn text(&self, name: &str) -> PathBuf {
        let p = self.files.join(name);
        fs::write(&p, "plain text\n").unwrap();
        p
    }

    /// A file the MIME database knows as a PDF: the name and the header say so.
    pub fn pdf(&self, name: &str) -> PathBuf {
        let p = self.files.join(name);
        fs::write(&p, b"%PDF-1.4\n%%EOF\n").unwrap();
        p
    }
}

pub fn invoke(
    app: &AppHandle<MockRuntime>,
    label: &str,
    cmd: &str,
    args: Value,
) -> Result<Value, Value> {
    let w = app.get_webview_window(label).unwrap();
    let request = InvokeRequest {
        cmd: cmd.to_owned(),
        callback: CallbackFn(0),
        error: CallbackFn(1),
        url: "tauri://localhost".parse().unwrap(),
        body: InvokeBody::Json(args),
        headers: Default::default(),
        invoke_key: INVOKE_KEY.to_string(),
    };
    get_ipc_response(&w, request).map(|b| b.deserialize::<Value>().unwrap())
}

pub fn wp(p: &Path) -> Value {
    serde_json::to_value(WirePath::from(p)).unwrap()
}

/// The longest [`wait_for`] waits: the longest these tests let anything take.
pub const WAIT_BOUND: Duration = Duration::from_secs(30);

pub fn wait_for(what: &str, f: impl Fn() -> bool) {
    let end = Instant::now() + WAIT_BOUND;
    while !f() {
        assert!(Instant::now() < end, "timed out waiting for {what}");
        std::thread::sleep(Duration::from_millis(10));
    }
}
