// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useEffect, useRef, useState } from "react";
import { HardDrive, Usb, X } from "lucide-react";
import { displayPath, isMainWindow, type Device, type Identity } from "../ipc";
import { formatSize } from "../files/format";
import { ActionMenu } from "../keys/ActionMenu";
import { showFolder } from "./place-nav";
import { openOnClick } from "./open-on-click";
import { useSingleClick } from "../files/view-settings";
import { VOLUME_MENU } from "./volume-menu";
import { useCurrentPlace } from "./use-current-place";
import { identityNote, volumeErrorText } from "./volume-text";
import { useVolumes, type Volume } from "./volumes-store";
import { RepeatFlash } from "../ops/repeat-flash";

// The Volumes group of the strip. Mounted volumes first,
// then the filesystems UDisks knows that are not mounted, each with a Mount
// button. Unmount and Eject are in the right-click menu (and the Menu key);
// they run through the action table, aimed at the volume the menu was opened
// on. A volume being worked on shows what is happening and the rest of the
// window stays usable. A failure is shown beside its volume in UDisks' own
// words; what an incomplete eject already unmounted is listed too. The list
// follows kernkraft://volumes-changed (volumes-store.ts follow). Problems
// kernkraft reports only once stay here until dismissed. A volume with no
// identity shows why, and Kern does not act on it.

const errorText = volumeErrorText;

const deviceText = (d: Device) =>
  [d.fs_type, d.size > 0 ? formatSize(d.size) : "", d.system ? "internal" : ""]
    .filter(Boolean)
    .join(", ");

