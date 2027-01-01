// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useState } from "react";
import { join, pdfNew, toWireError, type WirePath } from "../ipc";
import { NameDialog } from "../ops/NameDialog";
import { extensionOf } from "./file-type";
import { MOST_NEW_PAGES, pageCount, PAPER_SIZES, type PaperId } from "./paper-sizes";

// A new PDF of blank pages in the folder: its name, the paper and how many pages. It is written
// only where nothing is.
export function NewPdfDialog(props: {
  folder: WirePath;
  onMade(path: WirePath): void;
  onCancel(): void;
}) {
  const [paper, setPaper] = useState<PaperId>("a4");
  const [sideways, setSideways] = useState(false);
  const [pages, setPages] = useState("1");
  const create = async (name: string) => {
    const count = pageCount(pages);
    if (count === null) {
      throw toWireError(`Give the number of pages, from 1 to ${MOST_NEW_PAGES}.`);
    }
    const full = extensionOf(name) === "pdf" ? name : `${name}.pdf`;
    const path = join(props.folder, full);
    const size = PAPER_SIZES.find((s) => s.id === paper)!;
    const [width, height] = sideways ? [size.height, size.width] : [size.width, size.height];
    await pdfNew(path, width, height, count);
    props.onMade(path);
  };

  return (
    <NameDialog
      title="New PDF"
      initial="New document.pdf"
      select={[0, "New document".length]}
      confirmLabel="Create"
      onSubmit={create}
      onCancel={props.onCancel}
    >
      <label className="kern-modal-text">
        Paper
        <select
          className="kern-modal-input"
          value={paper}
          onChange={(e) => setPaper(e.target.value as PaperId)}
        >
          {PAPER_SIZES.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
      </label>
      <label className="kern-modal-text">
        <input type="checkbox" checked={sideways} onChange={(e) => setSideways(e.target.checked)} />
        Landscape
      </label>
      <label className="kern-modal-text">
        Pages
        <input
          type="number"
          min={1}
          max={MOST_NEW_PAGES}
          className="kern-modal-input"
          value={pages}
          onChange={(e) => setPages(e.target.value)}
        />
      </label>
    </NameDialog>
  );
}
