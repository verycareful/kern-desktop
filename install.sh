#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

# install.sh for Kern (github.com/verycareful/kern-desktop). Built by
# installer/build.sh from the files in installer/; edit those, not this.
#
# Nothing runs until the last line, so a download cut short runs nothing.

set -euo pipefail

# Terminal UI for the install and uninstall scripts: arrow-key menus, yes/no
# menus and line input.
#
# Everything is drawn on and read from the controlling terminal, opened as
# fd 3, never stdin: under `curl ... | bash` stdin is the script itself.
# Keys follow ECMA-48: cursor up is CSI A, cursor down CSI B; cursor
# visibility is the DEC private mode 25 (CSI ? 25 l / h).

UI_TTY_STATE=""
UI_OPEN=0
UI_ESC=$'\033'

# Colour only on a terminal that is not dumb and when NO_COLOR is unset
# (no-color.org).
ui_colour() {
    [[ -z "${NO_COLOR:-}" && "${TERM:-dumb}" != dumb ]]
}

ui_bold() { ui_colour && printf '%s[1m' "$UI_ESC"; return 0; }
ui_dim() { ui_colour && printf '%s[2m' "$UI_ESC"; return 0; }
ui_reverse() { ui_colour && printf '%s[7m' "$UI_ESC"; return 0; }
ui_reset() { ui_colour && printf '%s[0m' "$UI_ESC"; return 0; }

# Opens the terminal on fd 3 and installs the traps that give it back. With
# no terminal there is no one to answer, so the run stops (status 2).
ui_init() {
    if ! { exec 3<>/dev/tty; } 2>/dev/null; then
        printf '%s\n' "No terminal to ask questions on. Run this in a terminal, or pass --defaults to install without questions." >&2
        exit 2
    fi
    UI_OPEN=1
    UI_TTY_STATE=$(stty -g <&3 2>/dev/null || true)
    trap ui_restore EXIT
    trap 'ui_restore; trap - INT; kill -INT $$' INT
    trap 'ui_restore; trap - TERM; kill -TERM $$' TERM
}

# Gives the terminal back: echo and line mode as they were, cursor shown,
# attributes reset. Safe to call more than once.
ui_restore() {
    ((UI_OPEN)) || return 0
    if [[ -n "$UI_TTY_STATE" ]]; then
        stty "$UI_TTY_STATE" <&3 2>/dev/null || true
    fi
    { printf '%s[?25h' "$UI_ESC"; ui_reset; } >&3 2>/dev/null || true
}

# Messages go to the terminal UI when it is open (ui_init), else to stderr:
# a run with --defaults asks nothing and opens no UI.
ui_out() {
    if ((UI_OPEN)); then cat >&3; else cat >&2; fi
}

ui_say() { printf '%s\n' "$*" | ui_out; }

ui_warn() { { ui_bold; printf '%s' "! $*"; ui_reset; printf '\n'; } | ui_out; }

# Prints the message and exits with the given status.
ui_fail() {
    local code=$1
    shift
    { ui_bold; printf '%s' "x $*"; ui_reset; printf '\n'; } | ui_out
    exit "$code"
}

# Bash runs a trap only between commands, so a Ctrl+C that lands while
# `read` waits on the terminal would wait for the next key. Reads therefore
# time out every UI_POLL_S seconds and start again, which lets a pending
# trap run. A read that ends without a timeout and without input means the
# terminal is gone.
UI_POLL_S=0.2

# ui_read VAR READ-OPTION...: `read -u 3` into VAR, retried across timeouts.
ui_read() {
    local -n _line=$1
    shift
    local status
    while true; do
        status=0
        IFS= read -r -t "$UI_POLL_S" -u 3 "$@" _line || status=$?
        ((status == 0)) && return 0
        ((status > 128)) && continue
        ui_fail 1 "The terminal closed; nothing more can be asked."
    done
}

# Reads one key from the terminal into the named variable: up, down, enter,
# or the character itself.
ui_key() {
    local -n _key=$1
    local c rest
    ui_read c -s -n1
    case "$c" in
    "$UI_ESC")
        # An arrow key is ESC [ A or ESC O A (normal or application mode).
        IFS= read -rsn2 -t 0.1 -u 3 rest || true
        case "$rest" in
        "[A" | "OA") _key=up ;;
        "[B" | "OB") _key=down ;;
        *) _key=other ;;
        esac
        ;;
    "" | $'\n' | $'\r') _key=enter ;;
    k) _key=up ;;
    j) _key=down ;;
    *) _key=other ;;
    esac
}

# ui_menu VAR DEFAULT TITLE OPTION...
# Draws the options under TITLE with DEFAULT (0-based) highlighted. Up and
# down (or k and j) move, Enter picks; VAR gets the 0-based index.
ui_menu() {
    local -n _choice=$1
    local current=$2 title=$3
    shift 3
    local options=("$@") count=$# key i
    { ui_bold; printf '%s' "$title"; ui_reset; printf '\n'; } >&3
    printf '%s[?25l' "$UI_ESC" >&3
    # Keys arrive one at a time and are not echoed for the whole menu, also
    # between two polls of ui_read.
    stty -echo -icanon min 1 time 0 <&3 2>/dev/null || true
    while true; do
        for ((i = 0; i < count; i++)); do
            if ((i == current)); then
                { printf '  > '; ui_reverse; printf ' %s ' "${options[i]}"; ui_reset; printf '%s[K\n' "$UI_ESC"; } >&3
            else
                printf '     %s %s[K\n' "${options[i]}" "$UI_ESC" >&3
            fi
        done
        ui_key key
        case "$key" in
        up) ((current > 0)) && current=$((current - 1)) ;;
        down) ((current < count - 1)) && current=$((current + 1)) ;;
        enter) break ;;
        esac
        # Back to the first option's line, to draw the list again.
        printf '%s[%dA' "$UI_ESC" "$count" >&3
    done
    printf '%s[?25h' "$UI_ESC" >&3
    if [[ -n "$UI_TTY_STATE" ]]; then
        stty "$UI_TTY_STATE" <&3 2>/dev/null || true
    fi
    _choice=$current
}

# ui_yesno VAR DEFAULT QUESTION
# A two-entry menu, Yes then No; DEFAULT is y or n. VAR gets y or n.
ui_yesno() {
    local -n _answer=$1
    local start=0 picked
    [[ $2 == n ]] && start=1
    ui_menu picked "$start" "$3" Yes No
    if ((picked == 0)); then _answer=y; else _answer=n; fi
}

# ui_text VAR DEFAULT PROMPT
# One line of input; an empty line takes DEFAULT, which is shown when set.
ui_text() {
    local -n _text=$1
    local default=$2 prompt=$3 line
    {
        ui_bold
        printf '%s' "$prompt"
        ui_reset
        if [[ -n "$default" ]]; then
            ui_dim
            printf ' [%s]' "$default"
            ui_reset
        fi
        printf ': '
    } >&3
    ui_read line
    if [[ -z "$line" ]]; then _text=$default; else _text=$line; fi
}

# The Kern mark, drawn from src-tauri/icons/kern.svg: two navy bars on a
# white square, sampled at 32 by 16 cells (a cell is about twice as tall as
# it is wide). Navy is the icon's #020c3b. In colour the square is filled
# white, so the mark reads as the icon on a dark or a light terminal.

KERN_LOGO=(
    "████████████████████            "
    "██████████████████████          "
    "████████████████████████        "
    "███████████████████████         "
    "█████████████████████           "
    "███████████████████             "
    "█████████████████               "
    "███████████████                 "
    "███████████████                 "
    "█████████████████               "
    "███████████████████             "
    "█████████████████████           "
    "███████████████████████         "
    "████████████████████████        "
    "██████████████████████          "
    "████████████████████            "
)

