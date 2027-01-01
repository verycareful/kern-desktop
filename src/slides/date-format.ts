// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { systemDateFormat, toWireError } from "../ipc";
import { errorText } from "../ops/error-text";
import { useOps } from "../ops/useOps";

/**
 * The system's short date pattern, which a chart's dates follow; null where it has none or it
 * could not be read, which is said, and the dates then show as the file writes them.
 */
export async function chartDateFormat(): Promise<string | null> {
  try {
    return await systemDateFormat();
  } catch (e) {
    useOps
      .getState()
      .notify(
        `The system's date format could not be read, so chart dates show as the file writes them: ${errorText(toWireError(e))}`
      );
    return null;
  }
}
