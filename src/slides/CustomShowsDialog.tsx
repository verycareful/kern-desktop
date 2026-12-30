// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useState } from "react";
import {
  slidesAnimations,
  type CustomShow,
  type CustomShowOp,
  type SlideInfo,
  type SlidesHandle,
} from "../ipc";
import { Modal } from "../ops/Modal";
import { useRead } from "./rich/useRead";

// The deck's custom shows: named runs of its slides, in any order, each playable on its own.

const TITLE = "Custom shows";

interface Draft {
  /** The show being changed; null for a new one. */
  of: CustomShow | null;
  name: string;
  slides: number[];
}

export function CustomShowsDialog(props: {
  shows: readonly CustomShow[];
  slides: readonly SlideInfo[];
  readOnly: boolean;
  onEdit(op: CustomShowOp): void;
  onShow(id: number): void;
  onClose(): void;
}) {
  const [draft, setDraft] = useState<Draft | null>(null);

  const save = ({ of, name, slides }: Draft) => {
    const named = name.trim();
    if (!of) {
      props.onEdit({ type: "add", name: named, slides });
    } else {
      if (named !== of.name) props.onEdit({ type: "rename", id: of.id, name: named });
      if (slides.join() !== of.slides.join()) {
        props.onEdit({ type: "setSlides", id: of.id, slides });
      }
    }
    setDraft(null);
  };

  return (
    <Modal role="dialog" label={TITLE} onEscape={props.onClose} testId="custom-shows">
      <h2 className="kern-modal-title">{TITLE}</h2>
      {draft ? (
        <ShowEditor
          draft={draft}
          slides={props.slides}
          onChange={setDraft}
          onSave={() => save(draft)}
          onCancel={() => setDraft(null)}
        />
      ) : (
        <>
          {props.shows.length === 0 && <p>This presentation has no custom shows.</p>}
          <ul className="kern-custom-shows">
            {props.shows.map((show) => (
              <li key={show.id}>
                <span>{show.name}</span>
                <button
                  type="button"
                  className="kern-button"
                  aria-label={`Show ${show.name}`}
                  onClick={() => props.onShow(show.id)}
                >
                  Show
                </button>
                {!props.readOnly && (
                  <>
                    <button
                      type="button"
                      className="kern-button"
                      aria-label={`Edit ${show.name}`}
                      onClick={() =>
                        setDraft({ of: show, name: show.name, slides: [...show.slides] })
                      }
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className="kern-button"
                      aria-label={`Remove ${show.name}`}
                      onClick={() => props.onEdit({ type: "remove", id: show.id })}
                    >
                      Remove
                    </button>
                  </>
                )}
              </li>
            ))}
          </ul>
          <div className="kern-modal-actions">
            {!props.readOnly && (
              <button
                type="button"
                className="kern-button"
                onClick={() => setDraft({ of: null, name: "", slides: [] })}
              >
                New show
              </button>
            )}
            <button type="button" className="kern-button" onClick={props.onClose}>
              Close
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}

function ShowEditor(props: {
  draft: Draft;
  slides: readonly SlideInfo[];
  onChange(draft: Draft): void;
  onSave(): void;
  onCancel(): void;
}) {
  const { draft, slides, onChange } = props;
  const label = (id: number) => {
    const at = slides.findIndex((s) => s.id === id);
    return `slide ${at + 1}: ${slides[at]?.name ?? ""}`;
  };
  const chosen = (made: number[]) => onChange({ ...draft, slides: made });
  const swap = (a: number, b: number) => {
    const made = [...draft.slides];
    [made[a], made[b]] = [made[b]!, made[a]!];
    chosen(made);
  };
  const complete = draft.name.trim() !== "" && draft.slides.length > 0;

  const button = (name: string, text: string, onClick: () => void, disabled = false) => (
    <button
      type="button"
      className="kern-button"
      aria-label={name}
      disabled={disabled}
      onClick={onClick}
    >
      {text}
    </button>
  );

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (complete) props.onSave();
      }}
    >
      <label className="kern-modal-text">
        Name
        <input
          type="text"
          className="kern-modal-input"
          value={draft.name}
          onChange={(e) => onChange({ ...draft, name: e.target.value })}
        />
      </label>
      <h3>In this show</h3>
      <ol className="kern-custom-shows">
        {draft.slides.map((id, at) => (
          // A show may hold a slide more than once, so the place is part of the key.
          <li key={`${at}/${id}`}>
            <span>{label(id)}</span>
            {button(`Move ${label(id)} up`, "Up", () => swap(at, at - 1), at === 0)}
            {button(
              `Move ${label(id)} down`,
              "Down",
              () => swap(at, at + 1),
              at === draft.slides.length - 1
            )}
            {button(`Remove ${label(id)} from the show`, "Remove", () =>
              chosen(draft.slides.filter((_, i) => i !== at))
            )}
          </li>
        ))}
      </ol>
      <h3>Slides of the presentation</h3>
      <ul className="kern-custom-shows">
        {slides.map((s) => (
          <li key={s.id}>
            <span>{label(s.id)}</span>
            {button(`Add ${label(s.id)}`, "Add", () => chosen([...draft.slides, s.id]))}
          </li>
        ))}
      </ul>
      <div className="kern-modal-actions">
        <button type="submit" className="kern-button" disabled={!complete}>
          Save
        </button>
        <button type="button" className="kern-button" onClick={props.onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

/** The dialog on the deck's own shows, read again after each change. */
export function CustomShows(
  props: Omit<Parameters<typeof CustomShowsDialog>[0], "shows"> & {
    handle: SlidesHandle;
    /** Any slide of the deck; the engine answers the shows with a slide's animations. */
    slide: number;
    edits: number;
  }
) {
  const { handle, slide, edits, ...rest } = props;
  const read = useRead(`${handle}`, edits, () => slidesAnimations(handle, slide));
  return <CustomShowsDialog {...rest} shows={read.value?.customShows ?? []} />;
}
