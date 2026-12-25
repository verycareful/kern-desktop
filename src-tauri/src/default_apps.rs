// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

//! Making applications the default for the types Kern takes (handled.rs), and giving back
//! what Kern took the place of; and the commands Settings shows and changes them with.
//!
//! Defaults are the user's own files, so: nothing is changed without the person asking;
//! before Kern takes a type, what was chosen for it is recorded (`previous-defaults.json`);
//! before many types change at once, `mimeapps.list` is copied beside itself; and after every
//! change the list is read again, since `xdg-mime` reports success even when it could not
//! write, and each type that did not take is named.
//!
//! While Kern is the default for folders, the person's D-Bus service file lets other
//! applications start it to show a folder (fm_service.rs); a change of the folder default
//! writes or removes it, and giving the defaults back removes it.

use std::collections::BTreeMap;
use std::fs::{self, OpenOptions};
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use kernkraft_fs::{base_dirs, BaseDirs};
use kernkraft_tauri::WireError;
use kernkraft_xdg_apps::{set_defaults, AppRegistry, AppsError, DesktopEntry, MimeDb};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, Runtime};

use crate::fm_service;
use crate::handled::{
    is_handled, is_usually_another_app_s, DIRECTORY_MIME, KERN_DESKTOP_ID as KERN,
};
use crate::open::{DECK_MIMES, EPUB_MIME, PDF_MIME};
use crate::store::{CorruptReport, Store};
use crate::store_cmds::{announce_corrupt, blocking, StoreState};
use crate::windows::wire_error;

/// `xdg-mime default <id> <type>...`, as kernkraft's `set_defaults` runs it.
pub type Setter<'a> = &'a dyn Fn(&str, &[&str]) -> Result<(), AppsError>;

/// The type a group of text types is represented by.
pub const PLAIN_TEXT: &str = "text/plain";

/// The groups a default is chosen for at once.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Group {
    Folders,
    Pdf,
    Slides,
    Books,
    Text,
}

/// What a change of defaults did.
#[derive(Clone, Debug, Default, PartialEq, Serialize)]
pub struct Changed {
    /// The types for which another default still stands.
    pub not_taken: Vec<String>,
    /// A record of earlier defaults that could not be read and was moved aside.
    #[serde(skip)]
    pub corrupt: Vec<CorruptReport>,
    /// When the folder default changed: why Kern's D-Bus service file could not be written
    /// for Kern, or removed for another application, if it could not, or why the running
    /// session does not know of the change yet.
    pub fm_service: Option<WireError>,
    /// Kern's D-Bus service file was written or removed, which the bus is to be told
    /// ([`Changed::tell_bus`]).
    #[serde(skip)]
    pub service_changed: bool,
}

impl Changed {
    /// Asks the bus to read its service files again when Kern's changed; a failure is said in
    /// `fm_service`.
    pub fn tell_bus(mut self) -> Self {
        if self.service_changed {
            if let Err(e) = fm_service::reload_bus() {
                self.fm_service = Some(WireError {
                    message: format!("The default file manager changed, but {}", e.message),
                    ..e
                });
            }
        }
        self
    }
}

/// What giving the earlier defaults back did.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Restored {
    pub restored: usize,
    /// The types whose earlier application could not be made the default again.
    pub failed: Vec<String>,
    /// The record that could not be read: what it held is not given back.
    pub corrupt: Vec<CorruptReport>,
    /// Why Kern's D-Bus service file could not be removed, if it could not.
    pub service_left: Option<WireError>,
    /// The file was removed, which the bus is to be told ([`Restored::tell_bus`]).
    pub service_removed: bool,
    /// Why the running session does not know of the removal yet, if it could not be told.
    pub bus_not_told: Option<WireError>,
}

impl Restored {
    /// Asks the bus to read its service files again when Kern's was removed.
    pub fn tell_bus(mut self) -> Self {
        if self.service_removed {
            self.bus_not_told = fm_service::reload_bus().err();
        }
        self
    }

    /// One line for the uninstaller to show.
    pub fn summary(&self) -> String {
        let mut line = format!("Default applications given back: {}.", self.restored);
        if !self.failed.is_empty() {
            line.push_str(&format!(
                " Not given back, choose these again: {}.",
                self.failed.join(", ")
            ));
        }
        if let Some(e) = &self.service_left {
            line.push_str(&format!(
                " The file that lets other applications start Kern to show a folder is left: {}.",
                e.message
            ));
        }
        if let Some(e) = &self.bus_not_told {
            line.push_str(&format!(
                " The file that lets other applications start Kern to show a folder is removed, but {}.",
                e.message
            ));
        }
        line
    }
}

