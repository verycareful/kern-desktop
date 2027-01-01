// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useEffect, useState } from "react";
import { clockText } from "./clock-text";

const TICK_MS = 500;

/** The time a rehearsal has taken, in a corner of the show. */
export function RehearsalClock() {
  const [since] = useState(() => performance.now());
  const [now, setNow] = useState(since);
  useEffect(() => {
    const timer = setInterval(() => setNow(performance.now()), TICK_MS);
    return () => clearInterval(timer);
  }, []);
  return <p className="kern-show-rehearsal">Rehearsing {clockText(now - since)}</p>;
}
