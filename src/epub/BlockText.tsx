// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useLayoutEffect, useRef, type ElementType } from "react";
import type { BookRun } from "../ipc";

// The text of one block. It is built here from the engine's runs, node by node: the book's text
// is only ever put into text nodes, and its own markup never reaches the page. A link gets no
// address the page could follow; the book's address is kept beside it and followed only through
// the question BookPage asks.

function runNode(run: BookRun): Node {
  let node: Node = document.createTextNode(run.text);
  const wrap = (tag: string) => {
    const around = document.createElement(tag);
    around.append(node);
    node = around;
  };
  if (run.code) wrap("code");
  if (run.superscript) wrap("sup");
  if (run.subscript) wrap("sub");
  if (run.strike) wrap("s");
  if (run.underline) wrap("u");
  if (run.italic) wrap("em");
  if (run.bold) wrap("strong");
  if (run.link !== null) {
    const link = document.createElement("a");
    link.dataset.link = run.link;
    link.tabIndex = 0;
    link.setAttribute("role", "link");
    link.title = run.link;
    link.append(node);
    node = link;
  }
  return node;
}

export function BlockText(props: {
  as: ElementType;
  /** The block's number in its chapter. */
  index: number;
  runs: readonly BookRun[];
  /** Null where the text decides its direction. */
  rtl: boolean | null;
  editable: boolean;
}) {
  const { as: Tag, index, runs, rtl, editable } = props;
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    ref.current!.replaceChildren(...runs.map(runNode));
  }, [runs]);
  return (
    <Tag
      ref={ref}
      contentEditable={editable ? "plaintext-only" : undefined}
      spellCheck={false}
      data-block={index}
      dir={rtl === null ? "auto" : rtl ? "rtl" : "ltr"}
    />
  );
}
