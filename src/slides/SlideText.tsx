// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { LINE_BREAK, type DiagramItem } from "../ipc";
import type { Spoken } from "./slide-text";

function Items({ items }: { items: readonly DiagramItem[] }) {
  return (
    <ul>
      {items.map((item) => (
        <li key={item.id}>
          {item.text.split(LINE_BREAK).join(" ")}
          {item.children.length > 0 && <Items items={item.children} />}
        </li>
      ))}
    </ul>
  );
}

function One({ one }: { one: Spoken }) {
  switch (one.type) {
    case "text":
      return one.paragraphs.map((text, i) => <p key={i}>{text}</p>);
    case "table":
      return (
        <table>
          <tbody>
            {one.rows.map((row, r) => (
              <tr key={r}>
                {row.map((cell, c) => (
                  <td key={c}>{cell}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      );
    case "list":
      return <Items items={one.items} />;
    case "failed":
      return <p>The text of this object could not be read: {one.reason}</p>;
  }
}

/** A layer's words, in the page for a screen reader and not seen. */
export function SlideText({ spoken }: { spoken: readonly Spoken[] }) {
  if (spoken.length === 0) return null;
  return (
    <div className="kern-visually-hidden">
      {spoken.map((one, i) => (
        <One key={i} one={one} />
      ))}
    </div>
  );
}
