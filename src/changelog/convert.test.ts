// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import changelog from "../../CHANGELOG.md?raw";
import { convertChangelog, type Block, type Inline, type Release } from "./convert";

const text = (value: string): Inline => ({ kind: "text", value });

const release = (body: string, header = "## [1.2.3.4] - 2026-12-01 21:23 (IST)") =>
  convertChangelog(`# Changelog\n\nPreamble.\n\n${header}\n\n${body}\n`)[0]!;

test("a_release_has_its_label_its_date_its_time_and_its_sections", () => {
  expect(release("### Added\n\n- One.\n\n### Fixed\n\n- Two.")).toEqual({
    version: "1.2.3.4",
    date: "2026-12-01",
    time: "21:23 IST",
    sections: [
      {
        title: "Added",
        blocks: [{ kind: "list", items: [{ text: [text("One.")], children: [] }] }],
      },
      {
        title: "Fixed",
        blocks: [{ kind: "list", items: [{ text: [text("Two.")], children: [] }] }],
      },
    ],
  });
});

test("tests_and_results_are_left_out", () => {
  const r = release("### Added\n\n- A.\n\n### Tests\n\n- T.\n\n### Results\n\n- 1 passed.");
  expect(r.sections.map((s) => s.title)).toEqual(["Added"]);
});

test("unreleased_is_left_out", () => {
  const all = convertChangelog(
    "## [Unreleased]\n\n### Added\n\n- Soon.\n\n## [1.0.0.0] - 2026-01-02 03:04 (UTC)\n\n### Added\n\n- Now.\n"
  );
  expect(all.map((r) => r.version)).toEqual(["1.0.0.0"]);
});

test("the_link_definitions_at_the_foot_are_left_out", () => {
  const r = release("### Added\n\n- A.\n\n[1.2.3.4]: https://example.org/compare/a...b");
  expect(r.sections).toHaveLength(1);
  expect(r.sections[0]!.blocks).toHaveLength(1);
});

test("a_bullet_holds_its_nested_bullets", () => {
  const blocks = release("### Added\n\n- Outer.\n  - Inner.\n  - Second.\n- Next.").sections[0]!
    .blocks;
  expect(blocks).toEqual([
    {
      kind: "list",
      items: [
        {
          text: [text("Outer.")],
          children: [
            { text: [text("Inner.")], children: [] },
            { text: [text("Second.")], children: [] },
          ],
        },
        { text: [text("Next.")], children: [] },
      ],
    },
  ]);
});

test("text_before_the_first_section_and_headings_inside_a_section_are_kept", () => {
  const r = release("The first release.\n\n### Added\n\n#### Shell\n\n- Tabs.");
  expect(r.sections[0]).toEqual({
    title: null,
    blocks: [{ kind: "paragraph", text: [text("The first release.")] }],
  });
  expect(r.sections[1]!.blocks[0]).toEqual({ kind: "heading", text: [text("Shell")] });
});

test("bold_code_and_links_are_converted_and_a_link_keeps_its_text_only", () => {
  const blocks = release(
    "### Fixed\n\n- **The `a*b` bug** ([#17](https://example.org/17)): gone, see `**x**`."
  ).sections[0]!.blocks;
  const item = (blocks[0] as Extract<Block, { kind: "list" }>).items[0]!;
  expect(item.text).toEqual([
    { kind: "strong", children: [text("The "), { kind: "code", value: "a*b" }, text(" bug")] },
    text(" ("),
    text("#17"),
    text("): gone, see "),
    { kind: "code", value: "**x**" },
    text("."),
  ]);
});

test.each([
  ["a table", "| a | b |"],
  ["a code fence", "```"],
  ["a quote", "> said"],
  ["a numbered list", "1. one"],
  ["a star bullet", "* one"],
  ["a third level of bullets", "- a\n  - b\n    - c"],
  ["a wrapped bullet", "- a\n  continued"],
  ["italics", "- an *emphatic* word"],
  ["an image", "- ![shot](x.png)"],
  ["an unclosed code span", "- a ` mark"],
  ["unclosed bold", "- **open"],
])("%s_fails_the_conversion", (_name, body) => {
  expect(() => release(`### Added\n\n${body}`)).toThrow(/CHANGELOG\.md line \d+/);
});

test("a_release_header_in_another_shape_fails", () => {
  expect(() => release("### Added\n\n- A.", "## [1.2.3.4]")).toThrow(/CHANGELOG\.md line \d+/);
});

const flat = (r: Release) => JSON.stringify(r);

test("the_repository_s_changelog_converts_with_every_release_in_order", () => {
  const all = convertChangelog(changelog);
  const headers = [...changelog.matchAll(/^## \[(\d+(?:\.\d+){3})\]/gm)].map((m) => m[1]);
  expect(all.map((r) => r.version)).toEqual(headers);
  for (const r of all) {
    expect(r.sections.map((s) => s.title)).not.toContain("Tests");
    expect(r.sections.map((s) => s.title)).not.toContain("Results");
  }
  expect(flat(all.find((r) => r.version === "0.2.1.1")!)).toContain(
    "The window stopped redrawing on AMD graphics"
  );
  expect(flat(all[all.length - 1]!)).toContain("Known limitations");
});
