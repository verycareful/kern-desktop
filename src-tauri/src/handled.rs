// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

//! The types Kern takes when asked to be the default for everything, and the ones its desktop
//! entry claims (examples/desktop_mime_types.rs).
//!
//! Kern opens a folder, a PDF, a PowerPoint deck, an EPUB book, and any file kernkraft's MIME database says is text. Many text
//! types are files another kind of application is for (a web page is for a browser, a calendar
//! invite for a calendar); Kern leaves those to it. Kern still opens one when asked to.

use kernkraft_xdg_apps::MimeDb;

use crate::open::{DECK_MIMES, EPUB_MIME, PDF_MIME};

/// Kern's desktop file ID (the desktop entry is installed under this name).
pub const KERN_DESKTOP_ID: &str = "io.github.verycareful.kern.desktop";

/// The MIME type a file manager handles (Shared MIME-info Database).
pub const DIRECTORY_MIME: &str = "inode/directory";

/// Media types whose files are never Kern's to take, whatever a subtype is made of.
const OTHER_APPS_CLASSES: [&str; 6] = ["image", "audio", "video", "model", "message", "chemical"];

/// Text types outside those classes that another kind of application is for.
const OTHER_APPS_TYPES: [&str; 58] = [
    // Web pages.
    "application/hta",
    "application/xhtml+xml",
    "text/html",
    "text/vnd.wap.wml",
    // Playlists and media.
    "application/sdp",
    "application/smil+xml",
    "application/vnd.apple.mpegurl",
    "application/xspf+xml",
    "text/vnd.rn-realtext",
    "text/x-google-video-pointer",
    "text/x-iMelody",
    // Mail, calendar, contacts.
    "application/mbox",
    "text/calendar",
    "text/vcard",
    // Feeds, bookmarks, shortcuts, launchers.
    "application/atom+xml",
    "application/rss+xml",
    "application/x-desktop",
    "application/x-mozilla-bookmarks",
    "application/x-mswinurl",
    "application/x-nautilus-link",
    "application/x-xbel",
    // VPN, remote desktops, proxies.
    "application/x-cisco-vpn-settings",
    "application/x-ica",
    "application/x-java-jnlp-file",
    "application/x-ns-proxy-autoconfig",
    "application/x-openvpn-profile",
    // Installers and downloads.
    "application/appinstaller",
    "application/metalink+xml",
    "application/metalink4+xml",
    "application/vnd.flatpak.ref",
    "application/vnd.flatpak.repo",
    "application/x-kgetlist",
    "application/x-nzb",
    // Maps and circuit boards.
    "application/gml+xml",
    "application/gpx+xml",
    "application/vnd.gerber",
    "application/vnd.google-earth.kml+xml",
    "application/x-excellon",
    "application/x-gerber-job",
    // Office documents, books, print.
    "application/postscript",
    "application/rtf",
    "application/vnd.oasis.opendocument.graphics-flat-xml",
    "application/vnd.oasis.opendocument.presentation-flat-xml",
    "application/vnd.oasis.opendocument.spreadsheet-flat-xml",
    "application/vnd.oasis.opendocument.text-flat-xml",
    "application/x-abiword",
    "application/x-fictionbook+xml",
    "application/x-lyx",
    "application/x-magicpoint",
    "application/x-sylk",
    "text/csv",
    "text/richtext",
    "text/tab-separated-values",
    // Diagrams, fonts, encodings.
    "application/mac-binhex40",
    "application/x-dia-diagram",
    "application/x-dia-shape",
    "application/x-font-type1",
    "text/x-uuencode",
];

/// Whether another kind of application is for files of this type.
pub fn is_usually_another_app_s(mime: &str) -> bool {
    let class = mime.split('/').next().unwrap_or_default();
    OTHER_APPS_CLASSES.contains(&class) || OTHER_APPS_TYPES.contains(&mime)
}

/// Whether the type is one of Kern's: a folder, a PDF, a PowerPoint deck, a book, or text no other
/// kind of application is for.
pub fn is_handled(db: &MimeDb, mime: &str) -> bool {
    mime == DIRECTORY_MIME
        || mime == PDF_MIME
        || mime == EPUB_MIME
        || DECK_MIMES.contains(&mime)
        || (db.is_text(mime) && !is_usually_another_app_s(mime))
}
