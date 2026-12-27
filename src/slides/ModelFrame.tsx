// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useLayoutEffect, useRef, useState } from "react";
import type { ModelPicture, SlideBox } from "../ipc";
import { paintSlidePixels } from "./pixels";

// A 3-D model's picture about the middle of its box, in the box's upright frame: the layer or
// piece around it turns it as it turns the box.
export function ModelFrame(props: {
  picture: ModelPicture;
  rect: SlideBox;
  cssPerPt: number;
  testId: string;
}) {
  const { picture, cssPerPt } = props;
  const canvas = useRef<HTMLCanvasElement>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useLayoutEffect(() => {
    const el = canvas.current;
    // A model seen edge on may cover nothing, which a canvas cannot take.
    if (!el || picture.width === 0 || picture.height === 0) return;
    try {
      paintSlidePixels(el, picture.width, picture.height, picture.pixels);
      setProblem(null);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
    }
  }, [picture]);
  if (problem !== null) {
    return (
      <p className="kern-doc-note" role="alert">
        {problem}
      </p>
    );
  }
  const [x, y, width, height] = props.rect;
  const [w, h] = picture.size;
  return (
    <canvas
      ref={canvas}
      data-testid={props.testId}
      style={{
        position: "absolute",
        left: (x + (width - w) / 2) * cssPerPt,
        top: (y + (height - h) / 2) * cssPerPt,
        width: w * cssPerPt,
        height: h * cssPerPt,
      }}
    />
  );
}
