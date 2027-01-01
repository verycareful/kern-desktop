# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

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
