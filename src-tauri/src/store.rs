// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

//! Persistent settings, binds, pins, recents and places in files.
//!
//! Ten JSON files: `settings.json` and `binds.json` (the keys and mouse buttons bound to
//! actions) under `$XDG_CONFIG_HOME/kern/`, and
//! `pins.json`, `recents.json`, `places.json` (where the user was in each
//! document, and how it was shown), `layout.json` (how the main window is laid
//! out: its column widths and tree root), `session.json` (the windows open
//! and their tabs), `closed-session.json` (the windows of the last run,
//! set aside at launch), `last-run.json` (the newest version of Kern whose
//! changes the user has been shown, `whats_new.rs`) and
//! `previous-defaults.json` (the default applications Kern took the place of,
//! `default_apps.rs`) under `$XDG_STATE_HOME/kern/` (XDG Base
//! Directory Specification 0.8, `$XDG_CONFIG_HOME` and `$XDG_STATE_HOME`,
//! resolved by `kernkraft_fs::base_dirs_from`). Every write goes through
//! `kernkraft_fs::write_bytes_atomic`, so a crash leaves the old file or the
//! new one, never a torn one.
//!
//! Each file has its own lock, held across the whole read, change and write,
//! so two windows pinning at once cannot lose one of the pins. Fields this
//! version does not know are kept in a flattened map and written back, so a
//! newer or older Kern sharing the files does not lose them.
//!
//! A file that is not a JSON document of the expected shape is never reset in
//! place: it is moved aside to `<name>.corrupt-<unix-seconds>` (suffixes `-1`,
//! `-2` on a collision, and never over an existing copy) and the caller gets
//! a [`CorruptReport`] once; the next read finds no file and uses defaults.
//!
//! `settings.json` and `layout.json` are read field by field. A field this version cannot
//! parse (a value a newer Kern wrote, say) keeps its raw JSON, is written
//! back unchanged, and is reported once per run; in memory it holds its
//! default. Unknown keys, including unknown keys inside `follow`, survive a
//! rewrite; the few Kern drops on purpose are in `DROPPED_SETTINGS` and
//! `DROPPED_LAYOUT`. `session.json` is read window by window the same way:
//! an entry that does not parse is reported once and written back as it is.
//!
//! Paths are stored as [`WirePath`], so a name that is not UTF-8 survives.

use std::cmp::Ordering;
use std::collections::{BTreeMap, HashSet};
use std::fs;
use std::io::{self, ErrorKind};
use std::marker::PhantomData;
use std::os::unix::fs::MetadataExt;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering as AtomicOrdering};
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::{SystemTime, UNIX_EPOCH};

use kernkraft_fs::{rename_noreplace, write_bytes_atomic, BaseDirs, Expect, FsError};
use kernkraft_tauri::{WireError, WireItemError, WirePath};

use crate::open::DocFormat;
use crate::whats_new::{check_label, compare_labels};
use kernkraft_theme::{Density, Follow, KernAccent, Mode};
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

/// Most recents kept: two screens of the panel; older entries drop.
pub const RECENTS_CAP: usize = 50;

/// Most files whose place is kept: ten times the recents, in a file of some
/// 100 kB that is written whole each time; those left longest ago drop.
pub const PLACES_CAP: usize = 500;

/// Smallest and largest editor zoom factor: 25% to 500%, the range Chromium
/// documents for page zoom, which the editor's zoom keys mirror.
pub const ZOOM_MIN: f32 = 0.25;
pub const ZOOM_MAX: f32 = 5.0;

/// The interface sizes, in percent of the webview's normal size: the choices
/// Settings offers under Appearance. The frontend's `INTERFACE_SIZES` lists
/// the same values.
pub const INTERFACE_SIZES: [u32; 5] = [80, 90, 100, 110, 125];
/// The size before the user picks one: a step below the webview's normal size.
pub const DEFAULT_INTERFACE_SIZE: u32 = 90;

/// The longest language tag taken; BCP 47 (RFC 5646, 4.4.1) asks for at least this much room.
const LANGUAGE_TAG_MOST: usize = 35;

/// The row density handed to the theme. Kern has one row height, the cozy
/// one (`ROW_HEIGHT` in the frontend's grid-layout.ts).
pub const THEME_DENSITY: Density = Density::Cozy;

/// Keys of `settings.json` Kern does not keep: dropped when the file is
/// read, so the next write leaves them out. `density` is fixed at
/// [`THEME_DENSITY`]. `single_click` is not a setting: the click mode is kept
/// per area (`single_click_left` and the three after it), and a stray copy
/// would otherwise be carried in `extra` and written back for good.
const DROPPED_SETTINGS: [&str; 2] = ["density", "single_click"];

/// Keys of `layout.json` Kern does not keep, dropped the same way. `layout`:
/// the main window's layout is [`Settings::default_layout`] alone.
const DROPPED_LAYOUT: [&str; 1] = ["layout"];

/// Directory name under the XDG config and state homes.
pub(crate) const APP_DIR: &str = "kern";

/// Where removable volumes are mounted, as (base directory, number of path
/// components below it that name the mount directory). UDisks mounts at
/// `/run/media/<user>/<label>`; `/media/<name>` and `/mnt/<name>` are the
/// traditional manual mount points.
pub const MOUNT_LAYOUTS: &[(&str, usize)] = &[("/run/media", 2), ("/media", 1), ("/mnt", 1)];

/// Smallest and largest width of the editor layout's left column in pixels:
/// the places strip is 180 px wide in the file manager layout (shell.css
/// `--shell-places-width`), which is the least that shows "Documents" in
/// full, and 640 px is a third of a 1920 px window, beyond which the
/// document is the smaller part. The frontend's `LEFT_WIDTH_MIN` and
/// `LEFT_WIDTH_MAX` are the same.
pub const LEFT_WIDTH_MIN: u32 = 180;
pub const LEFT_WIDTH_MAX: u32 = 640;
/// The left column's width before the user drags it.
pub const LEFT_WIDTH_DEFAULT: u32 = 280;

/// Smallest and largest width of the Pinned and Recent panel in pixels: the
/// same bounds as the left column ([`LEFT_WIDTH_MIN`], [`LEFT_WIDTH_MAX`]),
/// since a pin's row is a name and its folder as a place's row is a name.
/// The frontend's `RIGHT_WIDTH_MIN` and `RIGHT_WIDTH_MAX` are the same.
pub const RIGHT_WIDTH_MIN: u32 = LEFT_WIDTH_MIN;
pub const RIGHT_WIDTH_MAX: u32 = LEFT_WIDTH_MAX;
/// The panel's width before the user drags it: the left column's default,
/// which leaves most of the window to the folder area.
pub const RIGHT_WIDTH_DEFAULT: u32 = LEFT_WIDTH_DEFAULT;

/// The two layouts of a window (the file manager and the editor layout).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LayoutKind {
    /// Places, volumes and Trash on the left, Pinned and Recent on the right.
    #[default]
    FileManager,
    /// A folder tree docked on the left whatever tab is shown.
    Editor,
}

/// The layouts the main window may take. The editor layout is an editor window's (Open as
/// editor) and is not offered to the main window: a stored `default_layout` of `editor` reads as
/// the file manager, which the next write stores, and setting it is refused.
pub const MAIN_LAYOUTS: [LayoutKind; 1] = [LayoutKind::FileManager];

/// What Ctrl+T and the New tab button's shortcut open: the new tab folder
/// ([`Settings::new_tab_folder`]) or the folder of the tab in front. The
/// other of the two is on Ctrl+Shift+T.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum NewTabDefault {
    #[default]
    Folder,
    Current,
}

/// Which tab comes to the front when the tab in front is closed: the tab
/// used before it, or the tab that takes its place in the strip (or else the
/// one to its left).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TabAfterClose {
    #[default]
    Recent,
    Neighbour,
}

/// How the time of day is written in the Modified column and beside dates: the locale's own way,
/// or a 12-hour or 24-hour clock.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub enum TimeFormat {
    #[default]
    #[serde(rename = "system")]
    System,
    #[serde(rename = "12")]
    Hour12,
    #[serde(rename = "24")]
    Hour24,
}

/// The shape of the right-click menu of the file manager's folder view: the most used entries on
/// top with the rest folded into submenus (`Standard`), every group folded (`Collapsed`), or every
/// entry listed at once (`Expanded`).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum FolderMenu {
    #[default]
    Standard,
    Collapsed,
    Expanded,
}

/// How the pages of an open PDF are set out: in one continuous column, one at a time, two side
/// by side, or in rows of [`Settings::pdf_grid_across`].
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PdfLayout {
    #[default]
    Scroll,
    Single,
    Spread,
    Grid,
}

/// The pages in a row of the PDF grid layout: the smallest, the largest and the default.
pub const PDF_GRID_ACROSS_MIN: u32 = 1;
pub const PDF_GRID_ACROSS_MAX: u32 = 12;
pub const PDF_GRID_ACROSS_DEFAULT: u32 = 4;

/// The side of the document area a PDF panel sits on.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PanelSide {
    Top,
    Left,
    Right,
    Bottom,
}

/// Where one PDF panel sits and whether it is folded to its icons.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct PanelPlacement {
    pub side: PanelSide,
    pub collapsed: bool,
}

/// The two panels around an open PDF: the page thumbnails and the tools. Both are always named,
/// so a stored value that names one only does not parse. The tools may sit on any side; the
/// thumbnails sit left, right or bottom, never on top ([`check_pdf_panels`]).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct PdfPanels {
    pub thumbnails: PanelPlacement,
    pub tools: PanelPlacement,
}

impl Default for PdfPanels {
    fn default() -> PdfPanels {
        PdfPanels {
            thumbnails: PanelPlacement {
                side: PanelSide::Left,
                collapsed: false,
            },
            tools: PanelPlacement {
                side: PanelSide::Top,
                collapsed: false,
            },
        }
    }
}

/// The Files view mode.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ViewMode {
    #[default]
    List,
    Grid,
}

/// A column of the file manager layout, or a panel of the editor layout. Places is the left
/// panel (places, volumes, Trash, Library; in the editor layout the strip over the folder tree),
/// Folder is the folder area, Pinned is Pinned and Recent.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Panel {
    Places,
    Folder,
    Pinned,
}

/// The file manager layout's columns, left to right, before the user reorders them: every panel
/// exactly once.
pub fn default_panel_order() -> Vec<Panel> {
    vec![Panel::Places, Panel::Folder, Panel::Pinned]
}

