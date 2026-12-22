// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { BookOpen, Columns2, PenLine, type LucideIcon } from "lucide-react";
import { ActionButton } from "../shell/ActionButton";
import type { Action } from "../keys/actions";
import { getAction } from "../keys/actions";
import { useTabs } from "../store/tabs";
import { isMarkdownTab, markdownViewOf, type MarkdownView } from "./markdown-view";

/** The Markdown views on the switch, text to page: Edit, Side by side, Preview. */
const BUTTONS: readonly (readonly [MarkdownView, LucideIcon])[] = [
  ["edit", PenLine],
  ["split", Columns2],
  ["preview", BookOpen],
];

/**
 * The switch between a Markdown tab's views, one button each, the view shown pressed; each runs
 * the same action as its keys (Ctrl+Alt+1 to 3) and names them on hover. Nothing for any other tab.
 * `allow` leaves out the views a window does not answer.
 */
export function MarkdownViewSwitch(props: { tabId: string; allow?: (a: Action) => boolean }) {
  const tab = useTabs((s) => s.tabs.find((t) => t.id === props.tabId));
  if (!isMarkdownTab(tab)) return null;
  const shown = markdownViewOf(tab);
  const buttons = BUTTONS.filter(
    ([view]) => !props.allow || props.allow(getAction(`editor.markdown.${view}`))
  );
  return (
    <div className="kern-nav kern-markdown-views" role="group" aria-label="Markdown view">
      {buttons.map(([view, icon]) => (
        <ActionButton
          key={view}
          id={`editor.markdown.${view}`}
          icon={icon}
          targetId={props.tabId}
          pressed={shown === view}
          enabled
        />
      ))}
    </div>
  );
}
