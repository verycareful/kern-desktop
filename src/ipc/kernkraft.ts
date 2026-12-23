// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { invoke, type WireError, type WireItemError, type WireMove } from "./invoke";
import { noteLaunch } from "./launches";
import type { WirePath } from "./wire-path";

// One typed function per command of the `kernkraft` plugin
// (kernkraft-tauri, src/commands.rs), and one type per wire type it uses
// (src/{fs_cmds,ops,trash_cmds,text_cmds,thumb_cmds,theme_cmds,apps_cmds,
// volumes_cmds,search_cmds,watch}.rs and kernkraft-theme, kernkraft-volumes).
// Field names are the Rust field names (snake_case); argument names are the
// camelCase of the Rust parameters.

const cmd = (name: string) => `plugin:kernkraft-tauri|${name}`;

// ---- files ----

export type EntryKind = "file" | "dir" | "symlink" | "other";

export interface WireEntry {
  path: WirePath;
  name: string;
  kind: EntryKind;
  target_is_dir: boolean;
  len: number;
  /** Milliseconds since the Unix epoch. */
  modified_ms: number | null;
  hidden: boolean;
  mime: string;
  /** The permission bits of the entry itself (st_mode & 07777); a symlink's are its own, 0777. */
  mode: number;
}

export interface WireUndoOutcome {
  done: WirePath[];
  /** Each move or rename the undo or redo made, in the order they ran; a folder is one pair. */
  moved: WireMove[];
  warnings: WireItemError[];
}

export interface WireUndoState {
  undo: string | null;
  redo: string | null;
}

export interface WireUserDir {
  /** "desktop", "documents", "download", "music", "pictures" or "videos". */
  name: string;
  path: WirePath;
}

export interface WireUserDirs {
  home: WirePath;
  dirs: WireUserDir[];
}

/**
 * The answer of `same_filesystem` for one source (kernkraft-tauri's WireSame): `same` says whether
 * moving the source into the destination folder is one rename(2), or `failed` says why that could
 * not be told. An answer that fails is never to be guessed: the item is shown with its error and
 * left alone. An answer can still be wrong where a filesystem has rename rules of its own
 * (overlayfs, FUSE); a `same` that rename then refuses falls back to copy and delete, and a
 * `different` for a rename that would have worked makes a copy. Neither loses data.
 */
export type WireSame = { state: "checked"; same: boolean } | { state: "failed"; error: WireError };

/** The entry for one path, as the listing of its folder gives it; a path that does not exist is NotFound. */
export const entryOf = (path: WirePath) => invoke<WireEntry>(cmd("entry_of"), { path });
export const listDir = (path: WirePath, hidden: boolean) =>
  invoke<WireEntry[]>(cmd("list_dir"), { path, hidden });

export const createDir = (parent: WirePath, name: string) =>
  invoke<WirePath>(cmd("create_dir"), { parent, name });

export const createFile = (parent: WirePath, name: string) =>
  invoke<WirePath>(cmd("create_file"), { parent, name });

export const rename = (path: WirePath, newName: string) =>
  invoke<WirePath>(cmd("rename"), { path, newName });

/** One `WireSame` per source, in the order of the sources, in one call. */
export const sameFilesystem = (sources: WirePath[], dest: WirePath) =>
  invoke<WireSame[]>(cmd("same_filesystem"), { sources, dest });

export const undo = () => invoke<WireUndoOutcome>(cmd("undo"));
export const redo = () => invoke<WireUndoOutcome>(cmd("redo"));
export const undoState = () => invoke<WireUndoState>(cmd("undo_state"));
export const userDirs = () => invoke<WireUserDirs>(cmd("user_dirs"));

// ---- background operations ----

/** Identifies a running operation; counted from 1 per app. */
export type OpId = number;

export type OpKind = "copy" | "move" | "trash" | "delete" | "empty_trash";
export type ConflictChoice = "skip" | "replace" | "keep_both";