/// The editor layout's two panels, left to right: the editor itself stays in the middle, so the
/// order names the panel on its left and the panel on its right. Places and Pinned, each once.
pub fn default_editor_panel_order() -> Vec<Panel> {
    vec![Panel::Places, Panel::Pinned]
}

/// `settings.json`. Theme types are kernkraft-theme's, so the stored values
/// are exactly what `theme_set_prefs` takes. The two maps are not part of
/// the wire form: they hold what a rewrite must put back.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Settings {
    pub theme_mode: Mode,
    pub accent: KernAccent,
    pub follow: Follow,
    pub scan_roots: Vec<WirePath>,
    pub scan_documents: bool,
    pub scan_downloads: bool,
    /// The user's terminal command; `None` lets kernkraft pick one.
    pub terminal: Option<String>,
    pub word_wrap: bool,
    /// Whether the text editor marks syntax errors (underline, gutter marker, the error list and
    /// the count in the status bar).
    pub show_errors: bool,
    /// Whether editors of prose underline words their dictionary does not know.
    pub spelling: bool,
    /// The language tag spelling is checked in where the file names none, such as `en-GB`;
    /// `None` until the user picks one, which the commands answer as the system's
    /// (spelling_language.rs).
    pub spelling_language: Option<String>,
    /// The words the user added to the dictionary; they count in every language.
    pub spelling_words: Vec<String>,
    /// The name written on the user's comments; empty until they give one, which the comments
    /// panel asks for the first time.
    pub author_name: String,
    /// Editor zoom factor, [`ZOOM_MIN`] to [`ZOOM_MAX`]; 1.0 is the theme's
    /// size.
    pub editor_zoom: f32,
    pub view_mode: ViewMode,
    pub show_hidden: bool,
    /// The interface size in percent, one of [`INTERFACE_SIZES`]; applied as
    /// the zoom of every window (`zoom.rs`).
    pub interface_size: u32,
    /// The main window's layout, applied as soon as it changes.
    pub default_layout: LayoutKind,
    /// The folder a new tab opens, absolute; `None` is Home.
    pub new_tab_folder: Option<WirePath>,
    /// Which of the two new tabs Ctrl+T opens.
    pub new_tab_default: NewTabDefault,
    /// Which tab comes forward when the tab in front closes.
    pub tab_after_close: TabAfterClose,
    /// The clock the time of day is shown in (see [`TimeFormat`]).
    pub time_format: TimeFormat,
    /// The shape of the folder view's right-click menu (see [`FolderMenu`]).
    pub folder_menu: FolderMenu,
    /// Whether the folder view's right-click menu offers the actions of installed KDE service
    /// menus. Their entries run other programs' commands, so it is off until the user turns it on.
    pub service_menus: bool,
    /// How every PDF is laid out (see [`PdfLayout`]).
    pub pdf_layout: PdfLayout,
    /// The pages in a row of the PDF grid layout, [`PDF_GRID_ACROSS_MIN`] to
    /// [`PDF_GRID_ACROSS_MAX`].
    pub pdf_grid_across: u32,
    /// Where the page thumbnails and the tools sit beside every PDF (see [`PdfPanels`]).
    pub pdf_panels: PdfPanels,
    /// Whether Kern writes the error log (`error_log.rs`). Off stops all writing and leaves a file
    /// already there as it is.
    pub error_log: bool,
    /// Left panel (places, volumes, Trash, Library, and the strip of the other layout): whether a
    /// single click opens an entry; off means a double-click does.
    pub single_click_left: bool,
    /// Right panel (pinned and recent): whether a single click opens an entry.
    pub single_click_right: bool,
    /// Centre of the file manager (list and grid, and search hits shown there): whether a single
    /// click opens an item.
    pub single_click_centre: bool,
    /// Editor window (file rows of the tree, and search hits shown there): whether a single click
    /// opens a file. Folder rows always expand on one click.
    pub single_click_editor: bool,
    /// The file manager layout's columns, left to right: a permutation of [`Panel`]'s three
    /// values (see [`default_panel_order`]).
    pub panel_order: Vec<Panel>,
    /// The editor layout's two panels, left to right (see [`default_editor_panel_order`]): a
    /// permutation of Places and Pinned.
    pub editor_panel_order: Vec<Panel>,
    /// Keys inside `follow` this version does not define.
    #[serde(skip)]
    pub follow_extra: Map<String, Value>,
    /// Top-level keys this version does not define, and the raw value of
    /// any defined field that did not parse (it overrides the field's
    /// default when written).
    #[serde(skip)]
    pub extra: Map<String, Value>,
}

impl Default for Settings {
    fn default() -> Settings {
        Settings {
            theme_mode: Mode::default(),
            accent: KernAccent::default(),
            follow: Follow::default(),
            scan_roots: Vec::new(),
            scan_documents: true,
            scan_downloads: true,
            terminal: None,
            word_wrap: false,
            show_errors: true,
            spelling: true,
            spelling_language: None,
            spelling_words: Vec::new(),
            author_name: String::new(),
            editor_zoom: 1.0,
            view_mode: ViewMode::default(),
            show_hidden: false,
            interface_size: DEFAULT_INTERFACE_SIZE,
            default_layout: LayoutKind::default(),
            new_tab_folder: None,
            new_tab_default: NewTabDefault::default(),
            tab_after_close: TabAfterClose::default(),
            time_format: TimeFormat::default(),
            folder_menu: FolderMenu::default(),
            service_menus: false,
            pdf_layout: PdfLayout::default(),
            pdf_grid_across: PDF_GRID_ACROSS_DEFAULT,
            pdf_panels: PdfPanels::default(),
            error_log: true,
            single_click_left: true,
            single_click_right: false,
            single_click_centre: false,
            single_click_editor: false,
            panel_order: default_panel_order(),
            editor_panel_order: default_editor_panel_order(),
            follow_extra: Map::new(),
            extra: Map::new(),
        }
    }
}

/// `layout.json`: the main window's columns and tree, kept across restarts
/// (its layout itself is [`Settings::default_layout`]).
/// Read field by field like the settings: a field that does not parse keeps
/// its raw JSON, holds its default in memory and is reported once.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct WindowLayout {
    /// The width of the editor layout's left column in pixels,
    /// [`LEFT_WIDTH_MIN`] to [`LEFT_WIDTH_MAX`].
    pub left_width: u32,
    /// Whether the editor layout's left column is shown.
    pub left_open: bool,
    /// The width of the Pinned and Recent panel in pixels,
    /// [`RIGHT_WIDTH_MIN`] to [`RIGHT_WIDTH_MAX`].
    pub right_width: u32,
    /// The folder the tree is rooted at, absolute; `None` until it is set.
    pub tree_root: Option<WirePath>,
    /// Top-level keys this version does not define, and the raw value of any
    /// defined field that did not parse.
    #[serde(skip)]
    pub extra: Map<String, Value>,
}

impl Default for WindowLayout {
    fn default() -> WindowLayout {
        WindowLayout {
            left_width: LEFT_WIDTH_DEFAULT,
            left_open: true,
            right_width: RIGHT_WIDTH_DEFAULT,
            tree_root: None,
            extra: Map::new(),
        }
    }
}

/// `pins.json`.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Pins {
    pub entries: Vec<WirePath>,
    /// The pinned folders that open as an editor window: each is also in
    /// `entries`. Written only when there is one.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub editors: Vec<WirePath>,
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

impl Pins {
    /// Drops the editor marks of paths no longer pinned.
    fn keep_editors_pinned(&mut self) {
        let entries = &self.entries;
        self.editors.retain(|m| entries.iter().any(|e| e == m));
    }
}

/// One recent file or folder.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct RecentEntry {
    pub path: WirePath,
    /// Milliseconds since the Unix epoch when it was last opened.
    pub opened_ms: u64,
    /// The folder was open as an editor window, and opens as one again.
    /// Written only when true, so a file's entry is unchanged.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub as_editor: bool,
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

/// `recents.json`, newest first.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Recents {
    pub entries: Vec<RecentEntry>,
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

/// Where the user was in a file's text.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct TextPlace {
    /// The line at the top of the view, counted from 1, with how far into it
    /// the top is: 12.25 is a quarter of the way through line 12.
    pub top: f64,
    /// The cursor's line, counted from 1.
    pub line: u32,
    /// The UTF-16 units before the cursor on its line.
    pub column: u32,
}

/// Where the user was in a PDF.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct PdfPlace {
    /// The page in view, counted from 0.
    pub page: u32,
    /// How far down the page's row the top of the view was, 0 to 1.
    pub down: f64,
    /// The zoom, [`ZOOM_MIN`] to [`ZOOM_MAX`]; `None` fits the width.
    pub zoom: Option<f64>,
}

/// Where the user was in a PowerPoint deck.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct SlidesPlace {
    /// The slide in view, by the id the deck gives it.
    pub slide: u32,
    /// The zoom, [`ZOOM_MIN`] to [`ZOOM_MAX`]; `None` fits the slide.
    pub zoom: Option<f64>,
}

/// Where the user was in a book.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct BookPlace {
    /// The chapter in view, by the id the book gives it.
    pub chapter: String,
    /// The first block of it in view, counted from 0.
    pub block: u32,
    /// The zoom of its text, [`ZOOM_MIN`] to [`ZOOM_MAX`].
    pub zoom: f64,
}

/// How a Markdown file is shown: its text, its preview, or both.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MarkdownView {
    Edit,
    Preview,
    Split,
}

/// What is kept of the user's place in a file; also a change to it, in which
/// a part that is absent stays as it was.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Place {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub text: Option<TextPlace>,
    /// The source line at the top of a Markdown file's preview, as
    /// [`TextPlace::top`] counts.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub preview_top: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub markdown_view: Option<MarkdownView>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pdf: Option<PdfPlace>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub slides: Option<SlidesPlace>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub book: Option<BookPlace>,
}

impl Place {
    /// Takes over the parts `change` has.
    fn merge(&mut self, change: &Place) {
        self.text = change.text.or(self.text);
        self.preview_top = change.preview_top.or(self.preview_top);
        self.markdown_view = change.markdown_view.or(self.markdown_view);
        self.pdf = change.pdf.or(self.pdf);
        self.slides = change.slides.or(self.slides);
        self.book = change.book.clone().or_else(|| self.book.take());
    }
}

fn check_place_zoom(zoom: Option<f64>) -> Result<(), WireError> {
    let zooms = f64::from(ZOOM_MIN)..=f64::from(ZOOM_MAX);
    if zoom.is_some_and(|z| !zooms.contains(&z)) {
        return Err(invalid(
            "place",
            format!("the zoom is outside {ZOOM_MIN} to {ZOOM_MAX}"),
        ));
    }
    Ok(())
}

