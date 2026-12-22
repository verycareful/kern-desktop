// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import type { Extension } from "@codemirror/state";
import { ViewPlugin } from "@codemirror/view";

// Keeps the line numbers in the page while the text scrolls. When a scroll moves most of what
// CodeMirror has drawn, its gutter plugin takes the gutter out of the page, updates it and puts it
// back, which saves some layout work. The gutter is sticky, so WebKitGTK paints it in a layer of
// its own; each time it is put back it gets a new layer, which may be shown empty for some frames
// or until the next repaint, and the numbers flicker or stay away. CodeMirror has no option for
// this, so the two calls it makes do nothing here and the gutter is updated where it is.

/** Goes after `lineNumbers()`, whose gutter it holds in place. */
export function gutterInPlace(): Extension {
  return ViewPlugin.define((view) => {
    const scroller = view.scrollDOM;
    const gutter = scroller.querySelector<HTMLElement>(":scope > .cm-gutters");
    if (!gutter) return {};
    const insertBefore = scroller.insertBefore.bind(scroller);
    gutter.remove = () => undefined;
    scroller.insertBefore = <T extends Node>(node: T, child: Node | null): T =>
      node === (gutter as Node) ? node : insertBefore(node, child);
    return {
      destroy() {
        // The elements' own methods again, in place of the two set above.
        Reflect.deleteProperty(gutter, "remove");
        Reflect.deleteProperty(scroller, "insertBefore");
      },
    };
  });
}
