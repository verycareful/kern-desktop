// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { serviceActions, toWireError, type WirePath, type WireServiceAction } from "../ipc";
import type { MenuSection } from "../keys/ActionMenu";
import { errorText } from "../ops/error-text";
import { serviceSection, type ServiceListing } from "./service-menu";

const LOADING: ServiceListing = { state: "loading" };

/**
 * The Actions row for an open menu, or null while there is no menu or the setting is off, when no
 * service menu is read either. `menu` identifies one opening of the menu: each asks again, for what
 * `targets` gives then, and those same items are what a chosen action runs on.
 */
export function useServiceMenu(args: {
  on: boolean;
  menu: object | null;
  targets(): WirePath[];
  run(action: WireServiceAction, paths: readonly WirePath[]): void;
}): MenuSection | null {
  const { on, menu } = args;
  const latest = useRef(args);
  useLayoutEffect(() => {
    latest.current = args;
  });
  const [answer, setAnswer] = useState<{
    menu: object;
    paths: readonly WirePath[];
    listing: ServiceListing;
  } | null>(null);
  useEffect(() => {
    if (!on || !menu) return;
    let live = true;
    const paths = latest.current.targets();
    const say = (listing: ServiceListing) => {
      if (live) setAnswer({ menu, paths, listing });
    };
    serviceActions(paths).then(
      ({ actions }) => say({ state: "ready", actions }),
      (e: unknown) => say({ state: "failed", why: errorText(toWireError(e)) })
    );
    return () => {
      live = false;
    };
  }, [on, menu]);
  if (!on || !menu) return null;
  // An answer to an earlier opening of the menu is not for what this one is for.
  const mine = answer?.menu === menu ? answer : null;
  return serviceSection(mine?.listing ?? LOADING, (action) => {
    if (mine) latest.current.run(action, mine.paths);
  });
}
