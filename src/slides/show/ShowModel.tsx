// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import {
  slidesModelInfo,
  slidesModelPicture,
  toWireError,
  type ModelPicture,
  type SlideLayer,
  type SlidesHandle,
} from "../../ipc";
import { errorText } from "../../ops/error-text";
import { ModelFrame } from "../ModelFrame";
import { shapeOf } from "../text-model";

// A 3-D model in the show. Where its file carries animations, the first plays over and over
// while the slide is shown; a frame is asked for when the last one is there, so a slow one drops
// frames and keeps time. `children`, the model as the slide shows it, stands until then.
export function ShowModel(props: {
  handle: SlidesHandle;
  slide: number;
  layer: SlideLayer;
  cssPerPt: number;
  onError(message: string): void;
  children: ReactNode;
}) {
  const { handle, slide, layer } = props;
  const [frame, setFrame] = useState<ModelPicture | null>(null);
  const onError = useRef(props.onError);
  useLayoutEffect(() => {
    onError.current = props.onError;
  });
  const shape = shapeOf(layer.id);
  useEffect(() => {
    let live = true;
    let next = 0;
    const failed = (e: unknown) => {
      if (live) onError.current(errorText(toWireError(e)));
    };
    const play = async () => {
      const first = (await slidesModelInfo(handle, slide, shape)).animations[0];
      if (!first || first.ms <= 0) return;
      const started = performance.now();
      const tick = async () => {
        if (!live) return;
        const ms = (performance.now() - started) % first.ms;
        const picture = await slidesModelPicture({
          handle,
          slide,
          shape,
          animation: 0,
          ms,
          moving: true,
        });
        if (!live) return;
        setFrame(picture);
        next = requestAnimationFrame(() => void tick().catch(failed));
      };
      await tick();
    };
    void play().catch(failed);
    return () => {
      live = false;
      cancelAnimationFrame(next);
    };
  }, [handle, slide, shape]);
  if (!frame) return props.children;
  return (
    <ModelFrame picture={frame} rect={layer.rect} cssPerPt={props.cssPerPt} testId="show-model" />
  );
}
