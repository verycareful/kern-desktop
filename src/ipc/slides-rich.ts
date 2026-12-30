// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import type { MediaChange } from "./slides-show";
import type { TimingOp } from "./slides-show";
import { invoke } from "./invoke";
import type { SlideBox, SlidesChanged, SlidesHandle, TextPos, TextTarget } from "./slides";
import type { WirePath } from "./wire-path";

// Comments and the other rich content of a deck: what is read about it, and the edits it takes
// through `slides_edit`.

const cmd = (name: string) => `plugin:kernkraft-tauri|${name}`;

export interface SlideReply {
  id: string;
  author: string;
  initials: string;
  /** ISO 8601; UTC with no zone mark for comments made by Kern. */
  created: string;
  text: string;
}

export interface SlideComment extends SlideReply {
  resolved: boolean;
  position: [x: number, y: number] | null;
  replies: SlideReply[];
}

export interface SlideComments {
  /** A deck keeps one kind of comment; a classic one cannot be resolved. */
  kind: "modern" | "classic";
  comments: SlideComment[];
}

export const slidesComments = (handle: SlidesHandle, slide: number) =>
  invoke<SlideComments>(cmd("slides_comments"), { request: { handle, slide } });

export type CommentOp =
  | { type: "add"; author: string; initials: string; text: string }
  | { type: "reply"; comment: string; author: string; initials: string; text: string }
  | { type: "edit"; comment: string; text: string }
  | { type: "delete"; comment: string }
  | { type: "resolve"; comment: string; resolved: boolean };

export interface EquationEdit {
  type: "insertEquation" | "setEquation";
  target: TextTarget;
  /** Where it is put, or where the one changed starts. */
  at: TextPos;
  linear: string;
  display: boolean;
}

export type DateShown = { type: "auto"; format: string } | { type: "fixed"; text: string };

/** What a slide's footer row, or a notes page, shows; a field left out is off. */
export interface FooterSettings {
  /** Notes pages and handouts only. */
  header?: string;
  footer?: string;
  number?: boolean;
  date?: DateShown;
  hideOnTitle?: boolean;
}

export const slidesHeaderFooter = (handle: SlidesHandle, slide: number) =>
  invoke<{ slide: FooterSettings; notes: FooterSettings }>(cmd("slides_header_footer"), {
    request: { handle, slide },
  });

export interface Named {
  id: string;
  name: string;
}

export interface DiagramGallery {
  layouts: (Named & { category: string })[];
  colours: Named[];
  styles: Named[];
}

export interface DiagramItem {
  id: string;
  /** `\n` starts a paragraph and U+000B breaks a line. */
  text: string;
  assistant: boolean;
  children: DiagramItem[];
}

export interface Diagram {
  layout: string;
  colours: string;
  style: string;
  reversed: boolean;
  items: DiagramItem[];
}

export const slidesDiagramGallery = () => invoke<DiagramGallery>(cmd("slides_diagram_gallery"));

export const slidesDiagram = (handle: SlidesHandle, slide: number, shape: number) =>
  invoke<Diagram>(cmd("slides_diagram"), { request: { handle, slide, shape } });

export const slidesDiagramPicture = (
  handle: SlidesHandle,
  slide: number,
  shape: number,
  point: string,
  path: WirePath
) => invoke<SlidesChanged>(cmd("slides_diagram_picture"), { handle, slide, shape, point, path });

export type DiagramOp =
  | { type: "addPoint"; near?: string; place?: "after" | "before" | "below"; text: string }
  | { type: "removePoint" | "promote" | "demote"; point: string }
  | { type: "movePoint"; point: string; by: number }
  | { type: "setText"; point: string; text: string }
  | { type: "reverse" | "toShapes" }
  | { type: "setLayout" | "fromText"; layout: string }
  | { type: "setColours"; colours: string }
  | { type: "setStyle"; style: string };

export type CellValue = number | string | null;

