// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import type { MacroNotice } from "../../ipc";

// The words for what to look at in a macro, and the buttons a `MsgBox` style asks for
// (VbMsgBoxStyle and VbMsgBoxResult, MS-VBAL 6.1.1).

export function noticeText({ kind, module, line, name }: MacroNotice): string {
  const at = line === null ? module : `${module}, line ${line}`;
  switch (kind) {
    case "automatic":
      return `${at}: ${name} is written to run by itself. Kern runs nothing by itself.`;
    case "refused":
      return `${at}: ${name} reaches outside the presentation. The macro stops there.`;
    case "hiddenText":
      return `${at}: text is put together from character codes, which can hide what it does.`;
    case "unreadable":
      return `${at}: part of the code could not be read.`;
  }
}

/** vbOK to vbNo, by their values. */
const OK = ["OK", 1] as const;
const CANCEL = ["Cancel", 2] as const;
const ABORT = ["Abort", 3] as const;
const RETRY = ["Retry", 4] as const;
const IGNORE = ["Ignore", 5] as const;
const YES = ["Yes", 6] as const;
const NO = ["No", 7] as const;

/** vbOKOnly, vbOKCancel, vbAbortRetryIgnore, vbYesNoCancel, vbYesNo and vbRetryCancel. */
const SETS = [
  [OK],
  [OK, CANCEL],
  [ABORT, RETRY, IGNORE],
  [YES, NO, CANCEL],
  [YES, NO],
  [RETRY, CANCEL],
] as const;

/** The bits of the style that choose the buttons, and where the default button's are. */
const BUTTONS_MASK = 0x7;
const DEFAULT_SHIFT = 8;
const DEFAULT_MASK = 0x3;

export function boxButtons(style: number) {
  const buttons = SETS[style & BUTTONS_MASK] ?? SETS[0];
  const asked = (style >> DEFAULT_SHIFT) & DEFAULT_MASK;
  const cancel = buttons.find(([, value]) => value === CANCEL[1]);
  return {
    buttons,
    chosen: asked < buttons.length ? asked : 0,
    /** What Escape answers: none where the box asks for a choice. */
    escape: cancel ? cancel[1] : buttons.length === 1 ? buttons[0][1] : null,
  };
}