export interface WireDone {
  source: WirePath;
  dest: WirePath | null;
}

export interface WireReport {
  done: WireDone[];
  skipped: WirePath[];
  failed: WireItemError[];
  warnings: WireItemError[];
  cancelled: boolean;
  not_reached: WirePath[];
}

export interface WireProperties {
  files: number;
  dirs: number;
  bytes: number;
  unreadable: WirePath[];
  cancelled: boolean;
}

export interface WireScanDone {
  found: number;
  unreadable: WirePath[];
  cancelled: boolean;
}

/** `unit` is "bytes" (copy, move), "items" (trash, delete, empty trash) or "entries" (properties). */
export interface OpProgressEvent {
  op: OpId;
  done: number;
  total: number;
  unit: string;
  /** Display-only; never turn it back into a path. */
  stage: string;
}

export interface OpConflictEvent {
  op: OpId;
  conflict: number;
  source: WirePath;
  existing: WirePath;
  source_entry: WireEntry | null;
  existing_entry: WireEntry | null;
}

export interface OpDoneEvent {
  op: OpId;
  report: WireReport | null;
  properties: WireProperties | null;
  scan: WireScanDone | null;
  error: WireError | null;
}

export const startOp = (kind: OpKind, sources: WirePath[], dest?: WirePath) =>
  invoke<OpId>(cmd("start_op"), { kind, sources, dest: dest ?? null });

export const answerConflict = (
  op: OpId,
  conflict: number,
  choice: ConflictChoice,
  applyToAll: boolean
) => invoke<void>(cmd("answer_conflict"), { op, conflict, choice, applyToAll });

export const cancelOp = (op: OpId) => invoke<void>(cmd("cancel_op"), { op });

export const properties = (paths: WirePath[]) => invoke<OpId>(cmd("properties"), { paths });

// ---- trash ----

export interface WireTrashedItem {
  /** Opaque; pass it back unchanged. */
  id: string;
  name: string;
  original: WirePath;
  /** The raw DeletionDate, YYYY-MM-DDThh:mm:ss in local time. */
  deleted: string;
  trash_dir: WirePath;
  is_dir: boolean;
}

export interface WireTrashListing {
  items: WireTrashedItem[];
  unreadable: WireItemError[];
}

export const trashList = () => invoke<WireTrashListing>(cmd("trash_list"));

export const trashRestore = (items: WireTrashedItem[]) =>
  invoke<WireReport>(cmd("trash_restore"), { items });

export const trashPurge = (items: WireTrashedItem[]) =>
  invoke<WireReport>(cmd("trash_purge"), { items });

// ---- folder watches ----

export interface DirEvent {
  key: string;
  /** Set only on dir-gone, when the watch itself failed. */
  error?: WireError | null;
  /** The renames inside the folder since the last event, as `[from, to]` in the order they
   *  happened; a name renamed twice gives two pairs, followed as a chain. */
  renamed?: [WirePath, WirePath][];
  /** More renames happened than `renamed` holds: the burst is to be taken as unknown changes. */
  renamed_overflow?: boolean;
  /** The other entries that changed, named as they are after the renames. */
  changed?: WirePath[];
  /** Some change is not in `changed`: the folder is to be listed again. */
  relist?: boolean;
}

export const watchDir = (key: string, path: WirePath) =>
  invoke<void>(cmd("watch_dir"), { key, path });

export const unwatchDir = (key: string) => invoke<void>(cmd("unwatch_dir"), { key });

// ---- text ----

/** Opaque change stamp (serde transparent String); hand it back unchanged. */
export type WireStamp = string;

export interface WireReadOnly {
  /** NotUtf8, Utf16, MixedLineEndings, TooLarge or NoWritePermission. */
  kind: string;
  detail: string;
}

export type LineEnding = "lf" | "crlf";

