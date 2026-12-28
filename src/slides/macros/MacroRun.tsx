// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useCallback, useEffect, useRef, useState } from "react";
import {
  slidesAnswerMacro,
  slidesMacros,
  slidesStopMacro,
  toWireError,
  type DeckMacros,
  type MacroAnswer,
  type MacroEnded,
  type MacroEvent,
  type MacroQuestion,
  type MacroRequest,
  type SlidesHandle,
} from "../../ipc";
import { errorText } from "../../ops/error-text";
import { Modal } from "../../ops/Modal";
import { allowMacros, macrosAllowed } from "./consent";
import { boxButtons, noticeText } from "./macro-text";

// One run of one macro: the question whether to run the deck's macros where it was not yet
// answered, the boxes the macro puts up, a way to stop it, and how it ended.

type Phase =
  | { at: "asking"; macros?: DeckMacros }
  | { at: "running" }
  | { at: "ended"; problem: string | null; kept: boolean };

export function MacroRun(props: {
  handle: SlidesHandle;
  request: MacroRequest;
  /** Runs the macro; what only shows the deck is dealt with here before `hear` gets the rest. */
  start(hear: (event: MacroEvent) => void): Promise<MacroEnded | null>;
  /** The person agreed to run the deck's macros. */
  onAllowed?(): void;
  onClose(): void;
}) {
  const { handle, request, start, onAllowed, onClose } = props;
  const [phase, setPhase] = useState<Phase>(() =>
    macrosAllowed(handle) ? { at: "running" } : { at: "asking" }
  );
  const [question, setQuestion] = useState<MacroQuestion | null>(null);
  /** Counts the boxes, so that each takes the focus and starts empty. */
  const [boxes, setBoxes] = useState(0);
  const [printed, setPrinted] = useState<string[]>([]);
  const lines = useRef<string[]>([]);
  const running = useRef(false);
  const begun = useRef(false);
  const mounted = useRef(true);
  const cancel = useRef<HTMLButtonElement>(null);
  const stop = useCallback(() => {
    setQuestion(null);
    slidesStopMacro(handle).catch(() => undefined);
  }, [handle]);

  const run = useCallback(() => {
    if (begun.current) return;
    begun.current = true;
    running.current = true;
    setPhase({ at: "running" });
    const hear = (event: MacroEvent) => {
      if (event.type === "print") {
        lines.current = [...lines.current, event.line];
        setPrinted(lines.current);
      } else if (event.type === "message" || event.type === "input" || event.type === "keep") {
        setQuestion(event);
        setBoxes((n) => n + 1);
      }
    };
    start(hear).then(
      (ended) => {
        running.current = false;
        if (!mounted.current) return;
        setQuestion(null);
        const problem = ended?.error?.message ?? null;
        if (problem === null && lines.current.length === 0) onClose();
        else setPhase({ at: "ended", problem, kept: ended?.kept ?? false });
      },
      (e: unknown) => {
        running.current = false;
        if (!mounted.current) return;
        setQuestion(null);
        setPhase({ at: "ended", problem: errorText(toWireError(e)), kept: false });
      }
    );
  }, [start, onClose]);

  // A window or tab that goes takes its macro with it.
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      queueMicrotask(() => {
        if (!mounted.current && running.current) stop();
      });
    };
  }, [stop]);

  const asking = phase.at === "asking";
  useEffect(() => {
    if (!asking) {
      if (!begun.current) run();
      return;
    }
    let live = true;
    slidesMacros(handle).then(
      (macros) => live && setPhase({ at: "asking", macros }),
      (e: unknown) =>
        live && setPhase({ at: "ended", problem: errorText(toWireError(e)), kept: false })
    );
    return () => {
      live = false;
    };
  }, [asking, handle]); // eslint-disable-line react-hooks/exhaustive-deps

  const answer = (given: MacroAnswer) => {
    setQuestion(null);
    slidesAnswerMacro(handle, given).catch((e: unknown) => {
      stop();
      setPhase({ at: "ended", problem: errorText(toWireError(e)), kept: false });
    });
  };

  if (phase.at === "asking") {
    const macros = phase.macros;
    return (
      <Modal
        key="ask"
        className="kern-modal-wide"
        role="alertdialog"
        label="Run this macro?"
        initialFocus={cancel}
        onEscape={onClose}
        testId="macro-ask"
      >
        <h2 className="kern-modal-title">Run {request.name}?</h2>
        <p className="kern-modal-text">
          A macro can change this presentation and move its slide show. It cannot reach files, the
          network or other programs. Your answer holds until the presentation is closed.
        </p>
        {!macros && <p className="kern-modal-text">Reading the macros…</p>}
        {macros?.problem && (
          <p role="alert" className="kern-modal-error">
            {macros.problem.message}
          </p>
        )}
        {macros && macros.notices.length > 0 && (
          <ul className="kern-macro-notices" aria-label="Look at these first">
            {macros.notices.map((n, i) => (
              <li key={i}>{noticeText(n)}</li>
            ))}
          </ul>
        )}
        {macros && (
          <div className="kern-macro-code" tabIndex={0} aria-label="Code">
            {macros.modules.map((m) => (
              <section key={m.name} aria-label={m.name}>
                <h3>{m.name}</h3>
                <pre>{m.source}</pre>
              </section>
            ))}
          </div>
        )}
        <div className="kern-modal-actions">
          <button
            type="button"
            className="kern-button"
            disabled={!macros || macros.problem !== null}
            onClick={() => {
              allowMacros(handle);
              onAllowed?.();
              run();
            }}
          >
            Run
          </button>
          <button type="button" ref={cancel} className="kern-button" onClick={onClose}>
            Cancel
          </button>
        </div>
      </Modal>
    );
  }
  if (phase.at === "ended") {
    return (
      <Modal
        key="ended"
        role="alertdialog"
        label="Macro"
        initialFocus={cancel}
        onEscape={onClose}
        testId="macro-ended"
      >
        <h2 className="kern-modal-title">{request.name}</h2>
        {phase.problem !== null && (
          <p role="alert" className="kern-modal-error">
            {phase.problem}
          </p>
        )}
        {phase.problem !== null && phase.kept && (
          <p className="kern-modal-text">What it changed is kept. Undo takes it back.</p>
        )}
        {printed.length > 0 && <pre aria-label="Printed by the macro">{printed.join("\n")}</pre>}
        <div className="kern-modal-actions">
          <button type="button" ref={cancel} className="kern-button" onClick={onClose}>
            Close
          </button>
        </div>
      </Modal>
    );
  }
  if (question) {
    return <Box key={boxes} question={question} onAnswer={answer} onStop={stop} />;
  }
  return (
    <Modal key="running" role="dialog" label="Macro running" initialFocus={cancel} onEscape={stop}>
      <p className="kern-modal-text" role="status">
        Running {request.name}…
      </p>
      <div className="kern-modal-actions">
        <button type="button" ref={cancel} className="kern-button" onClick={stop}>
          Stop
        </button>
      </div>
    </Modal>
  );
}