/// Lines counted from 1, fractions within their range, a zoom Kern has.
fn check_place(place: &Place) -> Result<(), WireError> {
    let line = |name: &str, top: f64| {
        if top.is_finite() && top >= 1.0 {
            Ok(())
        } else {
            Err(invalid("place", format!("{name} {top} is not a line")))
        }
    };
    if let Some(text) = &place.text {
        line("top", text.top)?;
        line("line", f64::from(text.line))?;
    }
    if let Some(top) = place.preview_top {
        line("preview_top", top)?;
    }
    if let Some(pdf) = &place.pdf {
        if !(0.0..=1.0).contains(&pdf.down) {
            return Err(invalid(
                "place",
                format!("down {} is outside 0 to 1", pdf.down),
            ));
        }
        check_place_zoom(pdf.zoom)?;
    }
    if let Some(slides) = &place.slides {
        check_place_zoom(slides.zoom)?;
    }
    if let Some(book) = &place.book {
        if book.chapter.is_empty() {
            return Err(invalid(
                "place",
                "the chapter of a book has no id".to_owned(),
            ));
        }
        check_place_zoom(Some(book.zoom))?;
    }
    Ok(())
}

/// One file of `places.json`.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct PlaceEntry {
    pub path: WirePath,
    #[serde(flatten)]
    pub place: Place,
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

/// `places.json`, the file left last first.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Places {
    pub entries: Vec<PlaceEntry>,
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

/// `last-run.json`.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct LastRun {
    /// A version label, or none when nothing has been recorded.
    pub version: Option<String>,
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

/// `previous-defaults.json`: for each type Kern was made the default of, the application
/// chosen for it before, or none.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct PreviousDefaults {
    pub types: BTreeMap<String, Option<String>>,
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

/// `binds.json`: the keys and mouse buttons the user has bound to actions, apart from the settings so
/// that clearing one leaves the other.
///
/// `binds` maps an action id to the binds that trigger it, replacing the action's defaults. An
/// action with no entry keeps its defaults; an empty list is an action deliberately left unbound.
/// The text of a bind and what an id names are the interface's: a bind this file holds for an
/// action that no longer exists is kept as it is.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Binds {
    pub binds: BTreeMap<String, Vec<String>>,
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

/// A change to the binds: an action id to its new list of binds, or to `None` to give the action
/// back its defaults.
pub type BindsPatch = BTreeMap<String, Option<Vec<String>>>;

/// An action id that is not empty, and binds that are not empty and appear once each.
fn check_binds_patch(patch: &BindsPatch) -> Result<(), WireError> {
    for (id, binds) in patch {
        if id.is_empty() {
            return Err(invalid("binds", "an action id is empty"));
        }
        let Some(binds) = binds else { continue };
        let mut seen = HashSet::new();
        for bind in binds {
            if bind.is_empty() {
                return Err(invalid("binds", format!("{id}: a bind is empty")));
            }
            if !seen.insert(bind) {
                return Err(invalid("binds", format!("{id}: {bind} is listed twice")));
            }
        }
    }
    Ok(())
}

/// A tab of a window kept in `session.json`.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum SessionTab {
    Folder {
        path: WirePath,
    },
    Doc {
        path: WirePath,
        /// How the tab shows the file; none for text.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        format: Option<DocFormat>,
    },
    Trash,
    /// The Library.
    Documents,
}

impl SessionTab {
    fn path(&self) -> Option<&WirePath> {
        match self {
            SessionTab::Folder { path } | SessionTab::Doc { path, .. } => Some(path),
            SessionTab::Trash | SessionTab::Documents => None,
        }
    }
}

/// A window kept in `session.json`: its label, the folder an editor window
/// is rooted at, its tabs in order and the index of the tab in front.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct SessionWindow {
    pub label: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub root: Option<WirePath>,
    pub tabs: Vec<SessionTab>,
    /// An index into `tabs`; `None` when no tab is in front.
    #[serde(default)]
    pub active: Option<usize>,
}

/// A label that is not empty, paths that are absolute, an `active` that
/// names a tab.
fn check_session_window(w: &SessionWindow) -> Result<(), String> {
    if w.label.is_empty() {
        return Err("the window has no label".to_owned());
    }
    check_optional_path(&w.root)?;
    for path in w.tabs.iter().filter_map(SessionTab::path) {
        path.to_path_buf().map_err(|e| e.to_string())?;
    }
    match w.active {
        Some(i) if i >= w.tabs.len() => Err(format!(
            "tab {i} is in front, but the window has {} tabs",
            w.tabs.len()
        )),
        _ => Ok(()),
    }
}

/// `session.json`: the windows open now, kept as they change so the next
/// launch can open them again.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Session {
    pub windows: Vec<SessionWindow>,
    /// Entries of `windows` this version could not read (a newer Kern's, or
    /// a damaged one), written back unchanged after the ones it writes.
    pub unread: Vec<Value>,
    /// Top-level keys this version does not define.
    pub extra: Map<String, Value>,
}

impl Session {
    /// Puts `window` in place of the entry with its label (one this version
    /// could not read included), or at the end.
    fn put(&mut self, window: SessionWindow) -> bool {
        let label = Value::String(window.label.clone());
        self.unread.retain(|raw| raw.get("label") != Some(&label));
        match self.windows.iter_mut().find(|w| w.label == window.label) {
            Some(w) if *w == window => false,
            Some(w) => {
                *w = window;
                true
            }
            None => {
                self.windows.push(window);
                true
            }
        }
    }
}

/// A store file that was moved aside (`moved_to` set), or a settings field
/// that could not be read and was kept as it is (`field` set).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct CorruptReport {
    /// The file's name, e.g. `pins.json`.
    pub file: String,
    /// Where the unreadable file now is.
    pub moved_to: Option<WirePath>,
    /// The settings field that did not parse.
    pub field: Option<String>,
    /// Why it did not parse.
    pub reason: String,
}

/// A store file's value, with what happened while loading and changing it.
#[derive(Clone, Debug, PartialEq)]
pub struct Loaded<T> {
    pub value: T,
    /// Problems found while loading, each reported once per run.
    pub corrupt: Vec<CorruptReport>,
    /// Whether the call changed and rewrote the file.
    pub changed: bool,
}

/// What [`Store::prune`] did, with the stores as they are afterwards. An
/// entry is dropped only when its target is gone; every other outcome keeps
/// it, and failures to find out are in `errors`.
#[derive(Clone, Debug, Default, PartialEq, Serialize)]
pub struct PruneReport {
    pub pins_removed: Vec<WirePath>,
    pub recents_removed: Vec<WirePath>,
    /// The pins were left as they were: they changed every time they were
    /// judged ([`PRUNE_TRIES`] times), so no judgement was still current.
    pub pins_skipped: bool,
    /// As `pins_skipped`, for the recents.
    pub recents_skipped: bool,
    pub errors: Vec<WireItemError>,
    /// Store problems found on the way (see [`CorruptReport`]).
    pub corrupt: Vec<CorruptReport>,
    pub pins: Pins,
    pub recents: Recents,
}

fn werr(kind: &str, message: String, path: Option<&Path>) -> WireError {
    WireError {
        kind: kind.to_owned(),
        message,
        path: path.map(WirePath::from),
        details: None,
    }
}

fn io_err(path: &Path, e: &io::Error) -> WireError {
    werr("Io", format!("{}: {e}", path.display()), Some(path))
}

fn invalid(what: &str, e: impl std::fmt::Display) -> WireError {
    werr("InvalidArgument", format!("invalid {what}: {e}"), None)
}

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    // The guarded values only order file access or remember what was
    // reported, and the file is re-read under the lock, so a poisoned lock
    // holds no half-state.
    m.lock().unwrap_or_else(PoisonError::into_inner)
}

fn since_epoch() -> Result<std::time::Duration, WireError> {
    SystemTime::now().duration_since(UNIX_EPOCH).map_err(|e| {
        werr(
            "Clock",
            format!("the system clock is before 1970: {e}"),
            None,
        )
    })
}

fn unix_secs() -> Result<u64, WireError> {
    Ok(since_epoch()?.as_secs())
}

fn unix_ms() -> Result<u64, WireError> {
    Ok(u64::try_from(since_epoch()?.as_millis()).unwrap_or(u64::MAX))
}

/// Removes `path`; one that is not there is already removed.
fn remove_if_there(path: &Path) -> Result<(), WireError> {
    match fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(()),
        Err(e) => Err(io_err(path, &e)),
    }
}

/// Moves `path` to `<path>.corrupt-<unix_secs>`, or `-1`, `-2`, ... after
/// it when that name is taken. The move is kernkraft's `rename_noreplace`,
/// which never overwrites anything, also on a filesystem without
/// `renameat2(RENAME_NOREPLACE)`. Returns the new path.
pub fn move_aside(path: &Path, unix_secs: u64) -> Result<PathBuf, WireError> {
    let name = path
        .file_name()
        .ok_or_else(|| werr("InvalidArgument", "no file name".to_owned(), Some(path)))?
        .to_string_lossy()
        .into_owned();
    let dir = path.parent().unwrap_or_else(|| Path::new("/"));
    for n in 0u64.. {
        let candidate = if n == 0 {
            format!("{name}.corrupt-{unix_secs}")
        } else {
            format!("{name}.corrupt-{unix_secs}-{n}")
        };
        let to = dir.join(candidate);
        match rename_noreplace(path, &to) {
            Ok(()) => return Ok(to),
            // The name is taken: the next one.
            Err(FsError::Exists { .. }) => {}
            Err(e) => return Err(WireError::from(e)),
        }
    }
    unreachable!("the loop ends by returning")
}

/// A field of a file that could not be read.
struct FieldProblem {
    field: String,
    reason: String,
}

/// A value a [`JsonFile`] holds: how to read it from JSON and write it back.
trait Stored: Default {
    /// Reads the document. `Err` means it is not a document of this kind at
    /// all (the file is moved aside); field problems are returned beside a
    /// usable value.
    fn parse(value: Value) -> Result<(Self, Vec<FieldProblem>), String>;
    fn render(&self) -> Result<Value, String>;
}

