// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import {
  slidesRenderPart,
  type PiecePart,
  type SlideLayer,
  type SlidePicture,
  type SlidesHandle,
} from "../../ipc";

/** The pictures of the slides of a show, each drawn once at the show's scale. */
export class Pictures {
  private readonly held = new Map<string, Promise<SlidePicture>>();

  constructor(
    private readonly handle: SlidesHandle,
    /** Pixels to the point. */
    readonly scale: number
  ) {}

  get(slide: number, layer: SlideLayer, part: PiecePart | null): Promise<SlidePicture> {
    const key = `${slide}/${layer.id}/${layer.revision}/${part ? JSON.stringify(part) : ""}`;
    let picture = this.held.get(key);
    if (!picture) {
      picture = slidesRenderPart(this.handle, slide, layer.id, layer.revision, this.scale, part);
      this.held.set(key, picture);
      // One that failed is asked for again the next time it is shown.
      picture.catch(() => this.held.delete(key));
    }
    return picture;
  }
}
