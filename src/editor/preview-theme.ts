// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useMemo } from "react";
import { useThemeState } from "../theme/theme-state";

// The preview page's colours, from the app's theme tokens (the --kern-* custom properties that
// useTheme writes, or base.css's own until a theme arrives). The page's link colour is its
// "accent", so it takes the app's link colour.

export interface PreviewTheme {
  dark: boolean;
  background: string;
  text: string;
  muted: string;
  accent: string;
  surface: string;
  border: string;
}

/** The preview colours of the theme applied to `root` now. */
export function previewTheme(root: Element = document.documentElement): PreviewTheme {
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
  };
}

/** The preview colours, read again each time the app's theme changes. */
export function usePreviewTheme(): PreviewTheme {
  const theme = useThemeState((s) => s.theme);
  // The tokens are on the page once the theme is in the store: useTheme writes them first.
  return useMemo(() => previewTheme(), [theme]); // eslint-disable-line react-hooks/exhaustive-deps
}