macro_rules! stored_by_serde {
    ($t:ty) => {
        impl Stored for $t {
            fn parse(value: Value) -> Result<(Self, Vec<FieldProblem>), String> {
                serde_json::from_value(value)
                    .map(|v| (v, Vec::new()))
                    .map_err(|e| e.to_string())
            }
            fn render(&self) -> Result<Value, String> {
                serde_json::to_value(self).map_err(|e| e.to_string())
            }
        }
    };
}
stored_by_serde!(Pins);
stored_by_serde!(Recents);
stored_by_serde!(Places);
stored_by_serde!(Binds);
stored_by_serde!(LastRun);
stored_by_serde!(PreviousDefaults);

/// Reads `key` of `obj` into `slot`. A value that does not parse, or that
/// `check` refuses, is a problem: the raw value goes to `keep` and `slot`
/// stays at its default.
fn take<T: DeserializeOwned>(
    obj: &mut Map<String, Value>,
    key: &str,
    slot: &mut T,
    keep: &mut Map<String, Value>,
    problems: &mut Vec<FieldProblem>,
    check: impl Fn(&T) -> Result<(), String>,
) {
    let Some(raw) = obj.remove(key) else {
        return;
    };
    let parsed = serde_json::from_value::<T>(raw.clone())
        .map_err(|e| e.to_string())
        .and_then(|v| check(&v).map(|()| v));
    match parsed {
        Ok(v) => *slot = v,
        Err(reason) => {
            problems.push(FieldProblem {
                field: key.to_owned(),
                reason,
            });
            keep.insert(key.to_owned(), raw);
        }
    }
}

/// The names of the keys of `follow` that this version defines.
const FOLLOW_KEYS: [&str; 4] = ["colours", "accent", "fonts", "radius"];

/// Reads `follow`: the known switches (a missing one is on, the default),
/// and the keys beside them.
fn parse_follow(raw: &Value) -> Result<(Follow, Map<String, Value>), String> {
    let Value::Object(given) = raw else {
        return Err("not an object".to_owned());
    };
    let Ok(Value::Object(mut base)) = serde_json::to_value(Follow::default()) else {
        return Err("the default follow switches do not serialise".to_owned());
    };
    let mut extra = Map::new();
    for (k, v) in given {
        if FOLLOW_KEYS.contains(&k.as_str()) {
            base.insert(k.clone(), v.clone());
        } else {
            extra.insert(k.clone(), v.clone());
        }
    }
    let follow =
        serde_json::from_value::<Follow>(Value::Object(base)).map_err(|e| e.to_string())?;
    Ok((follow, extra))
}

/// Accepts every value of a type that parsed.
fn any_value<T>(_: &T) -> Result<(), String> {
    Ok(())
}

/// The thumbnails never sit on top: a strip of pages has no height to spare there, and the
/// tools bar is what the top is for.
fn check_pdf_panels(panels: &PdfPanels) -> Result<(), String> {
    if panels.thumbnails.side == PanelSide::Top {
        Err("the thumbnails sit left, right or bottom, not on top".to_owned())
    } else {
        Ok(())
    }
}

fn check_zoom(z: &f32) -> Result<(), String> {
    if z.is_finite() && (ZOOM_MIN..=ZOOM_MAX).contains(z) {
        Ok(())
    } else {
        Err(format!("zoom {z} is outside {ZOOM_MIN} to {ZOOM_MAX}"))
    }
}

/// A language tag such as `en-GB`, or the name of a dictionary such as `sr_Latn_RS`.
fn check_language(tag: &Option<String>) -> Result<(), String> {
    let Some(tag) = tag else {
        return Ok(());
    };
    let letters = |c: char| c.is_ascii_alphanumeric() || c == '-' || c == '_';
    if !tag.is_empty() && tag.len() <= LANGUAGE_TAG_MOST && tag.chars().all(letters) {
        Ok(())
    } else {
        Err(format!("{tag:?} is not a language tag"))
    }
}

fn check_pdf_grid_across(across: &u32) -> Result<(), String> {
    if (PDF_GRID_ACROSS_MIN..=PDF_GRID_ACROSS_MAX).contains(across) {
        Ok(())
    } else {
        Err(format!(
            "pdf grid columns {across} is outside {PDF_GRID_ACROSS_MIN} to {PDF_GRID_ACROSS_MAX}"
        ))
    }
}

fn check_interface_size(size: &u32) -> Result<(), String> {
    if INTERFACE_SIZES.contains(size) {
        Ok(())
    } else {
        Err(format!(
            "interface size {size} is not one of {INTERFACE_SIZES:?}"
        ))
    }
}

/// `order` names each panel of `expected` exactly once and no other.
fn check_panel_set(order: &[Panel], expected: &[Panel], what: &str) -> Result<(), String> {
    let each_once = order.len() == expected.len()
        && expected
            .iter()
            .all(|p| order.iter().filter(|o| *o == p).count() == 1);
    if each_once {
        Ok(())
    } else {
        Err(format!(
            "{what} must name {expected:?} once each, not {order:?}"
        ))
    }
}

fn check_panel_order(order: &[Panel]) -> Result<(), String> {
    check_panel_set(order, &default_panel_order(), "panel order")
}

fn check_editor_panel_order(order: &[Panel]) -> Result<(), String> {
    check_panel_set(order, &default_editor_panel_order(), "editor panel order")
}

fn check_left_width(w: &u32) -> Result<(), String> {
    if (LEFT_WIDTH_MIN..=LEFT_WIDTH_MAX).contains(w) {
        Ok(())
    } else {
        Err(format!(
            "left column width {w} is outside {LEFT_WIDTH_MIN} to {LEFT_WIDTH_MAX}"
        ))
    }
}

fn check_right_width(w: &u32) -> Result<(), String> {
    if (RIGHT_WIDTH_MIN..=RIGHT_WIDTH_MAX).contains(w) {
        Ok(())
    } else {
        Err(format!(
            "Pinned and Recent width {w} is outside {RIGHT_WIDTH_MIN} to {RIGHT_WIDTH_MAX}"
        ))
    }
}

/// An absent path, or one that is absolute and holds no NUL.
fn check_optional_path(root: &Option<WirePath>) -> Result<(), String> {
    root.as_ref().map_or(Ok(()), |r| {
        r.to_path_buf().map(|_| ()).map_err(|e| e.to_string())
    })
}

fn check_roots(roots: &[WirePath]) -> Result<(), String> {
    roots
        .iter()
        .try_for_each(|r| r.to_path_buf().map(|_| ()).map_err(|e| e.to_string()))
}

impl Stored for Settings {
    fn parse(value: Value) -> Result<(Settings, Vec<FieldProblem>), String> {
        let Value::Object(mut obj) = value else {
            return Err("not a JSON object".to_owned());
        };
        let mut s = Settings::default();
        let mut keep = Map::new();
        let mut problems = Vec::new();
        take(
            &mut obj,
            "theme_mode",
            &mut s.theme_mode,
            &mut keep,
            &mut problems,
            any_value,
        );
        take(
            &mut obj,
            "accent",
            &mut s.accent,
            &mut keep,
            &mut problems,
            any_value,
        );
        take(
            &mut obj,
            "scan_roots",
            &mut s.scan_roots,
            &mut keep,
            &mut problems,
            |r: &Vec<WirePath>| check_roots(r),
        );
        take(
            &mut obj,
            "scan_documents",
            &mut s.scan_documents,
            &mut keep,
            &mut problems,
            any_value,
        );
        take(
            &mut obj,
            "scan_downloads",
            &mut s.scan_downloads,
            &mut keep,
            &mut problems,
            any_value,
        );
        take(
            &mut obj,
            "terminal",
            &mut s.terminal,
            &mut keep,
            &mut problems,
            any_value,
        );
        take(
            &mut obj,
            "word_wrap",
            &mut s.word_wrap,
            &mut keep,
            &mut problems,
            any_value,
        );
        take(
            &mut obj,
            "show_errors",
            &mut s.show_errors,
            &mut keep,
            &mut problems,
            any_value,
        );
        take(
            &mut obj,
            "spelling",
            &mut s.spelling,
            &mut keep,
            &mut problems,
            any_value,
        );
        take(
            &mut obj,
            "spelling_language",
            &mut s.spelling_language,
            &mut keep,
            &mut problems,
            check_language,
        );
        take(
            &mut obj,
            "spelling_words",
            &mut s.spelling_words,
            &mut keep,
            &mut problems,
            any_value,
        );
        take(
            &mut obj,
            "author_name",
            &mut s.author_name,
            &mut keep,
            &mut problems,
            any_value,
        );
        take(
            &mut obj,
            "editor_zoom",
            &mut s.editor_zoom,
            &mut keep,
            &mut problems,
            check_zoom,
        );
        take(
            &mut obj,
            "view_mode",
            &mut s.view_mode,
            &mut keep,
            &mut problems,
            any_value,
        );
        take(
            &mut obj,
            "show_hidden",
            &mut s.show_hidden,
            &mut keep,
            &mut problems,
            any_value,
        );
        take(
            &mut obj,
            "interface_size",
            &mut s.interface_size,
            &mut keep,
            &mut problems,
            check_interface_size,
        );
        take(
            &mut obj,
            "default_layout",
            &mut s.default_layout,
            &mut keep,
            &mut problems,
            any_value,
        );
        if !MAIN_LAYOUTS.contains(&s.default_layout) {
            s.default_layout = LayoutKind::FileManager;
        }
        take(
            &mut obj,
            "new_tab_folder",
            &mut s.new_tab_folder,
            &mut keep,
            &mut problems,
            check_optional_path,
        );
        take(
            &mut obj,
            "new_tab_default",
            &mut s.new_tab_default,
            &mut keep,
            &mut problems,
            any_value,
        );
        take(
            &mut obj,
            "tab_after_close",
            &mut s.tab_after_close,
            &mut keep,
            &mut problems,
            any_value,
        );
        take(
            &mut obj,
            "time_format",
            &mut s.time_format,
            &mut keep,
            &mut problems,
            any_value,
        );
        take(
            &mut obj,
            "folder_menu",
            &mut s.folder_menu,
            &mut keep,
            &mut problems,
            any_value,
        );
        take(
            &mut obj,
            "service_menus",
            &mut s.service_menus,
            &mut keep,
            &mut problems,
            any_value,
        );
        take(
            &mut obj,
            "pdf_layout",
            &mut s.pdf_layout,
            &mut keep,
            &mut problems,
            any_value,
        );
        take(
            &mut obj,
            "pdf_grid_across",
            &mut s.pdf_grid_across,
            &mut keep,
            &mut problems,
            check_pdf_grid_across,
        );
        take(
            &mut obj,
            "pdf_panels",
            &mut s.pdf_panels,
            &mut keep,
            &mut problems,
            check_pdf_panels,
        );
        take(
            &mut obj,
            "error_log",
            &mut s.error_log,
            &mut keep,
            &mut problems,
            any_value,
        );
        take(
            &mut obj,
            "single_click_left",
            &mut s.single_click_left,
            &mut keep,
            &mut problems,
            any_value,
        );
        take(
            &mut obj,
            "single_click_right",
            &mut s.single_click_right,
            &mut keep,
            &mut problems,
            any_value,
        );
        take(
            &mut obj,
            "single_click_centre",
            &mut s.single_click_centre,
            &mut keep,
            &mut problems,
            any_value,
        );
        take(
            &mut obj,
            "single_click_editor",
            &mut s.single_click_editor,
            &mut keep,
            &mut problems,
            any_value,
        );
        take(
            &mut obj,
            "panel_order",
            &mut s.panel_order,
            &mut keep,
            &mut problems,
            |o: &Vec<Panel>| check_panel_order(o),
        );
        take(
            &mut obj,
            "editor_panel_order",
            &mut s.editor_panel_order,
            &mut keep,
            &mut problems,
            |o: &Vec<Panel>| check_editor_panel_order(o),
        );
        for key in DROPPED_SETTINGS {
            obj.remove(key);
        }
        if let Some(raw) = obj.remove("follow") {
            match parse_follow(&raw) {
                Ok((follow, extra)) => {
                    s.follow = follow;
                    s.follow_extra = extra;
                }
                Err(reason) => {
                    problems.push(FieldProblem {
                        field: "follow".to_owned(),
                        reason,
                    });
                    keep.insert("follow".to_owned(), raw);
                }
            }
        }
        s.extra = obj;
        s.extra.extend(keep);
        Ok((s, problems))
    }