export interface WireText {
  path: WirePath;
  /** "\n" line endings only, no byte order mark. */
  text: string;
  ending: LineEnding;
  bom: boolean;
  read_only: WireReadOnly | null;
  stamp: WireStamp;
}

export const textOpen = (path: WirePath) => invoke<WireText>(cmd("text_open"), { path });

/**
 * What a save expects at its path (kernkraft-tauri WireExpect):
 * - `unchanged`: the file as opened or last saved; refused with ExternalModification when the
 *   file on disk no longer matches `stamp`. An ordinary save.
 * - `nothing`: no file at all; refused with Exists when anything is there, something that
 *   appears while the text is written included. Save As to a path found free, or a deleted
 *   file written again.
 * - `anything`: whatever is there is replaced. Only an overwrite the user confirmed knowing what
 *   is there.
 */
export type TextExpect =
  { kind: "unchanged"; stamp: WireStamp } | { kind: "nothing" } | { kind: "anything" };

/** Saves `text`, as far as `expect` allows. */
export const textSave = (
  path: WirePath,
  text: string,
  ending: LineEnding,
  bom: boolean,
  expect: TextExpect
) => invoke<WireStamp>(cmd("text_save"), { path, text, ending, bom, expect });

/** "deleted" when nothing is at `path` any more. */
export type TextCheck = "same" | "changed" | "deleted";

export const textCheck = (path: WirePath, stamp: WireStamp) =>
  invoke<TextCheck>(cmd("text_check"), { path, stamp });

/** Whether `path` is the same file (device and inode) as the one `stamp` was taken of, whatever
 *  its contents now; false when nothing is at `path`. */
export const sameFile = (path: WirePath, stamp: WireStamp) =>
  invoke<boolean>(cmd("same_file"), { path, stamp });

// ---- Markdown and syntax checks (kernkraft-markdown, kernkraft-syntax) ----

/** The kinds of problem the Markdown renderer reports; "other" for one this build does not name. */
export type MarkdownProblemKind =
  | "image_missing"
  | "image_too_large"
  | "image_type"
  | "image_remote"
  | "link_missing_file"
  | "link_missing_heading"
  | "front_matter"
  | "other";

/** Something in a Markdown document the preview cannot show as written. */
export interface WireProblem {
  /** The first and last source lines, 1-based and inclusive. */
  lines: [number, number];
  kind: MarkdownProblemKind;
  /** A short description in English. */
  message: string;
}

/** A Markdown document rendered for the preview page. */
export interface WireRendered {
  /** The HTML body, with `data-sourcepos` on every block. */
  body: string;
  /** The page needs KaTeX, its code colouring, Mermaid. */
  has_math: boolean;
  has_code: boolean;
  has_mermaid: boolean;
  /** In source order. */
  problems: WireProblem[];
}

/**
 * Renders `source`, the text of the Markdown file at `path`; its relative images and links are
 * resolved in the folder `path` is in, which must exist (the file itself need not).
 */
export const markdownRender = (path: WirePath, source: string) =>
  invoke<WireRendered>(cmd("markdown_render"), { path, source });

/** The formats kernkraft checks exactly. */
export type SyntaxFormat = "json" | "toml" | "yaml" | "xml";

/** A syntax error as a range of the checked text, in UTF-16 code units, as the editor counts. */
export interface WireDiagnostic {
  from: number;
  to: number;
  message: string;
}

/** The first syntax error of `text` read as `format`; none for valid text. */
export const syntaxCheck = (format: SyntaxFormat, text: string) =>
  invoke<WireDiagnostic[]>(cmd("syntax_check"), { format, text });

// ---- code files ----

/** The language of a code file, as kernkraft names it. */
export interface WireCodeLanguage {
  /** The stable id the other code calls take (`rust`, `cpp`). */
  id: string;
  /** The name people know it by (`Rust`, `C++`). */
  name: string;
  /** The format `syntaxCheck` takes for this file, or null when `codeCheck` is the check. */
  syntax_format: SyntaxFormat | null;
}

