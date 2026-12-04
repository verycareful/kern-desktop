// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

// The module vite.config.ts's changelogReleases plugin makes of CHANGELOG.md.
declare module "*CHANGELOG.md?releases" {
  const releases: import("./convert").Release[];
  export default releases;
}
