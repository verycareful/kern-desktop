// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

// CHANGELOG.md as data, for What's new. It runs when Kern is built (vite.config.ts), so the
// application holds no Markdown parser. It knows the Markdown the changelog uses: release and
// section headings, paragraphs, bullets one level deep and in them bold, code spans and links (a
// link keeps its text only). Anything else fails the build: nothing is dropped in silence.
// The `Tests` and `Results` sections and `[Unreleased]` are left out on purpose.

export type Inline =
  | { kind: "text"; value: string }
  | { kind: "code"; value: string }
  | { kind: "strong"; children: Inline[] };

export interface Item {
  text: Inline[];
  children: Item[];
}

export type Block =
  | { kind: "paragraph"; text: Inline[] }
  | { kind: "heading"; text: Inline[] }
  | { kind: "list"; items: Item[] };

export interface Section {
  /** The section's heading; null for text before a release's first one. */
  title: string | null;
  blocks: Block[];
}

export interface Release {
  version: string;
  /** The day it was cut, YYYY-MM-DD. */
  date: string;
  /** The time it was cut and its time zone, as the changelog writes them: `19:15 IST`. */
  time: string;
  sections: Section[];
}

const DROPPED_SECTIONS = new Set(["Tests", "Results"]);
const RELEASE = /^## \[(\d+\.\d+\.\d+\.\d+)\] - (\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}) \(([A-Z]+)\)$/;
const NUMBERED_LABEL = /^## \[\d+(\.\d+){3}\]/;
const LINK_DEFINITION = /^\[[^\]]+\]: \S+$/;
const LINK = /^\[([^\]]*)\]\([^()\s]*\)/;
const ITALIC = /^\*[^*\s](?:[^*]*[^*\s])?\*(?!\w)/;
const UNKNOWN_BLOCK = /^(\||```|~~~|>|\d+\. |\* |\+ |<)/;

/** Where the closing `**` of bold text starting at `from` is, code spans skipped; -1 if none. */
function closingStrong(source: string, from: number): number {
  for (let i = from; i < source.length; i++) {
    if (source[i] === "`") {
      const end = source.indexOf("`", i + 1);
      if (end < 0) return -1;
      i = end;
    } else if (source.startsWith("**", i)) {
      return i;
    }
  }
  return -1;
}

function inline(source: string, fail: (why: string) => never): Inline[] {
  const out: Inline[] = [];
  let plain = "";
  const flush = () => {
    if (plain) out.push({ kind: "text", value: plain });
    plain = "";
  };
  let i = 0;
  while (i < source.length) {
    const rest = source.slice(i);
    const link = LINK.exec(rest);
    if (rest.startsWith("`")) {
      const end = source.indexOf("`", i + 1);
      if (end < 0) fail("a code span is not closed");
      flush();
      out.push({ kind: "code", value: source.slice(i + 1, end) });
      i = end + 1;
    } else if (rest.startsWith("**")) {
      const end = closingStrong(source, i + 2);
      if (end < 0) fail("bold text is not closed");
      flush();
      out.push({ kind: "strong", children: inline(source.slice(i + 2, end), fail) });
      i = end + 2;
    } else if (rest.startsWith("![")) {
      fail("an image");
    } else if (link) {
      flush();
      out.push(...inline(link[1]!, fail));
      i += link[0].length;
    } else if (ITALIC.test(rest) && !/\w/.test(source[i - 1] ?? "")) {
      fail("italic text");
    } else {
      plain += source[i];
      i += 1;
    }
  }
  flush();
  return out;
}

export function convertChangelog(markdown: string): Release[] {
  const releases: Release[] = [];
  let release: Release | null = null;
  let section: Section | null = null;
  let dropping = false;
  // The list the next bullet joins, and the paragraph the next plain line continues.
  let items: Item[] | null = null;
  let paragraph: string[] = [];
  let paragraphLine = 0;

  const failAt =
    (line: number) =>
    (why: string): never => {
      throw new Error(`CHANGELOG.md line ${line}: ${why}`);
    };
  const current = (): Section => {
    if (!section) {
      section = { title: null, blocks: [] };
      release!.sections.push(section);
    }
    return section;
  };
  const endParagraph = () => {
    if (paragraph.length === 0) return;
    const text = inline(paragraph.join(" "), failAt(paragraphLine));
    current().blocks.push({ kind: "paragraph", text });
    paragraph = [];
  };
  const endBlocks = () => {
    endParagraph();
    items = null;
  };

  markdown.split(/\r?\n/).forEach((line, index) => {
    const number = index + 1;
    const fail: (why: string) => never = failAt(number);
    if (line.startsWith("## ")) {
      endBlocks();
      section = null;
      dropping = false;
      const header = RELEASE.exec(line);
      if (!header && NUMBERED_LABEL.test(line)) fail("a release heading in an unknown shape");
      release = header
        ? {
            version: header[1]!,
            date: header[2]!,
            time: `${header[3]!} ${header[4]!}`,
            sections: [],
          }
        : null;
      if (release) releases.push(release);
      return;
    }
    if (!release) return;
    if (line.trim() === "" || LINK_DEFINITION.test(line)) {
      endBlocks();
      return;
    }
    if (line.startsWith("### ")) {
      endBlocks();
      const title = line.slice(4).trim();
      dropping = DROPPED_SECTIONS.has(title);
      section = dropping ? null : { title, blocks: [] };
      if (section) release.sections.push(section);
      return;
    }
    if (dropping) return;
    if (line.startsWith("#### ")) {
      endBlocks();
      current().blocks.push({ kind: "heading", text: inline(line.slice(5).trim(), fail) });
      return;
    }
    const bullet = /^( {2})?- (.*)$/.exec(line);
    if (bullet) {
      endParagraph();
      const item: Item = { text: inline(bullet[2]!, fail), children: [] };
      if (bullet[1]) {
        const list = items as Item[] | null;
        const parent = list?.[list.length - 1];
        if (!parent) fail("a nested bullet with no bullet above it");
        parent.children.push(item);
      } else {
        if (!items) {
          items = [];
          current().blocks.push({ kind: "list", items });
        }
        items.push(item);
      }
      return;
    }
    if (line.startsWith(" ") || line.startsWith("#") || UNKNOWN_BLOCK.test(line)) {
      fail("Markdown that What's new cannot show");
    }
    if (items) fail("a line that continues a bullet");
    if (paragraph.length === 0) paragraphLine = number;
    paragraph.push(line);
  });
  endBlocks();
  return releases;
}
