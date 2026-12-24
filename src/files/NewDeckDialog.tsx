// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useEffect, useState } from "react";
import { join, slidesNew, slidesThemes, toWireError, type SlideTheme, type WirePath } from "../ipc";
import { editErrorText } from "../ops/edit-error";
import { NameDialog } from "../ops/NameDialog";
import { isDeckPath } from "../slides/deck-kind";

/** The slide sizes offered, in points: PowerPoint's widescreen and standard. */
const SIZES = [
  { id: "wide", label: "Widescreen (16:9)", width: 960, height: 540 },
  { id: "standard", label: "Standard (4:3)", width: 720, height: 540 },
] as const;

/** How many of a theme's colours are shown beside its name: the backgrounds and accents. */
const SWATCHES = 8;

// A new presentation in the folder: its name, a theme and the shape of the slides. The engine
// writes it only where nothing is.
export function NewDeckDialog(props: {
  folder: WirePath;
  onMade(path: WirePath): void;
  onCancel(): void;
}) {
  const [themes, setThemes] = useState<readonly SlideTheme[]>([]);
  const [theme, setTheme] = useState<string | null>(null);
  const [size, setSize] = useState<(typeof SIZES)[number]["id"]>("wide");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    slidesThemes().then(
      (answer) => {
        if (!alive) return;
        setThemes(answer.themes);
        setTheme(answer.themes[0]?.name ?? null);
      },
      (e: unknown) => alive && setError(editErrorText(toWireError(e)))
    );
    return () => {
      alive = false;
    };
  }, []);

  const create = async (name: string) => {
    if (theme === null) throw toWireError("The themes are not read yet.");
    const typed = join(props.folder, name);
    const path = isDeckPath(typed) ? typed : join(props.folder, `${name}.pptx`);
    const { width, height } = SIZES.find((s) => s.id === size)!;
    await slidesNew(path, theme, width, height);
    props.onMade(path);
  };

  return (
    <NameDialog
      title="New presentation"
      initial="New presentation.pptx"
      select={[0, "New presentation".length]}
      confirmLabel="Create"
      onSubmit={create}
      onCancel={props.onCancel}
    >
      {error && (
        <p role="alert" className="kern-modal-error">
          The themes could not be read: {error}
        </p>
      )}
      <fieldset className="kern-new-deck-themes">
        <legend>Theme</legend>
        {themes.map((t) => (
          <label key={t.name}>
            <input
              type="radio"
              name="theme"
              checked={theme === t.name}
              onChange={() => setTheme(t.name)}
            />
            {t.name}
            <span aria-hidden className="kern-new-deck-swatches">
              {t.colours.slice(0, SWATCHES).map((c, i) => (
                <span key={i} style={{ background: `#${c}` }} />
              ))}
            </span>
          </label>
        ))}
      </fieldset>
      <label className="kern-modal-text">
        Slide shape
        <select
          className="kern-modal-input"
          value={size}
          onChange={(e) => setSize(e.target.value as typeof size)}
        >
          {SIZES.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
      </label>
    </NameDialog>
  );
}
