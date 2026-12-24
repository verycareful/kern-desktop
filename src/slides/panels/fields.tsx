// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import type { ReactNode } from "react";

/** A titled part of the panel whose Apply button sends what its fields hold. */
export function Section(props: {
  title: string;
  onApply(): void;
  children: ReactNode;
  /** Buttons beside Apply, for changes that need no field. */
  extra?: ReactNode;
}) {
  return (
    <form
      className="kern-slide-section"
      aria-label={props.title}
      onSubmit={(e) => {
        e.preventDefault();
        props.onApply();
      }}
    >
      <h3>{props.title}</h3>
      {props.children}
      <div className="kern-slide-section-actions">
        <button type="submit" className="kern-button">
          Apply
        </button>
        {props.extra}
      </div>
    </form>
  );
}

export function NumberField(props: {
  label: string;
  value: string;
  onChange(value: string): void;
  min?: number;
  max?: number;
}) {
  return (
    <label>
      {props.label}
      <input
        type="number"
        step="any"
        min={props.min}
        max={props.max}
        className="kern-modal-input"
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
      />
    </label>
  );
}

export function ColourField(props: {
  label: string;
  value: string;
  onChange(value: string): void;
}) {
  return (
    <label>
      {props.label}
      <input type="color" value={props.value} onChange={(e) => props.onChange(e.target.value)} />
    </label>
  );
}

export function SelectField(props: {
  label: string;
  value: string;
  onChange(value: string): void;
  options: readonly (readonly [value: string, label: string])[];
}) {
  return (
    <label>
      {props.label}
      <select
        className="kern-modal-input"
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
      >
        {props.options.map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
    </label>
  );
}