    fn render(&self) -> Result<Value, String> {
        let Value::Object(mut out) = serde_json::to_value(self).map_err(|e| e.to_string())? else {
            return Err("settings are not an object".to_owned());
        };
        if let Some(Value::Object(follow)) = out.get_mut("follow") {
            follow.extend(self.follow_extra.clone());
        }
        out.extend(self.extra.clone());
        Ok(Value::Object(out))
    }
}

impl Stored for WindowLayout {
    fn parse(value: Value) -> Result<(WindowLayout, Vec<FieldProblem>), String> {
        let Value::Object(mut obj) = value else {
            return Err("not a JSON object".to_owned());
        };
        let mut l = WindowLayout::default();
        let mut keep = Map::new();
        let mut problems = Vec::new();
        for key in DROPPED_LAYOUT {
            obj.remove(key);
        }
        take(
            &mut obj,
            "left_width",
            &mut l.left_width,
            &mut keep,
            &mut problems,
            check_left_width,
        );
        take(
            &mut obj,
            "left_open",
            &mut l.left_open,
            &mut keep,
            &mut problems,
            any_value,
        );
        take(
            &mut obj,
            "right_width",
            &mut l.right_width,
            &mut keep,
            &mut problems,
            check_right_width,
        );
        take(
            &mut obj,
            "tree_root",
            &mut l.tree_root,
            &mut keep,
            &mut problems,
            check_optional_path,
        );
        l.extra = obj;
        l.extra.extend(keep);
        Ok((l, problems))
    }

    fn render(&self) -> Result<Value, String> {
        let Value::Object(mut out) = serde_json::to_value(self).map_err(|e| e.to_string())? else {
            return Err("layout is not an object".to_owned());
        };
        out.extend(self.extra.clone());
        Ok(Value::Object(out))
    }
}

impl Stored for Session {
    /// Reads `windows` entry by entry: an entry that does not parse, or
    /// repeats a label already read, is a problem and is kept as it is.
    fn parse(value: Value) -> Result<(Session, Vec<FieldProblem>), String> {
        let Value::Object(mut obj) = value else {
            return Err("not a JSON object".to_owned());
        };
        let mut s = Session::default();
        let mut problems = Vec::new();
        match obj.remove("windows") {
            None => {}
            Some(Value::Array(entries)) => {
                for (i, raw) in entries.into_iter().enumerate() {
                    let parsed = serde_json::from_value::<SessionWindow>(raw.clone())
                        .map_err(|e| e.to_string())
                        .and_then(|w| check_session_window(&w).map(|()| w))
                        .and_then(|w| {
                            if s.windows.iter().any(|seen| seen.label == w.label) {
                                Err(format!("a second window labelled {:?}", w.label))
                            } else {
                                Ok(w)
                            }
                        });
                    match parsed {
                        Ok(w) => s.windows.push(w),
                        Err(reason) => {
                            problems.push(FieldProblem {
                                field: format!("windows[{i}]"),
                                reason,
                            });
                            s.unread.push(raw);
                        }
                    }
                }
            }
            Some(_) => return Err("windows is not a list".to_owned()),
        }
        s.extra = obj;
        Ok((s, problems))
    }

    fn render(&self) -> Result<Value, String> {
        let mut windows = self
            .windows
            .iter()
            .map(serde_json::to_value)
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;
        windows.extend(self.unread.iter().cloned());
        let mut out = Map::new();
        out.insert("windows".to_owned(), Value::Array(windows));
        out.extend(self.extra.clone());
        Ok(Value::Object(out))
    }
}

/// One JSON file with its lock.
struct JsonFile<T> {
    path: PathBuf,
    guard: Mutex<()>,
    /// Fields already reported this run. A write forgets the ones that read
    /// well in what it wrote (a patch that names a field replaces its bad
    /// value) and keeps the ones still unreadable, whose raw value is written
    /// back as it was. Only touched under `guard`.
    reported: Mutex<HashSet<String>>,
    /// Counts the changes to the file: every write, and a corrupt file moved
    /// aside. Read under `guard` with the value, it says whether the file is
    /// still as it was read (see [`JsonFile::update_if`]).
    changes: AtomicU64,
    marker: PhantomData<fn() -> T>,
}

impl<T: Stored> JsonFile<T> {
    fn new(path: PathBuf) -> JsonFile<T> {
        JsonFile {
            path,
            guard: Mutex::new(()),
            reported: Mutex::new(HashSet::new()),
            changes: AtomicU64::new(0),
            marker: PhantomData,
        }
    }

    fn file_name(&self) -> String {
        self.path
            .file_name()
            .map_or_else(String::new, |n| n.to_string_lossy().into_owned())
    }

    /// Reads the file; a missing one is the default, one that is not a
    /// document of the right kind is moved aside and is the default too.
    /// Any other failure is an error.
    fn load(&self) -> Result<(T, Vec<CorruptReport>), WireError> {
        let bytes = match fs::read(&self.path) {
            Ok(b) => b,
            Err(e) if e.kind() == ErrorKind::NotFound => return Ok((T::default(), Vec::new())),
            Err(e) => return Err(io_err(&self.path, &e)),
        };
        let parsed = serde_json::from_slice::<Value>(&bytes)
            .map_err(|e| e.to_string())
            .and_then(T::parse);
        match parsed {
            Ok((value, problems)) => {
                let mut reported = lock(&self.reported);
                let reports = problems
                    .into_iter()
                    .filter(|p| reported.insert(p.field.clone()))
                    .map(|p| CorruptReport {
                        file: self.file_name(),
                        moved_to: None,
                        field: Some(p.field),
                        reason: p.reason,
                    })
                    .collect();
                Ok((value, reports))
            }
            Err(reason) => {
                let moved = move_aside(&self.path, unix_secs()?)?;
                self.changed();
                Ok((
                    T::default(),
                    vec![CorruptReport {
                        file: self.file_name(),
                        moved_to: Some(WirePath::from(moved.as_path())),
                        field: None,
                        reason,
                    }],
                ))
            }
        }
    }

    /// Like [`JsonFile::load`], writing and moving nothing.
    fn peek(&self) -> Result<T, WireError> {
        let _held = lock(&self.guard);
        let bytes = match fs::read(&self.path) {
            Ok(b) => b,
            Err(e) if e.kind() == ErrorKind::NotFound => return Ok(T::default()),
            Err(e) => return Err(io_err(&self.path, &e)),
        };
        serde_json::from_slice::<Value>(&bytes)
            .map_err(|e| e.to_string())
            .and_then(T::parse)
            .map(|(value, _)| value)
            .map_err(|reason| {
                werr(
                    "Corrupt",
                    format!("{}: {reason}", self.path.display()),
                    Some(&self.path),
                )
            })
    }

    fn save(&self, value: &T) -> Result<(), WireError> {
        let dir = self.path.parent().unwrap_or_else(|| Path::new("/"));
        fs::create_dir_all(dir).map_err(|e| io_err(dir, &e))?;
        let json = value.render().map_err(|e| {
            werr(
                "Internal",
                format!("serialising {}: {e}", self.file_name()),
                None,
            )
        })?;
        let mut bytes = serde_json::to_vec_pretty(&json).map_err(|e| {
            werr(
                "Internal",
                format!("serialising {}: {e}", self.file_name()),
                None,
            )
        })?;
        bytes.push(b'\n');
        // Only Kern writes its settings files, so what is at the name is the copy to replace.
        write_bytes_atomic(&self.path, Expect::Anything, &bytes)?;
        self.changed();
        let unreadable: HashSet<String> = T::parse(json)
            .map(|(_, problems)| problems.into_iter().map(|p| p.field).collect())
            .unwrap_or_default();
        lock(&self.reported).retain(|field| unreadable.contains(field));
        Ok(())
    }

    /// Records a change to the file. Called under `guard`.
    fn changed(&self) {
        self.changes.fetch_add(1, AtomicOrdering::SeqCst);
    }

    fn get(&self) -> Result<Loaded<T>, WireError> {
        Ok(self.get_counted()?.0)
    }

    /// [`JsonFile::get`], with the change count the value was read at.
    fn get_counted(&self) -> Result<(Loaded<T>, u64), WireError> {
        let _held = lock(&self.guard);
        let (value, corrupt) = self.load()?;
        let count = self.changes.load(AtomicOrdering::SeqCst);
        Ok((
            Loaded {
                value,
                corrupt,
                changed: false,
            },
            count,
        ))
    }

    /// [`JsonFile::update`], only when the file has not changed since it was
    /// read at the change count `count`; otherwise nothing is read or
    /// written and the answer is `None`.
    fn update_if(
        &self,
        count: u64,
        change: impl FnOnce(&mut T) -> Result<bool, WireError>,
    ) -> Result<Option<Loaded<T>>, WireError> {
        let _held = lock(&self.guard);
        if self.changes.load(AtomicOrdering::SeqCst) != count {
            return Ok(None);
        }
        let (mut value, corrupt) = self.load()?;
        let changed = change(&mut value)?;
        if changed {
            self.save(&value)?;
        }
        Ok(Some(Loaded {
            value,
            corrupt,
            changed,
        }))
    }

