// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import type { WirePath } from "../ipc";

const ipc = vi.hoisted(() => ({ epubCreate: vi.fn(), epubClose: vi.fn(), pdfNew: vi.fn() }));
vi.mock("../ipc", async (orig) => ({ ...(await orig<typeof import("../ipc")>()), ...ipc }));

import { takeNewBook } from "../epub/book-view";
import { NewBookDialog } from "./NewBookDialog";
import { NewPdfDialog } from "./NewPdfDialog";
import { useViewSettings } from "./view-settings";

const FOLDER: WirePath = { k: "Utf8", v: "/home/a" };
const made = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  useViewSettings.setState({ spellingLanguage: "en-GB" });
  ipc.epubCreate.mockResolvedValue({ handle: 9 });
  ipc.epubClose.mockResolvedValue({ closed: true });
  ipc.pdfNew.mockResolvedValue({});
});

const fill = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const create = () =>
  act(async () => void fireEvent.click(screen.getByRole("button", { name: "Create" })));

test("new_epub_opens_for_editing", async () => {
  render(<NewBookDialog folder={FOLDER} onMade={made} onCancel={vi.fn()} />);
  fill("Name", "tales");
  fill("Author", " A. Writer ");
  await create();
  const path = { k: "Utf8", v: "/home/a/tales.epub" };
  expect(ipc.epubCreate).toHaveBeenCalledWith({
    path,
    title: "tales",
    author: "A. Writer",
    language: "en-GB",
    chapterTitle: "Chapter 1",
  });
  // The tab opens it anew, and once, ready to type in.
  expect(ipc.epubClose).toHaveBeenCalledWith(9);
  expect(made).toHaveBeenCalledWith(path);
  expect(takeNewBook(path as WirePath)).toBe(true);
  expect(takeNewBook(path as WirePath)).toBe(false);
});

test("a_book_over_a_file_that_is_there_is_refused_in_the_dialog", async () => {
  ipc.epubCreate.mockRejectedValue({ kind: "Refused", message: "tales.epub already exists" });
  render(<NewBookDialog folder={FOLDER} onMade={made} onCancel={vi.fn()} />);
  fill("Name", "tales.epub");
  await create();
  expect(screen.getByRole("alert").textContent).toContain("already exists");
  expect(made).not.toHaveBeenCalled();
});

test("a_new_pdf_takes_the_paper_and_the_number_of_pages", async () => {
  render(<NewPdfDialog folder={FOLDER} onMade={made} onCancel={vi.fn()} />);
  fill("Name", "notes");
  fill("Paper", "letter");
  fireEvent.click(screen.getByLabelText("Landscape"));
  fill("Pages", "3");
  await create();
  const path = { k: "Utf8", v: "/home/a/notes.pdf" };
  expect(ipc.pdfNew).toHaveBeenCalledWith(path, 792, 612, 3);
  expect(made).toHaveBeenCalledWith(path);
});

test("a_new_pdf_needs_a_number_of_pages", async () => {
  render(<NewPdfDialog folder={FOLDER} onMade={made} onCancel={vi.fn()} />);
  fill("Pages", "0");
  await create();
  expect(ipc.pdfNew).not.toHaveBeenCalled();
  expect(screen.getByRole("alert").textContent).toContain("number of pages");
});
