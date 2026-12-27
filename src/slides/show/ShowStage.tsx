// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useEffect, useLayoutEffect, useRef, useState } from "react";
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
import { cssClip, cssMatrix, restingMatrix } from "./show-geometry";
import { ShowModel } from "./ShowModel";
import type { Pictures } from "./show-pictures";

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
  const layers = [...(content.background ? [content.background] : []), ...content.layers];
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
            at={piece.transform}
            piece={piece}
          />
        ));
      })}
    </>
  );
}

function Piece(props: {
  handle: SlidesHandle;
  slide: number;
  layer: SlideLayer;
  part: PiecePart | null;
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
  const onError = useRef(props.onError);
  useLayoutEffect(() => {
    onError.current = props.onError;
  });
  useEffect(() => {
    let live = true;
    pictures.get(slide, layer, part).then(
      (found) => live && setPicture(found),
      (e: unknown) => live && onError.current(errorText(toWireError(e)))
    );
    return () => {
      live = false;
    };
    // The part is named by `partKey`; each frame gives a new object for the same part.
  }, [pictures, slide, layer, partKey]); // eslint-disable-line react-hooks/exhaustive-deps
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
      style={{
        transform: cssMatrix(at, cssPerPt),
        clipPath: cssClip(piece?.clip ?? null, cssPerPt),
        opacity: piece?.opacity,
        visibility: piece && !piece.visible ? "hidden" : undefined,
      }}
    >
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
