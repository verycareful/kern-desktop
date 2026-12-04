// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

// Every release of CHANGELOG.md, newest first, put into the build by Vite.
import releases from "../../CHANGELOG.md?releases";
import type { Release } from "./convert";

export const RELEASES: readonly Release[] = releases;
