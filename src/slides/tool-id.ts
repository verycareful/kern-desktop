// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

/** The ids the menu's Font, Size and colour actions move the keyboard to. */
export const toolId = (tabId: string, tool: "font" | "size" | "colour" | "highlight") =>
  `kern-slide-tool-${tool}-${tabId}`;
