// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useState } from "react";
import { pickCaptions, slidesAddCaption, slidesMedia, toWireError } from "../../ipc";
import { errorText } from "../../ops/error-text";
import { isOwnLayer, shapeOf } from "../text-model";
import type { RichProps } from "./RichViews";
import { useRead } from "./useRead";

// The captions of the video or sound picked on the slide: those the deck holds, adding one from
// a WebVTT file, and taking them all off.
export function CaptionsPanel(props: RichProps) {
  const { session, handle, slide, edits, readOnly } = props;
  const [label, setLabel] = useState("");
  const [language, setLanguage] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const media = useRead(`${handle}/${slide}`, edits, () => slidesMedia(handle, slide));
  const layer = props.view.selection.kind === "none" ? undefined : props.view.selection.layer;
  const shape = layer !== undefined && isOwnLayer(layer) ? shapeOf(layer) : undefined;
  const clip = media.value?.clips.find((c) => c.shape === shape);

  const add = async () => {
    setProblem(null);
    try {
      const path = await pickCaptions("Add captions");
      if (!path || !clip) return;
      await session.picture(() =>
        slidesAddCaption(
          handle,
          slide,
          clip.shape,
          path,
          label.trim() || undefined,
          language.trim() || undefined
        )
      );
      setLabel("");
      setLanguage("");
    } catch (e) {
      setProblem(errorText(toWireError(e)));
    }
  };

  return (
    <aside className="kern-slide-panel" aria-label="Captions">
      <div className="kern-slide-panel-head">
        <h2>Captions</h2>
        <button type="button" className="kern-button" onClick={props.onClose}>
          Close
        </button>
      </div>
      {(problem ?? media.error) && <p role="alert">{problem ?? media.error}</p>}
      {!clip && <p>Pick a video or sound on the slide.</p>}
      {clip && (
        <>
          <p>{clip.name}</p>
          {clip.captions.length === 0 && <p>It has no captions.</p>}
          <ul aria-label="Caption tracks">
            {clip.captions.map((c, i) => (
              <li key={i}>
                {c.label}
                {c.language && ` (${c.language})`}
              </li>
            ))}
          </ul>
          <label>
            Name{" "}
            <input
              value={label}
              placeholder="The file's name"
              disabled={readOnly}
              onChange={(e) => setLabel(e.target.value)}
            />
          </label>
          <label>
            Language{" "}
            <input
              value={language}
              placeholder="en-GB"
              disabled={readOnly}
              onChange={(e) => setLanguage(e.target.value)}
            />
          </label>
          <button
            type="button"
            className="kern-button"
            disabled={readOnly}
            onClick={() => void add()}
          >
            Add captions from a file…
          </button>
          <button
            type="button"
            className="kern-button"
            disabled={readOnly || clip.captions.length === 0}
            onClick={() =>
              void session.send({
                type: "object",
                slide,
                op: { type: "setMedia", shape: clip.shape, change: { removeCaptions: true } },
              })
            }
          >
            Remove all captions
          </button>
        </>
      )}
    </aside>
  );
}
