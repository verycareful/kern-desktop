// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useState } from "react";
import { epubClose, epubCreate, join, toWireError, type WirePath } from "../ipc";
import { editNewBook } from "../epub/book-view";
import { errorText } from "../ops/error-text";
import { NameDialog } from "../ops/NameDialog";
import { useOps } from "../ops/useOps";
import { extensionOf } from "./file-type";
import { useViewSettings } from "./view-settings";

// A new EPUB book in the folder: its file's name, title, author and language, with one empty
// chapter. It is written only where nothing is, and opens ready to type in.
export function NewBookDialog(props: {
  folder: WirePath;
  onMade(path: WirePath): void;
  onCancel(): void;
}) {
  const [title, setTitle] = useState("");
  const [author, setAuthor] = useState("");
  const [language, setLanguage] = useState(() => useViewSettings.getState().spellingLanguage);
  const create = async (name: string) => {
    const full = extensionOf(name) === "epub" ? name : `${name}.epub`;
    const path = join(props.folder, full);
    const made = await epubCreate({
      path,
      title: title.trim() || full.slice(0, -".epub".length),
      author: author.trim(),
      language: language.trim(),
      chapterTitle: "Chapter 1",
    });
    // The tab that opens the book opens it anew.
    epubClose(made.handle).catch((e: unknown) =>
      useOps.getState().notify(`${full} could not be closed: ${errorText(toWireError(e))}`)
    );
    editNewBook(path);
    props.onMade(path);
  };

  const field = (label: string, value: string, set: (value: string) => void, hint?: string) => (
    <label className="kern-modal-text">
      {label}
      <input
        type="text"
        className="kern-modal-input"
        value={value}
        placeholder={hint}
        onChange={(e) => set(e.target.value)}
      />
    </label>
  );
  return (
    <NameDialog
      title="New book"
      initial="New book.epub"
      select={[0, "New book".length]}
      confirmLabel="Create"
      onSubmit={create}
      onCancel={props.onCancel}
    >
      {field("Title", title, setTitle, "The file's name")}
      {field("Author", author, setAuthor)}
      {field("Language", language, setLanguage, "en-GB")}
    </NameDialog>
  );
}
