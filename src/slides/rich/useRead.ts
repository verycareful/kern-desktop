// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useEffect, useState } from "react";
import { toWireError } from "../../ipc";
import { errorText } from "../../ops/error-text";

/**
 * Reads something about the deck, again whenever `key` changes. While it is read again, the last
 * answer for the same `key.subject` stays, so a panel does not flicker after its own edits.
 */
export function useRead<T>(subject: string, version: number, read: () => Promise<T>) {
  const [state, setState] = useState<{ subject: string; value?: T; error?: string }>({ subject });
  useEffect(() => {
    let stale = false;
    read().then(
      (value) => {
        if (!stale) setState({ subject, value });
      },
      (e: unknown) => {
        if (!stale) setState({ subject, error: errorText(toWireError(e)) });
      }
    );
    return () => {
      stale = true;
    };
  }, [subject, version]); // eslint-disable-line react-hooks/exhaustive-deps
  return state.subject === subject ? state : { subject };
}