/** One of kernkraft's colour classes; the editor styles each as `tok-<class>`. */
export type CodeClass =
  | "keyword"
  | "string"
  | "comment"
  | "number"
  | "constant"
  | "function"
  | "type"
  | "variable"
  | "property"
  | "attribute"
  | "tag"
  | "operator"
  | "punctuation"
  | "escape"
  | "regex"
  | "heading"
  | "link"
  | "emphasis"
  | "strong"
  | "invalid";

/** A coloured span: UTF-16 code units `start..end` are `class`. */
export interface WireSpan {
  start: number;
  end: number;
  class: CodeClass;
}

/** A syntax error in UTF-16 code units; empty where a symbol is missing. The editor words it. */
export interface WireCodeError {
  from: number;
  to: number;
  kind: "missing" | "unexpected";
  /** The missing symbol's name, or the start of the unexpected text. */
  symbol: string;
}

/** The language of the file named `path` (only its name is read), else by `mime`; null for none. */
export const codeLanguage = (path: string, mime?: string) =>
  invoke<WireCodeLanguage | null>(cmd("code_language"), { path, mime: mime ?? null });

/** A code file's text open in kernkraft, and the revision of the text it holds. */
export interface WireCodeDocument {
  handle: number;
  revision: number;
}

/**
 * The colours of a range. When `complete` is false kernkraft ran out of time and part of the range
 * was not read; asking again may get to its end.
 */
export interface WireHighlights {
  spans: WireSpan[];
  complete: boolean;
}

/** The syntax errors of a text; when `complete` is false there may be more. */
export interface WireChecked {
  errors: WireCodeError[];
  complete: boolean;
}

/** UTF-16 code units `from..to` of the text replaced by `text`. */
export interface WireCodeChange {
  from: number;
  to: number;
  text: string;
}

// Each call on an open document names the revision it is about. One the document is not at is
// refused as WrongRevision, a change that does not fit the text as BadChange, and a handle that is
// not open as UnknownHandle; the text is then opened again. An edit is waited for before anything
// is asked about the revision it gives. A document closes with its window.

/** Opens `text`, a file in the language `language` (a WireCodeLanguage's `id`). */
export const codeOpen = (language: string, text: string) =>
  invoke<WireCodeDocument>(cmd("code_open"), { language, text });

/**
 * Makes `changes` to the text of `revision` and gives the new revision. They are in order, do not
 * overlap, and all count in the text before any of them.
 */
export const codeEdit = (handle: number, revision: number, changes: WireCodeChange[]) =>
  invoke<number>(cmd("code_edit"), { handle, revision, changes });

/** The coloured spans of the open text that touch UTF-16 code units `from..to`, cut to them. */
export const codeHighlight = (handle: number, revision: number, from: number, to: number) =>
  invoke<WireHighlights>(cmd("code_highlight"), { handle, revision, from, to });

/** The syntax errors of the open text, in order; none for a language without a grammar. */
export const codeCheck = (handle: number, revision: number) =>
  invoke<WireChecked>(cmd("code_check"), { handle, revision });

export const codeClose = (handle: number) => invoke<null>(cmd("code_close"), { handle });

// ---- thumbnails ----

export type ThumbSize = "normal" | "large";

export interface ThumbEvent {
  key: string;
  path: WirePath;
  /** The cached PNG, or null when the file has no thumbnail. */
  file: WirePath | null;
  error: WireError | null;
}

export const thumbRequest = (key: string, paths: WirePath[], size: ThumbSize) =>
  invoke<void>(cmd("thumb_request"), { key, paths, size });

export const thumbCancel = (key: string) => invoke<void>(cmd("thumb_cancel"), { key });

// ---- theme (kernkraft-theme) ----

export interface Follow {
  colours: boolean;
  accent: boolean;
  fonts: boolean;
  radius: boolean;
}

