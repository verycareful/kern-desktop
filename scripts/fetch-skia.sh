#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

# Downloads and checks the compiled Skia the build links, with kernkraft's own
# script and pins, from the kernkraft commit Cargo.lock names. Prints the line
# the build needs, so that in a shell:
#
#   export "$(scripts/fetch-skia.sh)"
#
# and in a workflow `scripts/fetch-skia.sh >> "$GITHUB_ENV"` sets it. Arguments
# are targets, as kernkraft's script takes them.

set -euo pipefail

cd "$(dirname "$0")/.."

metadata=$(cargo metadata --locked --format-version 1 --manifest-path src-tauri/Cargo.toml)
manifest=$(node -e '
const data = JSON.parse(require("fs").readFileSync(0, "utf8"));
const found = data.packages.find((p) => p.name === "kernkraft-scene");
if (!found) process.exit(1);
process.stdout.write(found.manifest_path);
' <<<"$metadata") || {
    echo "fetch-skia: Cargo.lock names no kernkraft-scene, so there is nothing to fetch" >&2
    exit 1
}

# crates/kernkraft-scene/Cargo.toml is two folders below the checkout's root.
exec "$(dirname "$manifest")/../../scripts/fetch-skia.sh" "$@"
