// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useEffect, useState } from "react";
import { slidesSlide, type SlideLayer, type SlidesHandle } from "../../ipc";
import { layerSpeech } from "../slide-text";
import { SlideText } from "../SlideText";
import { useSlideText } from "../useSlideText";

const NO_LAYERS: readonly SlideLayer[] = [];

/** The words and names of a slide that is drawn as one picture, for a screen reader. */
export function SlideSpeech(props: {
  handle: SlidesHandle;
  slide: number;
  onError(e: unknown): void;
}) {
  const { handle, slide, onError } = props;
  const [layers, setLayers] = useState(NO_LAYERS);
  useEffect(() => {
    let live = true;
    slidesSlide(handle, slide).then(
      (content) => live && setLayers(content.layers),
      (e: unknown) => live && onError(e)
    );
    return () => {
      live = false;
    };
  }, [handle, slide, onError]);
  const spokenOf = useSlideText(handle, slide, layers);
  return layers.map((layer) => (
    <div key={layer.id} {...layerSpeech(layer, spokenOf(layer.id))}>
      <SlideText spoken={spokenOf(layer.id)} />
    </div>
  ));
}
