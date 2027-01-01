// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useState } from "react";
import type {
  ObjectDetails,
  ObjectOp,
  TextAnchor,
  TextDirection,
  TextFit,
  CellBlock,
  TableOp,
  TableStyleOptions,
} from "../../ipc";
import { NumberField, Section, SelectField } from "./fields";
import { numberIn } from "./values";

// What one object shows that only the engine's answer about it can fill: its text box, its alt
// text and the adjustments of a preset shape. Made again for another object or revision.

const ANCHORS = [
  ["top", "Top"],
  ["middle", "Middle"],
  ["bottom", "Bottom"],
] as const;
const DIRECTIONS = [
  ["horizontal", "Horizontal"],
  ["vertical", "Turned right"],
  ["vertical270", "Turned left"],
  ["stacked", "Stacked"],
] as const;
const FITS = [
  ["none", "Neither"],
  ["shrink", "Shrink the text"],
  ["grow", "Grow the box"],
] as const;
/** The most columns a text box holds (ECMA-376 20.1.10.79). */
const MOST_COLUMNS = 16;
const SIDES = ["Left", "Top", "Right", "Bottom"] as const;

/** `ST_TextShapeType` (ECMA-376 Part 1, 20.1.10.76), the shapes PowerPoint offers most. */
const WARPS = [
  ["textNoShape", "None"],
  ["textArchUp", "Arch up"],
  ["textArchDown", "Arch down"],
  ["textCircle", "Circle"],
  ["textButton", "Button"],
  ["textChevron", "Chevron up"],
  ["textChevronInverted", "Chevron down"],
  ["textTriangle", "Triangle up"],
  ["textTriangleInverted", "Triangle down"],
  ["textWave1", "Wave"],
  ["textDoubleWave1", "Double wave"],
  ["textInflate", "Inflate"],
  ["textDeflate", "Deflate"],
  ["textSlantUp", "Slant up"],
  ["textSlantDown", "Slant down"],
  ["textFadeRight", "Fade right"],
  ["textFadeLeft", "Fade left"],
  ["textCurveUp", "Curve up"],
  ["textCurveDown", "Curve down"],
  ["textCanUp", "Can up"],
  ["textCanDown", "Can down"],
] as const;

export function TextBoxSection(props: {
  box: NonNullable<ObjectDetails["textBox"]>;
  shapes: number[];
  onChange(ops: ObjectOp[]): void;
}) {
  const { box } = props;
  const [insets, setInsets] = useState(box.insets.map(String));
  const [anchor, setAnchor] = useState<string>(box.anchor);
  const [wrap, setWrap] = useState(box.wrap);
  const [direction, setDirection] = useState<string>(box.direction);
  const [columns, setColumns] = useState(String(box.columns));
  const [spacing, setSpacing] = useState(String(box.columnSpacing));
  const [fit, setFit] = useState<string>(box.fit);
  const [warp, setWarp] = useState(box.warp ?? "textNoShape");
  return (
    <Section
      title="Text box"
      onApply={() => {
        // Only what was changed here is written: the rest keeps coming from the layout.
        const sides = insets.map((v, i) => numberIn(v, box.insets[i]!)) as typeof box.insets;
        const count = Math.round(numberIn(columns, box.columns));
        const between = numberIn(spacing, box.columnSpacing);
        const change = {
          ...(sides.some((v, i) => v !== box.insets[i]) && { insets: sides }),
          ...(anchor !== box.anchor && { anchor: anchor as TextAnchor }),
          ...(wrap !== box.wrap && { wrap }),
          ...(direction !== box.direction && { direction: direction as TextDirection }),
          ...(count !== box.columns && { columns: count }),
          ...(between !== box.columnSpacing && { columnSpacing: between }),
          ...(fit !== box.fit && { fit: fit as TextFit }),
          ...(warp !== (box.warp ?? "textNoShape") && { warp }),
        };
        if (Object.keys(change).length > 0) {
          props.onChange([{ type: "setTextBox", shapes: props.shapes, change }]);
        }
      }}
    >
      {SIDES.map((side, i) => (
        <NumberField
          key={side}
          label={`${side} margin (pt)`}
          value={insets[i]!}
          min={0}
          onChange={(v) => setInsets(insets.map((was, at) => (at === i ? v : was)))}
        />
      ))}
      <SelectField label="Text sits" value={anchor} onChange={setAnchor} options={ANCHORS} />
      <label>
        Wrap text
        <input type="checkbox" checked={wrap} onChange={(e) => setWrap(e.target.checked)} />
      </label>
      <SelectField
        label="Direction"
        value={direction}
        onChange={setDirection}
        options={DIRECTIONS}
      />
      <NumberField
        label="Columns"
        value={columns}
        onChange={setColumns}
        min={1}
        max={MOST_COLUMNS}
      />
      <NumberField label="Column gap (pt)" value={spacing} onChange={setSpacing} min={0} />
      <SelectField label="Autofit" value={fit} onChange={setFit} options={FITS} />
      <SelectField
        label="Text shape (WordArt)"
        value={warp}
        onChange={setWarp}
        // A shape the file has and this list does not is still shown as what it is.
        options={WARPS.some(([w]) => w === warp) ? WARPS : [...WARPS, [warp, warp] as const]}
      />
    </Section>
  );
}

/** The margins PowerPoint gives a cell's text, in points: left, top, right and bottom. */
const CELL_MARGINS = ["7.2", "3.6", "7.2", "3.6"];
const AS_IT_IS = ["", "As it is"] as const;

