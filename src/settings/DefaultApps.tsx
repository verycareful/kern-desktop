// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { ChevronRight } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  defaultAppsOverview,
  defaultAppsReplaced,
  defaultAppsSetGroup,
  defaultAppsSetType,
  defaultAppsTypes,
  fm1Status,
  toWireError,
  type DefaultAppsChanged,
  type DefaultAppsGroup,
  type DefaultAppsOverview,
  type DefaultAppsSlot,
  type DefaultAppsTypes,
  type Fm1Status,
  type UnreadableList,
} from "../ipc";
import { errorText } from "../ops/error-text";
import { Modal } from "../ops/Modal";
import { AT_ONCE } from "./at-once";
import { Group, Row, RowButton } from "./settings-ui";

// Files, Default apps: which application opens folders, PDFs, presentations, text and code
// files, and any single type (default_apps.rs). A choice is a change to the system's defaults, not a setting:
// it happens when it is made, not at Save.

const MIXED = "mixed";
const NONE = "";

const said = (what: string, e: unknown) => `${what}: ${errorText(toWireError(e))}`;

const notTaken = (mimes: string[]) =>
  mimes.length === 0
    ? null
    : `Another default still stands for: ${mimes.join(", ")}. A list your desktop keeps may outrank the choice.`;

/** What a change of defaults leaves to say: the types it did not take, and the service file. */
const leftOver = (done: DefaultAppsChanged) =>
  [notTaken(done.not_taken), done.fm_service && `${done.fm_service.message}.`]
    .filter(Boolean)
    .join(" ") || null;

function Unread(props: { lists: readonly UnreadableList[] | undefined }) {
  return props.lists?.map(({ why, own }) => (
    <p key={why} role="alert" className="kern-modal-error">
      {why}. What is shown here leaves that file out
      {own ? ", and no default can be changed until it is mended." : "."}
    </p>
  ));
}

const GROUPS: readonly {
  group: DefaultAppsGroup;
  row: "default_folders" | "default_pdf" | "default_slides" | "default_books" | "default_text";
  label: string;
  note: string;
}[] = [
  {
    group: "folders",
    row: "default_folders",
    label: "Folders",
    note: "What opens a folder. With Kern chosen, other programs can start Kern to show a folder.",
  },
  { group: "pdf", row: "default_pdf", label: "PDF documents", note: "What opens a PDF." },
  {
    group: "slides",
    row: "default_slides",
    label: "Presentations",
    note: "What opens a PowerPoint presentation, show or template, old .ppt files included.",
  },
  { group: "books", row: "default_books", label: "Books", note: "What opens an EPUB book." },
  {
    group: "text",
    row: "default_text",
    label: "Text and code files",
    note: "Every text and code file Kern opens. Web pages and the like are under Single file types.",
  },
];

function busSentence(bus: Fm1Status): string {
  if (bus.owned) return "Kern answers other programs' requests to show folders (FileManager1).";
  const who = bus.owner ? `${bus.owner} answers them` : "nothing answers them";
  const why = bus.reason ? ` (${bus.reason})` : "";
  return `Kern does not answer other programs' requests to show folders; ${who}${why}.`;
}

function AppSelect(props: {
  label: string;
  slot: DefaultAppsSlot | undefined;
  busy: boolean;
  choose(id: string): void;
}) {
  const { slot } = props;
  const value = !slot ? NONE : slot.mixed ? MIXED : (slot.current?.id ?? NONE);
  return (
    <select
      className="kern-modal-input kern-settings-app"
      aria-label={props.label}
      disabled={!slot || props.busy}
      value={value}
      onChange={(e) => props.choose(e.target.value)}
    >
      {value === MIXED && (
        <option value={MIXED} disabled>
          Mixed
        </option>
      )}
      {value === NONE && (
        <option value={NONE} disabled>
          None
        </option>
      )}
      {slot?.choices.map((app) => (
        <option key={app.id} value={app.id}>
          {app.name}
        </option>
      ))}
    </select>
  );
}