    /// Loads, runs `change` (which returns whether it changed the value),
    /// and writes only when it did, all under the file's lock. A `change`
    /// error writes nothing.
    fn update(
        &self,
        change: impl FnOnce(&mut T) -> Result<bool, WireError>,
    ) -> Result<Loaded<T>, WireError> {
        let _held = lock(&self.guard);
        let (mut value, corrupt) = self.load()?;
        let changed = change(&mut value)?;
        if changed {
            self.save(&value)?;
        }
        Ok(Loaded {
            value,
            corrupt,
            changed,
        })
    }
}

/// The three stores of one user.
pub struct Store {
    settings: JsonFile<Settings>,
    pins: JsonFile<Pins>,
    recents: JsonFile<Recents>,
    places: JsonFile<Places>,
    binds: JsonFile<Binds>,
    layout: JsonFile<WindowLayout>,
    session: JsonFile<Session>,
    closed: JsonFile<Session>,
    last_run: JsonFile<LastRun>,
    previous_defaults: JsonFile<PreviousDefaults>,
}

impl Store {
    /// A store keeping `settings.json` in `config_dir` and the other
    /// files in `state_dir`. Neither directory is created until a write.
    pub fn new(config_dir: PathBuf, state_dir: PathBuf) -> Store {
        Store {
            settings: JsonFile::new(config_dir.join("settings.json")),
            pins: JsonFile::new(state_dir.join("pins.json")),
            recents: JsonFile::new(state_dir.join("recents.json")),
            places: JsonFile::new(state_dir.join("places.json")),
            binds: JsonFile::new(config_dir.join("binds.json")),
            layout: JsonFile::new(state_dir.join("layout.json")),
            session: JsonFile::new(state_dir.join("session.json")),
            closed: JsonFile::new(state_dir.join("closed-session.json")),
            last_run: JsonFile::new(state_dir.join("last-run.json")),
            previous_defaults: JsonFile::new(state_dir.join("previous-defaults.json")),
        }
    }

    /// Sets the windows of the last run aside: `session.json` becomes
    /// `closed-session.json` as it is, in place of an older one, and the
    /// windows of this run start a new `session.json`. With no
    /// `session.json` the older closed set goes too, so it is never offered
    /// again.
    pub fn session_set_aside(&self) -> Result<(), WireError> {
        let _session = lock(&self.session.guard);
        let _closed = lock(&self.closed.guard);
        self.session.changed();
        self.closed.changed();
        match fs::rename(&self.session.path, &self.closed.path) {
            Ok(()) => Ok(()),
            Err(e) if e.kind() == ErrorKind::NotFound => remove_if_there(&self.closed.path),
            Err(e) => Err(io_err(&self.session.path, &e)),
        }
    }

    /// Whether Kern has run for this user before: any file only a running Kern writes is
    /// there. `settings.json` does not count, since the installer writes it before Kern
    /// first runs. Asked at launch, before this run writes any of them.
    pub fn has_run_before(&self) -> Result<bool, WireError> {
        let written_by_runs = [
            &self.session.path,
            &self.closed.path,
            &self.layout.path,
            &self.pins.path,
            &self.recents.path,
        ];
        for path in written_by_runs {
            if path.try_exists().map_err(|e| io_err(path, &e))? {
                return Ok(true);
            }
        }
        Ok(false)
    }

    /// The applications Kern took the place of.
    pub fn previous_defaults_get(&self) -> Result<Loaded<PreviousDefaults>, WireError> {
        self.previous_defaults.get()
    }

    /// Records what was chosen for each type before Kern takes it, over an older record.
    pub fn previous_defaults_record(
        &self,
        types: Vec<(String, Option<String>)>,
    ) -> Result<Loaded<PreviousDefaults>, WireError> {
        self.previous_defaults.update(|record| {
            let mut changed = false;
            for (mime, app) in types {
                changed |= record.types.insert(mime, app.clone()) != Some(app);
            }
            Ok(changed)
        })
    }

    /// Drops the records of `types`, which have been given back.
    pub fn previous_defaults_forget(
        &self,
        types: &[String],
    ) -> Result<Loaded<PreviousDefaults>, WireError> {
        self.previous_defaults.update(|record| {
            let before = record.types.len();
            record.types.retain(|mime, _| !types.contains(mime));
            Ok(record.types.len() != before)
        })
    }

    /// The recorded version.
    pub fn last_run_get(&self) -> Result<Loaded<LastRun>, WireError> {
        self.last_run.get()
    }

    /// Records `version` when nothing is recorded yet.
    pub fn last_run_set_missing(&self, version: &str) -> Result<Loaded<LastRun>, WireError> {
        check_label(version)?;
        self.last_run.update(|record| {
            if record.version.is_some() {
                return Ok(false);
            }
            record.version = Some(version.to_owned());
            Ok(true)
        })
    }

    /// Records `version` when it is newer than what is recorded. A downgrade keeps the
    /// higher label, so what was shown once is not shown again on the way back up.
    pub fn last_run_raise(&self, version: &str) -> Result<Loaded<LastRun>, WireError> {
        check_label(version)?;
        self.last_run.update(|record| {
            let newer = record
                .version
                .as_deref()
                .is_none_or(|old| compare_labels(version, old) == Ordering::Greater);
            if newer {
                record.version = Some(version.to_owned());
            }
            Ok(newer)
        })
    }

    /// The windows of the last run, set aside at launch.
    pub fn closed_get(&self) -> Result<Loaded<Session>, WireError> {
        self.closed.get()
    }

    /// Drops the windows of the last run: they were opened again, or the
    /// user does not want them.
    pub fn closed_clear(&self) -> Result<(), WireError> {
        let _held = lock(&self.closed.guard);
        remove_if_there(&self.closed.path)
    }

    pub fn session_get(&self) -> Result<Loaded<Session>, WireError> {
        self.session.get()
    }

    /// Keeps `window` in place of the entry with its label, or at the end.
    /// A window with a label that is empty, a path that is not absolute or
    /// an `active` that names no tab is refused and nothing is written.
    pub fn session_put(&self, window: SessionWindow) -> Result<Loaded<Session>, WireError> {
        check_session_window(&window).map_err(|e| invalid("window", e))?;
        self.session.update(|s| Ok(s.put(window)))
    }

    /// Drops the entries of the windows `keep` does not name. Entries this
    /// version could not read stay.
    pub fn session_retain(
        &self,
        keep: impl Fn(&str) -> bool,
    ) -> Result<Loaded<Session>, WireError> {
        self.session.update(|s| {
            let before = s.windows.len();
            s.windows.retain(|w| keep(&w.label));
            Ok(s.windows.len() != before)
        })
    }

    /// The store under `$XDG_CONFIG_HOME/kern` and `$XDG_STATE_HOME/kern`.
    pub fn from_base_dirs(base: &BaseDirs) -> Store {
        Store::new(base.config.join(APP_DIR), base.state.join(APP_DIR))
    }

    pub fn settings_get(&self) -> Result<Loaded<Settings>, WireError> {
        self.settings.get()
    }

    /// The settings for a caller that must change nothing: a file that is not a settings
    /// document is an error and stays where it is, where [`Store::settings_get`] would
    /// move it aside.
    pub fn settings_peek(&self) -> Result<Settings, WireError> {
        self.settings.peek()
    }

    /// Merges `patch` (field name to new value) into the settings. A field
    /// this version does not define, a value of the wrong type, an
    /// `editor_zoom` outside [`ZOOM_MIN`] to [`ZOOM_MAX`], a `pdf_panels` that does not place both panels or puts the thumbnails on top, a `pdf_grid_across` outside
    /// [`PDF_GRID_ACROSS_MIN`] to [`PDF_GRID_ACROSS_MAX`], an `interface_size`
    /// that is not one of [`INTERFACE_SIZES`], a `panel_order` or
    /// `editor_panel_order` that is not a permutation of its panels or a scan root
    /// that is not an absolute path refuses the whole patch and writes
    /// nothing. A `null` clears `terminal`.
    ///
    /// `follow` may be sent partly: the switches it names are changed and
    /// the others keep their values. Every other field is replaced whole.
    pub fn settings_set(&self, patch: Map<String, Value>) -> Result<Loaded<Settings>, WireError> {
        let known = known_settings_keys();
        if let Some(bad) = patch.keys().find(|k| !known.contains(k.as_str())) {
            return Err(invalid("setting", format!("unknown field {bad:?}")));
        }
        if let Some(asked) = patch.get("default_layout") {
            let offered = MAIN_LAYOUTS
                .iter()
                .any(|l| serde_json::to_value(l).is_ok_and(|v| &v == asked));
            if !offered {
                return Err(invalid(
                    "setting",
                    format!(
                        "default_layout: {asked} is not offered for the main window; open a folder as an editor for the editor layout"
                    ),
                ));
            }
        }
        self.settings.update(|current| {
            let Value::Object(mut merged) = current.render().map_err(|e| invalid("setting", e))?
            else {
                return Err(werr(
                    "Internal",
                    "settings are not an object".to_owned(),
                    None,
                ));
            };
            for (key, value) in &patch {
                match (merged.get_mut(key), value) {
                    (Some(Value::Object(have)), Value::Object(given)) if key == "follow" => {
                        have.extend(given.clone());
                    }
                    _ => {
                        merged.insert(key.clone(), value.clone());
                    }
                }
            }
            let (next, problems) =
                Settings::parse(Value::Object(merged)).map_err(|e| invalid("setting", e))?;
            if let Some(p) = problems.iter().find(|p| patch.contains_key(&p.field)) {
                return Err(invalid("setting", format!("{}: {}", p.field, p.reason)));
            }
            let changed = next != *current;
            *current = next;
            Ok(changed)
        })
    }

    /// Adds `word` to the user's own words, or with `add` off takes it out. One update under the
    /// file's lock, so two windows adding at once lose neither word.
    pub fn spelling_word(&self, word: &str, add: bool) -> Result<Loaded<Settings>, WireError> {
        if word.is_empty() || word.chars().any(char::is_whitespace) {
            return Err(invalid("setting", format!("{word:?} is not one word")));
        }
        self.settings.update(|current| {
            let listed = current.spelling_words.iter().any(|w| w == word);
            if listed == add {
                return Ok(false);
            }
            if add {
                current.spelling_words.push(word.to_owned());
            } else {
                current.spelling_words.retain(|w| w != word);
            }
            Ok(true)
        })
    }

