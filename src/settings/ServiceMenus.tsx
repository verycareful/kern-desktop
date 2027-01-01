// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useContext, useEffect, useState } from "react";
import { serviceActions, toWireError, type Settings, type WireError } from "../ipc";
import { errorText } from "../ops/error-text";
import { useSettingsDraft } from "./settings-draft";
import { SettingsQuery } from "./settings-query";
import { rowMatches } from "./settings-search";
import { Row, Toggle } from "./settings-ui";

// Files, Menus: the switch for the actions of KDE service menus, and, while it is on, the service
// menus that cannot be used and why. No service menu is read while it is off.

type Found = { problems: readonly WireError[] } | { failed: string };

function useProblems(on: boolean): Found | null {
  const [found, setFound] = useState<Found | null>(null);
  useEffect(() => {
    if (!on) return;
    let live = true;
    // The problems do not depend on the files asked about, so none are given.
    serviceActions([]).then(
      ({ problems }) => live && setFound({ problems }),
      (e: unknown) => live && setFound({ failed: errorText(toWireError(e)) })
    );
    return () => {
      live = false;
      setFound(null);
    };
  }, [on]);
  return found;
}

export function ServiceMenus(props: { settings: Settings }) {
  const edit = useSettingsDraft((s) => s.edit);
  const query = useContext(SettingsQuery);
  const on = props.settings.service_menus;
  const found = useProblems(on);
  return (
    <>
      <Row
        id="service_menus"
        note="Adds Actions to the right-click menu of the file manager, with what other programs offer there for the selected items (KDE service menus). An action runs that program's command on them."
      >
        <Toggle
          label="Actions of installed programs"
          on={on}
          onChange={(service_menus) => edit({ service_menus })}
        />
      </Row>
      {found && rowMatches("service_menus", query) && <Problems found={found} />}
    </>
  );
}

function Problems(props: { found: Found }) {
  const { found } = props;
  if ("failed" in found) {
    return (
      <p role="alert" className="kern-modal-error">
        The service menus could not be read: {found.failed}
      </p>
    );
  }
  const { problems } = found;
  if (problems.length === 0) return null;
  return (
    <details className="kern-settings-problems">
      <summary>
        {problems.length === 1
          ? "1 service menu entry cannot be used"
          : `${problems.length} service menu entries cannot be used`}
      </summary>
      <ul>
        {problems.map((p, i) => (
          <li key={i}>{errorText(p)}</li>
        ))}
      </ul>
    </details>
  );
}