/** How the text of the cells in hand stands, and the size of their rows and columns. */
export function CellsSection(props: {
  cells: CellBlock;
  table: NonNullable<ObjectDetails["table"]>;
  shape: number;
  onChange(ops: ObjectOp[]): void;
}) {
  const { cells, table, shape } = props;
  const widthNow = String(table.columnWidths[cells.column] ?? "");
  const heightNow = String(table.rowHeights[cells.row] ?? "");
  const [margins, setMargins] = useState(CELL_MARGINS);
  const [anchor, setAnchor] = useState("");
  const [direction, setDirection] = useState("");
  const [width, setWidth] = useState(widthNow);
  const [height, setHeight] = useState(heightNow);
  const apply = () => {
    const change = {
      ...(margins.some((v, i) => v !== CELL_MARGINS[i]) && {
        margins: margins.map((v, i) => numberIn(v, Number(CELL_MARGINS[i]))) as [
          number,
          number,
          number,
          number,
        ],
      }),
      ...(anchor && { anchor: anchor as TextAnchor }),
      ...(direction && { direction: direction as TextDirection }),
    };
    const ops: TableOp[] = [];
    if (Object.keys(change).length > 0) ops.push({ type: "setCellText", cells, ...change });
    const wide = numberIn(width, 0);
    if (width !== widthNow && wide > 0) {
      for (let at = cells.column; at < cells.column + cells.columns; at += 1) {
        ops.push({ type: "resizeColumn", column: at, width: wide });
      }
    }
    const tall = numberIn(height, 0);
    if (height !== heightNow && tall > 0) {
      for (let at = cells.row; at < cells.row + cells.rows; at += 1) {
        ops.push({ type: "resizeRow", row: at, height: tall });
      }
    }
    if (ops.length > 0) props.onChange(ops.map((op) => ({ type: "table", shape, op })));
  };
  return (
    <Section title="Cells" onApply={apply}>
      {SIDES.map((side, i) => (
        <NumberField
          key={side}
          label={`${side} margin (pt)`}
          value={margins[i]!}
          min={0}
          onChange={(v) => setMargins(margins.map((was, at) => (at === i ? v : was)))}
        />
      ))}
      <SelectField
        label="Text sits"
        value={anchor}
        onChange={setAnchor}
        options={[AS_IT_IS, ...ANCHORS]}
      />
      <SelectField
        label="Direction"
        value={direction}
        onChange={setDirection}
        options={[AS_IT_IS, ...DIRECTIONS]}
      />
      <NumberField label="Column width (pt)" value={width} onChange={setWidth} min={0} />
      <NumberField label="Row height (pt)" value={height} onChange={setHeight} min={0} />
    </Section>
  );
}

/** The one built-in style the engine writes into a deck, so that it is drawn here too. */
const MEDIUM_STYLE_2 = "{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}";
const TABLE_STYLES = [
  [MEDIUM_STYLE_2, "Medium style 2, accent 1"],
  ["none", "No style"],
] as const;

const STYLE_PARTS: [part: keyof TableStyleOptions, label: string][] = [
  ["firstRow", "Header row"],
  ["lastRow", "Total row"],
  ["firstColumn", "First column"],
  ["lastColumn", "Last column"],
  ["bandedRows", "Banded rows"],
  ["bandedColumns", "Banded columns"],
];

/** The table's style and the parts it picks out, starting as a new table has them. */
export function TableStyleSection(props: { shape: number; onChange(ops: ObjectOp[]): void }) {
  const [style, setStyle] = useState<string>(MEDIUM_STYLE_2);
  const [options, setOptions] = useState<TableStyleOptions>({
    firstRow: true,
    lastRow: false,
    firstColumn: false,
    lastColumn: false,
    bandedRows: true,
    bandedColumns: false,
  });
  return (
    <Section
      title="Table style"
      onApply={() => {
        const id = style === "none" ? null : style;
        const op: TableOp = { type: "setStyle", id, options };
        props.onChange([{ type: "table", shape: props.shape, op }]);
      }}
    >
      <SelectField label="Style" value={style} onChange={setStyle} options={TABLE_STYLES} />
      {STYLE_PARTS.map(([part, label]) => (
        <label key={part}>
          {label}
          <input
            type="checkbox"
            checked={options[part]}
            onChange={(e) => setOptions({ ...options, [part]: e.target.checked })}
          />
        </label>
      ))}
    </Section>
  );
}

export function AltTextSection(props: { details: ObjectDetails; onChange(ops: ObjectOp[]): void }) {
  const { shape } = props.details;
  const [title, setTitle] = useState(props.details.title);
  const [description, setDescription] = useState(props.details.description);
  return (
    <Section
      title="Alt text"
      onApply={() => props.onChange([{ type: "setAlt", shape, title, description }])}
    >
      <label>
        Title
        <input
          className="kern-modal-input"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>
      <label>
        Description
        <textarea
          className="kern-modal-input"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </label>
    </Section>
  );
}

// The handles of a preset shape as numbers, in the file's own units.
export function AdjustSection(props: { details: ObjectDetails; onChange(ops: ObjectOp[]): void }) {
  const { shape, adjustments } = props.details;
  const [values, setValues] = useState(adjustments.map((a) => String(a.value)));
  return (
    <Section
      title="Shape adjustments"
      onApply={() => {
        const ops = adjustments.flatMap((a, i): ObjectOp[] => {
          const value = Math.round(numberIn(values[i]!, a.value));
          return value === a.value ? [] : [{ type: "setAdjust", shape, guide: a.name, value }];
        });
        if (ops.length > 0) props.onChange(ops);
      }}
    >
      {adjustments.map((a, i) => (
        <NumberField
          key={a.name}
          label={a.name}
          value={values[i]!}
          onChange={(v) => setValues(values.map((was, at) => (at === i ? v : was)))}
        />
      ))}
    </Section>
  );
}
