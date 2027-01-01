#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

# Every kernkraft package in src-tauri/Cargo.lock names its git source. With a local
# [patch] that points kernkraft at a folder, any cargo command that resolves the
# dependencies drops those lines, and a build with --locked then fails for everyone
# without that patch.
#
# Reads the lock as git has it staged, which is what a commit would hold; in a clean
# checkout that is the committed file. Fails when there is no such file, or no kernkraft
# package in it, so a check that found nothing cannot pass as a clean one.

set -euo pipefail

cd "$(dirname "$0")/.."

LOCK=src-tauri/Cargo.lock
SOURCE='source = "git+https://github.com/verycareful/kernkraft?'

lock=$(git show ":$LOCK")

# One line for each kernkraft package: 'ok' or 'bad', then its name.
packages=$(awk -v source="$SOURCE" '
    function flush() {
        if (name ~ /^kernkraft-/) print (found ? "ok" : "bad"), name
        name = ""; found = 0
    }
    /^\[\[package\]\]/ { flush() }
    /^name = / { split($0, part, "\""); name = part[2] }
    index($0, source) == 1 { found = 1 }
    END { flush() }
' <<<"$lock")

if [[ -z $packages ]]; then
    echo "error: $LOCK has no kernkraft package to check" >&2
    exit 1
fi

if bad=$(sed -n 's/^bad /  /p' <<<"$packages") && [[ -n $bad ]]; then
    {
        echo "error: $LOCK: these packages have lost their git source:"
        echo "$bad"
        echo "Move the [patch] in your cargo configuration aside, run"
        echo "  cargo metadata --format-version 1 --manifest-path src-tauri/Cargo.toml >/dev/null"
        echo "and stage $LOCK again."
    } >&2
    exit 1
fi
echo "ok: $(wc -l <<<"$packages") kernkraft packages have their git source"
