// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useEffect, useRef } from "react";
import type { WireRendered } from "../ipc";
import { PREVIEW_SANDBOX, PREVIEW_URL, PreviewHost, type PreviewEvent } from "./preview-host";

// The Markdown preview: kernkraft's preview page in a sandboxed iframe
// (preview-host.ts), showing the latest render of the document.

export function MarkdownPreview(props: {
  rendered: WireRendered | null;
  /** The file's name, for assistive technology. */
  name: string;
  onEvent?: (event: PreviewEvent) => void;
}) {
  const { rendered, name } = props;
  const frame = useRef<HTMLIFrameElement>(null);
  const host = useRef<PreviewHost | null>(null);
  const onEvent = useRef(props.onEvent);
  useEffect(() => {
    onEvent.current = props.onEvent;
  });

  useEffect(() => {
    if (!frame.current) return;
    const h = new PreviewHost(frame.current, (e) => onEvent.current?.(e));
    host.current = h;
    return () => {
      h.dispose();
      host.current = null;
    };
  }, []);

  useEffect(() => {
    if (!rendered) return;
    host.current
      ?.call("show", {
        body: rendered.body,
        hasMath: rendered.has_math,
        hasCode: rendered.has_code,
        hasMermaid: rendered.has_mermaid,
      })
      // A page that is gone or reloaded is shown the next render.
      .catch(() => undefined);
  }, [rendered]);

  return (
    <div className="kern-md-preview" data-testid="markdown-preview">
      <iframe
        ref={frame}
        className="kern-md-preview-frame"
        title={`Preview of ${name}`}
        sandbox={PREVIEW_SANDBOX}
        src={PREVIEW_URL}
      />
    </div>
  );
}
