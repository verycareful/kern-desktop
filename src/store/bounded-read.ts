// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

/** `read`, or a Timeout error if it has not answered within `ms`. */
export function boundedRead<T>(read: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () =>
        reject({
          kind: "Timeout",
          message: `the read did not answer within ${ms / 1000} seconds`,
          path: null,
          details: null,
        }),
      ms
    );
    read.then(
      (v) => (clearTimeout(timer), resolve(v)),
      (e: unknown) => (clearTimeout(timer), reject(e))
    );
  });
}