pub(crate) fn apps_error(e: AppsError) -> WireError {
    wire_error("Apps", e.to_string(), None)
}

/// The MIME database of `base`'s data directories.
pub fn mime_db(base: &BaseDirs) -> Result<MimeDb, WireError> {
    let dirs: Vec<PathBuf> = std::iter::once(base.data.clone())
        .chain(base.data_dirs.iter().cloned())
        .collect();
    MimeDb::load(&dirs).map_err(apps_error)
}

pub(crate) fn registry(base: &BaseDirs) -> Result<AppRegistry, WireError> {
    AppRegistry::load(base).map_err(apps_error)
}

/// An association file that could not be read.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Unreadable {
    /// The file, the line where there is one, and what is wrong.
    pub why: String,
    /// One of the person's own, in `$XDG_CONFIG_HOME` or `$XDG_DATA_HOME/applications`.
    pub own: bool,
}

/// The association files `registry` left out because it could not read them.
fn unreadable_lists(base: &BaseDirs, registry: &AppRegistry) -> Vec<Unreadable> {
    let own = [base.config.clone(), base.data.join("applications")];
    registry
        .skipped()
        .iter()
        .filter_map(|e| {
            let path = match e {
                AppsError::MalformedMimeApps { path, .. } | AppsError::Io { path, .. } => path,
                _ => return None,
            };
            path.file_name()?
                .to_str()?
                .ends_with("mimeapps.list")
                .then(|| Unreadable {
                    why: e.to_string(),
                    own: path.parent().is_some_and(|p| own.iter().any(|d| d == p)),
                })
        })
        .collect()
}

/// Refuses while one of the person's own lists cannot be read: what it holds is not seen, so
/// nothing of it could be recorded, and `xdg-mime` writes over it all the same.
fn require_own_lists(base: &BaseDirs, registry: &AppRegistry) -> Result<(), WireError> {
    let why: Vec<String> = unreadable_lists(base, registry)
        .into_iter()
        .filter(|list| list.own)
        .map(|list| list.why)
        .collect();
    if why.is_empty() {
        return Ok(());
    }
    Err(wire_error(
        "UnreadableDefaults",
        format!(
            "{}. Nothing was changed: what that file holds cannot be seen, and a change could \
             overwrite it. Mend the file, then try again.",
            why.join("; ")
        ),
        None,
    ))
}

/// The application chosen for `mime` itself, by its desktop file ID.
pub fn explicit(base: &BaseDirs, mime: &str) -> Result<Option<String>, WireError> {
    let db = mime_db(base)?;
    Ok(registry(base)?
        .explicit_default(mime, &db)
        .map(|e| e.id.clone()))
}

/// The defaults an open from inside Kern follows, read once for all the files of one open.
pub struct Inside {
    db: MimeDb,
    registry: AppRegistry,
    unreadable: Vec<Unreadable>,
}

impl Inside {
    pub fn load(base: &BaseDirs) -> Result<Inside, WireError> {
        let registry = registry(base)?;
        Ok(Inside {
            db: mime_db(base)?,
            unreadable: unreadable_lists(base, &registry),
            registry,
        })
    }

    /// Why the choice for `mime` cannot be told: the person's own lists that could not be
    /// read and, for a type whose system default is asked too, the system's. Empty when it
    /// can be told.
    pub fn unreadable(&self, mime: &str) -> Vec<String> {
        let system_asked = is_usually_another_app_s(mime);
        self.unreadable
            .iter()
            .filter(|list| list.own || system_asked)
            .map(|list| list.why.clone())
            .collect()
    }

    /// The application that opens a document of type `mime` in Kern's place: the one
    /// chosen for exactly this type; else, for a type another kind of application is for, the
    /// system's default. `None` is Kern, also when either of those is Kern and when the
    /// choice cannot be told ([`Inside::unreadable`]).
    pub fn other_app(&self, mime: &str) -> Option<String> {
        if !self.unreadable(mime).is_empty() {
            return None;
        }
        self.registry
            .explicit_default(mime, &self.db)
            .or_else(|| {
                is_usually_another_app_s(mime)
                    .then(|| self.registry.default_for(mime, &self.db))
                    .flatten()
            })
            .filter(|app| app.id != KERN)
            .map(|app| app.id.clone())
    }
}