export const slidesChartData = (handle: SlidesHandle, slide: number, shape: number) =>
  invoke<{ sheet: string; cells: CellValue[][] }>(cmd("slides_chart_data"), {
    request: { handle, slide, shape },
  });

export type ChartStacking = "none" | "stacked" | "percent";

export type ChartPart =
  | { type: "title"; text: string }
  | { type: "legend"; at: "right" | "left" | "top" | "bottom" | null }
  | { type: "dataLabels" | "gridlines"; shown: boolean }
  | { type: "axisTitle"; axis: "category" | "value"; text: string };

export type ChartOp =
  | { type: "setCells"; cells: { reference: string; value: CellValue }[] }
  | { type: "setRange"; range: string }
  | { type: "switchRowsColumns" }
  | { type: "setKind"; kind: string; stacking?: ChartStacking }
  | { type: "setStyle"; style: number }
  | { type: "setPart"; part: ChartPart };

/** In slide points, with the pen's pressure from 0 to 1 where it says one. */
export type StrokePoint = [x: number, y: number, pressure?: number];

export type InkOp =
  | {
      type: "addStroke";
      points: StrokePoint[];
      /** "RRGGBB". */
      colour: string;
      width: number;
      highlighter: boolean;
    }
  | { type: "eraseStroke"; path: StrokePoint[]; radius: number; whole: boolean };

export interface SlideMaster {
  /** Draws and edits like a slide's id. */
  page: number;
  name: string;
  /** By theme name, `dk1` to `folHlink`, each "RRGGBB". */
  colours: Record<string, string>;
  heading: string;
  body: string;
  layouts: { page: number; layout: string; name: string; kind: string; slides: number }[];
}

export const slidesDesign = (handle: SlidesHandle) =>
  invoke<{ masters: SlideMaster[] }>(cmd("slides_design"), { request: { handle } });

export type DesignOp =
  | { type: "setColours"; master: number; colours: Record<string, string> }
  | { type: "setFonts"; master: number; heading: string; body: string }
  | { type: "applyTheme"; master: number; name: string }
  | { type: "applyThemeFile"; master: number; path: string }
  | { type: "addLayout"; master: number; name: string }
  | { type: "addMaster"; like: number }
  | { type: "delete"; page: number }
  | { type: "rename"; page: number; name: string }
  | {
      type: "addPlaceholder";
      page: number;
      kind: string;
      x: number;
      y: number;
      width: number;
      height: number;
    };

export type CustomShowOp =
  | { type: "add"; name: string; slides: number[] }
  | { type: "remove"; id: number }
  | { type: "rename"; id: number; name: string }
  | { type: "setSlides"; id: number; slides: number[] };

export type RichEdit =
  | { type: "timing"; slide: number; op: TimingOp }
  | {
      type: "object";
      slide: number;
      op: { type: "setMedia"; shape: number; change: MediaChange | { removeCaptions: true } };
    }
  | { type: "design"; op: DesignOp }
  | { type: "customShow"; op: CustomShowOp }
  | { type: "rehearsed"; timings: [number, number][] }
  | { type: "object"; slide: number; op: InkOp }
  | {
      type: "object";
      slide: number;
      op: { type: "insertChart"; kind: string; stacking: ChartStacking; at: SlideBox };
    }
  | { type: "chart"; slide: number; shape: number; op: ChartOp }
  | { type: "object"; slide: number; op: { type: "insertDiagram"; layout: string; at: SlideBox } }
  | { type: "diagram"; slide: number; shape: number; op: DiagramOp }
  | { type: "comment"; slide: number; op: CommentOp }
  | EquationEdit
  | {
      type: "slides";
      /** No `slides` means every one, with the masters and layouts. */
      op:
        | { type: "setHeaderFooter"; slides?: number[]; settings: FooterSettings }
        | { type: "setNotesHeaderFooter"; settings: FooterSettings };
    };
