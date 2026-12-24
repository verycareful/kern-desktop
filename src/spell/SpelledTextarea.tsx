// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import {
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type TextareaHTMLAttributes,
} from "react";
import type { WireMisspelling } from "../ipc";
import { shiftMarks } from "./shift-marks";
import { SpellMenu, type SpellMenuAt } from "./SpellMenu";
import {
  misspellings,
  SPELL_PAUSE_MS,
  SpellDocument,
  spellSections,
  useSpelling,
} from "./spelling";
import "./spell.css";

/** What of a text box's look decides where its words fall, copied onto the layer that marks them. */
const COPIED = [
  "fontFamily",
  "fontSize",
  "fontStyle",
  "fontWeight",
  "letterSpacing",
  "lineHeight",
  "textAlign",
  "textIndent",
  "textTransform",
  "wordSpacing",
  "paddingTop",
  "paddingRight",
  "paddingBottom",
  "paddingLeft",
  "borderTopWidth",
  "borderRightWidth",
  "borderBottomWidth",
  "borderLeftWidth",
] as const;

interface Checked {
  text: string;
  marks: WireMisspelling[];
}

// A text box with its unknown words underlined. A text box cannot draw under a part of its own
// text, so the underlines are those of the same text laid unseen over it. The right button or the
// menu key over such a word opens the spelling menu; anywhere else the box's own menu comes.
export function SpelledTextarea(
  props: Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "onChange" | "value" | "ref"> & {
    field: React.RefObject<HTMLTextAreaElement | null>;
    value: string;
    onValue(value: string): void;
  }
) {
  const { field, value, onValue, onKeyDown, ...box } = props;
  const document_ = useContext(SpellDocument);
  const { on, language, words, ignored } = useSpelling();
  const [checked, setChecked] = useState<Checked>({ text: "", marks: [] });
  const [menu, setMenu] = useState<SpellMenuAt | null>(null);
  const mirror = useRef<HTMLDivElement>(null);
  const latest = useRef(value);
  useLayoutEffect(() => {
    latest.current = value;
  });
  // A change of what counts as known is checked at once, a change of text when it rests.
  const settled = useRef<unknown>(null);

  useEffect(() => {
    if (!on) return;
    const asked = `${language}/${words.join(" ")}`;
    const wait = settled.current === asked ? SPELL_PAUSE_MS : 0;
    let current = true;
    const timer = setTimeout(() => {
      settled.current = asked;
      void misspellings(value, language, false).then((marks) => {
        if (current) setChecked({ text: value, marks });
      });
    }, wait);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [value, on, language, words]);

  const marks = on
    ? shiftMarks(checked.marks, checked.text, value).filter((m) => !ignored.has(m.word))
    : [];

  // The layer takes the box's place and look, and scrolls with it.
  const follow = () => {
    const from = field.current;
    const to = mirror.current;
    if (!from || !to) return;
    const look = getComputedStyle(from);
    for (const name of COPIED) to.style[name] = look[name];
    to.style.left = `${from.offsetLeft}px`;
    to.style.top = `${from.offsetTop}px`;
    to.style.width = `${from.offsetWidth}px`;
    to.style.height = `${from.offsetHeight}px`;
    to.scrollTop = from.scrollTop;
  };
  useLayoutEffect(follow);
  useEffect(() => {
    const from = field.current;
    if (!from || typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(follow);
    watch.observe(from);
    from.addEventListener("scroll", follow);
    return () => {
      watch.disconnect();
      from.removeEventListener("scroll", follow);
    };
    // `follow` reads only refs.
  }, [field]); // eslint-disable-line react-hooks/exhaustive-deps

  const open = (mark: WireMisspelling, x: number, y: number) => {
    void spellSections({
      word: mark.word,
      language,
      document: document_,
      replace: box.disabled || box.readOnly ? undefined : (text) => replace(mark, text),
    }).then((sections) => setMenu({ x, y, sections }));
  };

  const replace = (mark: WireMisspelling, text: string) => {
    const from = field.current;
    // The text may have changed under the open menu.
    if (!from || latest.current.slice(mark.from, mark.to) !== mark.word) return;
    from.focus();
    from.setSelectionRange(mark.from, mark.to);
    // Typed in as the browser's own edit, so that Ctrl+Z takes it back; where the browser has no
    // such command the value is set.
    if (!document.execCommand?.("insertText", false, text)) {
      onValue(latest.current.slice(0, mark.from) + text + latest.current.slice(mark.to));
    }
  };

  const markAtCaret = () => {
    const at = field.current?.selectionStart ?? -1;
    return marks.find((m) => m.from <= at && at <= m.to);
  };

  const markUnder = (x: number, y: number) =>
    marks.find((_, i) => {
      const drawn = mirror.current?.querySelectorAll<HTMLElement>(".kern-misspelled")[i];
      return [...(drawn?.getClientRects() ?? [])].some(
        (r) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom
      );
    });

  return (
    <>
      <textarea
        {...box}
        ref={field}
        spellCheck={false}
        value={value}
        onChange={(e) => onValue(e.target.value)}
        onKeyDown={(e) => {
          const asksMenu = e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey);
          const mark = asksMenu ? markAtCaret() : undefined;
          if (!mark) {
            onKeyDown?.(e);
            return;
          }
          e.preventDefault();
          const r = e.currentTarget.getBoundingClientRect();
          open(mark, r.left, r.bottom);
        }}
        onContextMenu={(e) => {
          const mark = markUnder(e.clientX, e.clientY);
          if (!mark) return;
          e.preventDefault();
          open(mark, e.clientX, e.clientY);
        }}
      />
      {marks.length > 0 && (
        <div ref={mirror} className="kern-spell-mirror" aria-hidden data-testid="spell-mirror">
          {marks.map((m, i) => (
            <span key={m.from}>
              {value.slice(i === 0 ? 0 : marks[i - 1]!.to, m.from)}
              <span className="kern-misspelled">{value.slice(m.from, m.to)}</span>
            </span>
          ))}
          {value.slice(marks[marks.length - 1]!.to)}
        </div>
      )}
      {menu && <SpellMenu at={menu} onClose={() => setMenu(null)} />}
    </>
  );
}