/// Every type Kern takes on this machine, sorted.
pub fn handled_types(db: &MimeDb) -> Vec<String> {
    let mut types: Vec<String> = db
        .types()
        .into_iter()
        .filter(|mime| is_handled(db, mime))
        .map(str::to_owned)
        .chain([DIRECTORY_MIME, PDF_MIME, EPUB_MIME].map(str::to_owned))
        .chain(DECK_MIMES.map(str::to_owned))
        .collect();
    types.sort_unstable();
    types.dedup();
    types
}

fn text_types(db: &MimeDb) -> Vec<String> {
    handled_types(db)
        .into_iter()
        .filter(|mime| {
            ![DIRECTORY_MIME, PDF_MIME, EPUB_MIME].contains(&mime.as_str())
                && !DECK_MIMES.contains(&mime.as_str())
        })
        .collect()
}

/// Of `all`, what choosing `id` changes: every one for Kern, else `own` and those it declares.
fn declared_of(
    base: &BaseDirs,
    id: &str,
    all: Vec<String>,
    own: &str,
) -> Result<Vec<String>, WireError> {
    if id == KERN {
        return Ok(all);
    }
    let registry = registry(base)?;
    let declared = registry.get(id).map(|app| &app.mime_types);
    Ok(all
        .into_iter()
        .filter(|mime| mime == own || declared.is_some_and(|d| d.contains(mime)))
        .collect())
}

/// The types choosing `id` for `group` changes. For presentations and for text, Kern takes
/// every one of the group it handles; another application takes the group's own type
/// (`.pptx`, plain text) and those of the others it declares.
pub fn targets(base: &BaseDirs, group: Group, id: &str) -> Result<Vec<String>, WireError> {
    Ok(match group {
        Group::Folders => vec![DIRECTORY_MIME.to_owned()],
        Group::Pdf => vec![PDF_MIME.to_owned()],
        Group::Books => vec![EPUB_MIME.to_owned()],
        Group::Slides => declared_of(
            base,
            id,
            DECK_MIMES.map(str::to_owned).to_vec(),
            DECK_MIMES[0],
        )?,
        Group::Text => declared_of(base, id, text_types(&mime_db(base)?), PLAIN_TEXT)?,
    })
}

/// How many of `mimes` have some application other than `id` chosen for them.
pub fn chosen_elsewhere(base: &BaseDirs, mimes: &[String], id: &str) -> Result<usize, WireError> {
    let db = mime_db(base)?;
    let registry = registry(base)?;
    require_own_lists(base, &registry)?;
    Ok(mimes
        .iter()
        .filter(|mime| {
            registry
                .explicit_default(mime, &db)
                .is_some_and(|app| app.id != id)
        })
        .count())
}

/// Called before `id` is made the default of `mimes`. Refused while a list of the person's
/// cannot be read. When `id` is Kern, records what is chosen for each type Kern does not hold
/// already. Returns the reports of a record that could not be read.
pub fn record(
    base: &BaseDirs,
    store: &Store,
    mimes: &[String],
    id: &str,
) -> Result<Vec<CorruptReport>, WireError> {
    let db = mime_db(base)?;
    let registry = registry(base)?;
    require_own_lists(base, &registry)?;
    if id != KERN {
        return Ok(Vec::new());
    }
    let before = mimes
        .iter()
        .filter_map(|mime| {
            let app = registry.explicit_default(mime, &db).map(|e| e.id.clone());
            (app.as_deref() != Some(KERN)).then(|| (mime.clone(), app))
        })
        .collect();
    Ok(store.previous_defaults_record(before)?.corrupt)
}