/** A `MsgBox`, an `InputBox`, or the question what to keep of a macro that failed. */
function Box(props: {
  question: MacroQuestion;
  onAnswer(answer: MacroAnswer): void;
  onStop(): void;
}) {
  const { question, onAnswer, onStop } = props;
  const focused = useRef<HTMLButtonElement & HTMLInputElement>(null);
  const [text, setText] = useState(question.type === "input" ? question.default : "");
  if (question.type === "keep") {
    return (
      <Modal
        role="alertdialog"
        label="The macro failed"
        initialFocus={focused}
        onEscape={() => onAnswer({ keep: true })}
        testId="macro-box"
      >
        <h2 className="kern-modal-title">The macro failed</h2>
        <p className="kern-modal-text">{question.error.message}</p>
        <p className="kern-modal-text">It had changed the presentation before it failed.</p>
        <div className="kern-modal-actions">
          <button
            type="button"
            ref={focused}
            className="kern-button"
            onClick={() => onAnswer({ keep: true })}
          >
            Keep the changes
          </button>
          <button type="button" className="kern-button" onClick={() => onAnswer({ keep: false })}>
            Take them back
          </button>
        </div>
      </Modal>
    );
  }
  const title = question.title || "Macro";
  const stopButton = (
    <button type="button" className="kern-button" onClick={onStop}>
      Stop macro
    </button>
  );
  if (question.type === "input") {
    return (
      <Modal
        role="dialog"
        label={title}
        initialFocus={focused}
        onEscape={() => onAnswer({ text: "" })}
        testId="macro-box"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onAnswer({ text });
          }}
        >
          <h2 className="kern-modal-title">{title}</h2>
          <label className="kern-modal-text kern-macro-prompt">
            {question.prompt}
            <input
              ref={focused}
              className="kern-modal-input"
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </label>
          <div className="kern-modal-actions">
            <button type="submit" className="kern-button">
              OK
            </button>
            <button type="button" className="kern-button" onClick={() => onAnswer({ text: "" })}>
              Cancel
            </button>
            {stopButton}
          </div>
        </form>
      </Modal>
    );
  }
  const { buttons, chosen, escape } = boxButtons(question.buttons);
  return (
    <Modal
      role="alertdialog"
      label={title}
      initialFocus={focused}
      onEscape={() => (escape === null ? onStop() : onAnswer({ button: escape }))}
      testId="macro-box"
    >
      <h2 className="kern-modal-title">{title}</h2>
      <p className="kern-modal-text kern-macro-prompt">{question.prompt}</p>
      <div className="kern-modal-actions">
        {buttons.map(([label, value], i) => (
          <button
            key={value}
            type="button"
            ref={i === chosen ? focused : undefined}
            className="kern-button"
            onClick={() => onAnswer({ button: value })}
          >
            {label}
          </button>
        ))}
        {stopButton}
      </div>
    </Modal>
  );
}
