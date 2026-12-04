// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useRef } from "react";
import { Modal } from "../ops/Modal";
import type { Block, Inline, Item, Release } from "./convert";
import "./changelog.css";

// Releases' changes in a dialog: What's new after an update (WhatsNew.tsx) and About's row. The
// text is the changelog's own; a link shows its words and opens nothing.

const TITLE = "What's new in Kern";

// The day alone, so no time zone can move it. The time follows as the changelog writes it.
const DAY = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

function words(parts: readonly Inline[]) {
  return parts.map((part, i) => {
    if (part.kind === "text") return part.value;
    if (part.kind === "code") return <code key={i}>{part.value}</code>;
    return <strong key={i}>{words(part.children)}</strong>;
  });
}

function List(props: { items: readonly Item[] }) {
  return (
    <ul>
      {props.items.map((item, i) => (
        <li key={i}>
          {words(item.text)}
          {item.children.length > 0 && <List items={item.children} />}
        </li>
      ))}
    </ul>
  );
}

function BlockView(props: { block: Block }) {
  const { block } = props;
  if (block.kind === "list") return <List items={block.items} />;
  if (block.kind === "heading") return <h5>{words(block.text)}</h5>;
  return <p>{words(block.text)}</p>;
}

export function ReleasesDialog(props: { releases: readonly Release[]; close(): void }) {
  const closeButton = useRef<HTMLButtonElement>(null);
  return (
    <Modal
      role="dialog"
      label={TITLE}
      onEscape={props.close}
      initialFocus={closeButton}
      className="kern-releases-dialog"
      testId="releases-dialog"
    >
      <h2 className="kern-modal-title">{TITLE}</h2>
      {/* Focusable, so the arrow keys scroll it. */}
      <div className="kern-releases" tabIndex={0} aria-label="Changes">
        {props.releases.map((release) => (
          <section key={release.version}>
            <h3>
              {release.version} - {DAY.format(new Date(release.date))}, {release.time}
            </h3>
            {release.sections.map((section, i) => (
              <div key={i}>
                {section.title !== null && <h4>{section.title}</h4>}
                {section.blocks.map((block, j) => (
                  <BlockView key={j} block={block} />
                ))}
              </div>
            ))}
          </section>
        ))}
      </div>
      <div className="kern-modal-actions">
        <button ref={closeButton} type="button" className="kern-button" onClick={props.close}>
          Close
        </button>
      </div>
    </Modal>
  );
}