/// Copies `mimeapps.list` beside itself, never over a file already there.
fn back_up(config: &Path) -> Result<(), WireError> {
    let list = config.join("mimeapps.list");
    let failed = |what: String| wire_error("Io", what, Some(&list));
    let bytes = match fs::read(&list) {
        Ok(bytes) => bytes,
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(()),
        Err(e) => return Err(failed(format!("{}: {e}", list.display()))),
    };
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|e| failed(format!("the clock is before 1970: {e}")))?
        .as_secs();
    let mut n = 0_u32;
    loop {
        let suffix = if n == 0 {
            String::new()
        } else {
            format!("-{n}")
        };
        let copy = config.join(format!("mimeapps.list.backup-{stamp}{suffix}"));
        match OpenOptions::new().write(true).create_new(true).open(&copy) {
            Ok(mut file) => {
                return file
                    .write_all(&bytes)
                    .and_then(|()| file.sync_all())
                    .map_err(|e| failed(format!("{}: {e}", copy.display())));
            }
            Err(e) if e.kind() == ErrorKind::AlreadyExists => n += 1,
            Err(e) => return Err(failed(format!("{}: {e}", copy.display()))),
        }
    }
}

/// The types of `mimes` for which `id` is not what is chosen now.
fn not_chosen(base: &BaseDirs, mimes: &[String], id: &str) -> Result<Vec<String>, WireError> {
    let db = mime_db(base)?;
    let registry = registry(base)?;
    Ok(mimes
        .iter()
        .filter(|mime| {
            registry
                .explicit_default(mime, &db)
                .is_none_or(|app| app.id != id)
        })
        .cloned()
        .collect())
}

/// Makes `id` the default for `mimes`. Refused, with nothing run, when it is not installed,
/// when a list of the person's cannot be read, when the record of what Kern replaces cannot be written, or when the copy of the list
/// cannot be made.
pub fn set(
    base: &BaseDirs,
    store: &Store,
    setter: Setter<'_>,
    id: &str,
    mimes: &[String],
) -> Result<Changed, WireError> {
    if registry(base)?.get(id).is_none() {
        return Err(wire_error(
            "UnknownApp",
            format!("{id} is not installed, so it cannot be made the default"),
            None,
        ));
    }
    let corrupt = record(base, store, mimes, id)?;
    if mimes.len() > 1 {
        back_up(&base.config)?;
    }
    let types: Vec<&str> = mimes.iter().map(String::as_str).collect();
    setter(id, &types).map_err(apps_error)?;
    let not_taken = not_chosen(base, mimes, id)?;
    let followed = if mimes.iter().any(|m| m == DIRECTORY_MIME) {
        follow_folder_default(base)
    } else {
        Ok(false)
    };
    let (service_changed, fm_service) = match followed {
        Ok(changed) => (changed, None),
        Err(e) => (false, Some(e)),
    };
    Ok(Changed {
        not_taken,
        corrupt,
        fm_service,
        service_changed,
    })
}

/// Writes Kern's D-Bus service file while Kern is chosen for folders, and removes it while
/// another application is. An error says what the folder default is and what could not be
/// done about the file: the default itself has changed either way. Answers whether the file
/// changed.
fn follow_folder_default(base: &BaseDirs) -> Result<bool, WireError> {
    let db = mime_db(base)?;
    let registry = registry(base)?;
    let kern = registry
        .explicit_default(DIRECTORY_MIME, &db)
        .is_some_and(|app| app.id == KERN);
    let (done, said) = if kern {
        (
            fm_service::write(base, &registry, fm_service::own_search().as_deref()),
            "Kern is the default file manager, but other applications cannot start it to show a folder",
        )
    } else {
        (
            fm_service::remove(base),
            "Another application is the default file manager, but the file that lets other applications start Kern to show a folder could not be removed",
        )
    };
    done.map_err(|e| WireError {
        message: format!("{said}: {}", e.message),
        ..e
    })
}

/// Makes Kern the default for every type it takes.
pub fn make_default(
    base: &BaseDirs,
    store: &Store,
    setter: Setter<'_>,
) -> Result<Changed, WireError> {
    let types = handled_types(&mime_db(base)?);
    set(base, store, setter, KERN, &types)
}

