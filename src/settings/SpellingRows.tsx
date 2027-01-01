// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useEffect, useState } from "react";
import {
  spellingWord,
  spellLanguages,
  toWireError,
  type Settings,
  type WireLanguages,
} from "../ipc";
import { errorText } from "../ops/error-text";
import { useSettingsDraft } from "./settings-draft";
import { Group, Row, Toggle } from "./settings-ui";

// Spelling, for every editor: on or off and the language, saved with Save, and the user's own
// words, added and taken out at once, since the editors add to them as they are used.

export function SpellingRows(props: { settings: Settings }) {
  const { settings } = props;
  const edit = useSettingsDraft((s) => s.edit);
  const [found, setFound] = useState<WireLanguages | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [word, setWord] = useState("");

  const say = (e: unknown) => setProblem(errorText(toWireError(e)));
  useEffect(() => {
    spellLanguages().then(setFound, say);
  }, []);

  const change = async (text: string, add: boolean) => {
    setProblem(null);
    try {
      await spellingWord(text, add);
      if (add) setWord("");
    } catch (e) {
      say(e);
    }
  };

  const chosen = settings.spelling_language;
  const tags = found?.languages.map((l) => l.tag) ?? [];
  return (
    <>
      <Group rows={["spelling", "spelling_language"]}>
        <Row id="spelling" note="Underline words the dictionary does not know, in every editor">
          <Toggle
            label="Check spelling"
            on={settings.spelling}
            onChange={(spelling) => edit({ spelling })}
          />
        </Row>
        <Row
          id="spelling_language"
          htmlFor="spelling-language"
          note="For text that does not name its own. Until you pick one, the system's language, or British English where there is no dictionary for it. English comes with Kern; other languages are read from the system's Hunspell dictionaries."
        >
          <select
            id="spelling-language"
            className="kern-modal-input"
            value={chosen}
            disabled={!settings.spelling}
            onChange={(e) => edit({ spelling_language: e.target.value })}
          >
            {!tags.includes(chosen) && <option value={chosen}>{chosen}</option>}
            {tags.map((tag) => (
              <option key={tag} value={tag}>
                {tag}
              </option>
            ))}
          </select>
        </Row>
      </Group>
      {found?.problems.map((p) => (
        <p key={p} className="kern-modal-error" role="alert">
          {p}
        </p>
      ))}
      <Group rows={["spelling_words"]} atOnce>
        <Row id="spelling_words" wide note="These are right in every language">
          {settings.spelling_words.length > 0 && (
            <ul className="kern-settings-words" aria-label="Words you added">
              {settings.spelling_words.map((w) => (
                <li key={w}>
                  <span>{w}</span>
                  <button
                    type="button"
                    className="kern-button"
                    aria-label={`Remove ${w}`}
                    onClick={() => void change(w, false)}
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          )}
          <form
            className="kern-settings-word-add"
            onSubmit={(e) => {
              e.preventDefault();
              if (word.trim()) void change(word.trim(), true);
            }}
          >
            <input
              className="kern-modal-input"
              aria-label="Word to add"
              spellCheck={false}
              value={word}
              onChange={(e) => setWord(e.target.value)}
            />
            <button type="submit" className="kern-button" disabled={!word.trim()}>
              Add
            </button>
          </form>
          {problem && (
            <p className="kern-modal-error" role="alert">
              {problem}
            </p>
          )}
        </Row>
      </Group>
    </>
  );
}
