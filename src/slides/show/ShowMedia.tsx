// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  slidesCaption,
  slidesMedia,
  slidesMediaBytes,
  toWireError,
  type MediaClip,
  type SlideLayer,
  type SlidesHandle,
} from "../../ipc";
import { errorText } from "../../ops/error-text";
import { isOwnLayer, shapeOf } from "../text-model";

const MS = 1000;

export interface MediaPress {
  shape: number;
  /** Tells one press from the next. */
  count: number;
}

/** A clip on screen, or still playing from an earlier slide. */
interface Held {
  slide: number;
  clip: MediaClip;
  box: [number, number, number, number] | null;
}

// The clips of the slide on screen, played by the system over their pictures. The slide is shown
// without waiting for them. One marked to play across slides goes on when the show moves.
export function ShowMedia(props: {
  handle: SlidesHandle;
  slide: number;
  layers: readonly SlideLayer[];
  cssPerPt: number;
  pressed: MediaPress | null;
  /** How often captions were asked to change: each time takes the next track, then none. */
  captions: number;
  onProblem(message: string): void;
}) {
  const { handle, slide, layers, cssPerPt, pressed } = props;
  const [held, setHeld] = useState<Held[]>([]);
  const problem = useRef(props.onProblem);
  const boxes = useRef(layers);
  useLayoutEffect(() => {
    problem.current = props.onProblem;
    boxes.current = layers;
  });
  useEffect(() => {
    let current = true;
    setHeld((old) => old.filter((h) => h.clip.acrossSlides));
    slidesMedia(handle, slide).then(
      ({ clips }) => {
        if (!current) return;
        const here = clips.map((clip) => ({
          slide,
          clip,
          box:
            boxes.current.find((l) => isOwnLayer(l.id) && shapeOf(l.id) === clip.shape)?.rect ??
            null,
        }));
        setHeld((old) => [...old.filter((h) => h.slide !== slide), ...here]);
      },
      (e: unknown) => current && problem.current(errorText(toWireError(e)))
    );
    return () => {
      current = false;
    };
  }, [handle, slide]);
  return (
    <>
      {held.map((h) => (
        <Clip
          key={`${h.slide}/${h.clip.shape}`}
          handle={handle}
          held={h}
          here={h.slide === slide}
          cssPerPt={cssPerPt}
          pressed={h.slide === slide && pressed?.shape === h.clip.shape ? pressed.count : 0}
          captions={props.captions}
          onProblem={props.onProblem}
        />
      ))}
    </>
  );
}

function Clip(props: {
  handle: SlidesHandle;
  held: Held;
  here: boolean;
  cssPerPt: number;
  pressed: number;
  captions: number;
  onProblem(message: string): void;
}) {
  const { handle, held, here, cssPerPt, pressed } = props;
  const { clip, box } = held;
  const player = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const problem = useRef(props.onProblem);
  useLayoutEffect(() => {
    problem.current = props.onProblem;
  });
  const linked = !clip.source.embedded;
  // The system's player takes no scheme of the app's own, so the whole clip is read into the
  // page and played from there.
  const [url, setUrl] = useState<string>();
  /** A press that came before the bytes did. */
  const wanted = useRef(clip.start === "automatically");
  useEffect(() => {
    if (!clip.source.embedded) return;
    const { size, contentType } = clip.source;
    let current = true;
    let made: string | undefined;
    slidesMediaBytes(handle, held.slide, clip.shape, size).then(
      (bytes) => {
        if (!current) return;
        made = URL.createObjectURL(new Blob([bytes], { type: contentType }));
        setUrl(made);
      },
      (e: unknown) => current && problem.current(errorText(toWireError(e)))
    );
    return () => {
      current = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [handle, held.slide, clip]);
  const tracks = clip.captions.length;
  // The track showing; `tracks` itself is none.
  const track = props.captions % (tracks + 1);
  const [subtitles, setSubtitles] = useState<{ track: number; url: string }>();
  const [said, setSaid] = useState("");
  useEffect(() => {
    if (track >= tracks || linked) return;
    let current = true;
    let made: string | undefined;
    slidesCaption(handle, held.slide, clip.shape, track).then(
      (bytes) => {
        if (!current) return;
        made = URL.createObjectURL(new Blob([bytes], { type: "text/vtt" }));
        setSubtitles({ track, url: made });
      },
      (e: unknown) => current && problem.current(errorText(toWireError(e)))
    );
    return () => {
      current = false;
      setSaid("");
      if (made) URL.revokeObjectURL(made);
    };
  }, [handle, held.slide, clip, track, tracks, linked]);
  // The cues are drawn by the show, so that a sound's captions are seen as a video's are.
  const cues = useRef<HTMLTrackElement>(null);
  useEffect(() => {
    const read = cues.current?.track;
    if (!read) return;
    read.mode = "hidden";
    const change = () =>
      setSaid(
        Array.from(read.activeCues ?? [], (cue) =>
          (cue as VTTCue).text.replace(/<[^>]*>/g, "")
        ).join("\n")
      );
    read.addEventListener("cuechange", change);
    return () => read.removeEventListener("cuechange", change);
  }, [subtitles]);
  const cannot = () => {
    const kind = clip.source.embedded ? clip.source.contentType : "a linked file";
    problem.current(`Kern cannot play ${clip.name} (${kind}): the system's web view refused it.`);
  };
  const play = () => {
    const el = player.current;
    if (!el) return;
    el.volume = clip.volume;
    void el.play()?.catch(cannot);
  };
  useEffect(() => {
    if (!url || !wanted.current) return;
    wanted.current = false;
    play();
    // Once, when the clip's bytes are there.
  }, [url]); // eslint-disable-line react-hooks/exhaustive-deps
  const seen = useRef(pressed);
  useEffect(() => {
    if (pressed === seen.current) return;
    seen.current = pressed;
    if (linked) {
      problem.current(`${clip.name} is a linked file outside the presentation, not opened.`);
    } else if (!url) wanted.current = !wanted.current;
    else if (player.current?.paused) play();
    else player.current?.pause();
  }, [pressed]); // eslint-disable-line react-hooks/exhaustive-deps
  if (linked) return null;
  const Player = clip.kind === "video" ? "video" : "audio";
  return (
    <>
      <Player
        ref={player}
        className="kern-show-media"
        data-testid="show-media"
        data-playing={playing && here && clip.kind === "video"}
        src={url}
        preload="auto"
        muted={clip.mute}
        loop={clip.loop && !clip.trimStart && !clip.trimEnd}
        style={
          box
            ? {
                left: box[0] * cssPerPt,
                top: box[1] * cssPerPt,
                width: box[2] * cssPerPt,
                height: box[3] * cssPerPt,
              }
            : undefined
        }
        onLoadedMetadata={(e) => {
          e.currentTarget.currentTime = clip.trimStart / MS;
        }}
        onTimeUpdate={(e) => {
          const el = e.currentTarget;
          if (!clip.trimEnd || el.currentTime < el.duration - clip.trimEnd / MS) return;
          if (clip.loop) el.currentTime = clip.trimStart / MS;
          else el.pause();
        }}
        onPlaying={() => setPlaying(true)}
        onEnded={() => setPlaying(false)}
        onError={cannot}
      >
        {subtitles && subtitles.track === track && (
          <track ref={cues} key={subtitles.url} kind="captions" src={subtitles.url} />
        )}
      </Player>
      {said && here && (
        <p className="kern-show-caption" data-testid="show-caption">
          {said}
        </p>
      )}
    </>
  );
}