    pub fn layout_get(&self) -> Result<Loaded<WindowLayout>, WireError> {
        self.layout.get()
    }

    /// Merges `patch` (field name to new value) into the stored layout. A
    /// field this version does not define, a value of the wrong type, a
    /// `left_width` outside [`LEFT_WIDTH_MIN`] to [`LEFT_WIDTH_MAX`], a
    /// `right_width` outside [`RIGHT_WIDTH_MIN`] to [`RIGHT_WIDTH_MAX`] or a
    /// `tree_root` that is not an absolute path refuses the whole patch and
    /// writes nothing. A `null` clears `layout` and `tree_root`.
    pub fn layout_set(&self, patch: Map<String, Value>) -> Result<Loaded<WindowLayout>, WireError> {
        let known: HashSet<String> = match serde_json::to_value(WindowLayout::default()) {
            Ok(Value::Object(m)) => m.into_iter().map(|(k, _)| k).collect(),
            _ => HashSet::new(),
        };
        if let Some(bad) = patch.keys().find(|k| !known.contains(k.as_str())) {
            return Err(invalid("layout", format!("unknown field {bad:?}")));
        }
        self.layout.update(|current| {
            let Value::Object(mut merged) = current.render().map_err(|e| invalid("layout", e))?
            else {
                return Err(werr("Internal", "layout is not an object".to_owned(), None));
            };
            merged.extend(patch.clone());
            let (next, problems) =
                WindowLayout::parse(Value::Object(merged)).map_err(|e| invalid("layout", e))?;
            if let Some(p) = problems.iter().find(|p| patch.contains_key(&p.field)) {
                return Err(invalid("layout", format!("{}: {}", p.field, p.reason)));
            }
            let changed = next != *current;
            *current = next;
            Ok(changed)
        })
    }

    pub fn pins_get(&self) -> Result<Loaded<Pins>, WireError> {
        self.pins.get()
    }

    /// Pins `path` at the end; `as_editor` also marks it to open as an
    /// editor window. Pinning a pinned path adds the mark if asked and
    /// changes nothing else.
    pub fn pin(&self, path: &WirePath, as_editor: bool) -> Result<Loaded<Pins>, WireError> {
        let key = path.to_path_buf()?;
        self.pins.update(|pins| {
            let mut changed = false;
            let pinned = match pins.entries.iter().find(|e| same_path(e, &key)) {
                Some(e) => e.clone(),
                None => {
                    let e = WirePath::from(key.as_path());
                    pins.entries.push(e.clone());
                    changed = true;
                    e
                }
            };
            if as_editor && !pins.editors.iter().any(|m| same_path(m, &key)) {
                pins.editors.push(pinned);
                changed = true;
            }
            Ok(changed)
        })
    }

    /// Marks the pinned `path` to open as an editor window (`on`) or as a
    /// folder (`!on`). A path that is not pinned is refused.
    pub fn pin_editor_set(&self, path: &WirePath, on: bool) -> Result<Loaded<Pins>, WireError> {
        let key = path.to_path_buf()?;
        self.pins.update(|pins| {
            let Some(pinned) = pins.entries.iter().find(|e| same_path(e, &key)).cloned() else {
                return Err(werr(
                    "NotPinned",
                    "it is not pinned".to_owned(),
                    Some(key.as_path()),
                ));
            };
            let marked = pins.editors.iter().any(|m| same_path(m, &key));
            match (on, marked) {
                (true, false) => pins.editors.push(pinned),
                (false, true) => pins.editors.retain(|m| !same_path(m, &key)),
                _ => return Ok(false),
            }
            Ok(true)
        })
    }

    pub fn unpin(&self, path: &WirePath) -> Result<Loaded<Pins>, WireError> {
        let key = path.to_path_buf()?;
        self.pins.update(|pins| {
            let before = pins.entries.len();
            pins.entries.retain(|e| !same_path(e, &key));
            pins.keep_editors_pinned();
            Ok(pins.entries.len() != before)
        })
    }

    /// Unpins everything, with the editor marks. No pins changes nothing.
    pub fn pins_clear(&self) -> Result<Loaded<Pins>, WireError> {
        self.pins.update(|pins| {
            let changed = !pins.entries.is_empty() || !pins.editors.is_empty();
            pins.entries.clear();
            pins.keep_editors_pinned();
            Ok(changed)
        })
    }

    /// Puts the pins in the order of `paths`. A pin the request omits keeps
    /// its place after the named ones (another window may have pinned it
    /// meanwhile), and a path that is not pinned (unpinned meanwhile) is
    /// skipped; no pin is ever lost by a reorder.
    pub fn pins_reorder(&self, paths: &[WirePath]) -> Result<Loaded<Pins>, WireError> {
        let wanted = paths
            .iter()
            .map(WirePath::to_path_buf)
            .collect::<Result<Vec<_>, _>>()?;
        self.pins.update(|pins| {
            let before = pins.entries.clone();
            let mut rest = std::mem::take(&mut pins.entries);
            let mut ordered = Vec::with_capacity(rest.len());
            for key in &wanted {
                if let Some(i) = rest.iter().position(|e| same_path(e, key)) {
                    ordered.push(rest.remove(i));
                }
            }
            ordered.extend(rest);
            let changed = ordered != before;
            pins.entries = ordered;
            Ok(changed)
        })
    }

    pub fn recents_get(&self) -> Result<Loaded<Recents>, WireError> {
        self.recents.get()
    }

    /// Records `path` as opened now; `as_editor` when it was a folder open as
    /// an editor window.
    pub fn recent_touch(
        &self,
        path: &WirePath,
        as_editor: bool,
    ) -> Result<Loaded<Recents>, WireError> {
        self.recent_touch_at(path, unix_ms()?, as_editor)
    }

    /// Records `path` as opened at `opened_ms`: an existing entry moves to
    /// the top (keeping its unknown fields and taking `as_editor` from this
    /// opening), a new one is inserted there, and entries beyond
    /// [`RECENTS_CAP`] drop.
    pub fn recent_touch_at(
        &self,
        path: &WirePath,
        opened_ms: u64,
        as_editor: bool,
    ) -> Result<Loaded<Recents>, WireError> {
        let key = path.to_path_buf()?;
        self.recents.update(|recents| {
            let mut entry = match recents
                .entries
                .iter()
                .position(|e| same_path(&e.path, &key))
            {
                Some(i) => recents.entries.remove(i),
                None => RecentEntry {
                    path: WirePath::from(key.as_path()),
                    opened_ms,
                    as_editor,
                    extra: Map::new(),
                },
            };
            entry.opened_ms = opened_ms;
            entry.as_editor = as_editor;
            recents.entries.insert(0, entry);
            recents.entries.truncate(RECENTS_CAP);
            Ok(true)
        })
    }

    /// Takes `path` off the recents, and forgets the place in it. A path that is not there
    /// changes nothing.
    pub fn recent_remove(&self, path: &WirePath) -> Result<Loaded<Recents>, WireError> {
        let key = path.to_path_buf()?;
        let places = self.places.update(|places| {
            let before = places.entries.len();
            places.entries.retain(|e| !same_path(&e.path, &key));
            Ok(places.entries.len() != before)
        })?;
        let mut loaded = self.recents.update(|recents| {
            let before = recents.entries.len();
            recents.entries.retain(|e| !same_path(&e.path, &key));
            Ok(recents.entries.len() != before)
        })?;
        loaded.corrupt.extend(places.corrupt);
        Ok(loaded)
    }

    /// Empties the recents and forgets every place, which also names the files opened. No
    /// recents and no places changes nothing.
    pub fn recents_clear(&self) -> Result<Loaded<Recents>, WireError> {
        let places = self.places.update(|places| {
            let changed = !places.entries.is_empty();
            places.entries.clear();
            Ok(changed)
        })?;
        let mut loaded = self.recents.update(|recents| {
            let changed = !recents.entries.is_empty();
            recents.entries.clear();
            Ok(changed)
        })?;
        loaded.corrupt.extend(places.corrupt);
        Ok(loaded)
    }

    /// The place kept for `path`, or `None`.
    pub fn place_get(&self, path: &WirePath) -> Result<Loaded<Option<Place>>, WireError> {
        let key = path.to_path_buf()?;
        let places = self.places.get()?;
        Ok(Loaded {
            value: places
                .value
                .entries
                .iter()
                .find(|e| same_path(&e.path, &key))
                .map(|e| e.place.clone()),
            corrupt: places.corrupt,
            changed: false,
        })
    }

    /// Keeps the parts `change` has as the place in `path`, whose entry moves to the top;
    /// entries beyond [`PLACES_CAP`] drop. A change that is not a place writes nothing.
    pub fn place_put(&self, path: &WirePath, change: &Place) -> Result<Loaded<()>, WireError> {
        let key = path.to_path_buf()?;
        check_place(change)?;
        let done = self.places.update(|places| {
            let at = places.entries.iter().position(|e| same_path(&e.path, &key));
            let mut entry = match at {
                Some(i) => places.entries.remove(i),
                None => PlaceEntry {
                    path: WirePath::from(key.as_path()),
                    place: Place::default(),
                    extra: Map::new(),
                },
            };
            let before = entry.place.clone();
            entry.place.merge(change);
            let changed = at != Some(0) || entry.place != before;
            places.entries.insert(0, entry);
            places.entries.truncate(PLACES_CAP);
            Ok(changed)
        })?;
        Ok(Loaded {
            value: (),
            corrupt: done.corrupt,
            changed: done.changed,
        })
    }

    /// Moves the places kept at or under each `from` to the same place under its `to`, for files
    /// and folders renamed or moved inside Kern, so a closed file opens where it was left under its
    /// new name. The pairs apply in order, in one update, and entries keep their order. A moved
    /// entry replaces one already at its new path; nothing else under a `to` is touched. A file
    /// with no place leaves none at its `to` either: the one there was for the file it replaced.
    /// `is_open` says whether a document is open at a path: its place is its own, and stays when
    /// a move brings none.
    pub fn place_move_all(
        &self,
        moves: &[(PathBuf, PathBuf)],
        is_open: impl Fn(&Path) -> bool,
    ) -> Result<Loaded<()>, WireError> {
        let done = self.places.update(|places| {
            let mut changed = false;
            for (from, to) in moves {
                changed |= move_entries(&mut places.entries, from, to, &is_open);
            }
            Ok(changed)
        })?;
        Ok(Loaded {
            value: (),
            corrupt: done.corrupt,
            changed: done.changed,
        })
    }

