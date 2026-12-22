// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useEffect, useImperativeHandle, useRef, type ReactNode, type Ref } from "react";
import type { WireRendered } from "../ipc";
import {
  IMAGE_MISSING,
  PREVIEW_SANDBOX,
  PreviewHost,
  isAppKey,
  type PreviewEvent,
  type PreviewMethod,
} from "./preview-host";
import type { PreviewTheme } from "./preview-theme";

// The Markdown preview: kernkraft's preview page in a sandboxed iframe (preview-host.ts), showing
// the latest render of the document in the app's colours. The page tells the app of a click on a
// link (it never follows one), of the first source line in view as it scrolls, and of the
// problems it found finishing a render (maths, diagrams).

/** A problem the page found finishing a render: a formula or a diagram it could not draw. */
export interface PageProblem {
  /** The first and last source lines, 1-based and inclusive. */
  lines: [number, number];
  kind: string;
  message: string;
}

export interface FindOptions {
  matchCase?: boolean;
  wholeWord?: boolean;
}

/** What the preview's owner can ask of it. Each answer is null when the page could not answer. */
export interface MarkdownPreviewHandle {
  /** Marks every match of `query`. */
  find(query: string, options?: FindOptions): Promise<{ total: number } | null>;
  /** Moves to the next (1) or previous (-1) match. */
  findStep(step: 1 | -1): Promise<{ current: number; total: number } | null>;
  /** Removes the marks. */
  findClear(): Promise<void>;
  /** Brings the block of source line `line` (1-based) to the top. */
  scrollToLine(line: number): Promise<void>;
  /** Gives the page the keyboard focus. */
  focus(): void;
  /** Whether the page has the keyboard focus. */
  hasFocus(): boolean;
}

export function MarkdownPreview(props: {
  rendered: WireRendered | null;
  /**
   * False while the preview is not on screen: a render waits until it is, since the page cannot
   * lay out a diagram it does not show. True when not given.
   */
  shown?: boolean;
  /** The file's name, for assistive technology. */
  name: string;
  theme: PreviewTheme;
  onLink?: (href: string) => void;
  onScrollLine?: (line: number) => void;
  /** The page's problems with the render they were found in. */
  onProblems?: (problems: PageProblem[], rendered: WireRendered) => void;
  /** The page has finished drawing its newest render, with its colours and diagrams. */
  onDrawn?: () => void;
  /** Shown above the page (the find bar). */
  bar?: ReactNode;
  ref?: Ref<MarkdownPreviewHandle>;
}) {
  const { rendered, name, theme } = props;
  const shownOnScreen = props.shown ?? true;
  const frame = useRef<HTMLIFrameElement>(null);
  const host = useRef<PreviewHost | null>(null);
  const handlers = useRef(props);
  useEffect(() => {
    handlers.current = props;
  });
  // What the page was last told, to tell a reloaded page again.
  const told = useRef<{ theme: PreviewTheme; rendered: WireRendered | null }>({
    theme,
    rendered: null,
  });
  // The render last sent to the page, with the token its problems come back with: the page sends
  // problems only for its newest show, and problems with another token are about an older one.
  const shown = useRef<{ rendered: WireRendered; token: number } | null>(null);
  const tokens = useRef(0);
  // Shows a render in the page, while there is one.
  const showRef = useRef<((r: WireRendered) => void) | null>(null);

  useEffect(() => {
    if (!frame.current) return;
    const quiet = (p: Promise<unknown>) => void p.catch(() => undefined);
    const show = (h: PreviewHost, r: WireRendered) => {
      tokens.current += 1;
      const token = tokens.current;
      shown.current = { rendered: r, token };
      // A page that is gone or reloaded is shown the render again.
      quiet(
        h
          .call("show", {
            body: r.body,
            hasMath: r.has_math,
            hasCode: r.has_code,
            hasMermaid: r.has_mermaid,
            token,
          })
          .then(() => {
            if (shown.current?.token === token) handlers.current.onDrawn?.();
          })
      );
    };
    const greet = (h: PreviewHost) => {
      quiet(h.call("setStrings", { imageMissing: IMAGE_MISSING }));
      quiet(h.call("setTheme", told.current.theme));
      if (told.current.rendered) show(h, told.current.rendered);
    };
    // A key the page passed on acts as if pressed on the frame here: it reaches the app's keys
    // (useShortcuts listens on the window), and nothing in this page takes it as typing.
    const pressOnFrame = (e: Extract<PreviewEvent, { type: "key" }>) => {
      if (!isAppKey(e)) return;
      const init: KeyboardEventInit = {
        key: e.key,
        code: e.code,
        ctrlKey: e.ctrlKey === true,
        altKey: e.altKey === true,
        shiftKey: e.shiftKey === true,
        metaKey: e.metaKey === true,
        bubbles: true,
        cancelable: true,
      };
      frame.current?.dispatchEvent(new KeyboardEvent("keydown", init));
    };
    const onEvent = (e: PreviewEvent) => {
      const p = handlers.current;
      if (e.type === "link") p.onLink?.(e.href);
      else if (e.type === "scroll") p.onScrollLine?.(e.line);
      else if (e.type === "problems" && shown.current && e.token === shown.current.token)
        p.onProblems?.(e.problems, shown.current.rendered);
      else if (e.type === "key") pressOnFrame(e);
    };
    const h = new PreviewHost(frame.current, onEvent, () => greet(h));
    host.current = h;
    greet(h);
    showRef.current = (r) => show(h, r);
    return () => {
      h.dispose();
      host.current = null;
      showRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (told.current.theme === theme) return;
    told.current.theme = theme;
    host.current?.call("setTheme", theme).catch(() => undefined);
  }, [theme]);

  // A frame shown again (its tab chosen, or Edit left for Preview) is made to draw once: WebKitGTK
  // may leave a frame that comes back from display: none unpainted until the next input event.
  // Not seen in the driver suite, where it draws either way; this asks for one more paint.
  const wasShown = useRef(shownOnScreen);
  useEffect(() => {
    const was = wasShown.current;
    wasShown.current = shownOnScreen;
    const el = frame.current;
    if (was || !shownOnScreen || !el) return;
    el.style.transform = "translateZ(0)";
    const id = requestAnimationFrame(() => {
      el.style.transform = "";
    });
    return () => cancelAnimationFrame(id);
  }, [shownOnScreen]);

  useEffect(() => {
    if (!rendered || !shownOnScreen || told.current.rendered === rendered) return;
    told.current.rendered = rendered;
    showRef.current?.(rendered);
  }, [rendered, shownOnScreen]);

  useImperativeHandle(
    props.ref,
    () => {
      const ask = async <T,>(method: PreviewMethod, ...args: unknown[]): Promise<T | null> => {
        const h = host.current;
        if (!h) return null;
        try {
          return await h.call<T>(method, ...args);
        } catch {
          return null;
        }
      };
      return {
        find: (query, options = {}) => ask<{ total: number }>("find", query, options),
        findStep: (step) => ask<{ current: number; total: number }>("findStep", step),
        findClear: async () => void (await ask("findClear")),
        scrollToLine: async (line) => void (await ask("scrollToLine", line)),
        focus: () => frame.current?.focus(),
        hasFocus: () => frame.current !== null && document.activeElement === frame.current,
      };
    },
    []
  );

  return (
    <div className="kern-md-preview" data-testid="markdown-preview">
      {props.bar}
      <iframe
        ref={frame}
        className="kern-md-preview-frame"
        title={`Preview of ${name}`}
        sandbox={PREVIEW_SANDBOX}
      />
    </div>
  );
}
