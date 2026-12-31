// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useEffect, useState } from "react";
import {
  pickSaveFile,
  slidesEmbeddedFile,
  slidesSaveEmbedded,
  toWireError,
  type EmbeddedFile,
  type SlidesHandle,
} from "../../ipc";
import { errorText } from "../../ops/error-text";
import { useOps } from "../../ops/useOps";

const report = (failed: string) => (e: unknown) =>
  useOps.getState().notify(`${failed}: ${errorText(toWireError(e))}`);

/** The file an object embeds, and a way to save a copy of it. */
export function EmbeddedSection(props: { handle: SlidesHandle; slide: number; shape: number }) {
  const { handle, slide, shape } = props;
  const [file, setFile] = useState<EmbeddedFile>();
  useEffect(() => {
    let current = true;
    slidesEmbeddedFile(handle, slide, shape).then(
      (found) => current && setFile(found),
      report("The embedded file could not be read")
    );
    return () => {
      current = false;
    };
  }, [handle, slide, shape]);
  const save = async (name: string) => {
    const path = await pickSaveFile("Save a copy of the embedded file", name);
    // A file already there is kept: the save is refused and the reason shown.
    if (path) await slidesSaveEmbedded({ handle, slide, shape, path, replace: false });
  };
  if (!file) return null;
  return (
    <section aria-label="Embedded file">
      <h3>Embedded file</h3>
      <p>
        {file.name}
        {file.program && `, made by ${file.program}`} ({Math.ceil(file.size / KIB)} KiB)
      </p>
      <button
        type="button"
        className="kern-button"
        onClick={() => void save(file.name).catch(report("The copy could not be saved"))}
      >
        Save a copy…
      </button>
    </section>
  );
}

const KIB = 1024;