export type ThemeMode = "system" | "light" | "dark";

export type KernAccent =
  | "slate"
  | "indigo"
  | "violet"
  | "plum"
  | "ocean"
  | "teal"
  | "forest"
  | "amber"
  | "copper"
  | "crimson"
  | "rose"
  | "graphite";

export type Density = "compact" | "cozy";

export interface UserChoice {
  mode: ThemeMode;
  accent: KernAccent;
  density: Density;
}

export type ThemeOrigin = "Hyprland" | "Portal" | "Gtk" | "Fontconfig" | "Kern" | "User";

/** Colours are "#rrggbbaa". */
export interface ThemeTokens {
  scheme: "light" | "dark";
  bg: string;
  surface: string;
  sunken: string;
  text: string;
  text_dim: string;
  border: string;
  link: string;
  accent: string;
  accent_soft: string;
  on_accent: string;
  accent_secondary: string;
  font_ui: string;
  font_mono: string;
  radius_small: number;
  radius_large: number;
  density: Density;
  origins: Record<string, ThemeOrigin>;
  wcag_fallbacks: string[];
  scheme_mismatch: boolean;
}

export interface WireTheme {
  /** The token set as `:root{--kern-*:...}` custom properties. */
  css: string;
  tokens: ThemeTokens;
  /** Tokens that fell back to Kern's neutrals for failing WCAG AA. */
  fallbacks: string[];
  /** Theme sources that could not be read, and bus or watcher failures. */
  problems: WireError[];
}

export const themeGet = (follow: Follow, user: UserChoice) =>
  invoke<WireTheme>(cmd("theme_get"), { follow, user });

export const themeSetPrefs = (follow: Follow, user: UserChoice) =>
  invoke<WireTheme>(cmd("theme_set_prefs"), { follow, user });

// ---- applications ----

export interface WireApp {
  /** The desktop file ID. */
  id: string;
  name: string;
  icon: string | null;
  terminal: boolean;
  no_display: boolean;
  mime_types: string[];
}

export interface WireAppList {
  apps: WireApp[];
  problems: WireError[];
}

export interface WireAppDefault {
  app: WireApp | null;
  problems: WireError[];
}

export interface WireMime {
  mime: string;
  is_text: boolean;
}

export const appsFor = (path: WirePath) => invoke<WireAppList>(cmd("apps_for"), { path });
export const appDefault = (path: WirePath) => invoke<WireAppDefault>(cmd("app_default"), { path });
export const allApps = () => invoke<WireAppList>(cmd("all_apps"));

export const launchApp = (id: string, paths: WirePath[], terminal?: string) => {
  noteLaunch();
  return invoke<void>(cmd("launch_app"), { id, paths, terminal: terminal ?? null });
};

export const openDefault = (paths: WirePath[], terminal?: string) => {
  noteLaunch();
  return invoke<void>(cmd("open_default"), { paths, terminal: terminal ?? null });
};

/**
 * Opens an https URL with the default application for https links; anything else is refused
 * (InvalidArgument) and nothing is started. Kern connects to nothing: the application does.
 */
export const openUrl = (url: string, terminal?: string) => {
  noteLaunch();
  return invoke<void>(cmd("open_url"), { url, terminal: terminal ?? null });
};

/** An action of a KDE service menu; `submenu` is the title it is shown under, if any. */
export interface WireServiceAction {
  id: string;
  name: string;
  icon: string | null;
  submenu: string | null;
}

export interface WireServiceActions {
  actions: WireServiceAction[];
  /** Every service menu or action that cannot be used, whatever files were asked about. */
  problems: WireError[];
}

/** The service menu actions for `paths` taken together; none for no paths. Nothing is run. */
export const serviceActions = (paths: WirePath[]) =>
  invoke<WireServiceActions>(cmd("service_actions"), { paths });

