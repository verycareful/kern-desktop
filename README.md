# Kern Desktop
[![Tauri](https://img.shields.io/badge/Tauri-2-FFC131?style=flat-square&logo=tauri&logoColor=white)](https://tauri.app/)
[![Rust](https://img.shields.io/badge/Rust-2021%20edition-000000?style=flat-square&logo=rust&logoColor=white)](https://www.rust-lang.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![kernkraft](https://img.shields.io/badge/kernkraft-0.2.6.1-5A4FCF?style=flat-square)](https://github.com/verycareful/kernkraft)
[![GTK](https://img.shields.io/badge/GTK-3-7FE719?style=flat-square&logo=gtk&logoColor=white)](https://www.gtk.org/)
[![zbus](https://img.shields.io/badge/zbus-5-4A86CF?style=flat-square)](https://github.com/dbus2/zbus)
[![React](https://img.shields.io/badge/React-19.1-61DAFB?style=flat-square&logo=react&logoColor=black)](https://react.dev/)
[![Vite](https://img.shields.io/badge/Vite-8-646CFF?style=flat-square&logo=vite&logoColor=white)](https://vite.dev/)
[![Zustand](https://img.shields.io/badge/Zustand-5-453F39?style=flat-square)](https://zustand.docs.pmnd.rs/)
[![TanStack Virtual](https://img.shields.io/badge/TanStack%20Virtual-3.14-FF4154?style=flat-square)](https://tanstack.com/virtual)
[![Lucide](https://img.shields.io/badge/Lucide-1.85-F56565?style=flat-square&logo=lucide&logoColor=white)](https://lucide.dev/)
[![CodeMirror](https://img.shields.io/badge/CodeMirror-6-D30707?style=flat-square)](https://codemirror.net/)
[![Outfit](https://img.shields.io/badge/Outfit-5.3-lightgrey?style=flat-square)](https://fontsource.org/fonts/outfit)
[![Quicksand](https://img.shields.io/badge/Quicksand-5.3-lightgrey?style=flat-square)](https://fontsource.org/fonts/quicksand)
[![IBM Plex Mono](https://img.shields.io/badge/IBM%20Plex%20Mono-5.3-lightgrey?style=flat-square)](https://fontsource.org/fonts/ibm-plex-mono)
[![Sora](https://img.shields.io/badge/Sora-5.3-lightgrey?style=flat-square)](https://fontsource.org/fonts/sora)
[![Vitest](https://img.shields.io/badge/Vitest-5-6E9F18?style=flat-square&logo=vitest&logoColor=white)](https://vitest.dev/)
[![Playwright](https://img.shields.io/badge/Playwright-1.65-2EAD33?style=flat-square&logo=playwright&logoColor=white)](https://playwright.dev/)
[![WebdriverIO](https://img.shields.io/badge/WebdriverIO-10.2-EA5906?style=flat-square&logo=webdriverio&logoColor=white)](https://webdriver.io/)
[![ESLint](https://img.shields.io/badge/ESLint-10-4B32C3?style=flat-square&logo=eslint&logoColor=white)](https://eslint.org/)
[![Prettier](https://img.shields.io/badge/Prettier-3-F7B93E?style=flat-square&logo=prettier&logoColor=black)](https://prettier.io/)
[![Python](https://img.shields.io/badge/Python-3-3776AB?style=flat-square&logo=python&logoColor=white)](https://www.python.org/)
[![deb](https://img.shields.io/badge/deb-package-A81D33?style=flat-square&logo=debian&logoColor=white)](https://github.com/verycareful/kern-desktop/releases)
[![AppImage](https://img.shields.io/badge/AppImage-package-4A86CF?style=flat-square)](https://github.com/verycareful/kern-desktop/releases)
[![Version](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fapi.github.com%2Frepos%2Fverycareful%2Fkern-desktop%2Freleases%2Flatest&query=%24.tag_name&label=Version&color=informational&style=flat-square)](https://github.com/verycareful/kern-desktop/releases)
[![License: AGPL-3.0](https://img.shields.io/badge/License-AGPL--3.0--or--later-blue?style=flat-square)](LICENSE)
[![Status](https://img.shields.io/badge/Status-Early%20Development-orange?style=flat-square)](#)

<!-- Plain badges, no shields.io logo yet: kernkraft, zbus, Zustand, TanStack Virtual, CodeMirror,
Outfit, Quicksand, IBM Plex Mono, Sora, AppImage. Swap each for a logo badge if one appears.
The Version badge reads the tag of the latest release, as written (no prefix). -->

Kern Desktop is Kern for Linux: a file manager and an editor for text, Markdown,
PDF, PowerPoint and EPUB files in one app.
It runs on Tauri 2, with a React and TypeScript interface over a Rust backend,
and keeps its file and format logic in [kernkraft](https://github.com/verycareful/kernkraft),
the core it shares with Kern for Android. Kern edits your files where they
are, opens no network connection and takes its look from your desktop theme.

Kern Desktop is in alpha.

## What it does

- **Folders.** You get list and grid views, sorting, multi-select, a breadcrumb
  and an editable location bar, and hidden files when you ask for them. The
  Modified column gives the day and the time, and Settings picks the system
  clock, a 12 hour clock or a 24 hour one. The view refreshes when something
  changes on disk. A toolbar over the folder
  holds Back, Forward and Up, New folder, Search, Open terminal here, the view
  switches and Open as editor. Folders open in tabs, and you can move a tab to
  a window of its own.
- **File operations.** Create, rename in place, cut, copy and paste through the
  system clipboard, so other file managers can take part. Cut files are greyed
  until they are pasted, and so is everything inside a cut folder; Escape
  cancels the cut. Trash files, or
  delete them for good after a question. Copies and moves run in the
  background with progress, a Cancel button, a prompt for name conflicts and a
  report of anything skipped or failed. Undo and redo cover the last
  operations. A drag moves files that sit on the same disk as the target folder
  and copies the rest; hold Ctrl to copy or Shift to move. When you drop files
  from another application, the pointer shows what Kern will do before you let
  go.
- **Places, pins and recents.** The strip on the left lists Home, your user
  folders, Volumes (mount, unmount, eject), the Trash (restore, delete
  permanently, empty) and the Library, which gathers your documents from the
  folders you choose in Settings. A single click opens an entry in the strip;
  in the right panel, the folder view and the editor's file tree it takes a
  double-click. Settings > Files sets single or double click for each of the
  four, and Enter and Space open in all of them. Pinned
  folders and files and your recent files sit in a panel on the right that you
  can resize. Settings > Files > Panels puts the three columns in any order
  you like, and the two panels of an editor window on either side of the
  editor. Pin a folder as an editor and it opens in an editor window.
- **Finding and inspecting.** Search by name under a folder, open Properties
  (size, item counts, permissions), copy a path, open a file with any installed
  application, or open a terminal in the folder. Search results and the Library
  list each file with its type, size, time and the folder it is in, and once the
  walk has finished a click on a column header sorts them. The Library has a
  filter by name, a list or card view, and a switch for hidden items.
  The right-click menu of a folder keeps the most used entries on top and folds
  the rest into submenus; Settings > Files can fold every group or list
  everything at once. It can also offer the actions that other programs install
  for KDE file managers (service menus), under Actions: Settings > Files turns
  them on, since they run those programs' commands.
- **Which application opens a file.** An editor window opens every text file
  and PDF itself. Elsewhere in Kern, a text file or PDF you open opens in Kern,
  unless you chose another application for exactly that type; then that one
  starts. Types that another kind of application is usually for, such as web
  pages and calendar files, go to the system's default. Open in Kern, in the
  right-click menu, opens the file in Kern whatever was chosen, and so do Open
  in new window and a file handed to Kern from outside. When a `mimeapps.list`
  of yours cannot be read, Kern opens the file itself, names the file and line,
  and changes no default until it is mended.
- **Text editor.** A text file opens in a tab with line numbers, find and
  replace, and undo. Saving keeps the file's line endings and byte order mark.
  If another program changed or deleted the file, Kern asks before it writes.
  A file with mixed line endings, a file that is not UTF-8 and a very large
  file open read-only. A file you open from outside Kern gets a window of its
  own, and its Home button moves it into the main window.
- **Colouring and syntax errors.** kernkraft names each file's language and
  colours it, about 150 languages including Markdown and the code in its
  fenced blocks. Syntax errors are underlined in about 20 common languages
  (Rust, Python, JavaScript, TypeScript, C, C++, C#, Go, Java, Kotlin, Swift,
  Ruby, PHP, Bash, HTML, CSS, SQL, Lua) with what is missing or unexpected,
  and JSON, TOML, YAML and XML get the exact error and its cause. The status
  bar counts the errors; Ctrl+Shift+M lists them, F8 and Shift+F8 go to the
  next and previous, and Settings > Editor can hide them.
- **Markdown.** A Markdown file shows its text and a preview side by side,
  kept scrolled in step, or either alone: Edit (Ctrl+Alt+1), Preview
  (Ctrl+Alt+2), Side by side (Ctrl+Alt+3), kept for each file. The preview has
  tables, task lists, footnotes, alerts, front matter, maths, Mermaid
  diagrams, emoji, local images and coloured code, renders after a pause in
  typing, and has its own find (Ctrl+F). Raw HTML in a document never runs,
  and the preview loads nothing from the network. A link to another text file
  or PDF on your disk opens it in Kern, at the heading the link names; a web,
  mail or phone link asks before it opens. A formula or diagram that cannot be
  drawn is in the error list on its line.
- **Your place in a file.** A text file opens again at the line and cursor
  you left it at, a Markdown preview where it was scrolled to, and a PDF at
  its page, spot and zoom. Kern keeps this for the last 500 files on your own
  disk; Clear recents in Settings forgets it.
- **PDF viewer.** A PDF opens in a tab like a text file, and one opened from
  outside Kern gets a window of its own. An encrypted file asks for its
  password. Four layouts: continuous scroll (Ctrl+Alt+1), single page
  (Ctrl+Alt+2), two pages (Ctrl+Alt+3) and a grid of pages (Ctrl+Alt+4).
  Zoom runs from 25 % to 500 % (Ctrl+=, Ctrl+-, Ctrl+0 to fit the width, or
  Ctrl+wheel), and Ctrl+G goes to a page. A thumbnail strip and a tools panel
  fold away (Ctrl+Alt+5, Ctrl+Alt+6) and sit on either side.
- **Text in a PDF.** Drag to select text along a line or across lines, also
  in right-to-left text and on a turned page; Ctrl+A selects the page and
  Ctrl+C copies. Ctrl+F finds in the whole document, with Match case and
  Whole word, and F3 and Shift+F3 step through the matches. A link to a page
  goes there; a link to a web, mail or phone address shows the whole address
  and opens it only when you say so. No other kind of link is opened.
- **Editing a PDF.** Rotate pages (Ctrl+R, Ctrl+Shift+R), and choose, drag to
  reorder or remove them in the strip and the grid. Merge PDFs, Extract pages
  and Split into files write new files and never replace one. Highlight,
  underline or strike out the selected text (Ctrl+Shift+H, Ctrl+Shift+U,
  Ctrl+Shift+K), draw with the pen (Ctrl+Alt+I), add notes (Ctrl+Alt+N), and
  pick an annotation to recolour it, change its text or delete it. The Edit
  text tool (Ctrl+Alt+E) opens a block of the page's text in a box: a
  paragraph that wrapped is set again to its width, and a click or a drag
  where there is no text puts new text there. Ctrl+Z and Ctrl+Y undo and redo
  every change. The first change asks whether to keep a copy of the file
  first. Ctrl+S saves in place and asks before writing over a file another
  program changed; Save As writes a new file, and a file that cannot be
  edited as it is offers a compacted copy. That copy can be made of any PDF,
  and its size is shown beside the file's before you choose where it goes.
- **Limits of PDF text editing.** New and edited text is set in the font,
  size and colour of the block it replaces or of the nearest text, with no
  shaping: ligatures, kerning, combining marks and the joining of Arabic
  letters are not formed. A letter that font lacks is set in a system font,
  and a notice says so. Vertical text, Type 3 fonts, text that is clipped or
  split across content streams, and tagged form content cannot be edited, and
  the tool says why. New text on a page with no text asks for a size and is
  set in black. A box for new text is placed with the pointer only.
- **Editor windows.** Open as editor gives a folder its own window, with a
  folder tree beside your documents. The tree's menu carries the file
  operations, and its heading holds search, the terminal, hidden files, the
  sort order (name, size, date modified or type, either way round) and
  collapse or expand all. While the tree has the keyboard, Ctrl+X, Ctrl+C,
  Ctrl+V, F2, Delete and Shift+Delete cut, copy, paste, rename and delete the
  current row, and Settings > Keys and mouse can rebind them. F4 opens a
  terminal in the tree's folder, or in the folder of the row the pointer is
  over. Each folder has one editor window:
  open the folder again and that window comes forward. A file opened from
  inside an editor window moves into it, from whichever window held it. A file
  opened any other way (from a folder, the command line or another app) brings
  forward the window that already has it, so Kern never opens a file twice.
  The main window is always a file manager.
- **Windows from last time.** Kern starts with a fresh main window at your New
  tab folder (Home unless you choose another in Settings). When the last
  session left windows worth reopening, a bar at the top offers to restore
  them.
- **Settings.** Settings opens in a window of its own, with a search field.
  Changes wait for Save, and Revert drops them.
- **Keys and mouse.** Settings > Keys and mouse lists every action with the
  keys and mouse buttons that run it. Any action can take any key, or a mouse
  button (middle click, back, forward, or a click with Ctrl, Alt, Shift or Meta
  held), and one that another action holds is moved only after you agree. A
  change applies at once in every window. The binds are kept in `binds.json`
  in Kern's config folder, apart from the settings, and Reset all binds
  deletes it.
- **Desktop integration.** Kern follows the system theme: colours, accent,
  fonts and corner radius from Hyprland, the desktop portal, GTK and
  fontconfig, each with its own switch in Settings. It installs a desktop
  entry for folders, PDFs, presentations, books, and text and code files; web pages, calendar files and
  other text that another kind of app is for are left to those. You can make it the
  default for folders, PDFs, text and code files, or single types, in Settings
  or the installer. As the default file manager it also answers other programs'
  "Show in folder", and they can start it for that when it is closed. A
  second launch hands its files to the running instance over D-Bus.
  `kern --version` prints the version, and `kern --help` the options.
- **PowerPoint presentations.** `.pptx`, `.pptm`, `.ppsx`, `.ppsm`, `.potx`
  and `.potm` open in a tab, and Save keeps everything in the file, the parts
  Kern does not understand included. `.ppt`, `.pps` and `.pot` open too and are
  saved as a new `.pptx`; the old file is never written. You can start a new
  presentation from one of Kern's themes, and set or remove the password a
  presentation opens with. You can add, duplicate, move, hide and delete
  slides, change layouts, sections, slide size, backgrounds, headers and
  footers, speaker notes, masters and themes; type and format text; draw and
  arrange shapes, pictures, tables, charts, SmartArt, equations, ink and 3-D
  models (`.glb`); add comments; and set transitions and animations. The slide
  show (F5) plays transitions, animations, Morph, video, sound and captions,
  with a presenter view, a pen and a laser pointer. Slides export to PDF, PNG
  or JPEG and print as slides, handouts, notes or an outline.
- **Macros.** A presentation's macros never run on their own. Run one from the
  list (Alt+F8) or a button in the show: Kern shows the code and asks first. A
  macro reaches the open presentation only, never your files, the network or
  other programs, you can stop it at any time, and one Undo takes back what it
  changed.
- **EPUB books.** A book opens in a tab for reading, and Ctrl+E turns editing
  on: type, find and replace, set headings, and add, rename, move or delete
  chapters. New books can be made from the folder view.
- **New files.** Besides empty files, Kern makes new presentations, PDFs and
  EPUB books, and adds blank pages to a PDF.
- **Spelling.** Presentations, books, Markdown, plain text and the text and notes
  of a PDF are checked as you type. English comes with Kern; other languages use
  the Hunspell dictionaries on your system.
- **Screen readers.** A slide's text, tables, SmartArt items and alt text are
  given in the slide's reading order, and the slide or chapter in view is
  announced. Decorations from a slide's layout are passed over unless they have
  alt text.
- **No network.** Kern opens no network connection, in its code, its
  dependencies or its packaging. CI checks the release binary for it.

Kern for Android also opens spreadsheets and Word documents; those come to
Kern Desktop in later versions. OpenDocument presentations (`.odp`) are not
opened.

## Where presentations differ from PowerPoint

- 3-D lighting and materials are close to PowerPoint's, not identical. A shape's
  contour and bottom bevel are kept but not drawn, the light cannot be turned,
  and the bars of 3-D bar charts are drawn without perspective.
- Morph pairs objects by name, kind and likeness, so a transition can move
  things differently.
- SmartArt you insert comes from Kern's own set of layouts. Diagrams already in
  a file are drawn and edited.
- A font that is not installed is replaced by a stand-in and Kern says which.
  Lines can break the same and still look different.
- Newer chart types (waterfall, treemap, sunburst, funnel and the like) are
  drawn but their data and style cannot be changed. A map chart shows the
  picture PowerPoint stored.
- Not offered yet: inserting audio or video or changing their trim, volume or
  poster picture; custom shows and rehearsed timings; editing the points of a
  shape; merging shapes into one; cropping a picture to a shape; compressing
  pictures; editing an object inside a group on its own; following a link while
  editing (the show follows links).
- An embedded object, such as a spreadsheet inside a slide, shows its stored
  picture and is kept, but cannot be opened or saved out.
- ActiveX controls (buttons, labels and text boxes that macros use) show their
  picture and do not work. Macro code cannot be edited, and macro events are
  not run.
- Presentations under rights management cannot be opened offline.

Slides are drawn on the graphics card (OpenGL ES, then Vulkan) and on the
processor where neither works; Kern tells you when it falls back.

## Limits of books

The publisher's page styling is not shown, though it stays in the file. A book's
scripts never run and nothing outside the book is loaded. Links inside a book
are not followed, a book's title, author and language cannot be changed after it
is made, and a book under DRM cannot be opened.

## Installing

```bash
curl -fsSL https://raw.githubusercontent.com/verycareful/kern-desktop/main/install.sh | bash
```

The installer shows what Kern is, then asks its questions with arrow-key
menus: whether Kern is for you alone (no administrator password) or for
everyone on the computer, the settings of the Settings window (all but the
layout of the PDF view), whether to use Kern for everything it opens
(folders, PDF, text and code files), and whether to start it. Nothing changes until the last question is answered. It
downloads the latest release from GitHub and checks every file against the
release's `SHA256SUMS` before installing anything. The installer is the only
part that uses the network; Kern itself never does.

Run it again when Kern is installed to update to a newer release or to
reinstall from scratch. An update asks one thing: whether to change any
settings. No keeps your settings, binds, pins and recents as they are. Yes
asks the settings again, starting on your current ones, and writes only what
you change; it then asks about your key and mouse binds, if you have set any.
A reinstall asks whether to keep your settings, whether to clear pins and
recents, and about the binds. Anything the installer replaces or clears is
moved to a `.backup-<time>` file beside it.

After an update, Kern shows what changed since the version you had. About in
Settings shows it again.

- `--defaults` installs for you alone with the default settings and asks
  nothing; on an installed Kern it updates when a newer release exists and
  keeps your settings, binds, pins and recents.
- `--from DIR` installs from release files you have already downloaded
  (`SHA256SUMS`, the deb, the AppImage and `uninstall.sh`), with no network.
- `DESTDIR=/path` stages an install for everyone under that directory, as a
  package build does: the files go below it and name the paths they have
  once the tree is copied to `/`. apt is not used.

For you alone, the AppImage is unpacked under `~/.local/lib/kern`, so it needs
no FUSE, with `~/.local/bin/kern` and the menu entry under `~/.local/share`.
For everyone, Debian and Ubuntu get the deb through apt; other distributions
get the unpacked AppImage under `/opt/kern`.

To remove Kern:

```bash
bash ~/.local/lib/kern/uninstall.sh   # or /opt/kern/uninstall.sh
```

It asks whether to keep Kern's settings, binds, pins and recents or delete them, and
gives the default applications Kern replaced back to the ones that had them.
When it cannot give all of them back, the record of what Kern replaced is kept.

## Building

```bash
npm ci --ignore-scripts
export "$(scripts/fetch-skia.sh)"   # download and check the pinned Skia
npx tauri dev                       # run in development
npx tauri build --bundles deb       # build a package
```

Slides are drawn with [Skia](https://skia.org), which the build links already compiled.
`scripts/fetch-skia.sh` downloads that archive once and checks it against the SHA-256 that
kernkraft pins; a build without it stops.

You need Rust, Node.js 22.22.2 or later and the system libraries Tauri and Skia build
against:

- Debian and Ubuntu: `libwebkit2gtk-4.1-dev libgtk-3-dev
  libayatana-appindicator3-dev librsvg2-dev libfontconfig1-dev libfreetype-dev`
- Arch and its derivatives: `webkit2gtk-4.1 gtk3 libayatana-appindicator
  librsvg fontconfig freetype2`

## Testing

```bash
cargo test --manifest-path src-tauri/Cargo.toml
npx vitest run
npx playwright test
e2e-app/run.sh
```

`e2e-app/run.sh` builds the debug binary and drives it through `tauri-driver`
and WebKitWebDriver, under `xvfb-run` and `dbus-run-session`. Install
`tauri-driver` with `cargo install tauri-driver --locked`; WebKitWebDriver
comes in `webkit2gtk-driver` on Debian and Ubuntu and in `webkitgtk-6.0` on
Arch. Each spec file gets its own session bus and home directory, so a run
leaves your session alone. Worlds and logs go to `src-tauri/target/e2e-app-runs/`,
or to the directory you set in `KERN_E2E_RUNS`.

The checks CI runs as gates:

```bash
cargo fmt --manifest-path src-tauri/Cargo.toml --all --check
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets --all-features -- -D warnings
npx tsc --noEmit
npx tsc -p tsconfig.node.json
npx tsc -p e2e-app
npx eslint . --max-warnings 0
npx prettier --check .
```

For the no-network check, `scripts/trace-in-empty-netns.sh` runs a command
under `strace` in a network namespace with no interfaces, and
`scripts/inet_calls.py` fails on any `connect`, `sendto`, `sendmsg` or
`sendmmsg` to an IPv4 or IPv6 address. CI runs both on the release binary,
after a control run that must trip them.

## Versioning

Kern Desktop numbers its versions `A.B.C.D`. Each release has a git tag with
the bare number (`0.1.0.0`, no `v`), and the Version badge above shows the tag
of the latest release. The [releases page](https://github.com/verycareful/kern-desktop/releases)
carries the deb and the AppImage for each one.

## Community

[Discussions](https://github.com/verycareful/kern-desktop/discussions) is the
place to ask how to do something, float an idea or just talk about Kern. Bigger
pieces of work are posted in
[Development](https://github.com/verycareful/kern-desktop/discussions/categories/development)
while they are in progress. Bugs go to
[Issues](https://github.com/verycareful/kern-desktop/issues).

## License

Copyright (c) 2026 Sricharan Suresh (github.com/verycareful).

Kern Desktop is licensed under the GNU Affero General Public License,
version 3 or later (see [LICENSE](LICENSE)). You may use, study, modify and
redistribute it, including commercially. If you distribute it or a modified
version, you must do so under the same licence, provide the corresponding
source, keep the copyright and licence notices and state your changes. If you
let others use a modified version over a network, you must offer them its
source as well. There is no warranty.