/// Gives each type Kern still holds back to the application it replaced, and removes Kern's
/// D-Bus service file, since only the uninstaller gives the defaults back. A type that had
/// none keeps its line, which a system without Kern skips. Refused, with the record kept,
/// while there is something to give back and a list of the person's cannot be read.
pub fn restore(base: &BaseDirs, store: &Store, setter: Setter<'_>) -> Result<Restored, WireError> {
    let loaded = store.previous_defaults_get()?;
    let recorded = loaded.value.types;
    let db = mime_db(base)?;
    let apps = registry(base)?;
    if !recorded.is_empty() {
        require_own_lists(base, &apps)?;
    }
    let mut by_app: BTreeMap<String, Vec<String>> = BTreeMap::new();
    let mut done = Restored {
        corrupt: loaded.corrupt,
        ..Restored::default()
    };
    for (mime, previous) in recorded {
        let ours = apps
            .explicit_default(&mime, &db)
            .is_some_and(|app| app.id == KERN);
        match previous {
            Some(id) if ours && apps.get(&id).is_some() => {
                by_app.entry(id).or_default().push(mime);
            }
            // Its application has been removed since.
            Some(_) if ours => done.failed.push(mime),
            _ => {}
        }
    }
    if by_app.values().map(Vec::len).sum::<usize>() > 1 {
        back_up(&base.config)?;
    }
    for (id, mimes) in by_app {
        let types: Vec<&str> = mimes.iter().map(String::as_str).collect();
        if setter(&id, &types).is_err() {
            done.failed.extend(mimes);
            continue;
        }
        let still = not_chosen(base, &mimes, &id)?;
        let back: Vec<String> = mimes.into_iter().filter(|m| !still.contains(m)).collect();
        done.restored += back.len();
        done.corrupt
            .extend(store.previous_defaults_forget(&back)?.corrupt);
        done.failed.extend(still);
    }
    done.failed.sort_unstable();
    match fm_service::remove(base) {
        Ok(removed) => done.service_removed = removed,
        Err(e) => done.service_left = Some(e),
    }
    Ok(done)
}

/// An application, as Settings names it.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct AppRef {
    pub id: String,
    pub name: String,
}

impl From<&DesktopEntry> for AppRef {
    fn from(entry: &DesktopEntry) -> AppRef {
        AppRef {
            id: entry.id.clone(),
            name: entry.name.clone(),
        }
    }
}

/// One group of types: what opens it now and what could.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Slot {
    /// What opens the group's own type (a folder, a PDF, plain text), chosen or not.
    pub current: Option<AppRef>,
    /// Some type of the group opens in another application than that.
    pub mixed: bool,
    pub choices: Vec<AppRef>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Overview {
    pub folders: Slot,
    pub pdf: Slot,
    pub slides: Slot,
    pub books: Slot,
    pub text: Slot,
    /// What the slots leave out.
    pub unreadable: Vec<Unreadable>,
}

/// One type of the list of single types.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct TypeRow {
    pub mime: String,
    pub current: Option<String>,
    /// One of Kern's; false for a type another kind of application is for.
    pub handled: bool,
    /// Desktop file IDs, described in [`Types::apps`].
    pub choices: Vec<String>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Types {
    pub apps: Vec<AppRef>,
    pub rows: Vec<TypeRow>,
    /// What the rows leave out.
    pub unreadable: Vec<Unreadable>,
}

/// The applications offered for `mime`: those that open it, best first, with Kern and the
/// one that opens it now always among them.
fn offered<'a>(registry: &'a AppRegistry, db: &MimeDb, mime: &str) -> Vec<&'a DesktopEntry> {
    let mut apps: Vec<&DesktopEntry> = registry
        .apps_for(mime, db)
        .into_iter()
        .filter(|app| !app.no_display || app.id == KERN)
        .collect();
    for extra in [registry.get(KERN), registry.default_for(mime, db)]
        .into_iter()
        .flatten()
    {
        if !apps.iter().any(|app| app.id == extra.id) {
            apps.push(extra);
        }
    }
    apps
}

fn slot(registry: &AppRegistry, db: &MimeDb, mime: &str, mimes: &[String]) -> Slot {
    let current = registry.default_for(mime, db);
    let mixed = mimes
        .iter()
        .any(|m| registry.default_for(m, db).map(|a| &a.id) != current.map(|a| &a.id));
    Slot {
        current: current.map(AppRef::from),
        mixed,
        choices: offered(registry, db, mime)
            .into_iter()
            .map(AppRef::from)
            .collect(),
    }
}

/// What opens folders, PDFs, presentations, books and Kern's text types.
pub fn overview(base: &BaseDirs) -> Result<Overview, WireError> {
    let db = mime_db(base)?;
    let registry = registry(base)?;
    Ok(Overview {
        folders: slot(&registry, &db, DIRECTORY_MIME, &[]),
        pdf: slot(&registry, &db, PDF_MIME, &[]),
        slides: slot(
            &registry,
            &db,
            DECK_MIMES[0],
            &DECK_MIMES.map(str::to_owned),
        ),
        books: slot(&registry, &db, EPUB_MIME, &[]),
        text: slot(&registry, &db, PLAIN_TEXT, &text_types(&db)),
        unreadable: unreadable_lists(base, &registry),
    })
}

