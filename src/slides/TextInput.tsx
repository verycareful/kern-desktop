// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useEffect, useLayoutEffect, useRef } from "react";
import type { Point } from "../ipc";
import { SLIDE_KEYS_ATTR } from "../keys/file-keys";
import { isEditable } from "../keys/text-selection";
import { isArrow } from "./object-model";
import type { TextSession, TextView } from "./text-session";

// Takes the keys of a slide: a text area nobody sees, which the desktop's input method writes to.
// What is typed, composed or pasted is handed to the session and taken out of the area at once, so
// the area never holds the text of the slide; the caret and the selection are drawn from the
// engine's answers. It stands where the caret is, so that the input method's window opens there.

const MOVES = {
  ArrowLeft: ["clusterBack", "wordBack"],
  ArrowRight: ["clusterForward", "wordForward"],
  Home: ["lineStart", null],
  End: ["lineEnd", null],
} as const;

/** A control character the engine takes: only a tab and a newline. */
// eslint-disable-next-line no-control-regex
const NOT_TEXT = /[\u0000-\u0008\u000c\u000e-\u001f\u007f]/g;

export function TextInput(props: {
  session: TextSession;
  view: TextView;
  /** The caret's foot on the stage, in CSS pixels; null where none is drawn. */
  at: Point | null;
}) {
  const { session, view, at } = props;
  const area = useRef<HTMLTextAreaElement>(null);
  const composing = useRef(false);
  const kind = view.selection.kind;
  // Anything picked takes the keys, unless they are in a field: a match that find and replace
  // selects must leave Enter to its bar.
  useLayoutEffect(() => {
    if (kind === "none" || isEditable(document.activeElement)) return;
    area.current?.focus({ preventScroll: true });
  }, [kind, view.selection]);
  useEffect(() => () => session.commit(), [session]);

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // The keys an input method is using are its own (229 is what WebKit gives them).
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.metaKey) return;
    // Alt with a side arrow turns a picked object; every other Alt key is the action table's.
    const side = e.key === "ArrowLeft" || e.key === "ArrowRight";
    if (e.altKey && !(view.selection.kind === "object" && side && !e.ctrlKey && !e.shiftKey))
      return;
    const text = view.selection.kind === "text";
    // With nothing picked, the keys stay the slide's and the action table's.
    const object = view.selection.kind === "object";
    const ctrl = e.ctrlKey;
    const shift = e.shiftKey;
    if (e.altKey) {
      session.rotate(e.key === "ArrowLeft" ? -1 : 1);
    } else if (text && e.key in MOVES) {
      const [plain, word] = MOVES[e.key as keyof typeof MOVES];
      if (ctrl && (e.key === "Home" || e.key === "End")) {
        session.moveBody(e.key === "End", shift);
      } else {
        session.move(ctrl && word ? word : plain, shift);
      }
    } else if (text && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      if (ctrl) session.moveParagraph(e.key === "ArrowUp" ? -1 : 1, shift);
      else session.move(e.key === "ArrowUp" ? "lineUp" : "lineDown", shift);
    } else if (object && isArrow(e.key)) {
      session.nudge(e.key, ctrl, shift);
    } else if (object && (e.key === "Backspace" || e.key === "Delete")) {
      session.remove();
    } else if (e.key === "Backspace" || e.key === "Delete") {
      session.erase(e.key === "Delete", ctrl);
    } else if (e.key === "Enter" && !ctrl) {
      session.newLine(shift);
    } else if (e.key === "Tab" && !ctrl) {
      session.tab(shift);
    } else if (e.key === "Escape") {
      session.escape();
    } else if (ctrl && !shift && e.key.toLowerCase() === "a") {
      if (text) session.selectAll();
      else session.selectObjects();
    } else if (object && ctrl && !shift && e.key.toLowerCase() === "c") {
      session.copyObjects();
    } else if (object && ctrl && !shift && e.key.toLowerCase() === "x") {
      session.cutObjects();
    } else if (object && ctrl && !shift && e.key.toLowerCase() === "d") {
      session.duplicate();
    } else if (
      !text &&
      ctrl &&
      !shift &&
      e.key.toLowerCase() === "v" &&
      session.canPasteObjects()
    ) {
      // With no object copied, the key is left to paste the clipboard's text.
      session.pasteObjects();
    } else if (object && ctrl && e.key.toLowerCase() === "g") {
      if (shift) session.ungroup();
      else session.group();
    } else {
      // Typing arrives as input, and the other shortcuts are the action table's.
      return;
    }
    e.preventDefault();
    e.stopPropagation();
  };

  const take = () => {
    const el = area.current;
    if (!el) return "";
    const value = el.value;
    el.value = "";
    return value;
  };

  const onInput = (e: React.FormEvent<HTMLTextAreaElement>) => {
    const native = e.nativeEvent as InputEvent;
    // What an input method writes is taken from its composition events instead.
    if (composing.current || native.isComposing || /Composition/.test(native.inputType ?? "")) {
      if (!composing.current) take();
      return;
    }
    session.type(take().replace(NOT_TEXT, ""));
  };

  const copy = (e: React.ClipboardEvent) => {
    e.preventDefault();
    const text = session.selectedText();
    if (text) e.clipboardData.setData("text/plain", text);
    return text;
  };

  return (
    <textarea
      ref={area}
      className="kern-slide-input"
      aria-label="Slide text"
      data-testid="slide-input"
      {...{ [SLIDE_KEYS_ATTR]: true }}
      spellCheck={false}
      autoCapitalize="off"
      autoCorrect="off"
      rows={1}
      style={at ? { left: at[0], top: at[1] } : undefined}
      onKeyDown={onKeyDown}
      onInput={onInput}
      onCompositionStart={() => {
        composing.current = true;
      }}
      onCompositionUpdate={(e) => session.compose(e.data)}
      onCompositionEnd={(e) => {
        composing.current = false;
        session.compose(e.data);
        session.commit();
        take();
      }}
      onCopy={copy}
      onCut={(e) => {
        if (copy(e)) session.cut();
      }}
      onPaste={(e) => {
        e.preventDefault();
        const text = e.clipboardData.getData("text/plain");
        // With no text there, what the clipboard may hold for a slide is a picture.
        if (text === "") session.pastePicture();
        else session.paste(text.replace(/\r\n?/g, "\n").replace(NOT_TEXT, ""));
      }}
    />
  );
}
