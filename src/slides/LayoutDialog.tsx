// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useEffect, useRef, useState } from "react";
import { slidesLayouts, toWireError, type SlideLayout, type SlidesHandle } from "../ipc";
import { errorText } from "../ops/error-text";
import { Modal } from "../ops/Modal";

// The layouts of the deck, to give a new slide or the chosen ones. The one used last is
// chosen already, so Enter takes it; else the second, which in most decks is Title and Content.
const last = new Map<SlidesHandle, string>();

export function LayoutDialog(props: {
  handle: SlidesHandle;
  title: string;
  onPick(layout: string): void;
  onClose(): void;
}) {
  const { handle } = props;
  const [layouts, setLayouts] = useState<readonly SlideLayout[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const chosen = useRef<HTMLButtonElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    let alive = true;
    slidesLayouts(handle).then(
      (answer) => alive && setLayouts(answer.layouts),
      (e: unknown) => alive && setError(errorText(toWireError(e)))
    );
    return () => {
      alive = false;
    };
  }, [handle]);
  useEffect(() => chosen.current?.focus(), [layouts]);
  const preset =
    layouts?.find((l) => l.id === last.get(handle))?.id ?? layouts?.[1]?.id ?? layouts?.[0]?.id;
  const step = (e: React.KeyboardEvent<HTMLElement>) => {
    const by = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (by === 0) return;
    e.preventDefault();
    const buttons = [...e.currentTarget.querySelectorAll("button")];
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    buttons[(at + by + buttons.length) % buttons.length]?.focus();
  };
  return (
    <Modal
      role="dialog"
      label={props.title}
      initialFocus={close}
      onEscape={props.onClose}
      testId="slide-layouts"
    >
      <h2 className="kern-modal-title">{props.title}</h2>
      {error && (
        <p role="alert" className="kern-modal-error">
          The layouts could not be read: {error}
        </p>
      )}
      <ul className="kern-slide-layouts" onKeyDown={step}>
        {layouts?.map((layout) => (
          <li key={layout.id}>
            <button
              ref={layout.id === preset ? chosen : undefined}
              type="button"
              className="kern-button"
              onClick={() => {
                last.set(handle, layout.id);
                props.onPick(layout.id);
                props.onClose();
              }}
            >
              {layout.name}
            </button>
          </li>
        ))}
      </ul>
      <div className="kern-modal-actions">
        <button ref={close} type="button" className="kern-button" onClick={props.onClose}>
          Cancel
        </button>
      </div>
    </Modal>
  );
}
