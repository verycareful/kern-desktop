// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
//
// The ring of a pressed icon in the PDF tools bar shows on all four sides at every interface size.
// The window is zoomed by a fraction at 90, 110 and 125 %, so a 34 px button ends between two
// device pixels there; each edge of the ring must still be drawn in the accent colour.

import { writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { freshAppPerTest, waitForWindows } from "./support/app";
import { decodePng } from "./support/png";
import { onePagePdf } from "./support/pdf";
import { openPdf } from "./support/pdf-window";
import { testDir } from "./support/world";

const SIZES = [90, 100, 110, 125];
/** Device pixels searched inward from each edge of the button for the ring. */
const EDGE_DEPTH = 3;
/** How far each channel may be from the accent: a ring edge drawn over part of a pixel is blended. */
const ACCENT_TOLERANCE = 12;

function nearAccent(pixel: string, accent: string): boolean {
  const a = accent.split(",").map(Number);
  return pixel.split(",").every((c, i) => Math.abs(Number(c) - a[i]!) <= ACCENT_TOLERANCE);
}

interface Pressed {
  label: string;
  left: number;
  top: number;
  right: number;
  bottom: number;
}

describe("pdf tool ring", function () {
  // Each size starts the app again.
  this.timeout(240_000);
  freshAppPerTest();

  for (const size of SIZES) {
    it(`the_pressed_ring_shows_on_every_side_at_${size}_percent`, async () => {
      const config = path.join(process.env.XDG_CONFIG_HOME as string, "kern");
      mkdirSync(config, { recursive: true });
      writeFileSync(path.join(config, "settings.json"), JSON.stringify({ interface_size: size }));
      await browser.reloadSession();
      await waitForWindows((ws) => ws.some((w) => w.kind === "main" && w.ready));

      const file = path.join(testDir(`pdf-tool-ring-${size}`), "one.pdf");
      writeFileSync(file, onePagePdf());
      await openPdf(file);

      const found = (await browser.execute(`
        const probe = document.createElement("span");
        probe.style.color = "var(--kern-accent)";
        document.body.append(probe);
        const accent = getComputedStyle(probe).color.match(/\\d+/g).slice(0, 3).join(",");
        probe.remove();
        const pressed = [];
        for (const b of document.querySelectorAll('.kern-pdf-tool[data-collapsed="true"][aria-pressed="true"]')) {
          const r = b.getBoundingClientRect();
          pressed.push({ label: b.getAttribute("aria-label"), left: r.left, top: r.top, right: r.right, bottom: r.bottom });
        }
        return { accent, ratio: devicePixelRatio, pressed };
      `)) as { accent: string; ratio: number; pressed: Pressed[] };
      if (found.pressed.length === 0)
        throw new Error(`at ${size} % no icon in the tools bar is pressed`);

      const shot = decodePng(Buffer.from(await browser.takeScreenshot(), "base64"));
      const k = found.ratio;
      for (const b of found.pressed) {
        const left = Math.floor(b.left * k);
        const right = Math.ceil(b.right * k) - 1;
        const top = Math.floor(b.top * k);
        const bottom = Math.ceil(b.bottom * k) - 1;
        const midX = Math.floor(((b.left + b.right) / 2) * k);
        const midY = Math.floor(((b.top + b.bottom) / 2) * k);
        const sides: [string, (i: number) => string][] = [
          ["left", (i) => shot.at(left + i, midY)],
          ["right", (i) => shot.at(right - i, midY)],
          ["top", (i) => shot.at(midX, top + i)],
          ["bottom", (i) => shot.at(midX, bottom - i)],
        ];
        for (const [side, at] of sides) {
          const seen = Array.from({ length: EDGE_DEPTH }, (_, i) => at(i));
          if (!seen.some((p) => nearAccent(p, found.accent))) {
            throw new Error(
              `at ${size} % the ring of ${b.label} has no ${side} edge: the ${EDGE_DEPTH} pixels inward are ${seen.join(" ")}, the accent is ${found.accent}`
            );
          }
        }
      }
    });
  }
});