# Truecolor when the terminal says so (COLORTERM), else the 256-colour
# palette's nearest entries (17 navy, 231 white).
logo_colours() {
    if [[ "${COLORTERM:-}" == truecolor || "${COLORTERM:-}" == 24bit ]]; then
        printf '%s[38;2;2;12;59;48;2;255;255;255m' "$UI_ESC"
    else
        printf '%s[38;5;17;48;5;231m' "$UI_ESC"
    fi
}

show_logo() {
    local row
    printf '\n' >&3
    for row in "${KERN_LOGO[@]}"; do
        if ui_colour; then
            { printf '  '; logo_colours; printf ' %s ' "$row"; ui_reset; printf '\n'; } >&3
        else
            printf '  %s\n' "${row%"${row##*[! ]}"}" >&3
        fi
    done
    printf '\n' >&3
}

# Names and version labels shared by install.sh and uninstall.sh.

KERN_APP_ID="io.github.verycareful.kern"

# version_gt A B: true when label A is newer than label B, comparing part by
# part as numbers; a missing part counts as 0.
version_gt() {
    local -a a b
    local i n x y
    IFS=. read -r -a a <<<"$1"
    IFS=. read -r -a b <<<"$2"
    n=${#a[@]}
    ((${#b[@]} > n)) && n=${#b[@]}
    for ((i = 0; i < n; i++)); do
        x=$((10#${a[i]:-0}))
        y=$((10#${b[i]:-0}))
        ((x > y)) && return 0
        ((x < y)) && return 1
    done
    return 1
}

# The first release whose Kern knows --print-settings,
# --record-previous-version, --make-default and --restore-defaults. An older
# one would take any of them for a file name.
FLAGS_SINCE="0.2.2.0"

release_has_flags() {
    ! version_gt "$FLAGS_SINCE" "$1"
}

# A version label: numbers separated by dots, at least two parts.
is_label() {
    [[ $1 =~ ^[0-9]+(\.[0-9]+)+$ ]]
}

# Cargo holds the label as build metadata (0.1.0+0.103 for 0.1.0.0.103),
# and the bundles are named and versioned that way.
cargo_to_label() {
    printf '%s\n' "${1/+/.}"
}

# Finding and fetching a Kern release.
#
# A release carries SHA256SUMS (sha256sum(1) format) over the deb, the
# AppImage and uninstall.sh. The file names are read from SHA256SUMS, never
# guessed, and every file is checked against it before anything is installed.
# The source is a release tag (downloaded from GitHub over HTTPS) or a
# directory holding the same files (--from: no network).

KERN_RELEASES="https://github.com/verycareful/kern-desktop/releases"
# The bundles are built for x86-64 only (the release runs on ubuntu-24.04).
KERN_ARCH_SUFFIX="_amd64"

REL_VERSION=""
REL_APPIMAGE=""
REL_DEB=""
REL_UNINSTALL=""

# The tag of the latest release, from where /releases/latest redirects to:
# no API call, so no rate limit.
release_latest_tag() {
    local url tag
    url=$(curl -fsSLI --proto '=https' --tlsv1.2 -o /dev/null -w '%{url_effective}' "$KERN_RELEASES/latest") ||
        ui_fail 1 "Could not reach GitHub to find the latest Kern release."
    tag=${url##*/}
    is_label "$tag" || ui_fail 1 "GitHub's latest release has an unexpected tag: $tag"
    printf '%s\n' "$tag"
}

# release_get SOURCE NAME DEST: one file of the release into DEST.
release_get() {
    local src=$1 name=$2 dest=$3
    if [[ -d $src ]]; then
        cp -- "$src/$name" "$dest/$name" || ui_fail 1 "Could not copy $name from $src."
    else
        curl -fsSL --proto '=https' --tlsv1.2 -o "$dest/$name" "$KERN_RELEASES/download/$src/$name" ||
            ui_fail 1 "Could not download $name from the Kern $src release."
    fi
}

# release_fetch SOURCE DEST: SOURCE is a tag or a directory. Fetches
# SHA256SUMS and the three files it lists into DEST, checks them, and sets
# REL_VERSION, REL_APPIMAGE, REL_DEB and REL_UNINSTALL.
release_fetch() {
    local src=$1 dest=$2 sum name line
    local -a appimages=() debs=() uninstalls=() wanted=()
    release_get "$src" SHA256SUMS "$dest"
    while IFS= read -r line || [[ -n $line ]]; do
        [[ -z $line ]] && continue
        if [[ ! $line =~ ^([0-9a-f]{64})\ [\ *](.+)$ ]]; then
            ui_fail 1 "SHA256SUMS has a line that is not a checksum: $line"
        fi
        sum=${BASH_REMATCH[1]}
        name=${BASH_REMATCH[2]}
        if [[ ! $name =~ ^[A-Za-z0-9._+-]+$ || $name == .* ]]; then
            ui_fail 1 "SHA256SUMS names a file Kern does not ship: $name"
        fi
        case "$name" in
        *.AppImage) appimages+=("$name") ;;
        *.deb) debs+=("$name") ;;
        uninstall.sh) uninstalls+=("$name") ;;
        *) continue ;;
        esac
        wanted+=("$sum  $name")
    done <"$dest/SHA256SUMS"
    ((${#appimages[@]} == 1)) || ui_fail 1 "SHA256SUMS lists ${#appimages[@]} .AppImage files, not one."
    ((${#debs[@]} == 1)) || ui_fail 1 "SHA256SUMS lists ${#debs[@]} .deb files, not one."
    ((${#uninstalls[@]} == 1)) || ui_fail 1 "SHA256SUMS does not list uninstall.sh."
    for name in "${appimages[0]}" "${debs[0]}" uninstall.sh; do
        release_get "$src" "$name" "$dest"
    done
    printf '%s\n' "${wanted[@]}" >"$dest/SHA256SUMS.kern"
    if ! (cd "$dest" && sha256sum --check --strict --quiet SHA256SUMS.kern) >/dev/null 2>&1; then
        ui_fail 1 "A downloaded file does not match its checksum in SHA256SUMS; nothing was installed."
    fi
    name=${appimages[0]#"${KERN_APP_ID}_"}
    name=${name%"${KERN_ARCH_SUFFIX}.AppImage"}
    REL_VERSION=$(cargo_to_label "$name")
    is_label "$REL_VERSION" || ui_fail 1 "The AppImage's name carries no version: ${appimages[0]}"
    if [[ ! -d $src && $REL_VERSION != "$src" ]]; then
        ui_fail 1 "The $src release holds Kern $REL_VERSION."
    fi
    REL_APPIMAGE="$dest/${appimages[0]}"
    REL_DEB="$dest/${debs[0]}"
    REL_UNINSTALL="$dest/uninstall.sh"
    chmod +x "$REL_APPIMAGE"
}

# Where Kern is installed, the record of the install, and removing it.
#
# Two scopes. "user" needs no root: the AppImage is extracted (so FUSE is not
# needed) under ~/.local/lib/kern/<version>, with ~/.local/bin/kern and the
# desktop entry, icons and metainfo under $XDG_DATA_HOME. "system" uses the
# deb through apt where apt exists, else the extracted AppImage under
# /opt/kern with /usr/local/bin/kern and /usr/local/share.
#
# DESTDIR stages a system install under another root, as packaging does:
# every system path written or looked at is prefixed with it, while the
# paths written into files (the menu entry's Exec, the launcher's target,
# installed-files) are the ones the files will have once the staged tree is
# copied to /. A staged install never uses apt, whose packages are the
# host's and not the staged root's. The user scope ignores DESTDIR.
#
# The record, install.env, lives in the scope's lib directory beside
# uninstall.sh and installed-files (every file put outside that directory).
# It is KEY=value lines, read line by line and never sourced, so a value is
# never run.

KERN_PKG="io-github-verycareful-kern"
KERN_BUS_NAME="io.github.verycareful.kern"

KERN_VERSION=""
KERN_SCOPE=""
KERN_FORMAT=""
KERN_PREV_FM=""
FOUND=""

L_ROOT=""
L_LIB=""
L_BIN=""
L_SHARE=""
L_SUDO=()

# Sets L_ROOT to DESTDIR without its trailing slashes, so an unset, empty
# or "/" DESTDIR is the real root, "". A relative DESTDIR would mean
# another place in every directory the installer runs a command in, so it
# is refused.
destdir_root() {
    L_ROOT=${DESTDIR:-}
    while [[ $L_ROOT == */ ]]; do L_ROOT=${L_ROOT%/}; done
    [[ -z $L_ROOT || $L_ROOT == /* ]] || ui_fail 1 "DESTDIR must be an absolute path, not $DESTDIR."
}

# Whether the user can write under L_ROOT without sudo: the nearest
# directory of L_ROOT that exists is writable.
root_writable() {
    local d=$L_ROOT
    while [[ -n $d && ! -e $d ]]; do d=${d%/*}; done
    [[ -n $d && -d $d && -w $d ]]
}

# final_path PATH: PATH as it is once the staged tree is copied to /.
final_path() {
    printf '%s\n' "${1#"$L_ROOT"}"
}

# scope_paths SCOPE: sets L_ROOT, L_LIB, L_BIN, L_SHARE and L_SUDO for the
# scope. A staged system install that the user can write needs no sudo.
scope_paths() {
    case "$1" in
    user)
        L_ROOT=""
        L_LIB="$HOME/.local/lib/kern"
        L_BIN="$HOME/.local/bin/kern"
        L_SHARE="${XDG_DATA_HOME:-$HOME/.local/share}"
        L_SUDO=()
        ;;
    system)
        destdir_root
        L_LIB="$L_ROOT/opt/kern"
        L_BIN="$L_ROOT/usr/local/bin/kern"
        L_SHARE="$L_ROOT/usr/local/share"
        if ((EUID == 0)) || { [[ -n $L_ROOT ]] && root_writable; }; then L_SUDO=(); else L_SUDO=(sudo); fi
        ;;
    *) ui_fail 1 "Unknown install scope: $1" ;;
    esac
}

as_scope() {
    "${L_SUDO[@]}" "$@"
}

# Whether a Kern instance owns its bus name on the session bus. busctl comes
# with systemd; without it gdbus (GLib) or dbus-send asks the bus daemon the
# same question, NameHasOwner. With none of the three the answer is unknown:
# it is reported once and taken as "not running".
KERN_BUS_TOOL_WARNED=0
kern_running() {
    local reply
    if command -v busctl >/dev/null 2>&1; then
        busctl --user status "$KERN_BUS_NAME" >/dev/null 2>&1
    elif command -v gdbus >/dev/null 2>&1; then
        reply=$(gdbus call --session --dest org.freedesktop.DBus --object-path /org/freedesktop/DBus \
            --method org.freedesktop.DBus.NameHasOwner "$KERN_BUS_NAME" 2>/dev/null) || return 1
        [[ $reply == *true* ]]
    elif command -v dbus-send >/dev/null 2>&1; then
        reply=$(dbus-send --session --print-reply --dest=org.freedesktop.DBus /org/freedesktop/DBus \
            org.freedesktop.DBus.NameHasOwner "string:$KERN_BUS_NAME" 2>/dev/null) || return 1
        [[ $reply == *"boolean true"* ]]
    else
        if ((KERN_BUS_TOOL_WARNED == 0)); then
            KERN_BUS_TOOL_WARNED=1
            ui_warn "Cannot tell whether Kern is running: none of busctl, gdbus or dbus-send is installed. Close every Kern window before going on."
        fi
        return 1
    fi
}

# The installed Kern binary for a scope and format, where this script can
# run it (under DESTDIR for a staged install).
kern_binary() {
    if [[ $2 == deb ]]; then
        printf '%s\n' /usr/bin/kern
    else
        scope_paths "$1"
        printf '%s\n' "$L_LIB/current/AppRun"
    fi
}

# record_write SCOPE FORMAT VERSION PREV_FM
record_write() {
    local v
    scope_paths "$1"
    for v in "$@"; do
        [[ $v == *$'\n'* ]] && ui_fail 1 "A record value holds a line break."
    done
    printf 'KERN_VERSION=%s\nKERN_SCOPE=%s\nKERN_FORMAT=%s\nKERN_PREV_FM=%s\n' "$3" "$1" "$2" "$4" |
        as_scope tee "$L_LIB/install.env" >/dev/null
}

# record_read FILE: sets the KERN_* variables from the record.
record_read() {
    local line key value
    KERN_VERSION="" KERN_SCOPE="" KERN_FORMAT="" KERN_PREV_FM=""
    while IFS= read -r line || [[ -n $line ]]; do
        key=${line%%=*}
        value=${line#*=}
        case "$key" in
        KERN_VERSION) KERN_VERSION=$value ;;
        KERN_SCOPE) KERN_SCOPE=$value ;;
        KERN_FORMAT) KERN_FORMAT=$value ;;
        KERN_PREV_FM) KERN_PREV_FM=$value ;;
        esac
    done <"$1"
}

# installed_kern: sets FOUND to record-user or record-system (with the
# KERN_* variables), deb (a Kern deb installed without this script, which
# is adopted), foreign <path> (a Kern this script did not install and will
# not touch), or none. The system paths are looked for under DESTDIR, and
# the host's packages are not asked about a staged root.
installed_kern() {
    local scope status version path
    FOUND=none
    for scope in user system; do
        scope_paths "$scope"
        if [[ -f $L_LIB/install.env ]]; then
            record_read "$L_LIB/install.env"
            FOUND="record-$scope"
            return 0
        fi
    done
    # The loop ends on the system scope, so L_ROOT and the L_* paths are its.
    if [[ -z $L_ROOT ]] && command -v dpkg-query >/dev/null 2>&1; then
        status=$(dpkg-query -W -f='${Status}|${Version}' "$KERN_PKG" 2>/dev/null || true)
        if [[ $status == "install ok installed|"* ]]; then
            version=$(cargo_to_label "${status#*|}")
            KERN_VERSION=$version KERN_SCOPE=system KERN_FORMAT=deb KERN_PREV_FM=""
            FOUND=deb
            return 0
        fi
    fi
    for path in \
        "$HOME/.local/bin/kern" \
        "${XDG_DATA_HOME:-$HOME/.local/share}/applications/$KERN_APP_ID.desktop" \
        "$L_BIN" \
        "$L_SHARE/applications/$KERN_APP_ID.desktop" \
        "$L_ROOT/usr/share/applications/$KERN_APP_ID.desktop"; do
        if [[ -e $path || -L $path ]]; then
            FOUND="foreign $path"
            return 0
        fi
    done
}

# Refreshes the desktop and icon caches of the scope's share directory, when
# the tools are there. A failure is reported: menus may show the old entry.
refresh_caches() {
    if command -v update-desktop-database >/dev/null 2>&1; then
        as_scope update-desktop-database -q "$L_SHARE/applications" ||
            ui_warn "update-desktop-database failed; the menu may need a new login to show Kern."
    fi
    if [[ -f $L_SHARE/icons/hicolor/index.theme ]] && command -v gtk-update-icon-cache >/dev/null 2>&1; then
        as_scope gtk-update-icon-cache -q -t "$L_SHARE/icons/hicolor" ||
            ui_warn "gtk-update-icon-cache failed; the icon may need a new login to show."
    fi
}

# layout_install SCOPE FORMAT VERSION APPIMAGE DEB UNINSTALL
# Installs (or replaces, for an update) the release. The AppImage is
# extracted into a staging directory first, so a failed extraction leaves
# the existing install as it was.
layout_install() {
    local scope=$1 format=$2 version=$3 appimage=$4 deb=$5 uninstall=$6
    local work stage share_src entry icon rel old
    local -a placed=()
    scope_paths "$scope"
    work=$(dirname "$appimage")
    as_scope mkdir -p "$L_LIB"
    if [[ $format == deb ]]; then
        as_scope apt-get install -y --reinstall "$(realpath "$deb")" || ui_fail 1 "apt-get could not install the Kern deb."
        : | as_scope tee "$L_LIB/installed-files" >/dev/null
    else
        stage=$(as_scope mktemp -d "$L_LIB/.stage-XXXXXX") || ui_fail 1 "Could not write to $L_LIB."
        # The stage is mktemp's 0700 directory, owned by whoever as_scope
        # runs as, so only an as_scope command may enter or test it.
        if ! as_scope env -C "$stage" "$appimage" --appimage-extract >/dev/null 2>&1 ||
            ! as_scope test -x "$stage/squashfs-root/AppRun"; then
            as_scope rm -rf "$stage"
            ui_fail 1 "The AppImage could not be extracted; nothing was changed."
        fi
        # --appimage-extract writes every directory 0700 whatever the image
        # stores, which shuts a system install to everyone but root. Kern's
        # image stores its directories 0755; they get that mode back here.
        if ! as_scope find "$stage/squashfs-root" -type d -exec chmod u=rwx,go=rx {} +; then
            as_scope rm -rf "$stage"
            ui_fail 1 "The extracted AppImage could not be made readable; nothing was changed."
        fi
        as_scope rm -rf "${L_LIB:?}/$version"
        as_scope mv "$stage/squashfs-root" "$L_LIB/$version"
        as_scope rm -rf "$stage"
        as_scope ln -sfn "$version" "$L_LIB/current"

        share_src="$L_LIB/$version/usr/share"
        entry="$L_SHARE/applications/$KERN_APP_ID.desktop"
        sed "s|^Exec=kern |Exec=$(final_path "$L_BIN") |" "$share_src/applications/$KERN_APP_ID.desktop" >"$work/kern.desktop"
        as_scope install -D -m 0644 "$work/kern.desktop" "$entry"
        placed+=("$(final_path "$entry")")
        while IFS= read -r icon; do
            rel=${icon#"$share_src/"}
            as_scope install -D -m 0644 "$icon" "$L_SHARE/$rel"
            placed+=("$(final_path "$L_SHARE/$rel")")
        done < <(find "$share_src/icons/hicolor" -path '*/apps/kern.*' -type f 2>/dev/null)
        if [[ -f $share_src/metainfo/$KERN_APP_ID.metainfo.xml ]]; then
            as_scope install -D -m 0644 "$share_src/metainfo/$KERN_APP_ID.metainfo.xml" \
                "$L_SHARE/metainfo/$KERN_APP_ID.metainfo.xml"
            placed+=("$(final_path "$L_SHARE/metainfo/$KERN_APP_ID.metainfo.xml")")
        fi
        # The launcher is a script, not a symlink: AppRun finds its hooks
        # through the directory of $0, which for a symlink is the link's own
        # directory, so launching through a symlink fails. AppRun starts Kern
        # inside the bundle, so the script exports the directory it was run
        # from as OWD, as the AppImage runtime does, and Kern resolves a
        # relative path argument from there.
        # AppRun's GTK hook replaces GTK_THEME with Adwaita before Kern
        # starts, so the script also records the user's own value, or that
        # there was none, for kernkraft to give back to the programs Kern
        # starts. Exactly one record is set, whatever an earlier start left.
        # shellcheck disable=SC2016 # the variables are for the launcher to expand when it runs
        {
            printf '%s\n' '#!/usr/bin/env bash' 'export OWD="$PWD"'
            printf '%s\n' 'if [[ -n "${GTK_THEME+set}" ]]; then'
            printf '%s\n' '    export KERNKRAFT_OUTER_GTK_THEME="$GTK_THEME"'
            printf '%s\n' '    unset KERNKRAFT_OUTER_GTK_THEME_UNSET'
            printf '%s\n' 'else'
            printf '%s\n' '    export KERNKRAFT_OUTER_GTK_THEME_UNSET=1'
            printf '%s\n' '    unset KERNKRAFT_OUTER_GTK_THEME'
            printf '%s\n' 'fi'
            printf 'exec %q "$@"\n' "$(final_path "$L_LIB/current/AppRun")"
        } >"$work/kern.launcher"
        as_scope rm -f "$L_BIN"
        as_scope install -D -m 0755 "$work/kern.launcher" "$L_BIN"
        placed+=("$(final_path "$L_BIN")")
        printf '%s\n' "${placed[@]}" | as_scope tee "$L_LIB/installed-files" >/dev/null

        # An update leaves the version it replaced behind; it goes now.
        for old in "$L_LIB"/*/; do
            old=${old%/}
            [[ ${old##*/} == "$version" ]] && continue
            is_label "${old##*/}" && as_scope rm -rf "$old"
        done
        refresh_caches
    fi
    as_scope install -m 0755 "$uninstall" "$L_LIB/uninstall.sh"
}

# layout_remove: removes the install installed_kern found (KERN_SCOPE and
# KERN_FORMAT). Only the files installed-files names are removed outside
# the lib directory; it names them as they are once copied to /, so they
# are looked for under DESTDIR.
layout_remove() {
    local path
    scope_paths "$KERN_SCOPE"
    [[ ${L_LIB##*/} == kern ]] || ui_fail 1 "Refusing to remove $L_LIB."
    if [[ $KERN_FORMAT == deb ]]; then
        as_scope apt-get remove -y "$KERN_PKG" || ui_fail 1 "apt-get could not remove Kern."
    elif [[ -f $L_LIB/installed-files ]]; then
        while IFS= read -r path; do
            [[ -z $path ]] && continue
            path=$L_ROOT$path
            if [[ $path == "$L_SHARE/"* || $path == "$L_BIN" ]]; then
                as_scope rm -f -- "$path"
            fi
        done <"$L_LIB/installed-files"
    fi
    as_scope rm -rf -- "$L_LIB"
    [[ $KERN_FORMAT == deb ]] || refresh_caches
}

# The settings walk. Every key of settings.json has a question here but
# default_layout (the main window offers one layout), the three of the PDF view
# (set where a PDF is on screen), spelling_words (editors add to it as words are
# typed) and author_name (the comments panel asks for it); a Rust test compares
# this list with the settings Kern defines, and another with what
# `kern --print-settings` prints.
# shellcheck disable=SC2034
SETTING_KEYS="theme_mode interface_size follow accent panel_order editor_panel_order new_tab_folder new_tab_default tab_after_close view_mode show_hidden single_click_left single_click_right single_click_centre single_click_editor time_format folder_menu service_menus terminal scan_documents scan_downloads scan_roots word_wrap show_errors editor_zoom spelling spelling_language error_log"

# The questions follow the Settings window: its sections, its order and its
# labels. The answers become one JSON object, which `kern --apply-settings`
# checks and writes; a path goes in Kern's wire form, {"k":"Utf8","v":...},
# or {"k":"Bytes","v":<base64>} for a name that is not UTF-8.
#
# A walk is either fresh, starting on Kern's defaults and writing every
# answer, or an update's, starting on the current settings and writing only
# what was changed. The current settings are what `kern --print-settings`
# prints: key=value lines, each value in exactly the form written here, so
# answers are compared as text and no JSON is read.

# Settings offers these interface sizes (store.rs INTERFACE_SIZES); 90 is the
# default (DEFAULT_INTERFACE_SIZE).
SETTINGS_SIZES=(80 90 100 110 125)
SETTINGS_SIZE_DEFAULT=1
# Kern's 12 accents in Settings order (kernkraft-theme KernAccent::ALL);
# Slate is the default.
SETTINGS_ACCENTS=(slate indigo violet plum ocean teal forest amber copper crimson rose graphite)
# Text size: the editor zoom from 25 % to 500 % in 25 % steps
# (EditorSection.tsx ZOOM_MIN, ZOOM_MAX, ZOOM_STEP); 100 % is the default.
SETTINGS_ZOOM_MIN=25
SETTINGS_ZOOM_MAX=500
SETTINGS_ZOOM_STEP=25
SETTINGS_ZOOM_DEFAULT=100

# A JSON string: backslash, quote and control characters escaped (RFC 8259,
# section 7).
json_str() {
    local s=$1 out="" c i code
    for ((i = 0; i < ${#s}; i++)); do
        c=${s:i:1}
        case "$c" in
        '"') out+='\"' ;;
        "\\") out+="\\\\" ;;
        $'\n') out+='\n' ;;
        $'\t') out+='\t' ;;
        $'\r') out+='\r' ;;
        *)
            printf -v code '%d' "'$c"
            if ((code >= 0 && code < 32)); then
                printf -v c '\\u%04x' "$code"
            fi
            out+=$c
            ;;
        esac
    done
    printf '"%s"' "$out"
}

json_bool() {
    if [[ $1 == y ]]; then printf true; else printf false; fi
}

# A path in Kern's wire form.
json_path() {
    if printf '%s' "$1" | LC_ALL=C.UTF-8 iconv -f UTF-8 -t UTF-8 >/dev/null 2>&1; then
        printf '{"k":"Utf8","v":%s}' "$(json_str "$1")"
    else
        printf '{"k":"Bytes","v":"%s"}' "$(printf '%s' "$1" | base64 -w0)"
    fi
}

# ask_folder VAR PROMPT: an existing folder, absolute or under ~, asked again
# until it is one. An empty answer leaves VAR empty.
ask_folder() {
    local -n _folder=$1
    local prompt=$2 answer
    while true; do
        ui_text answer "" "$prompt"
        [[ $answer == \~ ]] && answer=$HOME
        [[ $answer == \~/* ]] && answer="$HOME/${answer#\~/}"
        if [[ -z $answer ]]; then
            _folder=""
            return 0
        fi
        if [[ $answer == /* && -d $answer ]]; then
            _folder=$answer
            return 0
        fi
        ui_warn "$answer is not a folder. Give its full path, or start it with ~/."
    done
}

# Text size in percent as the zoom factor: 125 -> 1.25, 100 -> 1.
zoom_factor() {
    local p=$1 whole frac
    whole=$((p / 100))
    frac=$((p % 100))
    if ((frac == 0)); then
        printf '%d' "$whole"
    else
        printf -v frac '%02d' "$frac"
        printf '%d.%s' "$whole" "${frac%0}"
    fi
}

# The current settings (SETTINGS_NOW, empty for a fresh walk) and the answers.
declare -A SETTINGS_NOW=()
declare -A SETTINGS_ANSWERS=()
SETTINGS_UPDATE=0

# settings_load FILE: the lines of `kern --print-settings`. The four follow.*
# lines are also put together as the follow object the walk writes.
settings_load() {
    local line
    SETTINGS_NOW=()
    while IFS= read -r line || [[ -n $line ]]; do
        [[ $line == *=* ]] && SETTINGS_NOW[${line%%=*}]=${line#*=}
    done <"$1"
    if [[ -v 'SETTINGS_NOW[follow.colours]' ]]; then
        SETTINGS_NOW[follow]=$(follow_json "${SETTINGS_NOW[follow.colours]}" "${SETTINGS_NOW[follow.accent]}" \
            "${SETTINGS_NOW[follow.fonts]}" "${SETTINGS_NOW[follow.radius]}")
    fi
}

follow_json() {
    printf '{"colours":%s,"accent":%s,"fonts":%s,"radius":%s}' "$1" "$2" "$3" "$4"
}

# asks KEY: whether the walk asks about KEY. An update leaves out a setting the
# new Kern did not print, which it could not read.
asks() {
    ((SETTINGS_UPDATE == 0)) || [[ -v SETTINGS_NOW[$1] ]]
}

# now KEY DEFAULT: the current value of KEY, or DEFAULT.
now() {
    if [[ -v SETTINGS_NOW[$1] ]]; then printf '%s' "${SETTINGS_NOW[$1]}"; else printf '%s' "$2"; fi
}

# ask_choice KEY DEFAULT TITLE VALUE LABEL...: a menu that starts on the
# current value. A current value that is none of the choices is offered as it
# is, so that Enter keeps it.
ask_choice() {
    local key=$1 current index=-1 pick title=$3
    asks "$key" || return 0
    current=$(now "$key" "$2")
    shift 3
    local -a values=() labels=()
    while (($#)); do
        [[ $1 == "$current" ]] && index=${#values[@]}
        values+=("$1")
        labels+=("$2")
        shift 2
    done
    if ((index < 0)); then
        index=${#values[@]}
        values+=("$current")
        labels+=("Keep $(unlisted_label "$key" "$current")")
    fi
    ui_menu pick "$index" "$title" "${labels[@]}"
    SETTINGS_ANSWERS[$key]=${values[pick]}
}

# How a current value that is not a choice reads: an editor zoom of 1.1 is
# "110 %".
unlisted_label() {
    local whole frac
    if [[ $1 == editor_zoom && $2 =~ ^([0-9]+)(\.([0-9]{1,2}))?$ ]]; then
        whole=${BASH_REMATCH[1]}
        frac="${BASH_REMATCH[3]}00"
        printf '%d %%' $((10#$whole * 100 + 10#${frac:0:2}))
    else
        printf '%s' "$2"
    fi
}

# ask_bool KEY DEFAULT QUESTION: a yes or no question, as true or false.
ask_bool() {
    local start=y answer
    asks "$1" || return 0
    [[ $(now "$1" "$2") == true ]] || start=n
    ui_yesno answer "$start" "$3"
    SETTINGS_ANSWERS[$1]=$(json_bool "$answer")
}

# ask_click KEY DEFAULT TITLE: true is a single click.
ask_click() {
    ask_choice "$1" "$2" "$3" false "Double click" true "Single click"
}

ask_terminal() {
    local current pick text
    asks terminal || return 0
    current=$(now terminal null)
    if [[ $current != null ]]; then
        ui_menu pick 0 "Terminal (now: $(now show.terminal ""))" Keep "Another program" "Let Kern pick one"
        case $pick in
        0) SETTINGS_ANSWERS[terminal]=$current; return 0 ;;
        2) SETTINGS_ANSWERS[terminal]=null; return 0 ;;
        esac
    fi
    ui_text text "" "Terminal (one program; Enter lets Kern pick one)"
    if [[ -z $text ]]; then
        SETTINGS_ANSWERS[terminal]=null
    else
        SETTINGS_ANSWERS[terminal]=$(json_str "$text")
    fi
}

ask_new_tab_folder() {
    local current pick folder
    asks new_tab_folder || return 0
    current=$(now new_tab_folder null)
    if [[ $current != null ]]; then
        ui_menu pick 0 "New tab folder (now: $(now show.new_tab_folder ""))" Keep Home "Another folder"
        if ((pick == 0)); then
            SETTINGS_ANSWERS[new_tab_folder]=$current
            return 0
        fi
        pick=$((pick - 1))
    else
        ui_menu pick 0 "New tab folder" Home "Another folder"
    fi
    SETTINGS_ANSWERS[new_tab_folder]=null
    if ((pick == 1)); then
        ask_folder folder "Folder for new tabs (Enter for Home)"
        [[ -n $folder ]] && SETTINGS_ANSWERS[new_tab_folder]=$(json_path "$folder")
    fi
    return 0
}

# The Library's folders: each current one is kept or removed, then more are
# added.
ask_scan_roots() {
    local i=0 pick folder json root joined=""
    local -a roots=()
    asks scan_roots || return 0
    while [[ -v SETTINGS_NOW[scan_roots.$i] ]]; do
        ui_menu pick 0 "Library folder $(now "show.scan_roots.$i" "")" Keep Remove
        ((pick == 0)) && roots+=("${SETTINGS_NOW[scan_roots.$i]}")
        i=$((i + 1))
    done
    while true; do
        ask_folder folder "Add a folder for the Library to walk (Enter when done)"
        [[ -z $folder ]] && break
        json=$(json_path "$folder")
        for root in "${roots[@]}"; do
            [[ $root == "$json" ]] && continue 2
        done
        roots+=("$json")
    done
    for root in "${roots[@]}"; do
        [[ -n $joined ]] && joined+=","
        joined+=$root
    done
    SETTINGS_ANSWERS[scan_roots]="[$joined]"
}

# settings_walk FILE [CURRENT]: asks the settings and writes the JSON object to
# FILE. With CURRENT (the lines of `kern --print-settings`) it is an update's
# walk.
settings_walk() {
    local out=$1 p key first=1
    local -a sizes=() zooms=() accents=()

    SETTINGS_NOW=()
    SETTINGS_ANSWERS=()
    SETTINGS_UPDATE=0
    if [[ -n ${2:-} ]]; then
        SETTINGS_UPDATE=1
        settings_load "$2"
    fi

    ui_say ""
    ui_say "Appearance"
    ask_choice theme_mode '"system"' Theme '"system"' System '"light"' Light '"dark"' Dark
    for p in "${SETTINGS_SIZES[@]}"; do sizes+=("$p" "$p %"); done
    ask_choice interface_size "${SETTINGS_SIZES[SETTINGS_SIZE_DEFAULT]}" "Interface size" "${sizes[@]}"
    if asks follow; then
        ask_bool follow.colours true "Follow the system: colours?"
        ask_bool follow.accent true "Follow the system: accent colour?"
    fi
    for p in "${SETTINGS_ACCENTS[@]}"; do accents+=("\"$p\"" "${p^}"); done
    if asks follow && [[ ${SETTINGS_ANSWERS[follow.accent]} == false ]]; then
        ask_choice accent "\"${SETTINGS_ACCENTS[0]}\"" "Accent colour" "${accents[@]}"
    elif ((SETTINGS_UPDATE == 0)); then
        SETTINGS_ANSWERS[accent]="\"${SETTINGS_ACCENTS[0]}\""
    fi
    if asks follow; then
        ask_bool follow.fonts true "Follow the system: fonts?"
        ask_bool follow.radius true "Follow the system: corner radius?"
        SETTINGS_ANSWERS[follow]=$(follow_json "${SETTINGS_ANSWERS[follow.colours]}" "${SETTINGS_ANSWERS[follow.accent]}" \
            "${SETTINGS_ANSWERS[follow.fonts]}" "${SETTINGS_ANSWERS[follow.radius]}")
    fi

    ui_say ""
    ui_say "Files"
    ask_choice panel_order '["places","folder","pinned"]' "File manager panel order" \
        '["places","folder","pinned"]' "Places, Files, Pinned and Recent" \
        '["places","pinned","folder"]' "Places, Pinned and Recent, Files" \
        '["folder","places","pinned"]' "Files, Places, Pinned and Recent" \
        '["folder","pinned","places"]' "Files, Pinned and Recent, Places" \
        '["pinned","places","folder"]' "Pinned and Recent, Places, Files" \
        '["pinned","folder","places"]' "Pinned and Recent, Files, Places"
    ask_choice editor_panel_order '["places","pinned"]' "Editor window panel order" \
        '["places","pinned"]' "Places and folders, Editor, Pinned and Recent" \
        '["pinned","places"]' "Pinned and Recent, Editor, Places and folders"
    ask_new_tab_folder
    ask_choice new_tab_default '"folder"' "Ctrl+T opens" '"folder"' "New tab folder" '"current"' "Current folder"
    ask_choice tab_after_close '"recent"' "After closing a tab" \
        '"recent"' "Go to the tab used last" '"neighbour"' "Go to the tab beside it"
    ask_choice view_mode '"list"' "View of new folder views" '"list"' List '"grid"' Grid
    ask_bool show_hidden false "Show hidden items?"
    ask_click single_click_left true "Left panel opens with"
    ask_click single_click_right false "Right panel opens with"
    ask_click single_click_centre false "File manager list and grid open with"
    ask_click single_click_editor false "Editor window file tree opens with"
    ask_choice time_format '"system"' "Time of day in dates" '"system"' "System default" '"12"' "12-hour" '"24"' "24-hour"
    ask_choice folder_menu '"standard"' "Right-click menu of the file manager" \
        '"standard"' Standard '"collapsed"' Collapsed '"expanded"' Expanded
    ask_bool service_menus false "Offer actions of installed programs (KDE service menus)?"
    ask_terminal

    ui_say ""
    ui_say "Library"
    ask_bool scan_documents true "Walk Documents?"
    ask_bool scan_downloads true "Walk Downloads?"
    ask_scan_roots

    ui_say ""
    ui_say "Editor"
    ask_bool word_wrap false "Wrap long lines?"
    ask_bool show_errors true "Show syntax errors?"
    for ((p = SETTINGS_ZOOM_MIN; p <= SETTINGS_ZOOM_MAX; p += SETTINGS_ZOOM_STEP)); do
        zooms+=("$(zoom_factor "$p")" "$p %")
    done
    ask_choice editor_zoom "$(zoom_factor "$SETTINGS_ZOOM_DEFAULT")" "Text size" "${zooms[@]}"
    ask_bool spelling true "Check spelling?"
    ask_choice spelling_language null "Spelling language" \
        null "The system's" '"en-GB"' "British English" '"en-US"' "American English"

    ui_say ""
    ui_say "About"
    ask_bool error_log true "Write an error log?"

    {
        printf '{'
        for key in $SETTING_KEYS; do
            [[ -v SETTINGS_ANSWERS[$key] ]] || continue
            ((SETTINGS_UPDATE)) && [[ ${SETTINGS_ANSWERS[$key]} == "${SETTINGS_NOW[$key]-}" ]] && continue
            ((first)) || printf ','
            first=0
            printf '"%s":%s' "$key" "${SETTINGS_ANSWERS[$key]}"
        done
        printf '}\n'
    } >"$out"
}

# install.sh: installs, updates or reinstalls Kern.
#
# Every question is asked before anything changes, so answering Cancel or
# pressing Ctrl+C during the questions leaves the machine as it was. The
# release is fetched into a work directory that is removed on exit.

INSTALL_USAGE="Usage: install.sh [--defaults] [--from DIR] [--help]

Installs Kern for Linux from its latest GitHub release, or updates or
reinstalls it when it is already installed.

  --defaults   Ask nothing. A new install is for you alone, with Kern's
               default settings; an existing one is updated when a newer
               release exists, keeping its settings, binds, pins and recents.
  --from DIR   Install from release files already downloaded to DIR
               (SHA256SUMS, the deb, the AppImage and uninstall.sh). Nothing
               is downloaded.
  --help       Show this text.

Environment:
  DESTDIR      Stage an install for everyone under this directory, as a
               package build does: the files go below DESTDIR and name the
               paths they have once the tree is copied to /. apt is not used."

OPT_DEFAULTS=0
OPT_FROM=""
WORK=""
BACKUPS=()
# A reinstall's files to move aside, and the install it replaces. Both are
# acted on only once the new install is in place, so a failed install
# leaves the old one and the user's files as they were.
PENDING_ASIDE=()
OLD_SCOPE=""
OLD_FORMAT=""
OLD_VERSION=""

on_exit() {
    [[ -n $WORK ]] && rm -rf -- "$WORK"
    ui_restore
}

set_traps() {
    trap on_exit EXIT
    trap 'on_exit; trap - INT; kill -INT $$' INT
    trap 'on_exit; trap - TERM; kill -TERM $$' TERM
}

parse_args() {
    while (($#)); do
        case "$1" in
        --defaults) OPT_DEFAULTS=1 ;;
        --from)
            (($# >= 2)) || { printf '%s\n' "--from needs a directory." >&2; exit 2; }
            OPT_FROM=$(realpath -e -- "$2" 2>/dev/null) || { printf '%s\n' "No such directory: $2" >&2; exit 2; }
            [[ -d $OPT_FROM ]] || { printf '%s\n' "Not a directory: $2" >&2; exit 2; }
            shift
            ;;
        --help | -h)
            printf '%s\n' "$INSTALL_USAGE"
            exit 0
            ;;
        *)
            printf '%s\n\n%s\n' "Unknown option: $1" "$INSTALL_USAGE" >&2
            exit 2
            ;;
        esac
        shift
    done
}

need_commands() {
    local c
    local -a missing=()
    for c in "$@"; do
        command -v "$c" >/dev/null 2>&1 || missing+=("$c")
    done
    ((${#missing[@]} == 0)) || ui_fail 1 "Kern's installer needs these commands, which are missing: ${missing[*]}"
}

welcome() {
    ui_say "Kern is a file manager and text editor in one window. Folders and"
    ui_say "documents open as tabs beside each other, every file is read and"
    ui_say "written in place, and Kern never uses the network. It follows your"
    ui_say "system's colours, accent, fonts and corner radius."
    ui_say ""
    ui_say "Kern is free software under the GNU AGPL, version 3 or later."
    ui_say ""
    ui_say "Thank you for choosing Kern."
    ui_say ""
}

# The format for a scope: the deb where apt manages packages, else the
# extracted AppImage. A staged install is never the deb, since apt installs
# into the host and not under DESTDIR.
format_for() {
    scope_paths "$1"
    if [[ $1 == system && -z $L_ROOT ]] && command -v apt-get >/dev/null 2>&1 && command -v dpkg-query >/dev/null 2>&1; then
        printf deb
    else
        printf appimage
    fi
}

# backup_aside FILE: moves FILE to FILE.backup-<time>, never over an
# existing file. Nothing happens when FILE does not exist.
backup_aside() {
    local file=$1 dest n=1
    [[ -e $file ]] || return 0
    dest="$file.backup-$STAMP"
    while [[ -e $dest ]]; do
        dest="$file.backup-$STAMP-$n"
        n=$((n + 1))
    done
    mv -n -- "$file" "$dest" || ui_fail 1 "Could not move $file aside."
    [[ -e $file ]] && ui_fail 1 "Could not move $file aside."
    BACKUPS+=("$dest")
}

# Asks whether to clear the key and mouse binds, when there are some to clear (binds.json in
# the config folder). Clear queues the file to be moved aside with the others, so nothing
# changes until the install is in place. --defaults asks nothing and keeps them.
ask_binds() {
    local choice=0
    ((OPT_DEFAULTS)) && return 0
    [[ -f $CONFIG_DIR/binds.json ]] || return 0
    ui_menu choice 0 "Key and mouse binds" Keep Clear
    ((choice == 1)) && PENDING_ASIDE+=("$CONFIG_DIR/binds.json")
    return 0
}

# Waits until Kern is closed, or the user cancels.
wait_for_kern_closed() {
    local pick
    while kern_running; do
        ((OPT_DEFAULTS)) && ui_fail 1 "Kern is running. Close every Kern window, then run the installer again."
        ui_menu pick 0 "Kern is running. Close every Kern window, then choose Retry." Retry Cancel
        if ((pick == 1)); then
            ui_say "Nothing was changed."
            exit 0
        fi
    done
}

# The release to install: a directory (--from) or the latest tag. Sets
# LATEST to its version; a directory is fetched at once, a tag later.
LATEST=""
SOURCE=""
find_release() {
    if [[ -n $OPT_FROM ]]; then
        SOURCE=$OPT_FROM
        release_fetch "$SOURCE" "$WORK"
        LATEST=$REL_VERSION
    else
        SOURCE=$(release_latest_tag)
        LATEST=$SOURCE
    fi
}

fetch_release() {
    [[ -n $REL_APPIMAGE ]] && return 0
    ui_say "Downloading Kern $LATEST..."
    release_fetch "$SOURCE" "$WORK"
}

# Writes the new Kern's account of the current settings to FILE. The release
# is unpacked in the work directory for it, so nothing on the machine changes.
# On failure WHY holds the reason.
WHY=""
read_current_settings() {
    local file=$1 peek="$WORK/peek"
    mkdir -p "$peek"
    if ! env -C "$peek" "$REL_APPIMAGE" --appimage-extract >/dev/null 2>&1; then
        WHY="The AppImage could not be extracted."
        return 1
    fi
    if ! "$peek/squashfs-root/AppRun" --print-settings >"$file" 2>"$peek/why"; then
        WHY=$(<"$peek/why")
        return 1
    fi
}

# An update's one question about settings. Yes walks them, starting on the
# current ones and writing the changes to $WORK/settings.json, then asks about
# the binds. --defaults asks nothing.
ask_update_settings() {
    local change pick
    ((OPT_DEFAULTS)) && return 0
    ui_yesno change n "Change any settings?"
    [[ $change == y ]] || return 0
    fetch_release
    if ! release_has_flags "$REL_VERSION"; then
        ui_say "Kern $REL_VERSION cannot report your current settings, so they are not asked about. Kern's Settings window changes them."
    elif read_current_settings "$WORK/current"; then
        settings_walk "$WORK/settings.json" "$WORK/current"
    else
        ui_warn "Your current settings could not be read: $WHY"
        ui_menu pick 0 "What would you like to do?" "Update without changing settings" Cancel
        if ((pick == 1)); then
            ui_say "Nothing was changed."
            exit 0
        fi
        return 0
    fi
    ask_binds
    ask_default_apps "$REL_VERSION"
}

# Tells the Kern just installed which version it replaced, so that its first
# start shows every change since.
record_previous() {
    release_has_flags "$REL_VERSION" || return 0
    "$2" --record-previous-version "$1" ||
        ui_warn "Kern could not note that you had $1, so What's new may show only this version."
}

# Sets Q_FM: whether to use Kern for everything it opens, asked for a release
# that can do it.
ask_default_apps() {
    Q_FM=n
    release_has_flags "$1" || return 0
    command -v xdg-mime >/dev/null 2>&1 || return 0
    ui_say "Web pages, images, mail and the like stay as they are. Settings, Files changes each type."
    ui_yesno Q_FM n "Use Kern for everything it opens (folders, PDF, PowerPoint, EPUB, text and code files)?"
}

make_kern_default() {
    [[ $Q_FM == y ]] || return 0
    "$1" --make-default ||
        ui_warn "Kern is not the default for everything; Settings, Files shows and sets each type."
}

# The install questions shared by a new install and a reinstall. Sets
# Q_SCOPE, Q_CUSTOMISE, Q_FM and Q_LAUNCH; the walk writes $WORK/settings.json.
Q_SCOPE=user
Q_CUSTOMISE=n
Q_FM=n
Q_LAUNCH=n
running_as_root() {
    ((EUID == 0))
}

ask_install_questions() {
    local walk=$1 pick
    # Just me is the account running the script, which as root is root, not
    # the user who ran sudo.
    if running_as_root; then
        if ((OPT_DEFAULTS)); then
            ui_warn "This is running as root, so Kern is installed for root ($HOME) and no other user sees it. Run without --defaults and choose \"Everyone on this computer\" to install it for all users."
        else
            ui_warn "This is running as root, so \"Just me\" installs Kern for root ($HOME) and no other user sees it. Choose \"Everyone on this computer\" to install it for all users."
        fi
    fi
    ((OPT_DEFAULTS)) && return 0
    ui_menu pick 0 "Install Kern for" "Just me (no administrator password)" "Everyone on this computer (uses sudo)"
    if ((pick == 0)); then Q_SCOPE=user; else Q_SCOPE=system; fi
    if [[ $walk == ask ]]; then
        ui_yesno Q_CUSTOMISE y "Customise Kern now? (No keeps Kern's defaults; Settings can change them later.)"
    else
        Q_CUSTOMISE=$walk
    fi
    [[ $Q_CUSTOMISE == y ]] && settings_walk "$WORK/settings.json"
    ui_say ""
    ask_default_apps "$LATEST"
    ui_yesno Q_LAUNCH y "Launch Kern now?"
}

# Installs with the answers given: the layout, then (for a reinstall) the
# old layout when it was in another scope or format and the files to move
# aside, then the record, the default file manager, the settings and the
# launch. PREV_FM is the file manager to give back on uninstall.
do_install() {
    local prev_fm=$1 format kern f
    destdir_root
    if [[ -n $L_ROOT && $OLD_SCOPE != "$Q_SCOPE" ]]; then
        # A staged tree is for another machine than the user's own install, so
        # neither replaces the other: the one found stays as it is.
        OLD_SCOPE="" OLD_FORMAT="" OLD_VERSION="" prev_fm=""
    fi
    format=$(format_for "$Q_SCOPE")
    fetch_release
    ui_say "Installing Kern $REL_VERSION..."
    layout_install "$Q_SCOPE" "$format" "$REL_VERSION" "$REL_APPIMAGE" "$REL_DEB" "$REL_UNINSTALL"
    if [[ -n $OLD_SCOPE && ($OLD_SCOPE != "$Q_SCOPE" || $OLD_FORMAT != "$format") ]]; then
        KERN_SCOPE=$OLD_SCOPE KERN_FORMAT=$OLD_FORMAT
        layout_remove
    fi
    for f in "${PENDING_ASIDE[@]}"; do
        backup_aside "$f"
    done
    record_write "$Q_SCOPE" "$format" "$REL_VERSION" "$prev_fm"
    kern=$(kern_binary "$Q_SCOPE" "$format")
    [[ -n $OLD_VERSION ]] && record_previous "$OLD_VERSION" "$kern"
    make_kern_default "$kern"
    if [[ -f $WORK/settings.json ]]; then
        "$kern" --apply-settings "$WORK/settings.json" ||
            ui_fail 1 "Kern $REL_VERSION is installed, but it refused the settings above; it starts with its defaults, and Settings can change them."
    fi
    ui_say ""
    ui_say "Kern $REL_VERSION is installed ($(scope_words "$Q_SCOPE"))."
    summary "$Q_SCOPE"
    if [[ $Q_LAUNCH == y ]]; then
        setsid -f "$kern" >/dev/null 2>&1 </dev/null || ui_warn "Kern could not be started."
    fi
}

scope_words() {
    if [[ $1 == user ]]; then printf 'for you'; else printf 'for everyone on this computer'; fi
}

summary() {
    local b
    scope_paths "$1"
    ui_say "  Program:   $L_LIB"
    [[ -f $L_BIN ]] && ui_say "  Command:   $L_BIN"
    for b in "${BACKUPS[@]}"; do
        ui_say "  Moved aside: $b"
    done
    ui_say "  Uninstall: bash $L_LIB/uninstall.sh"
}

fresh_install() {
    welcome
    find_release
    ask_binds
    ask_install_questions ask
    do_install ""
}

existing_install() {
    local installed=$KERN_VERSION scope=$KERN_SCOPE format=$KERN_FORMAT prev_fm=$KERN_PREV_FM
    local pick newer=0 settings_choice=0 pins_choice=0 moved kern
    local -a options=()
    ui_say "Kern $installed is installed ($(scope_words "$scope"))."
    find_release
    version_gt "$LATEST" "$installed" && newer=1
    if ((OPT_DEFAULTS)); then
        if ((newer == 0)); then
            ui_say "Kern is up to date."
            exit 0
        fi
        pick=0
    else
        ((newer)) && options+=("Update to $LATEST")
        ((newer)) || ui_say "Kern is up to date ($LATEST is the latest release)."
        options+=("Fresh reinstall" "Cancel")
        ui_menu pick 0 "What would you like to do?" "${options[@]}"
        ((newer)) || pick=$((pick + 1))
    fi
    case $pick in
    0)
        ask_update_settings
        wait_for_kern_closed
        fetch_release
        ui_say "Updating Kern $installed to $REL_VERSION..."
        layout_install "$scope" "$format" "$REL_VERSION" "$REL_APPIMAGE" "$REL_DEB" "$REL_UNINSTALL"
        for moved in "${PENDING_ASIDE[@]}"; do
            backup_aside "$moved"
        done
        record_write "$scope" "$format" "$REL_VERSION" "$prev_fm"
        kern=$(kern_binary "$scope" "$format")
        record_previous "$installed" "$kern"
        make_kern_default "$kern"
        # An empty object is a walk that changed nothing.
        if [[ -f $WORK/settings.json && $(<"$WORK/settings.json") != "{}" ]]; then
            "$kern" --apply-settings "$WORK/settings.json" ||
                ui_fail 1 "Kern is updated to $REL_VERSION, but it refused the settings above, so yours are as they were."
            ui_say "Kern is updated to $REL_VERSION with the settings you changed."
        elif ((${#BACKUPS[@]} > 0)); then
            ui_say "Kern is updated to $REL_VERSION. Settings, pins and recents are as they were."
        else
            ui_say "Kern is updated to $REL_VERSION. Settings, binds, pins and recents are as they were."
        fi
        for moved in "${BACKUPS[@]}"; do
            ui_say "  Moved aside: $moved"
        done
        ;;
    1)
        welcome
        ui_menu settings_choice 0 "Settings" "Keep current settings" "Choose new settings" "Restore defaults"
        ui_menu pins_choice 0 "Pins and recents" Keep Clear
        ask_binds
        if ((settings_choice == 1)); then
            ask_install_questions y
        else
            ask_install_questions n
        fi
        wait_for_kern_closed
        ((settings_choice > 0)) && PENDING_ASIDE+=("$CONFIG_DIR/settings.json")
        ((pins_choice == 1)) && PENDING_ASIDE+=("$STATE_DIR/pins.json" "$STATE_DIR/recents.json")
        OLD_SCOPE=$scope OLD_FORMAT=$format OLD_VERSION=$installed
        do_install "$prev_fm"
        ;;
    *)
        ui_say "Nothing was changed."
        ;;
    esac
}

main() {
    parse_args "$@"
    CONFIG_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/kern"
    STATE_DIR="${XDG_STATE_HOME:-$HOME/.local/state}/kern"
    STAMP=$(date +%Y%m%d-%H%M%S)
    ((OPT_DEFAULTS)) || ui_init
    set_traps
    [[ $(uname -m) == x86_64 ]] || ui_fail 1 "Kern is built for x86-64 only; this machine is $(uname -m)."
    need_commands sha256sum mktemp realpath setsid iconv base64
    [[ -n $OPT_FROM ]] || need_commands curl
    WORK=$(mktemp -d "${TMPDIR:-/tmp}/kern-install.XXXXXX") || ui_fail 1 "Could not make a work directory."
    ((OPT_DEFAULTS)) || show_logo
    installed_kern
    case "$FOUND" in
    none) fresh_install ;;
    record-* | deb) existing_install ;;
    foreign*)
        ui_fail 1 "A Kern this installer did not install is at ${FOUND#foreign }. Remove it first; the installer will not change it."
        ;;
    esac
}

main "$@"
