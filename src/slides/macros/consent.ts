// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import type { SlidesHandle } from "../../ipc";

// The decks whose macros the person agreed to run, held while each is open and never written
// anywhere (spec 4.5).

const allowed = new Set<SlidesHandle>();

export const macrosAllowed = (handle: SlidesHandle) => allowed.has(handle);
export const allowMacros = (handle: SlidesHandle) => void allowed.add(handle);
export const forgetMacros = (handle: SlidesHandle) => void allowed.delete(handle);
