// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useRef, useState } from "react";
import {
  slidesCancel,
  slidesPrint,
  toWireError,
  type JobId,
  type Location,
  type PageChoice,
  type SlidesHandle,
  type WireEntry,
  type WirePath,
} from "../../ipc";
import { SaveAsDialog } from "../../editor/DocPrompts";
import type { SaveAsResult } from "../../editor/useTextDoc";
import { errorText } from "../../ops/error-text";
import { baseName } from "../../ops/labels";
import { useOps } from "../../ops/useOps";
import { nextJobId } from "../../pdf/jobs";
import { exportName, exportPdf, exportPictures, PICTURE_ENDINGS } from "./export";
import type { DeckSlides } from "./page-choice";
import { PagesDialog } from "./PagesDialog";
import { PicturesDialog, type PictureChoice } from "./PicturesDialog";

export type OutputKind = "pdf" | "pictures" | "print";

const say = (text: string) => useOps.getState().notify(text);

/** Hands the deck to the print portal, whose dialog is left in its own time. */
async function print(
  handle: SlidesHandle,
  choice: PageChoice,
  title: string,
  settle: () => Promise<unknown>
) {
  await settle();
  say("Opening the print dialog…");
  try {
    if ((await slidesPrint(handle, choice, title)) === "sent") say(`${title} was sent to print.`);
  } catch (e) {
    const error = toWireError(e);
    // A desktop with no portal is said in words; the engine's own failures keep their kind.
    say(`Not printed: ${error.kind === "NoPrintPortal" ? error.message : errorText(error)}`);
  }
}

// An export or a print of the open deck: what goes in it, and for an export the file.
export function SlideOutput(props: {
  kind: OutputKind;
  path: WirePath;
  /** Where the deck is shown. */
  here: Location;
  handle: SlidesHandle;
  deck: DeckSlides;
  /** Waits for the typing under way, so it is in what is written. */
  settle(): Promise<unknown>;
  onClose(): void;
}) {
  const [pages, setPages] = useState<PageChoice | null>(null);
  const [pictures, setPictures] = useState<PictureChoice | null>(null);
  const job = useRef<JobId | null>(null);

  const cancel = () => {
    if (job.current !== null) {
      slidesCancel(job.current).catch((e: unknown) =>
        say(`The export was not stopped: ${errorText(toWireError(e))}`)
      );
    }
    props.onClose();
  };
  const save = async (target: WirePath, replace: WireEntry | null): Promise<SaveAsResult> => {
    await props.settle();
    const running = nextJobId();
    job.current = running;
    const result = pages
      ? await exportPdf(props.here, props.handle, pages, target, replace, running)
      : await exportPictures(
          props.here,
          props.handle,
          pictures!.slides,
          props.deck.slides.length,
          pictures!.width,
          pictures!.kind,
          target,
          replace,
          running
        );
    job.current = null;
    if (result.status === "saved") {
      say(`Exported ${baseName(target)}`);
      props.onClose();
    }
    return result;
  };

  if (pages || pictures) {
    const ending = pages ? "pdf" : PICTURE_ENDINGS[pictures!.kind];
    return (
      <SaveAsDialog
        path={props.path}
        title={pages ? "Export as PDF" : "Export as pictures"}
        suggestion={exportName(props.path, ending)}
        lossyNote={null}
        save={save}
        onCancel={cancel}
      />
    );
  }
  if (props.kind === "pictures") {
    return <PicturesDialog deck={props.deck} onChoose={setPictures} onClose={props.onClose} />;
  }
  if (props.kind === "print") {
    return (
      <PagesDialog
        title="Print"
        action="Print"
        deck={props.deck}
        onChoose={(choice) => {
          void print(props.handle, choice, baseName(props.path), props.settle);
          props.onClose();
        }}
        onClose={props.onClose}
      />
    );
  }
  return (
    <PagesDialog
      title="Export as PDF"
      action="Choose file…"
      deck={props.deck}
      onChoose={setPages}
      onClose={props.onClose}
    />
  );
}
