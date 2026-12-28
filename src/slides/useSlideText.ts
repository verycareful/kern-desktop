// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useEffect, useRef, useState } from "react";
import type { SlideLayer, SlidesHandle } from "../ipc";
import { hasWords, readLayer, type Spoken } from "./slide-text";

interface Read {
  revision: number;
  spoken: Spoken[];
}

/**
 * The words of each layer, by layer id. A layer is read again only when its revision changes,
 * and what was read of it stands until the new reading arrives.
 */
export function useSlideText(
  handle: SlidesHandle | undefined,
  slide: number,
  layers: readonly SlideLayer[]
): (layer: number) => Spoken[] {
  const [read, setRead] = useState<ReadonlyMap<string, Read>>(new Map());
  const asked = useRef(new Set<string>());
  useEffect(() => {
    if (handle === undefined) return;
    for (const layer of layers.filter(hasWords)) {
      const key = `${handle}/${slide}/${layer.id}`;
      const stamp = `${key}/${layer.revision}`;
      if (asked.current.has(stamp)) continue;
      asked.current.add(stamp);
      void readLayer(handle, slide, layer).then((spoken) =>
        setRead((old) => {
          const held = old.get(key);
          if (held && held.revision > layer.revision) return old;
          return new Map(old).set(key, { revision: layer.revision, spoken });
        })
      );
    }
  }, [handle, slide, layers]);
  return (layer) => read.get(`${handle}/${slide}/${layer}`)?.spoken ?? NOTHING;
}

const NOTHING: Spoken[] = [];
