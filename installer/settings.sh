# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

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
