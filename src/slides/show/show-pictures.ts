// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import {
  slidesRenderPart,
  type Emphasis,
  type PiecePart,
  type SlideLayer,
  type SlidePicture,
  type SlidesHandle,
} from "../../ipc";

/** The steps a running colour change is drawn in, each one picture. */
const TINT_STEPS = 20;

/** What a piece's emphasis asks of a render; undefined where it has none. */
export function emphasisOf(piece: Emphasis | undefined): Emphasis | undefined {
  const tints = piece?.tints ?? [];
  const styles = piece?.styles ?? {};
  if (tints.length === 0 && Object.keys(styles).length === 0) return undefined;
  return {
    tints: tints.map((t) => ({ ...t, progress: Math.round(t.progress * TINT_STEPS) / TINT_STEPS })),
    styles,
  };
}

/** The pictures of the slides of a show, each drawn once at the show's scale. */
export class Pictures {
  private readonly held = new Map<string, Promise<SlidePicture>>();

  constructor(
    private readonly handle: SlidesHandle,
    /** Pixels to the point. */
    readonly scale: number
  ) {}

  get(
    slide: number,
    layer: SlideLayer,
    part: PiecePart | null,
    emphasis?: Emphasis
  ): Promise<SlidePicture> {
    const key = `${slide}/${layer.id}/${layer.revision}/${part ? JSON.stringify(part) : ""}/${
      emphasis ? JSON.stringify(emphasis) : ""
    }`;
    let picture = this.held.get(key);
    if (!picture) {
      picture = slidesRenderPart(
        this.handle,
        slide,
        layer.id,
        layer.revision,
        this.scale,
        part,
        emphasis
      );
      this.held.set(key, picture);
      // One that failed is asked for again the next time it is shown.
      picture.catch(() => this.held.delete(key));
    }
    return picture;
  }
}