export function VolumesList() {
  const s = useVolumes();
  const single = useSingleClick("left");
  const currentKey = useCurrentPlace();
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  // Read by the list's focus handlers, which may run before the menu is drawn.
  const menuOpen = useRef(false);

  // The event is subscribed to before the first listing; the strip leaving stops following.
  useEffect(() => {
    let live = true;
    let stop: (() => void) | undefined;
    void useVolumes
      .getState()
      .follow()
      .then((off) => (live ? (stop = off) : off()));
    return () => {
      live = false;
      stop?.();
    };
  }, []);

  // Mounting, unmounting and ejecting are the main window's: an editor window shows the volumes
  // that are mounted, as places, and has no menu or button for them.
  const manage = isMainWindow();
  const volumes = s.volumes().filter((v) => manage || v.kind === "mounted");
  const label = (v: Volume) =>
    v.kind === "mounted" ? v.mount.label : v.device.label || v.device.device;

  const openMenu = (v: Volume, at: { x: number; y: number }, button: HTMLElement | null) => {
    menuOpen.current = true;
    s.setCurrent(v.key);
    button?.focus();
    setMenu(at);
  };

  // The volume whose button has the keyboard is the one the volume actions act on, so a key bound
  // to one of them works on it as its menu does; the focus leaving the list lets it go. While the
  // menu is open it holds the volume it was opened on.
  const aim = (v: Volume) => () => {
    if (manage && !menuOpen.current) s.setCurrent(v.key);
  };
  const onListBlur = (e: React.FocusEvent<HTMLElement>) => {
    if (menuOpen.current) return;
    if (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) return;
    s.setCurrent(null);
  };

  return (
    <section className="kern-places-group" aria-label="Volumes" onBlur={onListBlur}>
      <h2 className="kern-label kern-places-heading">Volumes</h2>
      {s.loadError && (
        <div role="alert" className="kern-places-error">
          <span>The volumes could not be listed: {errorText(s.loadError)}</span>{" "}
          <RepeatFlash watch={s.loadError} />
          <button type="button" className="kern-button" onClick={() => void s.refresh()}>
            Retry
          </button>
        </div>
      )}
      {s.watchError && (
        <div role="alert" className="kern-places-error">
          The volume list will not follow changes: {errorText(s.watchError)}
          <RepeatFlash watch={s.watchError} />
        </div>
      )}
      {s.kept.map((k) => (
        <div key={k.id} role="alert" className="kern-places-error">
          <span>{errorText(k.error)}</span>
          <RepeatFlash watch={k.error} />
          <button
            type="button"
            className="kern-icon-button"
            aria-label={`Dismiss the ${k.error.kind} notice`}
            onClick={() => s.dismiss(k.id)}
          >
            <X size={14} strokeWidth={2} aria-hidden />
          </button>
        </div>
      ))}
      {s.problems
        .filter(
          (p) => !s.kept.some((k) => k.error.kind === p.kind && k.error.message === p.message)
        )
        .map((p, i) => (
          <div key={i} role="alert" className="kern-places-error">
            {errorText(p)}
          </div>
        ))}
      <ul className="kern-places-list">
        {volumes.map((v) => {
          const busy = s.busy[v.key];
          const error = s.errors[v.key];
          const identity: Identity = v.kind === "mounted" ? v.mount.identity : v.device.identity;
          const note = identityNote(identity);
          return (
            <li key={v.key} className="kern-volume">
              {v.kind === "mounted" ? (
                <button
                  type="button"
                  className="kern-place"
                  aria-busy={busy ? true : undefined}
                  aria-current={currentKey === v.key ? "page" : undefined}
                  title={`${label(v)} (${displayPath(v.mount.mount_point)})`}
                  {...openOnClick(() => showFolder(v.mount.mount_point), single)}
                  onFocus={aim(v)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    if (manage) openMenu(v, { x: e.clientX, y: e.clientY }, e.currentTarget);
                  }}
                  onKeyDown={(e) => {
                    if (!manage) return;
                    if (e.key !== "ContextMenu" && !(e.shiftKey && e.key === "F10")) return;
                    e.preventDefault();
                    const r = e.currentTarget.getBoundingClientRect();
                    openMenu(v, { x: r.left, y: r.bottom }, e.currentTarget);
                  }}
                >
                  {v.mount.removable ? (
                    <Usb size={16} strokeWidth={2} aria-hidden />
                  ) : (
                    <HardDrive size={16} strokeWidth={2} aria-hidden />
                  )}
                  <span className="kern-place-label">{label(v)}</span>
                </button>
              ) : (
                <div
                  className="kern-place kern-place-unmounted"
                  title={`${v.device.device}: ${deviceText(v.device)}`}
                >
                  <HardDrive size={16} strokeWidth={2} aria-hidden />
                  <span className="kern-place-label">{label(v)}</span>
                  <button
                    type="button"
                    className="kern-button kern-mount"
                    aria-label={`Mount ${label(v)}`}
                    aria-busy={busy ? true : undefined}
                    disabled={Boolean(busy) || identity.state === "unknown"}
                    onFocus={aim(v)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      openMenu(v, { x: e.clientX, y: e.clientY }, e.currentTarget);
                    }}
                    onClick={() => void s.run(v, "mount")}
                  >
                    Mount
                  </button>
                </div>
              )}
              {note && <p className="kern-place-note">{note}</p>}
              {busy && (
                <p role="status" className="kern-place-busy">
                  {busy}
                </p>
              )}
              {error && (
                <div role="alert" className="kern-places-error">
                  <span>{errorText(error)}</span>
                  <RepeatFlash watch={error} />
                  <button
                    type="button"
                    className="kern-icon-button"
                    aria-label={`Dismiss the error for ${label(v)}`}
                    onClick={() => s.clearError(v.key)}
                  >
                    <X size={14} strokeWidth={2} aria-hidden />
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {s.loaded && volumes.length === 0 && !s.loadError && (
        <p className="kern-places-none">No volumes.</p>
      )}
      {menu && (
        <ActionMenu
          sections={VOLUME_MENU}
          x={menu.x}
          y={menu.y}
          onClose={() => {
            menuOpen.current = false;
            setMenu(null);
            s.setCurrent(null);
          }}
        />
      )}
    </section>
  );
}
