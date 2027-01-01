// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useEffect, useRef, useState } from "react";
import { slidesParagraphs, toWireError, type EquationEdit } from "../../ipc";
import { errorText } from "../../ops/error-text";
import { PALETTE } from "./equation-palette";
import type { RichProps } from "./RichViews";

/** How long the typing rests before the equation is drawn, in milliseconds. */
const DRAW_REST_MS = 350;

/** Where the equation goes, and whether one is there already. */
interface Place {
  target: EquationEdit["target"];
  at: EquationEdit["at"];
  existing: boolean;
}

export function EquationPanel(props: RichProps) {
  const { handle, session, view } = props;
  const [place, setPlace] = useState<Place | null>(null);
  const [linear, setLinear] = useState("");
  const [display, setDisplay] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft] = useState(() => session.draft());
  const field = useRef<HTMLTextAreaElement>(null);
  // What the deck holds of the equation now, and whether the draft has ended.
  const drawn = useRef<{ linear: string; display: boolean } | null>(null);
  const ended = useRef(false);

  // The caret as it was when the panel first had one: the field takes the keyboard after that.
  const picked = view.selection.kind === "text" ? view.selection : null;
  const [caret, setCaret] = useState(picked);
  if (!caret && picked) setCaret(picked);

  useEffect(() => {
    if (!caret) return;
    let stale = false;
    const { target, focus } = caret;
    slidesParagraphs(handle, target).then(
      ({ equations }) => {
        if (stale) return;
        // The caret stands before the equation or just after it.
        const found = equations.find(
          (q) =>
            q.paragraph === focus.paragraph &&
            (q.offset === focus.offset || q.offset === focus.offset - 1)
        );
        if (found) {
          drawn.current = { linear: found.linear, display: found.display };
          setLinear(found.linear);
          setDisplay(found.display);
        }
        setPlace({
          target,
          at: found ? { paragraph: found.paragraph, offset: found.offset } : focus,
          existing: found !== undefined,
        });
        field.current?.focus();
      },
      (e: unknown) => setError(errorText(toWireError(e)))
    );
    return () => {
      stale = true;
    };
  }, [handle, caret]);

  const edit = (type: EquationEdit["type"], text: { linear: string; display: boolean }) => ({
    type,
    target: place!.target,
    at: place!.at,
    ...text,
  });

  useEffect(() => {
    if (!place || linear.trim() === "") return;
    if (drawn.current?.linear === linear && drawn.current.display === display) return;
    const timer = setTimeout(() => {
      const text = { linear, display };
      const type = place.existing || drawn.current ? "setEquation" : "insertEquation";
      draft.apply(edit(type, text)).then(
        (answer) => {
          if (answer) drawn.current = text;
          setError(null);
        },
        (e: unknown) => setError(errorText(toWireError(e)))
      );
    }, DRAW_REST_MS);
    return () => clearTimeout(timer);
  }, [place, linear, display]); // eslint-disable-line react-hooks/exhaustive-deps

  const keep = () => {
    if (ended.current) return;
    ended.current = true;
    if (place && drawn.current) {
      void draft.keep(edit(place.existing ? "setEquation" : "insertEquation", drawn.current));
    }
  };
  // Closing the panel by any way keeps what is drawn, as one step of undo.
  const keepNow = useRef(keep);
  useEffect(() => {
    keepNow.current = keep;
  });
  useEffect(() => () => keepNow.current(), []);

  const put = (symbol: string) => {
    const box = field.current!;
    const from = box.selectionStart;
    setLinear(linear.slice(0, from) + symbol + linear.slice(box.selectionEnd));
    box.focus();
    requestAnimationFrame(() => box.setSelectionRange(from + symbol.length, from + symbol.length));
  };

  return (
    <aside className="kern-slide-panel" aria-label="Equation">
      <div className="kern-slide-panel-head">
        <h2>Equation</h2>
        <button type="button" className="kern-button" onClick={props.onClose}>
          Close
        </button>
      </div>
      {!caret && <p>Click into the text of a slide, where the equation is to go.</p>}
      <textarea
        ref={field}
        aria-label="Equation in UnicodeMath"
        className="kern-modal-input"
        rows={4}
        spellCheck={false}
        disabled={!place}
        value={linear}
        onChange={(e) => setLinear(e.target.value)}
      />
      {error && <p role="alert">{error}</p>}
      <label>
        <input type="checkbox" checked={display} onChange={(e) => setDisplay(e.target.checked)} />
        On its own line
      </label>
      <div className="kern-slide-palette">
        {PALETTE.map(([symbol, name]) => (
          <button
            key={name}
            type="button"
            className="kern-button"
            title={name}
            aria-label={name}
            disabled={!place}
            onClick={() => put(symbol)}
          >
            {symbol}
          </button>
        ))}
      </div>
      <button
        type="button"
        className="kern-button"
        disabled={!place || linear.trim() === "" || error !== null}
        onClick={() => {
          keep();
          props.onClose();
        }}
      >
        Done
      </button>
      <button
        type="button"
        className="kern-button"
        onClick={() => {
          ended.current = true;
          void draft.drop();
          props.onClose();
        }}
      >
        Cancel
      </button>
    </aside>
  );
}
