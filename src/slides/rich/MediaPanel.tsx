// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useState } from "react";
import {
  pickPicture,
  slidesMedia,
  slidesSetPoster,
  toWireError,
  type MediaChange,
  type MediaClip,
} from "../../ipc";
import { errorText } from "../../ops/error-text";
import { NumberField, SelectField } from "../panels/fields";
import { isOwnLayer, shapeOf } from "../text-model";
import type { RichProps } from "./RichViews";
import { useRead } from "./useRead";

// How the video or sound picked on the slide plays. Only what is changed is written; the deck
// keeps the rest as it is.

const MS = 1000;
const PERCENT = 100;

const STARTS = [
  ["inClickSequence", "In click order"],
  ["whenClicked", "When clicked"],
  ["automatically", "Automatically"],
] as const;

export function MediaPanel(props: RichProps) {
  const { handle, slide, edits } = props;
  const media = useRead(`${handle}/${slide}`, edits, () => slidesMedia(handle, slide));
  const layer = props.view.selection.kind === "none" ? undefined : props.view.selection.layer;
  const shape = layer !== undefined && isOwnLayer(layer) ? shapeOf(layer) : undefined;
  const clip = media.value?.clips.find((c) => c.shape === shape);

  return (
    <aside className="kern-slide-panel" aria-label="Playback">
      <div className="kern-slide-panel-head">
        <h2>Playback</h2>
        <button type="button" className="kern-button" onClick={props.onClose}>
          Close
        </button>
      </div>
      {media.error && <p role="alert">{media.error}</p>}
      {!clip && <p>Pick a video or sound on the slide.</p>}
      {clip && <ClipSettings key={`${clip.shape}/${edits}`} clip={clip} {...props} />}
    </aside>
  );
}

/** Seconds as typed, or `was` where the field holds no number from 0 up. */
const milliseconds = (text: string, was: number): number => {
  const seconds = Number(text);
  return text.trim() === "" || !(seconds >= 0) ? was : Math.round(seconds * MS);
};

function ClipSettings(props: RichProps & { clip: MediaClip }) {
  const { clip, session, handle, slide, readOnly } = props;
  const shown = {
    trimStart: String(clip.trimStart / MS),
    trimEnd: String(clip.trimEnd / MS),
    volume: String(Math.round(clip.volume * PERCENT)),
    start: clip.start as string,
  };
  const [trimStart, setTrimStart] = useState(shown.trimStart);
  const [trimEnd, setTrimEnd] = useState(shown.trimEnd);
  const [volume, setVolume] = useState(shown.volume);
  const [start, setStart] = useState(shown.start);
  const [mute, setMute] = useState(clip.mute);
  const [loop, setLoop] = useState(clip.loop);
  // The deck does not report these, so each is written only once it is touched.
  const [fadeIn, setFadeIn] = useState("");
  const [fadeOut, setFadeOut] = useState("");
  const [through, setThrough] = useState("");
  const [hide, setHide] = useState<boolean | null>(null);
  const [full, setFull] = useState<boolean | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const change = (): MediaChange => {
    const out: MediaChange = {};
    if (trimStart !== shown.trimStart || trimEnd !== shown.trimEnd) {
      out.trim = [milliseconds(trimStart, clip.trimStart), milliseconds(trimEnd, clip.trimEnd)];
    }
    if (fadeIn !== "" || fadeOut !== "") {
      out.fade = [milliseconds(fadeIn, 0), milliseconds(fadeOut, 0)];
    }
    const loudness = Number(volume);
    if (volume !== shown.volume && loudness >= 0 && loudness <= PERCENT) {
      out.volume = loudness / PERCENT;
    }
    if (mute !== clip.mute) out.mute = mute;
    if (start !== shown.start) out.start = start as MediaClip["start"];
    if (loop !== clip.loop) out.loop = loop;
    const slides = Number(through);
    if (through !== "" && Number.isInteger(slides) && slides >= 1) out.acrossSlides = slides;
    if (hide !== null) out.hideWhenStopped = hide;
    if (full !== null) out.fullScreen = full;
    return out;
  };

  const apply = () => {
    const changed = change();
    if (Object.keys(changed).length === 0) return;
    void session.send({
      type: "object",
      slide,
      op: { type: "setMedia", shape: clip.shape, change: changed },
    });
  };

  const poster = async () => {
    setProblem(null);
    try {
      const picked = await pickPicture("Choose a still picture");
      if (!picked) return;
      await session.picture(() => slidesSetPoster(handle, slide, clip.shape, picked.path));
    } catch (e) {
      setProblem(errorText(toWireError(e)));
    }
  };

  const box = (label: string, on: boolean, set: (on: boolean) => void) => (
    <label>
      <input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} />
      {label}
    </label>
  );

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        apply();
      }}
    >
      <p>{clip.name}</p>
      {problem && <p role="alert">{problem}</p>}
      <fieldset disabled={readOnly}>
        <NumberField
          label="Cut from the start (s)"
          value={trimStart}
          onChange={setTrimStart}
          min={0}
        />
        <NumberField label="Cut from the end (s)" value={trimEnd} onChange={setTrimEnd} min={0} />
        <NumberField label="Fade in (s)" value={fadeIn} onChange={setFadeIn} min={0} />
        <NumberField label="Fade out (s)" value={fadeOut} onChange={setFadeOut} min={0} />
        <NumberField label="Volume (%)" value={volume} onChange={setVolume} min={0} max={PERCENT} />
        <SelectField label="Starts" value={start} onChange={setStart} options={STARTS} />
        {box("Muted", mute, setMute)}
        {box("Loop until stopped", loop, setLoop)}
        <NumberField label="Slides to play through" value={through} onChange={setThrough} min={1} />
        {box("Hide when not playing", hide ?? false, setHide)}
        {clip.kind === "video" && box("Play full screen", full ?? false, setFull)}
        <button type="submit" className="kern-button">
          Apply
        </button>
        <button type="button" className="kern-button" onClick={() => void poster()}>
          Choose a still picture…
        </button>
      </fieldset>
    </form>
  );
}
