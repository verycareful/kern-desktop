// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useEffect, useState } from "react";
import { toWireError, whatsNewGet, whatsNewSeen, type WireError } from "../ipc";
import { errorText } from "../ops/error-text";
import { VERSION_LABEL } from "../settings/version";
import { chooseReleases } from "./choose";
import type { Release } from "./convert";
import { RELEASES } from "./releases";
import { ReleasesDialog } from "./ReleasesDialog";

// What's new, in the main window: the changes since the version last shown, once, after an
// update. The version is recorded when the dialog closes, or at once when there is nothing to
// show, so a Kern that ends with the dialog open shows it again.

export function WhatsNew(props: { releases?: readonly Release[]; current?: string }) {
  const releases = props.releases ?? RELEASES;
  const current = props.current ?? VERSION_LABEL;
  const [shown, setShown] = useState<Release[] | null>(null);
  const [error, setError] = useState<{ what: string; error: WireError } | null>(null);

  useEffect(() => {
    let live = true;
    const show = async () => {
      const { previous } = await whatsNewGet();
      const chosen = chooseReleases(releases, current, previous);
      if (!live || chosen === null) return;
      if (chosen.length > 0) setShown(chosen);
      else await whatsNewSeen(current);
    };
    show().catch((e: unknown) => {
      if (live) setError({ what: "What's new could not be checked", error: toWireError(e) });
    });
    return () => {
      live = false;
    };
  }, [releases, current]);

  const close = () => {
    setShown(null);
    whatsNewSeen(current).catch((e: unknown) =>
      setError({
        what: "What's new could not be marked as read, so it will show again",
        error: toWireError(e),
      })
    );
  };

  return (
    <>
      {error && (
        <p role="alert">
          {error.what}: {errorText(error.error)}{" "}
          <button type="button" onClick={() => setError(null)}>
            Dismiss
          </button>
        </p>
      )}
      {shown && <ReleasesDialog releases={shown} close={close} />}
    </>
  );
}