function SingleTypes(props: { close(): void }) {
  const [types, setTypes] = useState<DefaultAppsTypes | null>(null);
  const [filter, setFilter] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const field = useRef<HTMLInputElement>(null);

  const load = useCallback(
    () =>
      defaultAppsTypes().then(setTypes, (e: unknown) =>
        setError(said("The file types could not be listed", e))
      ),
    []
  );
  useEffect(() => void load(), [load]);

  const choose = async (mime: string, id: string) => {
    setBusy(true);
    setError(null);
    try {
      const done = await defaultAppsSetType(mime, id);
      setError(leftOver(done));
      await load();
    } catch (e) {
      setError(said(`The default for ${mime} could not be changed`, e));
    } finally {
      setBusy(false);
    }
  };

  const wanted = filter.trim().toLowerCase();
  const rows = types?.rows.filter((r) => r.mime.toLowerCase().includes(wanted)) ?? [];
  const name = (id: string) => types?.apps.find((a) => a.id === id)?.name ?? id;

  return (
    <Modal
      role="dialog"
      label="Single file types"
      onEscape={props.close}
      initialFocus={field}
      className="kern-modal-wide"
      testId="single-types-dialog"
    >
      <h2 className="kern-modal-title">Single file types</h2>
      <p className="kern-settings-hint">{AT_ONCE}</p>
      <input
        ref={field}
        type="search"
        className="kern-modal-input"
        aria-label="Filter file types"
        placeholder="Filter file types"
        spellCheck={false}
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
      />
      <Unread lists={types?.unreadable} />
      {error && (
        <p role="alert" className="kern-modal-error">
          {error}
        </p>
      )}
      <ul className="kern-settings-types">
        {rows.map((row) => (
          <li key={row.mime}>
            <span>
              {row.mime}
              {!row.handled && <small>Usually opened by another app</small>}
            </span>
            <select
              className="kern-modal-input kern-settings-app"
              aria-label={row.mime}
              disabled={busy}
              value={row.current ?? NONE}
              onChange={(e) => void choose(row.mime, e.target.value)}
            >
              {row.current === null && (
                <option value={NONE} disabled>
                  None
                </option>
              )}
              {row.choices.map((id) => (
                <option key={id} value={id}>
                  {name(id)}
                </option>
              ))}
            </select>
          </li>
        ))}
      </ul>
      <div className="kern-modal-actions">
        <button type="button" className="kern-button" onClick={props.close}>
          Close
        </button>
      </div>
    </Modal>
  );
}

export function DefaultApps() {
  const [overview, setOverview] = useState<DefaultAppsOverview | null>(null);
  const [bus, setBus] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState<{ id: string; count: number } | null>(null);
  const [single, setSingle] = useState(false);
  const cancel = useRef<HTMLButtonElement>(null);

  const load = useCallback(
    () =>
      defaultAppsOverview().then(setOverview, (e: unknown) =>
        setError(said("The default applications could not be found out", e))
      ),
    []
  );
  useEffect(() => {
    void load();
    let live = true;
    fm1Status().then(
      (value) => live && setBus(busSentence(value)),
      (e: unknown) =>
        live && setBus(said("Whether Kern answers requests to show folders is unknown", e))
    );
    return () => {
      live = false;
    };
  }, [load]);

  const apply = async (group: DefaultAppsGroup, id: string) => {
    setBusy(true);
    setError(null);
    try {
      const done = await defaultAppsSetGroup(group, id);
      setError(leftOver(done));
      await load();
    } catch (e) {
      setError(said("The default could not be changed", e));
    } finally {
      setBusy(false);
    }
  };

  // Text and presentations are many types at once, so choices a change would replace are asked
  // about first.
  const choose = async (group: DefaultAppsGroup, id: string) => {
    if (group !== "text" && group !== "slides") return apply(group, id);
    setError(null);
    try {
      const count = await defaultAppsReplaced(group, id);
      if (count > 0) setAsking({ id, count });
      else await apply(group, id);
    } catch (e) {
      setError(said("The default could not be changed", e));
    }
  };

  return (
    <>
      <Unread lists={overview?.unreadable} />
      <Group
        rows={[
          "default_folders",
          "default_pdf",
          "default_slides",
          "default_books",
          "default_text",
          "default_types",
        ]}
        atOnce
      >
        {GROUPS.map(({ group, row, label, note }) => (
          <Row
            key={row}
            id={row}
            note={
              group === "folders" ? (
                <>
                  {note} <span data-testid="fm1-status">{bus}</span>
                </>
              ) : (
                note
              )
            }
          >
            <AppSelect
              label={label}
              slot={overview?.[group]}
              busy={busy}
              choose={(id) => void choose(group, id)}
            />
          </Row>
        ))}
        <RowButton
          id="default_types"
          note="Choose an application for one kind of file."
          trail={<ChevronRight size={16} aria-hidden />}
          onPress={() => setSingle(true)}
        />
      </Group>
      {error && (
        <p role="alert" className="kern-modal-error">
          {error}
        </p>
      )}
      {asking && (
        <Modal
          role="alertdialog"
          label="Replace other choices?"
          onEscape={() => setAsking(null)}
          initialFocus={cancel}
        >
          <h2 className="kern-modal-title">Replace other choices?</h2>
          <p className="kern-modal-text">
            {asking.count === 1
              ? "1 file type has another application chosen. Replace that choice?"
              : `${asking.count} file types have another application chosen. Replace those choices?`}
          </p>
          <div className="kern-modal-actions">
            <button
              ref={cancel}
              type="button"
              className="kern-button"
              onClick={() => setAsking(null)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="kern-button"
              onClick={() => {
                const { id } = asking;
                setAsking(null);
                void apply("text", id);
              }}
            >
              Replace
            </button>
          </div>
        </Modal>
      )}
      {single && (
        <SingleTypes
          close={() => {
            setSingle(false);
            void load();
          }}
        />
      )}
    </>
  );
}
