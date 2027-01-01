// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  toWireError,
  type FramePiece,
  type Matrix,
  type PiecePart,
  type SlideContent,
  type SlideFrame,
  type SlideLayer,
  type SlidePicture,
  type SlidesHandle,
} from "../../ipc";
import { errorText } from "../../ops/error-text";
import { paintSlidePixels } from "../pixels";
import { isOwnLayer } from "../text-model";
import { captionSaid } from "../control-speech";
import { layerSpeech, type Spoken } from "../slide-text";
import { SlideText } from "../SlideText";
import { useSlideText } from "../useSlideText";
import { cssClip, cssMatrix, restingMatrix } from "./show-geometry";
import { ShowModel } from "./ShowModel";
import { emphasisOf, type Pictures } from "./show-pictures";

// One slide as the show has it at a moment: each layer's picture, drawn once, and the pieces an
// animation moves, placed by the engine's transforms.

export function ShowStage(props: {
  handle: SlidesHandle;
  slide: number;
  content: SlideContent;
  frame: SlideFrame | null;
  pictures: Pictures;
  cssPerPt: number;
  onError(message: string): void;
}) {
  const { content, frame } = props;
  const layers = useMemo(
    () => [...(content.background ? [content.background] : []), ...content.layers],
    [content]
  );
  const textOf = useSlideText(props.handle, props.slide, layers);
  const spokenOf = (id: number) => captionSaid(content.controls, id) ?? textOf(id);
  return (
    <>
      {layers.map((layer) => {
        const moved = frame?.layers.find((l) => l.layer === layer.id);
        if (!moved) {
          // Keyed as a first piece is, so that what plays in it goes on when pieces arrive.
          return (
            <Piece
              key={`${layer.id}/0`}
              {...props}
              layer={layer}
              part={null}
              spoken={spokenOf(layer.id)}
              at={restingMatrix(layer)}
            />
          );
        }
        return moved.pieces.map((piece, i) => (
          <Piece
            key={`${layer.id}/${i}`}
            {...props}
            layer={layer}
            part={piece.part}
            spoken={saidBy(spokenOf(layer.id), moved.pieces, i)}
            at={piece.transform}
            piece={piece}
          />
        ));
      })}
    </>
  );
}

/**
 * What piece `index` of a layer says. Where paragraphs arrive one at a time each piece says its
 * own, so that none is heard before it is seen; otherwise the first piece says the whole.
 */
function saidBy(spoken: Spoken[], pieces: readonly FramePiece[], index: number): Spoken[] {
  const part = pieces[index]!.part;
  if (!pieces.some((p) => p.part?.type === "paragraphs")) return index === 0 ? spoken : [];
  if (part?.type !== "paragraphs") return [];
  return spoken.map((one) =>
    one.type === "text"
      ? { type: "text", paragraphs: one.paragraphs.slice(part.from, part.to + 1) }
      : one
  );
}

function Piece(props: {
  handle: SlidesHandle;
  slide: number;
  layer: SlideLayer;
  part: PiecePart | null;
  spoken: Spoken[];
  at: Matrix;
  piece?: FramePiece;
  pictures: Pictures;
  cssPerPt: number;
  onError(message: string): void;
}) {
  const { slide, layer, part, at, piece, pictures, cssPerPt } = props;
  const [picture, setPicture] = useState<SlidePicture | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const partKey = part ? JSON.stringify(part) : "";
  const emphasis = emphasisOf(piece);
  const emphasisKey = emphasis ? JSON.stringify(emphasis) : "";
  const onError = useRef(props.onError);
  useLayoutEffect(() => {
    onError.current = props.onError;
  });
  useEffect(() => {
    let live = true;
    pictures.get(slide, layer, part, emphasis).then(
      (found) => live && setPicture(found),
      (e: unknown) => live && onError.current(errorText(toWireError(e)))
    );
    return () => {
      live = false;
    };
    // `partKey` and `emphasisKey` name the two; each frame gives new objects for the same ones.
  }, [pictures, slide, layer, partKey, emphasisKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    // A layer with nothing to paint gives a picture of no size, which a canvas cannot take.
    if (!picture || !canvas.current || picture.width === 0 || picture.height === 0) return;
    try {
      paintSlidePixels(canvas.current, picture.width, picture.height, picture.pixels);
    } catch (e) {
      onError.current(e instanceof Error ? e.message : String(e));
    }
  }, [picture]);
  const css = cssPerPt / pictures.scale;
  const drawn = picture && (
    <canvas
      ref={canvas}
      style={{
        left: picture.left * css,
        top: picture.top * css,
        width: picture.width * css,
        height: picture.height * css,
      }}
    />
  );
  return (
    <div
      className="kern-show-piece"
      data-layer={layer.id}
      {...layerSpeech(layer, props.spoken)}
      style={{
        transform: cssMatrix(at, cssPerPt),
        clipPath: cssClip(piece?.clip ?? null, cssPerPt),
        opacity: piece?.opacity,
        visibility: piece && !piece.visible ? "hidden" : undefined,
      }}
    >
      <SlideText spoken={props.spoken} />
      {layer.kind === "model" && isOwnLayer(layer.id) ? (
        <ShowModel
          handle={props.handle}
          slide={slide}
          layer={layer}
          cssPerPt={cssPerPt}
          onError={props.onError}
        >
          {drawn}
        </ShowModel>
      ) : (
        drawn
      )}
    </div>
  );
}