/// Every text type of this machine, PDF, EPUB and the PowerPoint types.
pub fn types(base: &BaseDirs) -> Result<Types, WireError> {
    let db = mime_db(base)?;
    let registry = registry(base)?;
    let mut mimes: Vec<&str> = db.types().into_iter().filter(|m| db.is_text(m)).collect();
    mimes.push(PDF_MIME);
    mimes.push(EPUB_MIME);
    mimes.extend(DECK_MIMES);
    mimes.sort_unstable();
    mimes.dedup();
    let mut apps: BTreeMap<String, AppRef> = BTreeMap::new();
    let rows = mimes
        .into_iter()
        .map(|mime| {
            let choices = offered(&registry, &db, mime)
                .into_iter()
                .map(|app| {
                    apps.entry(app.id.clone()).or_insert_with(|| app.into());
                    app.id.clone()
                })
                .collect();
            TypeRow {
                mime: mime.to_owned(),
                current: registry.default_for(mime, &db).map(|a| a.id.clone()),
                handled: is_handled(&db, mime),
                choices,
            }
        })
        .collect();
    Ok(Types {
        apps: apps.into_values().collect(),
        rows,
        unreadable: unreadable_lists(base, &registry),
    })
}

/// Runs `work` over the user's directories and store on the blocking pool.
async fn with_user<R, T, F>(app: AppHandle<R>, work: F) -> Result<T, WireError>
where
    R: Runtime,
    T: Send + 'static,
    F: FnOnce(&BaseDirs, &Store) -> Result<T, WireError> + Send + 'static,
{
    let store = app.state::<StoreState>().store()?;
    blocking(move || {
        let base = base_dirs().ok_or_else(|| {
            wire_error(
                "NoHome",
                "HOME is unset, empty or not absolute, so the default applications cannot be found",
                None,
            )
        })?;
        work(&base, &store)
    })
    .await
}

#[tauri::command]
pub async fn default_apps_overview<R: Runtime>(app: AppHandle<R>) -> Result<Overview, WireError> {
    with_user(app, |base, _| overview(base)).await
}

#[tauri::command]
pub async fn default_apps_types<R: Runtime>(app: AppHandle<R>) -> Result<Types, WireError> {
    with_user(app, |base, _| types(base)).await
}

/// How many types of the group have another application than `id` chosen.
#[tauri::command]
pub async fn default_apps_replaced<R: Runtime>(
    app: AppHandle<R>,
    group: Group,
    id: String,
) -> Result<usize, WireError> {
    with_user(app, move |base, _| {
        chosen_elsewhere(base, &targets(base, group, &id)?, &id)
    })
    .await
}

#[tauri::command]
pub async fn default_apps_set_group<R: Runtime>(
    app: AppHandle<R>,
    group: Group,
    id: String,
) -> Result<Changed, WireError> {
    let changed = with_user(app.clone(), move |base, store| {
        let mimes = targets(base, group, &id)?;
        set(base, store, &set_defaults, &id, &mimes).map(Changed::tell_bus)
    })
    .await?;
    announce_corrupt(&app, &changed.corrupt);
    Ok(changed)
}

#[tauri::command]
pub async fn default_apps_set_type<R: Runtime>(
    app: AppHandle<R>,
    mime: String,
    id: String,
) -> Result<Changed, WireError> {
    let changed = with_user(app.clone(), move |base, store| {
        set(base, store, &set_defaults, &id, &[mime]).map(Changed::tell_bus)
    })
    .await?;
    announce_corrupt(&app, &changed.corrupt);
    Ok(changed)
}

/// Called before `id` is made the default of `mime` by another route (Open with): see
/// [`record`].
#[tauri::command]
pub async fn default_apps_record<R: Runtime>(
    app: AppHandle<R>,
    mime: String,
    id: String,
) -> Result<(), WireError> {
    let corrupt = with_user(app.clone(), move |base, store| {
        record(base, store, &[mime], &id)
    })
    .await?;
    announce_corrupt(&app, &corrupt);
    Ok(())
}
