# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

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
