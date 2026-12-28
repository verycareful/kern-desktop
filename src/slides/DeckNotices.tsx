// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useState } from "react";
import type { Backend, ReplacedFont, SlideInfo, SlideProblem } from "../ipc";
import { canTryAgain, problemText, processorText, useProcessorNotice } from "./notice-text";

// What a deck tells above its slides: drawing on the processor and why, fonts that other fonts
// stand in for, and what is not shown. None of it interrupts, and each can be put away.

export function ProcessorNotice(props: { backend?: Backend; onTryAgain(): void }) {
  const said = useProcessorNotice((s) => s.said);
  const dismiss = useProcessorNotice((s) => s.dismiss);
  const text = processorText(props.backend);
  if (text === null || said) return null;
  return (
    <div className="kern-doc-banner" role="status" data-testid="slides-processor">
      <p>{text}</p>
      <span className="kern-doc-banner-actions">
        {canTryAgain(props.backend!) && (
          <button type="button" className="kern-button" onClick={props.onTryAgain}>
            Try the graphics card again
          </button>
        )}
        <button type="button" className="kern-button" onClick={dismiss}>
          Dismiss
        </button>
      </span>
    </div>
  );
}

export function FontsNotice(props: { replaced: readonly ReplacedFont[] }) {
  const [put, setPut] = useState(0);
  const { replaced } = props;
  // A deck that turns out to need more fonts is told again.
  if (replaced.length === 0 || replaced.length <= put) return null;
  return (
    <div className="kern-doc-banner" role="note" data-testid="slides-fonts">
      <p>
        Fonts that are not here are shown in others, so lines may break elsewhere:{" "}
        {replaced.map((f) => `${f.family} (as ${f.by})`).join(", ")}.
      </p>
      <span className="kern-doc-banner-actions">
        <button type="button" className="kern-button" onClick={() => setPut(replaced.length)}>
          Dismiss
        </button>
      </span>
    </div>
  );
}

/** Said of a deck read from an old `.ppt`: what a save does, and what did not come with it. */
export function ConvertedNotice(props: {
  lost: readonly SlideProblem[];
  slides: readonly SlideInfo[];
}) {
  const [put, setPut] = useState(false);
  if (put) return null;
  const { lost } = props;
  return (
    <div className="kern-doc-banner" role="note" data-testid="slides-converted">
      <p>
        This is an old presentation. The .ppt file is never written over: Save asks for a new .pptx
        file.
      </p>
      {lost.length > 0 && (
        <details>
          <summary>
            {lost.length === 1
              ? "One thing was not carried over."
              : `${lost.length} things were not carried over.`}
          </summary>
          <ul>
            {lost.map((p, i) => (
              <li key={i}>{problemText(p, props.slides)}</li>
            ))}
          </ul>
        </details>
      )}
      <span className="kern-doc-banner-actions">
        <button type="button" className="kern-button" onClick={() => setPut(true)}>
          Dismiss
        </button>
      </span>
    </div>
  );
}

export function ProblemsNotice(props: {
  problems: readonly SlideProblem[];
  slides: readonly SlideInfo[];
}) {
  const [put, setPut] = useState(0);
  const { problems } = props;
  if (problems.length === 0 || problems.length <= put) return null;
  return (
    <div className="kern-doc-banner" role="note" data-testid="slides-problems">
      <details>
        <summary>
          {problems.length === 1
            ? "One thing in this deck is not shown as PowerPoint shows it."
            : `${problems.length} things in this deck are not shown as PowerPoint shows them.`}
        </summary>
        <ul>
          {problems.map((p, i) => (
            <li key={i}>{problemText(p, props.slides)}</li>
          ))}
        </ul>
      </details>
      <span className="kern-doc-banner-actions">
        <button type="button" className="kern-button" onClick={() => setPut(problems.length)}>
          Dismiss
        </button>
      </span>
    </div>
  );
}
