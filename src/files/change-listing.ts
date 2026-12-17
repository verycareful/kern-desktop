// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

/**
 * Lists a folder again for each change event, at most one listing at a time.
 *
 * A change that arrives while a listing is under way does not start another: it is remembered,
 * the listing under way lands, and then the folder is listed once more for every change that came
 * in meanwhile. During a copy that never goes quiet the backend sends a change every second; if a
 * listing took longer than that and each change replaced the one before, no listing would ever land
 * and the view would stay as it was until the copy ended.
 *
 * `list` does the listing; `wanted` says whether the folder is still on show, and nothing more is
 * listed once it says no.
 */
export function changeListing(list: () => Promise<unknown>, wanted: () => boolean): () => void {
  let listing = false;
  let again = false;
  const changed = () => {
    if (listing) {
      again = true;
      return;
    }
    listing = true;
    again = false;
    void list()
      .catch(() => undefined)
      .finally(() => {
        listing = false;
        if (again && wanted()) changed();
      });
  };
  return changed;
}