    pub fn binds_get(&self) -> Result<Loaded<Binds>, WireError> {
        self.binds.get()
    }

    /// Applies `patch` to the binds: an action named with a list gets exactly those binds, one
    /// named with `None` goes back to its defaults, the others are untouched. An empty action id, an
    /// empty bind or a bind listed twice for one action refuses the whole patch and writes nothing.
    pub fn binds_set(&self, patch: BindsPatch) -> Result<Loaded<Binds>, WireError> {
        check_binds_patch(&patch)?;
        self.binds.update(|current| {
            let mut changed = false;
            for (id, binds) in patch {
                changed |= match binds {
                    Some(list) => current.binds.insert(id, list.clone()) != Some(list),
                    None => current.binds.remove(&id).is_some(),
                };
            }
            Ok(changed)
        })
    }

    /// Deletes `binds.json`, so every action is back on its defaults. No file changes nothing.
    pub fn binds_clear(&self) -> Result<Loaded<Binds>, WireError> {
        let _held = lock(&self.binds.guard);
        self.binds.changed();
        let existed = match fs::remove_file(&self.binds.path) {
            Ok(()) => true,
            Err(e) if e.kind() == ErrorKind::NotFound => false,
            Err(e) => return Err(io_err(&self.binds.path, &e)),
        };
        Ok(Loaded {
            value: Binds::default(),
            corrupt: Vec::new(),
            changed: existed,
        })
    }

    /// Drops the pins and recents whose target is gone, using the system's
    /// removable-volume mount points ([`MOUNT_LAYOUTS`]).
    pub fn prune(&self) -> Result<PruneReport, WireError> {
        let layouts: Vec<(PathBuf, usize)> = MOUNT_LAYOUTS
            .iter()
            .map(|(base, depth)| (PathBuf::from(base), *depth))
            .collect();
        self.prune_with(&layouts)
    }

    /// [`Store::prune`] with the mount layouts given.
    ///
    /// An entry is dropped only when `lstat` says its path does not exist
    /// and it is not on a removable volume that is absent. A volume is
    /// absent when its mount directory (see [`MOUNT_LAYOUTS`]) is missing
    /// or is not a mount point ([`volume_online`]); the entry is kept for
    /// when the volume returns. Any other `lstat` error keeps the entry and
    /// is reported in `errors`. A dangling symlink exists, so it stays.
    ///
    /// The paths are examined without holding a store lock (a hung network
    /// mount must not block pinning). The removals are then applied under
    /// the lock, and only when the store has not changed since it was read:
    /// a pin made meanwhile may be a path that was missing when it was
    /// looked at and is there again. A store that changed is read and judged
    /// again, up to [`PRUNE_TRIES`] times, after which it is left as it is
    /// and named in the report (`pins_skipped`, `recents_skipped`). The pins
    /// and the recents are judged apart: a change to one does not make the
    /// other judge again.
    pub fn prune_with(&self, layouts: &[(PathBuf, usize)]) -> Result<PruneReport, WireError> {
        self.prune_between(layouts, &mut |_| {})
    }

    /// [`Store::prune_with`], calling `between` with a store's file name
    /// after its paths are judged and before the removals are applied: the
    /// point at which a change to the store makes it judge again.
    pub fn prune_between(
        &self,
        layouts: &[(PathBuf, usize)],
        between: &mut dyn FnMut(&str),
    ) -> Result<PruneReport, WireError> {
        let mut report = PruneReport::default();
        let mut corrupt = Vec::new();
        let pins = prune_store(
            &self.pins,
            layouts,
            |pins| pins.entries.clone(),
            |pins, gone| {
                let mut removed = Vec::new();
                pins.entries.retain(|e| {
                    let drop = gone.contains(e);
                    if drop {
                        removed.push(e.clone());
                    }
                    !drop
                });
                pins.keep_editors_pinned();
                removed
            },
            between,
            &mut corrupt,
            &mut report.errors,
        )?;
        let recents = prune_store(
            &self.recents,
            layouts,
            |recents| recents.entries.iter().map(|e| e.path.clone()).collect(),
            |recents, gone| {
                let mut removed = Vec::new();
                recents.entries.retain(|e| {
                    let drop = gone.contains(&e.path);
                    if drop {
                        removed.push(e.path.clone());
                    }
                    !drop
                });
                removed
            },
            between,
            &mut corrupt,
            &mut report.errors,
        )?;
        report.pins_removed = pins.removed;
        report.pins_skipped = pins.skipped;
        report.pins = pins.value;
        report.recents_removed = recents.removed;
        report.recents_skipped = recents.skipped;
        report.recents = recents.value;
        report.corrupt = corrupt;
        Ok(report)
    }
}

/// How many times a prune reads and judges a store before it leaves a
/// store that changed every time as it is.
pub const PRUNE_TRIES: usize = 3;

/// What [`prune_store`] did to one store, with the store as it is afterwards.
struct Pruned<T> {
    value: T,
    removed: Vec<WirePath>,
    skipped: bool,
}

/// Prunes one store by [`Store::prune_with`]'s rules. `paths` lists the
/// paths of its entries; `remove` drops the entries whose path is in the
/// list given and answers the paths it dropped.
fn prune_store<T: Stored>(
    file: &JsonFile<T>,
    layouts: &[(PathBuf, usize)],
    paths: impl Fn(&T) -> Vec<WirePath>,
    remove: impl Fn(&mut T, &[WirePath]) -> Vec<WirePath>,
    between: &mut dyn FnMut(&str),
    corrupt: &mut Vec<CorruptReport>,
    errors: &mut Vec<WireItemError>,
) -> Result<Pruned<T>, WireError> {
    for _ in 0..PRUNE_TRIES {
        let (seen, count) = file.get_counted()?;
        corrupt.extend(seen.corrupt);
        // Only the judgement that is applied says what could not be checked.
        let mut judged = Vec::new();
        let gone = judge_all(paths(&seen.value).iter(), layouts, &mut judged);
        between(&file.file_name());
        let mut removed = Vec::new();
        let applied = file.update_if(count, |value| {
            removed = remove(value, &gone);
            Ok(!removed.is_empty())
        })?;
        if let Some(done) = applied {
            corrupt.extend(done.corrupt);
            errors.extend(judged);
            return Ok(Pruned {
                value: done.value,
                removed,
                skipped: false,
            });
        }
    }
    let now = file.get()?;
    corrupt.extend(now.corrupt);
    Ok(Pruned {
        value: now.value,
        removed: Vec::new(),
        skipped: true,
    })
}

/// The field names a settings patch may carry.
fn known_settings_keys() -> HashSet<String> {
    match serde_json::to_value(Settings::default()) {
        Ok(Value::Object(m)) => m.into_iter().map(|(k, _)| k).collect(),
        _ => HashSet::new(),
    }
}

/// Whether the stored path is `key`. A stored value that does not decode
/// never matches, so it can only be removed by editing the file.
fn same_path(stored: &WirePath, key: &Path) -> bool {
    stored.to_path_buf().is_ok_and(|p| p == key)
}

/// Applies one `from` to `to` move to `entries`, by whole path components, on the terms of
/// [`Store::place_move_all`]; true when anything changed.
fn move_entries(
    entries: &mut Vec<PlaceEntry>,
    from: &Path,
    to: &Path,
    is_open: impl Fn(&Path) -> bool,
) -> bool {
    if from == to {
        return false;
    }
    let mut moved = vec![false; entries.len()];
    let mut taken: Vec<PathBuf> = Vec::new();
    for (i, entry) in entries.iter_mut().enumerate() {
        let Ok(stored) = entry.path.to_path_buf() else {
            continue;
        };
        if let Ok(rest) = stored.strip_prefix(from) {
            let new = if rest.as_os_str().is_empty() {
                to.to_path_buf()
            } else {
                to.join(rest)
            };
            entry.path = WirePath::from(new.as_path());
            taken.push(new);
            moved[i] = true;
        }
    }
    if taken.is_empty() && is_open(to) {
        return false;
    }
    let before = entries.len();
    let mut i = 0;
    entries.retain(|e| {
        let keep =
            moved[i] || (!same_path(&e.path, to) && !taken.iter().any(|t| same_path(&e.path, t)));
        i += 1;
        keep
    });
    !taken.is_empty() || entries.len() != before
}

/// The mount directory `path` lies on, when it is under one of `layouts`.
fn mount_dir(path: &Path, layouts: &[(PathBuf, usize)]) -> Option<PathBuf> {
    layouts.iter().find_map(|(base, depth)| {
        let rest = path.strip_prefix(base).ok()?;
        let mut dir = base.clone();
        let mut taken = 0;
        for c in rest.components().take(*depth) {
            dir.push(c);
            taken += 1;
        }
        (taken == *depth).then_some(dir)
    })
}

/// Whether the volume mounted at `mount` is present: the directory exists
/// and is a mount point, which is when its device number differs from its
/// parent's (stat(2) `st_dev`). A missing directory, or one that only
/// remains as an empty directory after an unmount, is not.
pub fn volume_online(mount: &Path) -> io::Result<bool> {
    let dir = match fs::symlink_metadata(mount) {
        Ok(m) => m,
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(false),
        Err(e) => return Err(e),
    };
    let parent = fs::symlink_metadata(mount.parent().unwrap_or_else(|| Path::new("/")))?;
    Ok(dir.dev() != parent.dev())
}

/// The entries of `entries` to drop, judged by [`Store::prune_with`]'s
/// rules; failures to judge go to `errors` and keep the entry.
fn judge_all<'a>(
    entries: impl Iterator<Item = &'a WirePath>,
    layouts: &[(PathBuf, usize)],
    errors: &mut Vec<WireItemError>,
) -> Vec<WirePath> {
    let mut gone = Vec::new();
    for entry in entries {
        match judge(entry, layouts) {
            Ok(true) => gone.push(entry.clone()),
            Ok(false) => {}
            Err(error) => errors.push(WireItemError {
                path: entry.clone(),
                error,
            }),
        }
    }
    gone
}

/// Whether `entry` is to be dropped.
fn judge(entry: &WirePath, layouts: &[(PathBuf, usize)]) -> Result<bool, WireError> {
    let path = entry.to_path_buf()?;
    match fs::symlink_metadata(&path) {
        Ok(_) => Ok(false),
        Err(e) if e.kind() == ErrorKind::NotFound => match mount_dir(&path, layouts) {
            None => Ok(true),
            Some(mount) => volume_online(&mount).map_err(|e| io_err(&mount, &e)),
        },
        Err(e) => Err(io_err(&path, &e)),
    }
}
