// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useMemo } from "react";
import { useViewSettings } from "../files/view-settings";
import { useThemeState } from "../theme/theme-state";

// The preview page's colours and fonts, from the app's theme tokens (the --kern-* custom properties
// that useTheme writes, or base.css's own until a theme arrives), and its text size from the
// editor's text size setting. The page's link colour is its "accent", so it takes the app's link
// colour.

export interface PreviewTheme {
  dark: boolean;
  background: string;
  text: string;
  muted: string;
  accent: string;
  surface: string;
  border: string;
  /** The app's interface and code fonts, as CSS lists of family names. */
  textFont: string;
  codeFont: string;
  /** The body's text size in CSS pixels. */
  fontSize: number;
}

/** The preview's body text size at the editor's unzoomed size, the page's own default. */
export const PREVIEW_FONT_SIZE = 16;

/** The preview colours and fonts of the theme applied to `root` now, at the editor's `zoom`. */
export function previewTheme(root: Element = document.documentElement, zoom = 1): PreviewTheme {
  const css = getComputedStyle(root);
  const token = (name: string) => css.getPropertyValue(`--kern-${name}`).trim();
  return {
    dark: token("scheme") === "dark",
    background: token("bg"),
    text: token("text"),
    muted: token("text-dim"),
    accent: token("link"),
    surface: token("sunken"),
    border: token("border"),
    textFont: token("font-ui"),
    codeFont: token("font-mono"),
    fontSize: PREVIEW_FONT_SIZE * (Number.isFinite(zoom) && zoom > 0 ? zoom : 1),
  };
}

/** The preview colours and fonts, read again each time the app's theme or the text size changes. */
export function usePreviewTheme(): PreviewTheme {
  const theme = useThemeState((s) => s.theme);
  const zoom = useViewSettings((s) => s.editorZoom);
  // The tokens are on the page once the theme is in the store: useTheme writes them first.
  return useMemo(() => previewTheme(document.documentElement, zoom), [theme, zoom]); // eslint-disable-line react-hooks/exhaustive-deps
}