/** Runs a service menu action on `paths`; kernkraft reads its file and checks it again first. */
export const runServiceAction = (
  action: Pick<WireServiceAction, "id" | "name">,
  paths: WirePath[],
  terminal?: string
) => {
  noteLaunch({ id: action.id, name: action.name });
  return invoke<void>(cmd("run_service_action"), {
    id: action.id,
    paths,
    terminal: terminal ?? null,
  });
};

export const setDefaultApp = (id: string, mime: string) =>
  invoke<void>(cmd("set_default_app"), { id, mime });

export const openTerminal = (dir: WirePath, setting?: string) => {
  noteLaunch();
  return invoke<void>(cmd("open_terminal"), { dir, setting: setting ?? null });
};

export const mimeOf = (path: WirePath) => invoke<WireMime>(cmd("mime_of"), { path });

// ---- volumes ----

/**
 * Which disk a volume is on (kernkraft-volumes' DiskId): the device number and
 * the kernel's disk sequence number, read when the volume was listed.
 * `major:minor` is reused at once when a device is unplugged; `diskseq` is
 * unique per disk object until reboot and shared by a disk's partitions. A
 * stick reformatted in place keeps both.
 */
export interface DiskId {
  major: number;
  minor: number;
  diskseq: number;
}

/** A volume's identity, or why it has none; a volume with none cannot be unmounted, ejected or mounted. */
export type Identity = ({ state: "known" } & DiskId) | { state: "unknown"; reason: string };

/** A mounted volume. `identity` is passed back as `disk` to unmount and eject. */
export interface WireMount {
  mount_point: WirePath;
  identity: Identity;
  device: string;
  fs_type: string;
  label: string;
  removable: boolean;
  read_only: boolean;
}

/** An unmounted filesystem UDisks knows (kernkraft-volumes' Device). */
export interface Device {
  /** The UDisks object path, the handle to mount it. */
  object_path: string;
  device: string;
  label: string;
  fs_type: string;
  /** Size in bytes. */
  size: number;
  system: boolean;
  /** The filesystem UUID, empty when it has none. For display only: clones share it. */
  uuid: string;
  /** Passed back whole, as listed, to `volume_mount`. */
  identity: Identity;
}

export interface WireVolumes {
  mounted: WireMount[];
  unmounted: Device[];
  problems: WireError[];
}

/** The payload of `kernkraft://volumes-changed`: list the volumes again. `problems` are what the watch met since the last event. */
export interface VolumesChanged {
  problems: WireError[];
}

export const volumesList = () => invoke<WireVolumes>(cmd("volumes_list"));

/**
 * The once-only volume problems kernkraft holds (those of starting its watcher and those the
 * watch met), oldest first, cleared by the call. After the last one, `ProblemsNotShown` says how
 * many more arrived than it keeps. Called on load, after subscribing and before the first listing.
 */
export const volumesProblemsTake = () => invoke<WireError[]>(cmd("volumes_problems_take"));
export const volumeMount = (device: Device) => invoke<WirePath>(cmd("volume_mount"), { device });

export const volumeUnmount = (mountPoint: WirePath, disk: DiskId) =>
  invoke<void>(cmd("volume_unmount"), { mountPoint, disk });

export const volumeEject = (mountPoint: WirePath, disk: DiskId) =>
  invoke<void>(cmd("volume_eject"), { mountPoint, disk });

// ---- search and Documents ----

export interface SearchHitEvent {
  key: string;
  op: OpId;
  entries: WireEntry[];
}

export const search = (key: string, roots: WirePath[], query: string, hidden: boolean) =>
  invoke<OpId>(cmd("search"), { key, roots, query, hidden });

/** Starts the Library walk of `roots`; dotfiles and dot-folders only with `hidden`. */
export const documents = (key: string, roots: WirePath[], hidden: boolean) =>
  invoke<OpId>(cmd("documents"), { key, roots, hidden });
