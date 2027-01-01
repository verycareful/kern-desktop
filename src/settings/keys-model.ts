// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { actions, actionsOverlap, type Action } from "../keys/actions";
import { bindsOf, bindWords, isMouseBind } from "../keys/binds";

// What the Keys section of the Settings window works out from the action table and the user's
// binds: where an action is in force, who holds a bind, how the list is grouped and filtered.

/** Where an action is in force, in words. */
export const WHERE: Record<Action["when"], string> = {
  any: "Anywhere",
  folder: "Folder tabs",
  doc: "Documents",
  trash: "Trash",
  documents: "Library",
  volume: "Places and volumes",
  entry: "Pinned and recent",
  tree: "Folder tree",
  hit: "Search and Library results",
};

/** Where `a` is in force, in words: a document action for one kind of document names that kind. */
export function whereOf(a: Action): string {
  if (a.docKind === "pdf") return "PDF documents";
  if (a.docKind === "slides") return "Presentations";
  if (a.docKind === "epub") return "Books";
  if (a.docKind === "markdown") return "Markdown documents";
  return WHERE[a.when];
}

/** A mouse bind of an action that answers over a tab is not one of the window's. */
const scopeOf = (a: Action): string => a.mouseOn ?? "window";

/**
 * The actions other than `me` that hold `bind` in a place where `me` is also in force: giving
 * `bind` to `me` as well would make a key or button that has two meanings.
 */
export function holdersOf(
  bind: string,
  me: Action,
  overrides: Record<string, string[]>,
  list: readonly Action[] = actions
): Action[] {
  return list.filter(
    (o) =>
      o.id !== me.id &&
      bindsOf(o, overrides).includes(bind) &&
      actionsOverlap(o, me) &&
      !(isMouseBind(bind) && scopeOf(o) !== scopeOf(me))
  );
}

/** The actions grouped by menu area, in table order. */
export function areasOf(list: readonly Action[]): { area: Action["area"]; actions: Action[] }[] {
  const groups: { area: Action["area"]; actions: Action[] }[] = [];
  for (const a of list) {
    const group = groups.find((g) => g.area === a.area);
    if (group) group.actions.push(a);
    else groups.push({ area: a.area, actions: [a] });
  }
  return groups;
}

/** Whether every word of `query` is part of the action's name, area, place or current binds. */
export function matchesQuery(
  a: Action,
  overrides: Record<string, string[]>,
  query: string
): boolean {
  // A bind is found by its stored form and by its words ("MiddleClick", "Middle click").
  const binds = bindsOf(a, overrides).flatMap((b) => [b, bindWords(b)]);
  const text = `${a.label} ${a.area} ${whereOf(a)} ${binds.join(" ")}`.toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((w) => text.includes(w));
}
