# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

# uninstall.sh: removes Kern, and on request its settings, binds, pins and recents.
#
# Remove deletes Kern's own folders, $XDG_CONFIG_HOME/kern and
# $XDG_STATE_HOME/kern, outright. Kern keeps nothing else: the files it
# opens are the user's and are never touched. If Kern is the default file
# manager, the one it replaced is made the default again. When not every default
# could be given back, the record of what Kern replaced
# (previous-defaults.json, and any copy moved aside) is kept.

UNINSTALL_USAGE="Usage: uninstall.sh [--defaults] [--help]

Removes Kern for Linux as install.sh installed it.

  --defaults   Ask nothing: remove Kern and keep its settings, binds, pins and
               recents.
  --help       Show this text.

Environment:
  DESTDIR      Remove only the install for everyone staged under this
               directory. Your own Kern, its settings and your default
               applications stay as they are."

OPT_DEFAULTS=0

parse_args() {
    while (($#)); do
        case "$1" in
        --defaults) OPT_DEFAULTS=1 ;;
        --help | -h)
            printf '%s\n' "$UNINSTALL_USAGE"
            exit 0
            ;;
        *)
            printf '%s\n\n%s\n' "Unknown option: $1" "$UNINSTALL_USAGE" >&2
            exit 2
            ;;
        esac
        shift
    done
}

# Set when something Kern replaced was not given back.
DEFAULTS_NOT_GIVEN_BACK=0

# Gives back the default applications Kern took the place of, while its
# program is still there to do it.
restore_defaults() {
    local kern said=""
    release_has_flags "$KERN_VERSION" || return 0
    kern=$(kern_binary "$KERN_SCOPE" "$KERN_FORMAT")
    if said=$("$kern" --restore-defaults); then
        ui_say "$said"
    else
        ui_warn "${said:-Kern could not run, so no default application was given back.}"
        DEFAULTS_NOT_GIVEN_BACK=1
    fi
}

# Removes Kern's folders $1 (configuration) and $2 (state). With defaults not
# given back and a record of them in $2, the record is left there, status 2.
remove_user_data() {
    if ((DEFAULTS_NOT_GIVEN_BACK)) && compgen -G "$2/previous-defaults.json*" >/dev/null; then
        rm -rf -- "$1" || return 1
        find "$2" -mindepth 1 -maxdepth 1 ! -name 'previous-defaults.json*' \
            -exec rm -rf -- {} + || return 1
        return 2
    fi
    rm -rf -- "$1" "$2" || return 1
}

# Gives the default file manager back when Kern holds it.
restore_file_manager() {
    local current
    command -v xdg-mime >/dev/null 2>&1 || return 0
    current=$(xdg-mime query default inode/directory 2>/dev/null || true)
    [[ $current == "$KERN_APP_ID.desktop" ]] || return 0
    if [[ -n $KERN_PREV_FM ]]; then
        xdg-mime default "$KERN_PREV_FM" inode/directory ||
            ui_warn "Could not make $KERN_PREV_FM the default file manager again."
    else
        ui_warn "No file manager was the default before Kern; choose one in your desktop's settings."
    fi
}

# Removes the install staged under DESTDIR (L_ROOT) and nothing else. The
# staged tree is for another machine, so the Kern the user runs may stay open
# and nothing of the user's is asked about or given back.
remove_staged() {
    local yn
    scope_paths system
    if [[ ! -f $L_LIB/install.env ]]; then
        ui_say "No Kern is staged under $L_ROOT."
        return 0
    fi
    record_read "$L_LIB/install.env"
    if ((OPT_DEFAULTS == 0)); then
        ui_yesno yn n "Remove Kern $KERN_VERSION staged under $L_ROOT?"
        if [[ $yn == n ]]; then
            ui_say "Nothing was changed."
            return 0
        fi
    fi
    layout_remove
    ui_say "The Kern staged under $L_ROOT is removed."
}

main() {
    local yn pick config state
    parse_args "$@"
    config="${XDG_CONFIG_HOME:-$HOME/.config}/kern"
    state="${XDG_STATE_HOME:-$HOME/.local/state}/kern"
    ((OPT_DEFAULTS)) || ui_init
    ((OPT_DEFAULTS)) || show_logo
    destdir_root
    if [[ -n $L_ROOT ]]; then
        remove_staged
        return 0
    fi
    installed_kern
    case "$FOUND" in
    none)
        ui_say "Kern is not installed."
        exit 0
        ;;
    foreign*)
        ui_fail 1 "A Kern the installer did not install is at ${FOUND#foreign }; remove it the way it was installed."
        ;;
    esac
    pick=0
    if ((OPT_DEFAULTS == 0)); then
        ui_yesno yn n "Remove Kern $KERN_VERSION?"
        if [[ $yn == n ]]; then
            ui_say "Nothing was changed."
            exit 0
        fi
        ui_menu pick 0 "Settings, binds, pins and recents" "Keep them" "Remove them"
    fi
    while kern_running; do
        ((OPT_DEFAULTS)) && ui_fail 1 "Kern is running. Close every Kern window, then run this again."
        ui_menu yn 0 "Kern is running. Close every Kern window, then choose Retry." Retry Cancel
        if ((yn == 1)); then
            ui_say "Nothing was changed."
            exit 0
        fi
    done
    restore_defaults
    restore_file_manager
    layout_remove
    if ((pick == 1)); then
        local left=0
        remove_user_data "$config" "$state" || left=$?
        case $left in
        0) ui_say "Kern, its settings, binds, pins and recents are removed." ;;
        2)
            ui_say "Kern, its settings, binds, pins and recents are removed."
            ui_say "Not every default application was given back, so the record of what Kern replaced is kept: $state/previous-defaults.json"
            ;;
        *) ui_fail 1 "Kern is removed, but $config or $state could not be deleted." ;;
        esac
    else
        ui_say "Kern is removed. Its settings, binds, pins and recents are kept in $config and $state."
    fi
}
