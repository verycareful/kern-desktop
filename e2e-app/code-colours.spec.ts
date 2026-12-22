// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
//
// A code file is coloured and checked by kernkraft in the real app: its text opens there once, an
// edit is passed on, and the colours and the syntax errors that come back are those of the text as
// edited (src/editor/code-session.ts).

import { writeFileSync } from "node:fs";
import path from "node:path";
import { expect } from "@wdio/globals";
import {
  SHOWS_WITHIN_MS,
  focusWindow,
  freshAppPerTest,
  kern,
  only,
  waitForWindows,
} from "./support/app";
import { testDir } from "./support/world";

const TEXT = `// A comment.
fn main() {
    let name = "kern";
}
`;

/** The text of every mark of colour class `cls`. */
const marked = async (cls: string): Promise<string[]> =>
  (await browser.execute(
    (selector: string) =>
      Array.from(document.querySelectorAll(selector), (e) => e.textContent ?? ""),
    `.cm-content .tok-${cls}`
  )) as string[];

/** Waits until a mark of class `cls` holds `text`. */
const waitForMark = (cls: string, text: string) =>
  browser.waitUntil(async () => (await marked(cls)).includes(text), {
    timeout: SHOWS_WITHIN_MS,
    timeoutMsg: `nothing was coloured as ${cls} with the text ${text}`,
  });

describe("code colours", () => {
  freshAppPerTest();

  it("a_source_file_is_coloured_and_checked_and_follows_an_edit", async () => {
    const file = path.join(testDir("code-colours"), "main.rs");
    writeFileSync(file, TEXT);
    expect(kern([file]).status).toBe(0);
    const ws = await waitForWindows(
      (w) => w.some((x) => x.kind === "doc" && x.text.includes("fn main()")),
      "a document window showing the source file"
    );
    await focusWindow(only(ws, "doc").handle);
    await waitForMark("keyword", "fn");
    expect(await marked("keyword")).toContain("let");
    expect((await marked("comment")).join("")).toContain("// A comment.");
    expect((await marked("string")).join("")).toContain("kern");
    // The classes are styled: a keyword does not have the colour of plain text.
    const [keyword, plain] = (await browser.execute(() => {
      const colour = (selector: string) =>
        getComputedStyle(document.querySelector(selector)!).color;
      return [colour(".cm-content .tok-keyword"), colour(".cm-content")];
    })) as [string, string];
    expect(keyword).not.toBe(plain);

    // Typed above the rest: the new keyword is coloured, and those below keep their places.
    await (await browser.$(".cm-content")).click();
    await browser.keys(["Control", "Home"]);
    await browser.keys("const N: u8 = 1".split(""));
    await browser.keys("Enter");
    await waitForMark("keyword", "const");
    expect(await marked("keyword")).toEqual(expect.arrayContaining(["const", "fn", "let"]));
    // The semicolon it lacks is an error of the edited text.
    const errors = await browser.$('[data-testid="status-errors"]');
    await errors.waitForExist({ timeout: SHOWS_WITHIN_MS });
    expect(await errors.getText()).toBe("1 error");
  });
});
