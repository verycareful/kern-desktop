// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useState } from "react";
import {
  settingsGet,
  settingsSet,
  slidesComments,
  toWireError,
  type CommentOp,
  type SlideReply,
} from "../../ipc";
import { errorText } from "../../ops/error-text";
import { useOps } from "../../ops/useOps";
import { initialsOf, shownDate } from "./comment-text";
import type { RichProps } from "./RichViews";
import { useRead } from "./useRead";

/** What the writing box is for: a new comment, a reply to one, or changing one's text. */
type Writing = { to: "new" } | { to: "reply" | "edit"; comment: string };

export function CommentsPanel(props: RichProps) {
  const { handle, slide, edits, session, readOnly } = props;
  const read = useRead(`${handle}/${slide}`, edits, () => slidesComments(handle, slide));
  const stored = useRead("author", 0, async () => (await settingsGet()).author_name);
  const [renamed, setRenamed] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [name, setName] = useState("");
  const [writing, setWriting] = useState<Writing | null>(null);
  const [text, setText] = useState("");
  const author = renamed ?? stored.value ?? "";

  const send = async (op: CommentOp) =>
    (await session.send({ type: "comment", slide, op })) !== null;

  const start = (next: Writing, was = "") => {
    setWriting(next);
    setText(was);
  };

  const keepName = async () => {
    const kept = name.trim();
    if (kept === "") return;
    try {
      await settingsSet({ author_name: kept });
    } catch (e) {
      useOps.getState().notify(`Your name was not kept: ${errorText(toWireError(e))}`);
      return;
    }
    setRenamed(kept);
    setAsking(false);
  };

  const post = async () => {
    const said = text.trim();
    if (!writing || said === "") return;
    const by = { author, initials: initialsOf(author) };
    const op: CommentOp =
      writing.to === "new"
        ? { type: "add", text: said, ...by }
        : writing.to === "reply"
          ? { type: "reply", comment: writing.comment, text: said, ...by }
          : { type: "edit", comment: writing.comment, text: said };
    if (await send(op)) setWriting(null);
  };

  // A comment carries its writer's name, which is asked for the first time one is written.
  const needsName = asking || (author === "" && writing !== null && writing.to !== "edit");

  const box = needsName ? (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void keepName();
      }}
    >
      <label className="kern-modal-text">
        Your name, shown on your comments
        <input
          autoFocus
          className="kern-modal-input"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <button type="submit" className="kern-button" disabled={name.trim() === ""}>
        Keep name
      </button>
    </form>
  ) : (
    writing && (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void post();
        }}
      >
        <textarea
          autoFocus
          aria-label={writing.to === "reply" ? "Reply" : "Comment"}
          className="kern-modal-input"
          rows={3}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && e.ctrlKey) void post();
            if (e.key === "Escape") setWriting(null);
          }}
        />
        <button type="submit" className="kern-button" disabled={text.trim() === ""}>
          {writing.to === "edit" ? "Save" : writing.to === "reply" ? "Reply" : "Comment"}
        </button>
        <button type="button" className="kern-button" onClick={() => setWriting(null)}>
          Cancel
        </button>
      </form>
    )
  );

  const said = (c: SlideReply) => (
    <>
      <p className="kern-slide-comment-by">
        <strong>{c.author}</strong> <span>{shownDate(c.created)}</span>
      </p>
      <p className="kern-slide-comment-text">{c.text}</p>
    </>
  );

  const tools = (c: SlideReply) => (
    <>
      <button
        type="button"
        className="kern-button"
        onClick={() => start({ to: "edit", comment: c.id }, c.text)}
      >
        Edit
      </button>
      <button
        type="button"
        className="kern-button"
        onClick={() => void send({ type: "delete", comment: c.id })}
      >
        Delete
      </button>
    </>
  );

  return (
    <aside className="kern-slide-panel" aria-label="Comments">
      <div className="kern-slide-panel-head">
        <h2>Comments</h2>
        <button type="button" className="kern-button" onClick={props.onClose}>
          Close
        </button>
      </div>
      {read.error && <p role="alert">{read.error}</p>}
      {read.value?.comments.length === 0 && <p>This slide has no comments.</p>}
      <ul>
        {read.value?.comments.map((c) => (
          <li key={c.id} data-resolved={c.resolved || undefined}>
            {said(c)}
            {c.resolved && <p>Resolved</p>}
            <ul>
              {c.replies.map((r) => (
                <li key={r.id}>
                  {said(r)}
                  {!readOnly && tools(r)}
                </li>
              ))}
            </ul>
            {!readOnly && (
              <div>
                <button
                  type="button"
                  className="kern-button"
                  onClick={() => start({ to: "reply", comment: c.id })}
                >
                  Reply
                </button>
                {tools(c)}
                {read.value?.kind === "modern" && (
                  <button
                    type="button"
                    className="kern-button"
                    onClick={() =>
                      void send({ type: "resolve", comment: c.id, resolved: !c.resolved })
                    }
                  >
                    {c.resolved ? "Reopen" : "Resolve"}
                  </button>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
      {!readOnly && (
        <>
          {box}
          {!writing && !needsName && (
            <button type="button" className="kern-button" onClick={() => start({ to: "new" })}>
              New comment
            </button>
          )}
          {author !== "" && !asking && (
            <p>
              Commenting as {author}{" "}
              <button
                type="button"
                className="kern-button"
                onClick={() => {
                  setName(author);
                  setAsking(true);
                }}
              >
                Change name
              </button>
            </p>
          )}
        </>
      )}
    </aside>
  );
}
