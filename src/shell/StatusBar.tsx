// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { displayPath } from "../ipc";
import { encodingText, endingText, useDocStatus } from "../editor/doc-status";
import { useDocErrors } from "../editor/error-list";
import { useViewSettings } from "../files/view-settings";
import { useFolderStatus } from "../files/folder-status";
import { formatSize } from "../files/format";
import { usePdfView } from "../pdf/pdf-view";
import { pdfController } from "../pdf/pdf-controller";
import { useBookView } from "../epub/book-view";
import { slidesController } from "../slides/slides-controller";
import { useSlidesView } from "../slides/slides-view";
import { noticesShown, useOps } from "../ops/useOps";
import { activeTab, useTabs, isPlaceTab, tabTitle } from "../store/tabs";

const plural = (n: number, one: string, many: string) =>
  `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

// Along the bottom, the whole window wide. Item count and
// selection size come from the folder view of the tab (folder-status.ts);
// a document shows its cursor position, encoding and line ending (editor/
// doc-status.ts), its count of syntax errors (editor/error-list.ts), which opens the error list,
// and a dot while it has unsaved changes. The last file operation that ended
// with nothing to report leaves a short message here (ops/useOps.ts).
export function StatusBar() {
  const tab = useTabs((s) => activeTab(s));
  const counts = useFolderStatus((s) =>
    tab?.kind === "folder" || tab?.kind === "trash" ? s.byTab[tab.id] : undefined
  );
  const docStatus = useDocStatus((s) => (tab?.kind === "doc" ? s.byTab[tab.id] : undefined));
  const showErrors = useViewSettings((s) => s.showErrors);
  const errorCount = useDocErrors((s) =>
    tab?.kind === "doc" ? (s.byTab[tab.id]?.length ?? 0) : 0
  );
  const pdfView = usePdfView((s) =>
    tab?.kind === "doc" && tab.format === "pdf" ? s.byTab[tab.id] : undefined
  );
  const slidesView = useSlidesView((s) =>
    tab?.kind === "doc" && tab.format === "slides" ? s.byTab[tab.id] : undefined
  );
  const bookView = useBookView((s) =>
    tab?.kind === "doc" && tab.format === "epub" ? s.byTab[tab.id] : undefined
  );
  const notice = useOps((s) => s.notice);
  const earlier = useOps((s) => s.earlier);
  const place = !tab ? "" : isPlaceTab(tab) ? tabTitle(tab) : displayPath(tab.path);
  return (
    <footer className="kern-status" data-testid="status-bar">
      <span className="kern-status-path" title={place || undefined}>
        {place}
      </span>
      {counts && (
        <span data-testid="status-count">
          {plural(counts.items, "item", "items")}
          {counts.selected > 0 &&
            tab?.kind === "trash" &&
            ` \u00b7 ${counts.selected.toLocaleString("en-US")} selected`}
          {counts.selected > 0 &&
            tab?.kind !== "trash" &&
            ` \u00b7 ${plural(counts.selected, "selected", "selected")} \u00b7 ${formatSize(counts.selectedBytes)}` +
              (counts.selectedFolders > 0
                ? ` (${plural(counts.selectedFolders, "folder", "folders")} not counted)`
                : "")}
        </span>
      )}
      {tab?.kind === "doc" && docStatus && (
        <span className="kern-status-doc" data-testid="status-doc">
          <span data-testid="status-position">{`Ln ${docStatus.line}, Col ${docStatus.col}`}</span>
          <span data-testid="status-encoding">{encodingText(docStatus.bom)}</span>
          <span data-testid="status-ending">{endingText(docStatus.ending)}</span>
          {showErrors && errorCount > 0 && (
            <button
              type="button"
              className="kern-status-button"
              title="Show errors"
              data-testid="status-errors"
              onClick={() => {
                const errors = useDocErrors.getState();
                errors.setPanel(tab.id, !errors.panelOpen[tab.id]);
              }}
            >
              {plural(errorCount, "error", "errors")}
            </button>
          )}
        </span>
      )}
      {tab?.kind === "doc" && pdfView && pdfView.pages > 0 && (
        <span className="kern-status-doc" data-testid="status-pdf">
          <button
            type="button"
            className="kern-status-button"
            title="Go to page"
            data-testid="status-page"
            onClick={() => pdfController(tab.id)?.askGoToPage()}
          >
            {`${(pdfView.page + 1).toLocaleString("en-US")} / ${pdfView.pages.toLocaleString("en-US")}`}
          </button>
          {pdfView.zoom > 0 && (
            <span data-testid="status-zoom">{`${Math.round(pdfView.zoom * 100)}%`}</span>
          )}
        </span>
      )}
      {bookView && bookView.chapters > 0 && (
        <span className="kern-status-doc" data-testid="status-book">
          {`Chapter ${(bookView.chapter + 1).toLocaleString("en-US")} / ${bookView.chapters.toLocaleString("en-US")}`}
        </span>
      )}
      {tab?.kind === "doc" && slidesView && slidesView.slides > 0 && (
        <span className="kern-status-doc" data-testid="status-slides">
          <button
            type="button"
            className="kern-status-button"
            title="Go to slide"
            data-testid="status-slide"
            onClick={() => slidesController(tab.id)?.askGoToSlide()}
          >
            {`Slide ${(slidesView.slide + 1).toLocaleString("en-US")} / ${slidesView.slides.toLocaleString("en-US")}`}
          </button>
          {slidesView.zoom > 0 && (
            <span data-testid="status-zoom">{`${Math.round(slidesView.zoom * 100)}%`}</span>
          )}
        </span>
      )}
      {tab?.kind === "doc" && tab.dirty && (
        <span
          className="kern-dirty"
          role="img"
          aria-label="Unsaved changes"
          title="Unsaved changes"
          data-testid="status-dirty"
        />
      )}
      {notice && (
        <span role="status" data-testid="status-notice">
          {noticesShown({ notice, earlier }).map((n, i) => (
            <span key={n.id} className={n.again ? "kern-notice-again" : undefined}>
              {i > 0 && " "}
              {n.text}
            </span>
          ))}
        </span>
      )}
    </footer>
  );
}
