# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

"""The installer's release fetch, install layout, settings walk and flows.

Every test builds a world in a temporary directory (TMPDIR): a home with its own XDG
directories, a fixture release (a fake AppImage that extracts a fake Kern, a
deb, uninstall.sh and SHA256SUMS), and a bin directory of stand-ins for the
system commands the scripts call (sudo, xdg-mime, busctl, apt-get,
update-desktop-database). The stand-ins append each call to calls.log. The
system scope is staged under the world's sysroot through DESTDIR, so an
install on the host is never seen or touched. Nothing outside the world is
read or written, and nothing touches the network: the release comes from
--from.
"""

import hashlib
import json
import os
import re
import shutil
import stat
import subprocess
import sys
import tempfile
import textwrap
import time
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from test_installer_ui import CTRL_C, DOWN, ENTER, SHOW_CURSOR, UP, Session  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
INSTALLER = ROOT / "installer"
APP_ID = "io.github.verycareful.kern"
VERSION = "0.2.2.0.7"
CARGO_VERSION = "0.2.2+0.7"
DESKTOP = f"""[Desktop Entry]
Type=Application
Name=Kern
Exec=kern %F
Icon=kern
"""

# The fake Kern: --apply-settings copies the patch to applied.json (and
# fails when the world says so), --print-settings prints the world's
# current-settings, --record-previous-version writes the label to
# recorded, --make-default and --restore-defaults are logged (the first
# fails when the world says so); any other launch is logged. Like the AppRun
# linuxdeploy generates, it locates its bundle through the directory of $0
# and exits when the bundle is not there.
FAKE_KERN = """#!/bin/bash
w="__WORLD__"
[[ -d "$(readlink -f "$(dirname "$0")")/usr/share" ]] || { echo "kern: no bundle beside $0" >&2; exit 8; }
if [[ "$1" == --apply-settings ]]; then
    [[ -e "$w/apply-fails" ]] && { echo "kern: refused" >&2; exit 1; }
    mkdir -p "$w/home/.config/kern"
    cp "$2" "$w/applied.json"
    exit 0
fi
if [[ "$1" == --print-settings ]]; then
    [[ -e "$w/print-fails" ]] && { echo "kern: settings.json: not a settings file" >&2; exit 1; }
    cat "$w/current-settings"
    exit 0
fi
if [[ "$1" == --record-previous-version ]]; then echo "$2" > "$w/recorded"; exit 0; fi
if [[ "$1" == --make-default ]]; then
    echo "kern --make-default" >> "$w/calls.log"
    [[ -e "$w/make-fails" ]] && { echo "kern: another default still stands" >&2; exit 1; }
    exit 0
fi
if [[ "$1" == --restore-defaults ]]; then
    echo "kern --restore-defaults" >> "$w/calls.log"
    [[ -e "$w/restore-fails" ]] && { echo "No default application was given back."; exit 1; }
    echo "Default applications given back: 2."
    exit 0
fi
echo "launch $*" >> "$w/calls.log"
echo "${OWD-unset}" > "$w/owd.log"
echo "${KERNKRAFT_OUTER_GTK_THEME-none}|${KERNKRAFT_OUTER_GTK_THEME_UNSET-none}" > "$w/theme.log"
"""

# The fake AppImage: --appimage-extract makes squashfs-root in the working
# directory with every directory 0700, as the AppImage runtime does.
FAKE_APPIMAGE = """#!/bin/bash
[[ "$1" == --appimage-extract ]] || exit 9
r=squashfs-root
mkdir -p "$r/usr/share/applications" "$r/usr/share/icons/hicolor/scalable/apps" \\
    "$r/usr/share/icons/hicolor/32x32/apps" "$r/usr/share/metainfo" "$r/usr/bin"
cat > "$r/AppRun" <<'KERN'
__KERN__
KERN
chmod +x "$r/AppRun"
cat > "$r/usr/share/applications/__APP__.desktop" <<'ENTRY'
__DESKTOP__
ENTRY
echo svg > "$r/usr/share/icons/hicolor/scalable/apps/kern.svg"
echo png > "$r/usr/share/icons/hicolor/32x32/apps/kern.png"
echo xml > "$r/usr/share/metainfo/__APP__.metainfo.xml"
find "$r" -type d -exec chmod 700 {} +
"""

STANDINS = {
    # The world has no root, so sudo stands in for the identity switch: a
    # directory mktemp makes under sudo is listed in root-only and is open
    # only while a sudo command runs, as a 0700 directory owned by root is.
    "sudo": textwrap.dedent(
        """\
        echo "sudo $*" >> "$W/calls.log"
        lock() { [[ -e "$W/root-only" ]] && while IFS= read -r d; do chmod "$1" "$d" 2>/dev/null; done < "$W/root-only"; }
        lock 700
        FAKE_ROOT=1 "$@"
        rc=$?
        lock 000
        exit $rc
        """
    ),
    "mktemp": textwrap.dedent(
        """\
        out=$(/usr/bin/mktemp "$@") || exit
        [[ -n "$FAKE_ROOT" && -d "$out" ]] && echo "$out" >> "$W/root-only"
        echo "$out"
        """
    ),
    "apt-get": 'echo "apt-get $*" >> "$W/calls.log"',
    "update-desktop-database": 'echo "update-desktop-database $*" >> "$W/calls.log"',
    "gtk-update-icon-cache": "true",
    # Kern is running while the world holds the file "running".
    "busctl": '[[ -e "$W/running" ]]',
    "xdg-mime": textwrap.dedent(
        """\
        echo "xdg-mime $*" >> "$W/calls.log"
        if [[ "$1" == query ]]; then cat "$W/default-fm" 2>/dev/null || true; fi
        if [[ "$1" == default ]]; then echo "$2" > "$W/default-fm"; fi
        """
    ),
    "uname": 'if [[ "$1" == -m ]]; then echo x86_64; else /usr/bin/uname "$@"; fi',
    # GitHub, served from the fixture release: -I answers the latest-release
    # redirect with the fixture's tag, -o copies the named asset. While the
    # world holds "slow", the AppImage takes 30 s to arrive.
    "curl": textwrap.dedent(
        """\
        echo "curl $*" >> "$W/calls.log"
        url="${*: -1}"
        if [[ " $* " == *" -I "* || " $* " == *" -fsSLI "* ]]; then
            echo "https://github.com/verycareful/kern-desktop/releases/tag/$(cat "$W/latest-tag")"
            exit 0
        fi
        out=""
        while (($#)); do [[ "$1" == -o ]] && out=$2; shift; done
        name=${url##*/}
        if [[ -e "$W/slow" && "$name" == *.AppImage ]]; then touch "$W/copying"; sleep 30; fi
        exec /usr/bin/cp "$W/release/$name" "$out"
        """
    ),
}


CURRENT = """\
theme_mode="system"
interface_size=90
follow.colours=true
follow.accent=true
follow.fonts=true
follow.radius=true
accent="slate"
new_tab_folder=null
new_tab_default="folder"
tab_after_close="recent"
view_mode="list"
show_hidden=false
single_click_left=true
single_click_right=false
single_click_centre=false
single_click_editor=false
time_format="system"
terminal=null
scan_documents=true
scan_downloads=true
scan_roots=[]
word_wrap=false
show_errors=true
spelling=true
spelling_language=null
error_log=true
editor_zoom=1
panel_order=["places","folder","pinned"]
editor_panel_order=["places","pinned"]
folder_menu="standard"
service_menus=false
"""

# The walk's questions in order, with the defaults: no accent question, since the
# accent follows the system.
WALK_PROMPTS = (
    b"Theme", b"Interface size", b"colours?", b"accent colour?", b"fonts?", b"corner radius?",
    b"File manager panel order", b"Editor window panel order", b"New tab folder",
    b"Ctrl+T opens", b"After closing a tab", b"View of new folder views", b"Show hidden items",
    b"Left panel opens with", b"Right panel opens with",
    b"File manager list and grid open with", b"Editor window file tree opens with",
    b"Time of day in dates", b"Right-click menu of the file manager",
    b"Offer actions of installed programs", b"Terminal",
    b"Walk Documents", b"Walk Downloads", b"Add a folder", b"Wrap long lines", b"Show syntax errors", b"Text size",
    b"Check spelling", b"Spelling language",
    b"Write an error log",
)


class World:
    def __init__(self) -> None:
        self._tmp = tempfile.TemporaryDirectory(prefix="installer-")
        self.root = Path(self._tmp.name)
        self.home = self.root / "home"
        self.sysroot = self.root / "sysroot"
        self.bin = self.root / "bin"
        self.release = self.root / "release"
        for d in (self.home, self.bin, self.release):
            d.mkdir()
        for name, body in STANDINS.items():
            self.script(self.bin / name, body)
        (self.root / "current-settings").write_text(CURRENT)
        self.make_release()

    def close(self) -> None:
        self._tmp.cleanup()

    def script(self, path: Path, body: str) -> None:
        path.write_text("#!/bin/bash\n" + body + "\n")
        path.chmod(path.stat().st_mode | stat.S_IXUSR)

    def make_release(self, version: str = CARGO_VERSION) -> None:
        for f in self.release.iterdir():
            f.unlink()
        kern = FAKE_KERN.replace("__WORLD__", str(self.root))
        appimage = (
            FAKE_APPIMAGE.replace("__KERN__", kern)
            .replace("__APP__", APP_ID)
            .replace("__DESKTOP__", DESKTOP.strip())
        )
        names = {
            f"{APP_ID}_{version}_amd64.AppImage": appimage,
            f"{APP_ID}_{version}_amd64.deb": "not a real deb\n",
            "uninstall.sh": (ROOT / "uninstall.sh").read_text()
            if (ROOT / "uninstall.sh").exists()
            else "#!/bin/bash\n",
        }
        sums = []
        for name, body in names.items():
            p = self.release / name
            p.write_text(body)
            p.chmod(0o755)
            sums.append(f"{hashlib.sha256(body.encode()).hexdigest()}  {name}")
        (self.release / "SHA256SUMS").write_text("\n".join(sums) + "\n")
        (self.root / "latest-tag").write_text(version.replace("+", ".", 1) + "\n")

    def env(self) -> dict:
        return {
            "PATH": f"{self.bin}:/usr/bin:/bin",
            "HOME": str(self.home),
            "XDG_CONFIG_HOME": str(self.home / ".config"),
            "XDG_STATE_HOME": str(self.home / ".local" / "state"),
            "XDG_DATA_HOME": str(self.home / ".local" / "share"),
            "W": str(self.root),
            "DESTDIR": str(self.sysroot),
            "TMPDIR": str(self.root),
            "TERM": "xterm-256color",
            "NO_COLOR": "1",
        }

    def bash(
        self,
        body: str,
        sources=("ui.sh", "common.sh", "release.sh", "layout.sh"),
        path: str | None = None,
        env_changes: dict | None = None,
    ) -> subprocess.CompletedProcess:
        prelude = "".join(f"source {INSTALLER / s}; " for s in sources)
        env = self.env()
        if path is not None:
            env["PATH"] = path
        for key, value in (env_changes or {}).items():
            if value is None:
                env.pop(key, None)
            else:
                env[key] = value
        return subprocess.run(
            ["/usr/bin/bash", "--noprofile", "--norc", "-c", prelude + body],
            capture_output=True,
            text=True,
            env=env,
            stdin=subprocess.DEVNULL,
            start_new_session=True,
            timeout=60,
        )

    def calls(self) -> str:
        p = self.root / "calls.log"
        return p.read_text() if p.exists() else ""

    @property
    def lib(self) -> Path:
        return self.home / ".local" / "lib" / "kern"

    @property
    def share(self) -> Path:
        return self.home / ".local" / "share"


class Release(unittest.TestCase):
    def setUp(self) -> None:
        self.w = World()
        self.addCleanup(self.w.close)

    def test_fetch_from_dir_verifies_and_names_the_assets(self) -> None:
        r = self.w.bash(
            f'd=$(mktemp -d -p "$W"); release_fetch "{self.w.release}" "$d"; '
            'echo "v=$REL_VERSION"; basename "$REL_APPIMAGE"; basename "$REL_DEB"; basename "$REL_UNINSTALL"'
        )
        self.assertEqual(r.returncode, 0, r.stderr)
        lines = r.stdout.split()
        self.assertEqual(lines[0], f"v={VERSION}")
        self.assertEqual(lines[1], f"{APP_ID}_{CARGO_VERSION}_amd64.AppImage")
        self.assertEqual(lines[2], f"{APP_ID}_{CARGO_VERSION}_amd64.deb")
        self.assertEqual(lines[3], "uninstall.sh")

    def test_fetch_takes_assets_named_after_the_tag(self) -> None:
        # The release workflow publishes the bundles under the tag, not the
        # Cargo version.
        self.w.make_release(VERSION)
        r = self.w.bash(
            f'd=$(mktemp -d -p "$W"); release_fetch "{self.w.release}" "$d"; '
            'echo "v=$REL_VERSION"; basename "$REL_APPIMAGE"; basename "$REL_DEB"'
        )
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(
            r.stdout.split(),
            [
                f"v={VERSION}",
                f"{APP_ID}_{VERSION}_amd64.AppImage",
                f"{APP_ID}_{VERSION}_amd64.deb",
            ],
        )

    def test_corrupted_asset_aborts_before_any_install_file(self) -> None:
        app = next(self.w.release.glob("*.AppImage"))
        data = bytearray(app.read_bytes())
        data[20] ^= 1
        app.write_bytes(bytes(data))
        r = self.w.bash(
            f'd=$(mktemp -d -p "$W"); release_fetch "{self.w.release}" "$d" && '
            'layout_install user appimage "$REL_VERSION" "$REL_APPIMAGE" "$REL_DEB" "$REL_UNINSTALL"'
        )
        self.assertEqual(r.returncode, 1, r.stderr)
        self.assertIn("checksum", r.stderr.lower())
        self.assertFalse(self.w.lib.exists())

    def test_asset_missing_from_sums_is_refused(self) -> None:
        sums = self.w.release / "SHA256SUMS"
        sums.write_text("".join(l + "\n" for l in sums.read_text().splitlines() if not l.endswith(".deb")))
        r = self.w.bash(f'd=$(mktemp -d -p "$W"); release_fetch "{self.w.release}" "$d"')
        self.assertEqual(r.returncode, 1)
        self.assertIn(".deb", r.stderr)

    def test_unsafe_name_in_sums_is_refused(self) -> None:
        sums = self.w.release / "SHA256SUMS"
        sums.write_text(sums.read_text() + f"{'0' * 64}  ../evil.AppImage\n")
        r = self.w.bash(f'd=$(mktemp -d -p "$W"); release_fetch "{self.w.release}" "$d"')
        self.assertEqual(r.returncode, 1)
        self.assertIn("evil", r.stderr)

    def test_version_gt(self) -> None:
        cases = [
            ("0.1.0.10", "0.1.0.9", 0),
            ("0.1.0.9", "0.1.0.10", 1),
            ("0.1.0.0", "0.1.0.0", 1),
            ("0.1.0.0.1", "0.1.0.0", 0),
            ("0.1.0.0", "0.1.0.0.1", 1),
            ("1.0.0.0", "0.9.9.9", 0),
        ]
        for a, b, want in cases:
            r = self.w.bash(f"version_gt {a} {b}")
            self.assertEqual(r.returncode, want, f"version_gt {a} {b}")

    def test_cargo_to_label(self) -> None:
        r = self.w.bash(
            "cargo_to_label 0.1.0+0.103; cargo_to_label 0.1.0+0; cargo_to_label 0.1.0.0"
        )
        self.assertEqual(r.stdout.split(), ["0.1.0.0.103", "0.1.0.0", "0.1.0.0"])


class Layout(unittest.TestCase):
    def setUp(self) -> None:
        self.w = World()
        self.addCleanup(self.w.close)

    def assertDirsOpenToAll(self, top: Path) -> None:
        dirs = [top, *(p for p in top.rglob("*") if p.is_dir() and not p.is_symlink())]
        self.assertGreater(len(dirs), 1)
        for d in dirs:
            self.assertEqual(stat.S_IMODE(d.stat().st_mode), 0o755, d)

    def install(self) -> subprocess.CompletedProcess:
        return self.w.bash(
            f'd=$(mktemp -d -p "$W"); release_fetch "{self.w.release}" "$d" && '
            'layout_install user appimage "$REL_VERSION" "$REL_APPIMAGE" "$REL_DEB" "$REL_UNINSTALL" && '
            'record_write user appimage "$REL_VERSION" ""'
        )

    def test_user_install_creates_the_documented_paths(self) -> None:
        r = self.install()
        self.assertEqual(r.returncode, 0, r.stderr)
        lib = self.w.lib
        self.assertTrue((lib / VERSION / "AppRun").is_file())
        self.assertEqual(os.readlink(lib / "current"), VERSION)
        self.assertDirsOpenToAll(lib / VERSION)
        launcher = self.w.home / ".local" / "bin" / "kern"
        self.assertFalse(launcher.is_symlink())
        self.assertTrue(os.access(launcher, os.X_OK))
        self.assertIn(str(lib / "current" / "AppRun"), launcher.read_text())
        entry = (self.w.share / "applications" / f"{APP_ID}.desktop").read_text()
        self.assertIn(f"Exec={launcher} %F", entry)
        self.assertNotIn("Exec=kern", entry)
        self.assertTrue((self.w.share / "icons/hicolor/scalable/apps/kern.svg").is_file())
        self.assertTrue((self.w.share / "icons/hicolor/32x32/apps/kern.png").is_file())
        self.assertTrue((self.w.share / f"metainfo/{APP_ID}.metainfo.xml").is_file())
        self.assertTrue((lib / "uninstall.sh").is_file())
        rec = (lib / "install.env").read_text().splitlines()
        self.assertIn(f"KERN_VERSION={VERSION}", rec)
        self.assertIn("KERN_SCOPE=user", rec)
        self.assertIn("KERN_FORMAT=appimage", rec)
        self.assertIn("KERN_PREV_FM=", rec)
        self.assertIn("update-desktop-database", self.w.calls())

    @unittest.skipIf(os.geteuid() == 0, "root opens a 0000 directory, so the lock models nothing")
    def test_install_through_sudo_never_enters_a_root_only_directory(self) -> None:
        # The system scope's switch to root, kept inside the world: the user
        # paths, with every layout command run through sudo.
        r = self.w.bash(
            'eval "$(declare -f scope_paths | sed 1s/scope_paths/user_paths/)"; '
            'scope_paths() { user_paths user; L_SUDO=(sudo); }; '
            f'd=$(mktemp -d -p "$W"); release_fetch "{self.w.release}" "$d" && '
            'layout_install system appimage "$REL_VERSION" "$REL_APPIMAGE" "$REL_DEB" "$REL_UNINSTALL"'
        )
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("sudo mktemp -d", self.w.calls())
        self.assertTrue((self.w.lib / VERSION / "AppRun").is_file())
        self.assertDirsOpenToAll(self.w.lib / VERSION)
        self.assertEqual([p.name for p in self.w.lib.glob(".stage-*")], [])

    def install_system(self) -> subprocess.CompletedProcess:
        return self.w.bash(
            f'd=$(mktemp -d -p "$W"); release_fetch "{self.w.release}" "$d" && '
            'layout_install system appimage "$REL_VERSION" "$REL_APPIMAGE" "$REL_DEB" "$REL_UNINSTALL" && '
            'record_write system appimage "$REL_VERSION" ""'
        )

    def test_system_paths_are_fixed_without_destdir(self) -> None:
        show = 'scope_paths system; echo "$L_LIB|$L_BIN|$L_SHARE"'
        fixed = "/opt/kern|/usr/local/bin/kern|/usr/local/share"
        for destdir in (None, "", "/", "//"):
            r = self.w.bash(show, env_changes={"DESTDIR": destdir})
            self.assertEqual(r.stdout.strip(), fixed, destdir)
        r = self.w.bash(show, env_changes={"DESTDIR": "/stage/root/"})
        self.assertEqual(
            r.stdout.strip(),
            "/stage/root/opt/kern|/stage/root/usr/local/bin/kern|/stage/root/usr/local/share",
        )
        r = self.w.bash('scope_paths user; echo "$L_LIB"')
        self.assertEqual(r.stdout.strip(), str(self.w.lib))

    def test_relative_destdir_is_refused(self) -> None:
        r = self.w.bash('scope_paths system; echo reached', env_changes={"DESTDIR": "stage"})
        self.assertEqual(r.returncode, 1)
        self.assertIn("DESTDIR must be an absolute path", r.stderr)
        self.assertNotIn("reached", r.stdout)

    def test_system_install_under_destdir_writes_only_there(self) -> None:
        r = self.install_system()
        self.assertEqual(r.returncode, 0, r.stderr)
        stage = self.w.sysroot
        lib = stage / "opt" / "kern"
        self.assertTrue((lib / VERSION / "AppRun").is_file())
        self.assertEqual(os.readlink(lib / "current"), VERSION)
        self.assertTrue((lib / "uninstall.sh").is_file())
        self.assertIn("KERN_SCOPE=system", (lib / "install.env").read_text().splitlines())
        # The files name the paths they have once the tree is copied to /.
        launcher = stage / "usr" / "local" / "bin" / "kern"
        self.assertIn("exec /opt/kern/current/AppRun ", launcher.read_text())
        share = stage / "usr" / "local" / "share"
        entry = (share / "applications" / f"{APP_ID}.desktop").read_text()
        self.assertIn("Exec=/usr/local/bin/kern %F", entry)
        self.assertTrue((share / "icons/hicolor/scalable/apps/kern.svg").is_file())
        self.assertTrue((share / f"metainfo/{APP_ID}.metainfo.xml").is_file())
        placed = (lib / "installed-files").read_text().splitlines()
        self.assertIn("/usr/local/bin/kern", placed)
        self.assertIn(f"/usr/local/share/applications/{APP_ID}.desktop", placed)
        self.assertTrue(all(p.startswith("/usr/local/") for p in placed), placed)
        # The world's user can write the stage, so nothing runs through sudo,
        # and apt is never asked.
        self.assertNotIn("sudo", self.w.calls())
        self.assertNotIn("apt-get", self.w.calls())
        self.assertFalse(self.w.lib.exists())

    def test_installed_kern_finds_a_system_install_under_destdir(self) -> None:
        self.assertEqual(self.install_system().returncode, 0)
        r = self.w.bash('installed_kern; echo "$FOUND|$KERN_SCOPE|$KERN_VERSION"')
        self.assertEqual(r.stdout.strip(), f"record-system|system|{VERSION}")

    def test_a_foreign_system_entry_under_destdir_is_reported(self) -> None:
        apps = self.w.sysroot / "usr" / "share" / "applications"
        apps.mkdir(parents=True)
        (apps / f"{APP_ID}.desktop").write_text(DESKTOP)
        r = self.w.bash('installed_kern; echo "$FOUND"')
        self.assertEqual(r.stdout.strip(), f"foreign {apps / f'{APP_ID}.desktop'}")

    def test_a_staged_root_is_never_given_the_hosts_deb(self) -> None:
        # dpkg-query answers that the host has Kern's deb: a staged root
        # neither adopts it nor installs the deb itself.
        self.w.script(
            self.w.bin / "dpkg-query",
            f'printf "install ok installed|{CARGO_VERSION}"',
        )
        sources = ("ui.sh", "common.sh", "release.sh", "layout.sh", "install-main.sh")
        r = self.w.bash('installed_kern; echo "$FOUND"; format_for system', sources=sources)
        self.assertEqual(r.stdout.split(), ["none", "appimage"])
        r = self.w.bash(
            'installed_kern; echo "$FOUND"; format_for system',
            sources=sources,
            env_changes={"DESTDIR": None},
        )
        self.assertEqual(r.stdout.split(), ["deb", "deb"])

    def test_remove_under_destdir_deletes_the_staged_files(self) -> None:
        self.assertEqual(self.install_system().returncode, 0)
        share = self.w.sysroot / "usr" / "local" / "share"
        other = share / "applications" / "other.desktop"
        other.write_text("[Desktop Entry]\n")
        r = self.w.bash('installed_kern; layout_remove')
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertFalse((self.w.sysroot / "opt" / "kern").exists())
        self.assertFalse((self.w.sysroot / "usr" / "local" / "bin" / "kern").exists())
        self.assertFalse((share / "applications" / f"{APP_ID}.desktop").exists())
        self.assertFalse((share / "icons/hicolor/scalable/apps/kern.svg").exists())
        self.assertTrue(other.exists())

    def test_record_read_parses_without_sourcing(self) -> None:
        self.assertEqual(self.install().returncode, 0)
        rec = self.w.lib / "install.env"
        rec.write_text(rec.read_text() + "KERN_PREV_FM=$(touch $W/pwned)\n")
        r = self.w.bash(f'record_read "{rec}"; echo "$KERN_VERSION|$KERN_PREV_FM"')
        self.assertEqual(r.stdout.strip(), f"{VERSION}|$(touch $W/pwned)")
        self.assertFalse((self.w.root / "pwned").exists())

    def test_installed_kern_finds_none_record_and_foreign(self) -> None:
        r = self.w.bash('installed_kern; echo "$FOUND"')
        self.assertEqual(r.stdout.strip(), "none")
        self.assertEqual(self.install().returncode, 0)
        r = self.w.bash('installed_kern; echo "$FOUND|$KERN_VERSION"')
        self.assertEqual(r.stdout.strip(), f"record-user|{VERSION}")

    def test_launcher_starts_kern_with_its_arguments(self) -> None:
        self.assertEqual(self.install().returncode, 0)
        launcher = self.w.home / ".local" / "bin" / "kern"
        r = subprocess.run([str(launcher), "a b", "c"], capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("launch a b c", (self.w.root / "calls.log").read_text())

    def test_launcher_hands_kern_the_directory_it_was_run_from(self) -> None:
        self.assertEqual(self.install().returncode, 0)
        launcher = self.w.home / ".local" / "bin" / "kern"
        here = self.w.root / "run from here"
        here.mkdir()
        r = subprocess.run([str(launcher), "CLAUDE.md"], cwd=here, capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual((self.w.root / "owd.log").read_text().strip(), str(here))

    def run_launcher(self, env: dict[str, str]) -> str:
        """Starts the installed launcher with `env` and answers the GTK_THEME record Kern got."""
        launcher = self.w.home / ".local" / "bin" / "kern"
        r = subprocess.run([str(launcher)], env=env, capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr)
        return (self.w.root / "theme.log").read_text().strip()

    def test_launcher_records_the_gtk_theme_set_before_the_bundle_replaces_it(self) -> None:
        self.assertEqual(self.install().returncode, 0)
        base = {k: v for k, v in os.environ.items() if not k.startswith(("GTK_THEME", "KERNKRAFT_"))}
        self.assertEqual(self.run_launcher({**base, "GTK_THEME": "Breeze:dark"}), "Breeze:dark|none")
        # A record left from an earlier start is replaced, not kept beside the new one.
        stale = {**base, "GTK_THEME": "Arc", "KERNKRAFT_OUTER_GTK_THEME_UNSET": "1"}
        self.assertEqual(self.run_launcher(stale), "Arc|none")
        # Set but empty is still set: the program Kern starts gets it empty, as the desktop had it.
        self.assertEqual(self.run_launcher({**base, "GTK_THEME": ""}), "|none")

    def test_launcher_records_that_no_gtk_theme_was_set(self) -> None:
        self.assertEqual(self.install().returncode, 0)
        base = {k: v for k, v in os.environ.items() if not k.startswith(("GTK_THEME", "KERNKRAFT_"))}
        self.assertEqual(self.run_launcher(base), "none|1")
        stale = {**base, "KERNKRAFT_OUTER_GTK_THEME": "Adwaita:dark"}
        self.assertEqual(self.run_launcher(stale), "none|1")

    def test_reinstall_replaces_a_symlinked_launcher(self) -> None:
        self.assertEqual(self.install().returncode, 0)
        launcher = self.w.home / ".local" / "bin" / "kern"
        launcher.unlink()
        os.symlink(self.w.lib / "current" / "AppRun", launcher)
        self.assertEqual(self.install().returncode, 0)
        self.assertFalse(launcher.is_symlink())
        r = subprocess.run([str(launcher)], capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr)

    def test_foreign_launcher_is_reported_not_replaced(self) -> None:
        bin_dir = self.w.home / ".local" / "bin"
        bin_dir.mkdir(parents=True)
        os.symlink("/elsewhere/kern", bin_dir / "kern")
        r = self.w.bash('installed_kern; echo "$FOUND"')
        self.assertTrue(r.stdout.strip().startswith("foreign"), r.stdout)
        self.assertIn(str(bin_dir / "kern"), r.stdout)
        self.assertEqual(os.readlink(bin_dir / "kern"), "/elsewhere/kern")

    def test_foreign_desktop_entry_is_reported(self) -> None:
        apps = self.w.share / "applications"
        apps.mkdir(parents=True)
        (apps / f"{APP_ID}.desktop").write_text(DESKTOP)
        r = self.w.bash('installed_kern; echo "$FOUND"')
        self.assertTrue(r.stdout.strip().startswith("foreign"), r.stdout)

    def test_remove_deletes_only_what_was_installed(self) -> None:
        self.assertEqual(self.install().returncode, 0)
        other = self.w.share / "applications" / "other.desktop"
        other.write_text("[Desktop Entry]\n")
        r = self.w.bash('installed_kern; layout_remove')
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertFalse(self.w.lib.exists())
        self.assertFalse((self.w.home / ".local/bin/kern").exists())
        self.assertFalse((self.w.share / "applications" / f"{APP_ID}.desktop").exists())
        self.assertFalse((self.w.share / "icons/hicolor/scalable/apps/kern.svg").exists())
        self.assertTrue(other.exists())


# Settings defaults, from `impl Default for Settings` (src-tauri/src/store.rs)
# and kernkraft-theme's Mode, KernAccent and Follow defaults.
DEFAULTS = {
    "theme_mode": "system",
    "interface_size": 90,
    "follow": {"colours": True, "accent": True, "fonts": True, "radius": True},
    "accent": "slate",
    "new_tab_folder": None,
    "new_tab_default": "folder",
    "tab_after_close": "recent",
    "view_mode": "list",
    "show_hidden": False,
    "single_click_left": True,
    "single_click_right": False,
    "single_click_centre": False,
    "single_click_editor": False,
    "time_format": "system",
    "terminal": None,
    "scan_documents": True,
    "scan_downloads": True,
    "scan_roots": [],
    "word_wrap": False,
    "show_errors": True,
    "spelling": True,
    "spelling_language": None,
    "error_log": True,
    "editor_zoom": 1,
    "panel_order": ["places", "folder", "pinned"],
    "editor_panel_order": ["places", "pinned"],
    "folder_menu": "standard",
    "service_menus": False,
}


class Walk(unittest.TestCase):
    def setUp(self) -> None:
        self.w = World()
        self.addCleanup(self.w.close)
        self.s = Session(
            f"source {INSTALLER / 'ui.sh'}; source {INSTALLER / 'common.sh'}; source {INSTALLER / 'settings.sh'}; ui_init; "
            'settings_walk "$W/patch.json"; printf "RESULT=done\\n" >&3',
            env=self.w.env(),
        )

    def answer(self, prompt: bytes, *keys: bytes) -> None:
        self.s.expect(prompt)
        self.s.send(*keys, ENTER)

    def patch(self) -> dict:
        self.assertEqual(self.s.result(), "done")
        self.assertEqual(self.s.finish(), 0)
        return json.loads((self.w.root / "patch.json").read_text())

    def defaults_until_folder(self) -> None:
        for p in (b"Theme", b"Interface size", b"colours?", b"accent colour?", b"fonts?",
                  b"corner radius?"):
            self.answer(p)

    def test_enter_everywhere_writes_the_defaults(self) -> None:
        for p in WALK_PROMPTS:
            self.answer(p)
        self.assertEqual(self.patch(), DEFAULTS)

    def test_choices_are_written(self) -> None:
        self.answer(b"Theme", DOWN, DOWN)  # Dark
        self.answer(b"Interface size", DOWN, DOWN)  # 110 %
        self.answer(b"colours?")
        self.answer(b"accent colour?", DOWN)  # No: the accent is asked
        self.answer(b"Accent colour", DOWN, DOWN, DOWN, DOWN)  # Ocean
        self.answer(b"fonts?", DOWN)
        self.answer(b"corner radius?")
        self.answer(b"File manager panel order", DOWN, DOWN)  # Files, Places, Pinned and Recent
        self.answer(b"Editor window panel order", DOWN)
        self.answer(b"New tab folder")
        self.answer(b"Ctrl+T opens", DOWN)
        self.answer(b"After closing a tab", DOWN)  # The tab beside it
        self.answer(b"View of new folder views", DOWN)
        self.answer(b"Show hidden items", UP)
        self.answer(b"Left panel opens with", UP)  # Double click
        self.answer(b"Right panel opens with", DOWN)  # Single click
        self.answer(b"File manager list and grid open with", DOWN)
        self.answer(b"Editor window file tree opens with")
        self.answer(b"Time of day in dates", DOWN, DOWN)  # 24-hour
        self.answer(b"Right-click menu of the file manager", DOWN, DOWN)  # Expanded
        self.answer(b"Offer actions of installed programs", UP)  # Yes
        self.answer(b"Terminal", b"foot")
        self.answer(b"Walk Documents", DOWN)
        self.answer(b"Walk Downloads")
        self.answer(b"Add a folder")
        self.answer(b"Wrap long lines", UP)
        self.answer(b"Show syntax errors", DOWN)  # No
        self.answer(b"Text size", DOWN, DOWN)  # 150 %
        self.answer(b"Check spelling", DOWN)  # No
        self.answer(b"Spelling language", DOWN, DOWN)  # American English
        self.answer(b"Write an error log", DOWN)  # No
        p = self.patch()
        self.assertEqual(p["theme_mode"], "dark")
        self.assertEqual(p["interface_size"], 110)
        self.assertEqual(p["follow"], {"colours": True, "accent": False, "fonts": False, "radius": True})
        self.assertEqual(p["accent"], "ocean")
        self.assertEqual(p["new_tab_default"], "current")
        self.assertEqual(p["tab_after_close"], "neighbour")
        self.assertEqual(p["view_mode"], "grid")
        self.assertTrue(p["show_hidden"])
        self.assertFalse(p["single_click_left"])
        self.assertTrue(p["single_click_right"])
        self.assertTrue(p["single_click_centre"])
        self.assertFalse(p["single_click_editor"])
        self.assertEqual(p["time_format"], "24")
        self.assertEqual(p["panel_order"], ["folder", "places", "pinned"])
        self.assertEqual(p["editor_panel_order"], ["pinned", "places"])
        self.assertEqual(p["folder_menu"], "expanded")
        self.assertTrue(p["service_menus"])
        self.assertEqual(p["terminal"], "foot")
        self.assertFalse(p["scan_documents"])
        self.assertTrue(p["word_wrap"])
        self.assertFalse(p["show_errors"])
        self.assertEqual(p["editor_zoom"], 1.5)
        self.assertFalse(p["spelling"])
        self.assertEqual(p["spelling_language"], "en-US")
        self.assertFalse(p["error_log"])

    def test_bad_folder_is_asked_again_and_odd_names_round_trip(self) -> None:
        odd = self.w.home / 'my "odd" \\ dir'
        odd.mkdir()
        (self.w.home / "Projects").mkdir()
        self.defaults_until_folder()
        self.answer(b"File manager panel order")
        self.answer(b"Editor window panel order")
        self.answer(b"New tab folder", DOWN)  # Another folder
        self.answer(b"Folder for new tabs", b"relative/path")
        self.answer(b"Folder for new tabs", b"/does/not/exist")
        self.answer(b"Folder for new tabs", b"~/Projects")
        for p in (b"Ctrl+T opens", b"After closing a tab", b"View of new folder views", b"Show hidden items",
                  b"Left panel opens with", b"Right panel opens with",
                  b"File manager list and grid open with", b"Editor window file tree opens with", b"Time of day in dates",
                  b"Right-click menu of the file manager", b"Offer actions of installed programs",
                  b"Terminal", b"Walk Documents",
                  b"Walk Downloads"):
            self.answer(p)
        self.answer(b"Add a folder", str(odd).encode())
        self.answer(b"Add a folder", b"nope")
        self.answer(b"Add a folder", str(odd).encode())  # a repeat is not added twice
        self.answer(b"Add a folder")
        self.answer(b"Wrap long lines")
        self.answer(b"Show syntax errors")
        self.answer(b"Text size")
        self.answer(b"Check spelling")
        self.answer(b"Spelling language")
        self.answer(b"Write an error log")
        p = self.patch()
        self.assertEqual(p["new_tab_folder"], {"k": "Utf8", "v": str(self.w.home / "Projects")})
        self.assertEqual(p["scan_roots"], [{"k": "Utf8", "v": str(odd)}])
        self.assertIn(b"not a folder", self.s.out)


INSTALL = ROOT / "install.sh"
UNINSTALL = ROOT / "uninstall.sh"
OLD_CARGO = "0.2.2+0.5"
OLD_VERSION = "0.2.2.0.5"


class Flows(unittest.TestCase):
    """install.sh and uninstall.sh as built, driven through a pty."""

    def setUp(self) -> None:
        self.w = World()
        self.addCleanup(self.w.close)
        (self.w.root / "default-fm").write_text("org.kde.dolphin.desktop\n")
        self.config = self.w.home / ".config" / "kern"
        self.state = self.w.home / ".local" / "state" / "kern"

    def script_env(self, script: Path) -> dict:
        """The world's environment. The uninstaller gets no DESTDIR, with which it
        looks only at the stage: these tests remove the user's own install, which
        is found before any system path is looked at."""
        env = self.w.env()
        if script == UNINSTALL:
            del env["DESTDIR"]
        return env

    def run_script(self, script: Path, *args: str) -> Session:
        quoted = " ".join(f"'{a}'" for a in args)
        return Session(f"bash {script} {quoted}", env=self.script_env(script))

    def install(self, *args: str) -> Session:
        return self.run_script(INSTALL, "--from", str(self.w.release), *args)

    def answer(self, s: Session, prompt: bytes, *keys: bytes) -> None:
        s.expect(prompt)
        s.send(*keys, ENTER)

    def unattended(self, script: Path = INSTALL, *args: str) -> subprocess.CompletedProcess:
        a = ["--from", str(self.w.release)] if script == INSTALL else []
        return subprocess.run(
            ["setsid", "bash", str(script), *a, "--defaults", *args],
            capture_output=True, text=True, env=self.script_env(script),
            stdin=subprocess.DEVNULL, timeout=60,
        )

    def stage(self) -> Path:
        """Stages an install for everyone under DESTDIR, beside the user's own."""
        s = self.reinstall((), (), everyone=True)
        self.answer(s, b"everything it opens", DOWN)
        self.answer(s, b"Launch Kern now?", DOWN)
        self.assertEqual(s.finish(), 0)
        return self.w.sysroot / "opt" / "kern"

    def staged_uninstall(self, destdir: str) -> subprocess.CompletedProcess:
        return subprocess.run(
            ["setsid", "bash", str(UNINSTALL), "--defaults"],
            capture_output=True, text=True, env={**self.w.env(), "DESTDIR": destdir},
            stdin=subprocess.DEVNULL, timeout=60,
        )

    def installed_old(self) -> None:
        self.w.make_release(OLD_CARGO)
        r = self.unattended()
        self.assertEqual(r.returncode, 0, r.stderr)
        self.w.make_release()

    def user_data(self) -> dict:
        self.config.mkdir(parents=True, exist_ok=True)
        self.state.mkdir(parents=True, exist_ok=True)
        files = {
            self.config / "settings.json": b'{"theme_mode":"dark"}',
            self.state / "pins.json": b'{"pins":[1]}',
            self.state / "recents.json": b'{"recents":[2]}',
        }
        for p, b in files.items():
            p.write_bytes(b)
        return files

    def test_fresh_install_full_flow(self) -> None:
        s = self.install()
        s.expect(b"Thank you for choosing Kern")
        self.answer(s, b"Install Kern for")
        self.answer(s, b"Customise Kern now?")
        for p in WALK_PROMPTS:
            self.answer(s, p)
        s.expect(b"Web pages, images, mail")
        self.answer(s, b"everything it opens", UP)
        self.answer(s, b"Launch Kern now?", DOWN)
        s.expect(b"Kern " + VERSION.encode() + b" is installed")
        self.assertEqual(s.finish(), 0)
        self.assertTrue((self.w.lib / VERSION / "AppRun").is_file())
        self.assertEqual(json.loads((self.w.root / "applied.json").read_text()), DEFAULTS)
        rec = (self.w.lib / "install.env").read_text()
        self.assertIn("KERN_PREV_FM=\n", rec)
        self.assertIn("kern --make-default", self.w.calls())
        self.assertNotIn("xdg-mime default", self.w.calls())
        self.assertNotIn("launch", self.w.calls())

    def test_no_customising_applies_nothing_and_launch_starts_kern(self) -> None:
        s = self.install()
        self.answer(s, b"Install Kern for")
        self.answer(s, b"Customise Kern now?", DOWN)
        self.answer(s, b"everything it opens")
        self.answer(s, b"Launch Kern now?")
        self.assertEqual(s.finish(), 0)
        self.assertFalse((self.w.root / "applied.json").exists())
        self.assertNotIn("kern --make-default", self.w.calls())
        self.assertIn("KERN_PREV_FM=\n", (self.w.lib / "install.env").read_text())
        for _ in range(50):
            if "launch" in self.w.calls():
                break
            time.sleep(0.05)
        self.assertIn("launch", self.w.calls())

    def test_existing_at_latest_offers_reinstall_and_cancel_only(self) -> None:
        self.assertEqual(self.unattended().returncode, 0)
        s = self.install()
        s.expect(b"Fresh reinstall")
        s.expect(b"Cancel")
        s.send(DOWN, ENTER)
        self.assertEqual(s.finish(), 0)
        self.assertNotIn(b"Update to", s.out)
        self.assertIn(b"up to date", s.out)

    def test_update_keeps_settings_pins_and_recents(self) -> None:
        self.installed_old()
        files = self.user_data()
        s = self.install()
        self.answer(s, b"Update to " + VERSION.encode())
        self.answer(s, b"Change any settings?")
        s.expect(b"updated to " + VERSION.encode())
        self.assertEqual(s.finish(), 0)
        for p, b in files.items():
            self.assertEqual(p.read_bytes(), b)
        self.assertNotIn(b"Theme", s.out)
        self.assertFalse((self.w.lib / OLD_VERSION).exists())
        self.assertIn(f"KERN_VERSION={VERSION}", (self.w.lib / "install.env").read_text())

    def reinstall(self, settings_keys: tuple, pins_keys: tuple, binds_keys: tuple | None = None,
                  everyone: bool = False) -> Session:
        # Kern is at the latest release, so Fresh reinstall is the first entry. The binds question
        # is asked only when a binds.json is there, so a test that has one passes its answer.
        s = self.install()
        s.expect(b"Fresh reinstall")
        s.expect(b"Cancel")
        s.send(ENTER)
        self.answer(s, b"Settings", *settings_keys)
        self.answer(s, b"Pins and recents", *pins_keys)
        if binds_keys is not None:
            self.answer(s, b"Key and mouse binds", *binds_keys)
        self.answer(s, b"Install Kern for", *((DOWN,) if everyone else ()))
        return s

    def binds_file(self) -> tuple[Path, bytes]:
        self.config.mkdir(parents=True, exist_ok=True)
        path, body = self.config / "binds.json", b'{"binds":{"tab.close":["F9"]}}'
        path.write_bytes(body)
        return path, body

    def current(self, **lines: str) -> None:
        """Replaces lines of what the new Kern prints as the current settings."""
        path = self.w.root / "current-settings"
        text = path.read_text()
        for key, value in lines.items():
            text = re.sub(rf"(?m)^{key}=.*$", lambda _: f"{key}={value}", text)
        path.write_text(text)

    def update(self, change: bool) -> Session:
        s = self.install()
        self.answer(s, b"Update to " + VERSION.encode())
        self.answer(s, b"Change any settings?", *((UP,) if change else ()))
        return s

    def walk(self, s: Session, **keys: tuple) -> None:
        """Answers every question of a walk, with Enter unless `keys` has the prompt."""
        wanted = {k.replace("_", " "): v for k, v in keys.items()}
        for p in WALK_PROMPTS:
            self.answer(s, p, *wanted.get(p.decode().rstrip("?"), ()))

    def updated(self, s: Session) -> None:
        s.expect(b"updated to " + VERSION.encode())
        self.assertEqual(s.finish(), 0)

    def applied(self) -> dict | None:
        p = self.w.root / "applied.json"
        return json.loads(p.read_text()) if p.exists() else None

    def recorded(self) -> str | None:
        p = self.w.root / "recorded"
        return p.read_text().strip() if p.exists() else None

    def test_update_that_changes_nothing_asks_one_question(self) -> None:
        self.installed_old()
        path, body = self.binds_file()
        s = self.update(change=False)
        self.updated(s)
        self.assertNotIn(b"Theme", s.out)
        self.assertNotIn(b"Key and mouse binds", s.out)
        self.assertEqual(path.read_bytes(), body)
        self.assertIsNone(self.applied())
        self.assertEqual(self.recorded(), OLD_VERSION)

    def test_a_walk_answered_with_enter_changes_nothing(self) -> None:
        self.installed_old()
        self.current(theme_mode='"dark"', interface_size="125", editor_zoom="1.1",
                     panel_order='["pinned","folder","places"]')
        s = self.update(change=True)
        self.walk(s)
        self.answer(s, b"everything it opens")
        self.updated(s)
        self.assertIn(b"Keep 110 %", s.out)
        self.assertIsNone(self.applied())

    def test_a_walk_writes_only_what_was_changed(self) -> None:
        self.installed_old()
        self.current(theme_mode='"dark"')
        s = self.update(change=True)
        self.answer(s, b"Theme", UP)  # Light
        for p in WALK_PROMPTS[1:]:
            self.answer(s, p, *((DOWN,) if p == b"Wrap long lines" else ()))
        self.answer(s, b"everything it opens")
        self.updated(s)
        self.assertEqual(self.applied(), {"theme_mode": "light"})

    def test_kept_paths_and_terminal_are_asked_with_their_current_values(self) -> None:
        self.installed_old()
        one, two = '{"k":"Utf8","v":"/one"}', '{"k":"Utf8","v":"/two"}'
        self.current(terminal='"foot"', new_tab_folder=one, scan_roots=f"[{one},{two}]")
        path = self.w.root / "current-settings"
        path.write_text(path.read_text() + "show.terminal=foot\nshow.new_tab_folder=/one\n"
                        f"scan_roots.0={one}\nshow.scan_roots.0=/one\n"
                        f"scan_roots.1={two}\nshow.scan_roots.1=/two\n")
        s = self.update(change=True)
        for p in WALK_PROMPTS:
            if p == b"New tab folder":
                self.answer(s, b"New tab folder (now: /one)", DOWN)  # Home
            elif p == b"Terminal":
                self.answer(s, b"Terminal (now: foot)", DOWN, DOWN)  # Let Kern pick one
            elif p == b"Add a folder":
                self.answer(s, b"Library folder /one")  # Keep
                self.answer(s, b"Library folder /two", DOWN)  # Remove
                self.answer(s, p)
            else:
                self.answer(s, p)
        self.answer(s, b"everything it opens")
        self.updated(s)
        self.assertEqual(
            self.applied(),
            {"new_tab_folder": None, "terminal": None, "scan_roots": [{"k": "Utf8", "v": "/one"}]},
        )

    def test_a_setting_the_new_kern_does_not_print_is_not_asked(self) -> None:
        self.installed_old()
        path = self.w.root / "current-settings"
        path.write_text(re.sub(r"(?m)^theme_mode=.*\n", "", path.read_text()))
        s = self.update(change=True)
        for p in WALK_PROMPTS[1:]:
            self.answer(s, p)
        self.answer(s, b"everything it opens")
        self.updated(s)
        self.assertNotIn(b"Theme", s.out)
        self.assertIsNone(self.applied())

    def test_update_asks_about_binds_after_the_walk_and_keeps_them_on_keep(self) -> None:
        self.installed_old()
        path, body = self.binds_file()
        s = self.update(change=True)
        self.walk(s)
        self.answer(s, b"Key and mouse binds")
        self.answer(s, b"everything it opens")
        self.updated(s)
        self.assertEqual(path.read_bytes(), body)
        self.assertEqual(list(self.config.glob("binds.json.backup-*")), [])

    def test_update_clear_moves_only_the_binds_aside_and_says_so(self) -> None:
        self.installed_old()
        files = self.user_data()
        path, body = self.binds_file()
        s = self.update(change=True)
        self.walk(s)
        self.answer(s, b"Key and mouse binds", DOWN)
        self.answer(s, b"everything it opens")
        self.updated(s)
        self.assertFalse(path.exists())
        self.assertEqual(next(self.config.glob("binds.json.backup-*")).read_bytes(), body)
        for p, b in files.items():
            self.assertEqual(p.read_bytes(), b)
        self.assertIn(b"Moved aside", s.out)
        self.assertIn(f"KERN_VERSION={VERSION}", (self.w.lib / "install.env").read_text())

    def test_settings_that_cannot_be_read_are_said_and_never_replaced_by_defaults(self) -> None:
        self.installed_old()
        path, body = self.binds_file()
        (self.w.root / "print-fails").touch()
        s = self.update(change=True)
        self.answer(s, b"Update without changing settings")
        self.updated(s)
        self.assertIn(b"not a settings file", s.out)
        self.assertNotIn(b"Theme", s.out)
        self.assertEqual(path.read_bytes(), body)
        self.assertIsNone(self.applied())

    def test_cancel_after_a_read_failure_changes_nothing(self) -> None:
        self.installed_old()
        (self.w.root / "print-fails").touch()
        s = self.update(change=True)
        self.answer(s, b"Update without changing settings", DOWN)  # Cancel
        s.expect(b"Nothing was changed")
        self.assertEqual(s.finish(), 0)
        self.assertIn(f"KERN_VERSION={OLD_VERSION}", (self.w.lib / "install.env").read_text())

    def test_a_release_without_the_flags_is_never_given_them(self) -> None:
        self.w.make_release("0.2.1+0")
        self.assertEqual(self.unattended().returncode, 0)
        self.w.make_release("0.2.1+2")
        (self.w.root / "print-fails").touch()
        s = self.install()
        self.answer(s, b"Update to 0.2.1.2")
        self.answer(s, b"Change any settings?", UP)
        s.expect(b"updated to 0.2.1.2")
        self.assertEqual(s.finish(), 0)
        self.assertIn(b"cannot report your current settings", s.out)
        self.assertNotIn(b"not a settings file", s.out)
        self.assertIsNone(self.recorded())

    def test_defaults_update_keeps_the_binds_asks_nothing_and_records_the_old_version(self) -> None:
        self.installed_old()
        path, body = self.binds_file()
        r = self.unattended()
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(path.read_bytes(), body)
        self.assertNotIn("Change any settings", r.stdout + r.stderr)
        self.assertEqual(self.recorded(), OLD_VERSION)

    def test_reinstall_keep_leaves_the_binds(self) -> None:
        self.assertEqual(self.unattended().returncode, 0)
        path, body = self.binds_file()
        s = self.reinstall((), (), ())
        self.answer(s, b"everything it opens", DOWN)
        self.answer(s, b"Launch Kern now?", DOWN)
        self.assertEqual(s.finish(), 0)
        self.assertEqual(path.read_bytes(), body)

    def test_reinstall_clear_moves_the_binds_aside_and_leaves_the_pins(self) -> None:
        self.assertEqual(self.unattended().returncode, 0)
        files = self.user_data()
        path, body = self.binds_file()
        s = self.reinstall((), (), (DOWN,))
        self.answer(s, b"everything it opens", DOWN)
        self.answer(s, b"Launch Kern now?", DOWN)
        self.assertEqual(s.finish(), 0)
        self.assertFalse(path.exists())
        self.assertEqual(next(self.config.glob("binds.json.backup-*")).read_bytes(), body)
        self.assertEqual((self.state / "pins.json").read_bytes(), files[self.state / "pins.json"])

    def test_reinstall_without_binds_does_not_ask(self) -> None:
        self.assertEqual(self.unattended().returncode, 0)
        s = self.reinstall((), ())
        self.answer(s, b"everything it opens", DOWN)
        self.answer(s, b"Launch Kern now?", DOWN)
        self.assertEqual(s.finish(), 0)
        self.assertNotIn(b"Key and mouse binds", s.out)

    def test_failed_reinstall_keeps_the_binds_even_when_clear_was_chosen(self) -> None:
        self.assertEqual(self.unattended().returncode, 0)
        path, body = self.binds_file()
        app = next(self.w.release.glob("*.AppImage"))
        app.write_text("#!/bin/bash\nexit 1\n")
        sums = [l for l in (self.w.release / "SHA256SUMS").read_text().splitlines() if not l.endswith(".AppImage")]
        sums.append(f"{hashlib.sha256(app.read_bytes()).hexdigest()}  {app.name}")
        (self.w.release / "SHA256SUMS").write_text("\n".join(sums) + "\n")
        s = self.reinstall((), (), (DOWN,))
        self.answer(s, b"everything it opens", DOWN)
        self.answer(s, b"Launch Kern now?", DOWN)
        s.expect(b"could not be extracted")
        self.assertEqual(s.finish(), 1)
        self.assertEqual(path.read_bytes(), body)

    def test_fresh_install_over_an_old_binds_file_asks_and_clear_moves_it_aside(self) -> None:
        path, body = self.binds_file()
        s = self.install()
        s.expect(b"Thank you for choosing Kern")
        self.answer(s, b"Key and mouse binds", DOWN)
        self.answer(s, b"Install Kern for")
        self.answer(s, b"Customise Kern now?", DOWN)
        self.answer(s, b"everything it opens", DOWN)
        self.answer(s, b"Launch Kern now?", DOWN)
        self.assertEqual(s.finish(), 0)
        self.assertFalse(path.exists())
        self.assertEqual(next(self.config.glob("binds.json.backup-*")).read_bytes(), body)

    def test_fresh_install_without_a_binds_file_does_not_ask(self) -> None:
        s = self.install()
        self.answer(s, b"Install Kern for")
        self.answer(s, b"Customise Kern now?", DOWN)
        self.answer(s, b"everything it opens", DOWN)
        self.answer(s, b"Launch Kern now?", DOWN)
        self.assertEqual(s.finish(), 0)
        self.assertNotIn(b"Key and mouse binds", s.out)

    def test_uninstall_names_the_binds_and_remove_deletes_them_with_the_rest(self) -> None:
        self.assertEqual(self.unattended().returncode, 0)
        self.binds_file()
        u = self.run_script(UNINSTALL)
        self.answer(u, b"Remove Kern", UP)
        self.answer(u, b"Settings, binds, pins and recents", DOWN)
        u.expect(b"binds")
        self.assertEqual(u.finish(), 0)
        self.assertFalse(self.config.exists())

    def test_uninstall_keep_leaves_the_binds_and_says_so(self) -> None:
        self.assertEqual(self.unattended().returncode, 0)
        path, body = self.binds_file()
        u = self.run_script(UNINSTALL)
        self.answer(u, b"Remove Kern", UP)
        self.answer(u, b"Settings, binds, pins and recents")
        self.assertEqual(u.finish(), 0)
        self.assertEqual(path.read_bytes(), body)
        self.assertIn(b"binds", u.out.split(b"removed")[-1])

    def test_reinstall_clear_moves_pins_and_recents_to_backups(self) -> None:
        self.assertEqual(self.unattended().returncode, 0)
        files = self.user_data()
        s = self.reinstall((), (DOWN,))
        self.answer(s, b"everything it opens", DOWN)
        self.answer(s, b"Launch Kern now?", DOWN)
        self.assertEqual(s.finish(), 0)
        self.assertEqual((self.config / "settings.json").read_bytes(), files[self.config / "settings.json"])
        self.assertFalse((self.state / "pins.json").exists())
        self.assertFalse((self.state / "recents.json").exists())
        backups = sorted(p.name for p in self.state.iterdir())
        self.assertEqual(len(backups), 2, backups)
        self.assertTrue(all(".backup-" in b for b in backups))
        pins_backup = next(self.state.glob("pins.json.backup-*"))
        self.assertEqual(pins_backup.read_bytes(), b'{"pins":[1]}')

    def test_reinstall_restore_defaults_without_settings_makes_no_backup(self) -> None:
        self.assertEqual(self.unattended().returncode, 0)
        s = self.reinstall((DOWN, DOWN), ())
        self.answer(s, b"everything it opens", DOWN)
        self.answer(s, b"Launch Kern now?", DOWN)
        self.assertEqual(s.finish(), 0)
        self.assertFalse(self.config.exists() and any(self.config.iterdir()))
        self.assertFalse((self.w.root / "applied.json").exists())

    def test_reinstall_restore_defaults_moves_settings_aside(self) -> None:
        self.assertEqual(self.unattended().returncode, 0)
        files = self.user_data()
        s = self.reinstall((DOWN, DOWN), ())
        self.answer(s, b"everything it opens", DOWN)
        self.answer(s, b"Launch Kern now?", DOWN)
        self.assertEqual(s.finish(), 0)
        self.assertFalse((self.config / "settings.json").exists())
        backup = next(self.config.glob("settings.json.backup-*"))
        self.assertEqual(backup.read_bytes(), files[self.config / "settings.json"])
        self.assertEqual((self.state / "pins.json").read_bytes(), files[self.state / "pins.json"])

    def test_failed_reinstall_keeps_the_old_install_and_settings(self) -> None:
        self.assertEqual(self.unattended().returncode, 0)
        files = self.user_data()
        record = (self.w.lib / "install.env").read_bytes()
        # Same version, an AppImage that cannot be extracted.
        app = next(self.w.release.glob("*.AppImage"))
        app.write_text("#!/bin/bash\nexit 1\n")
        sums = [l for l in (self.w.release / "SHA256SUMS").read_text().splitlines() if ".AppImage" not in l]
        sums.append(f"{hashlib.sha256(app.read_bytes()).hexdigest()}  {app.name}")
        (self.w.release / "SHA256SUMS").write_text("\n".join(sums) + "\n")
        s = self.reinstall((DOWN, DOWN), (DOWN,))
        self.answer(s, b"everything it opens", DOWN)
        self.answer(s, b"Launch Kern now?", DOWN)
        s.expect(b"could not be extracted")
        self.assertEqual(s.finish(), 1)
        self.assertTrue((self.w.lib / VERSION / "AppRun").is_file())
        self.assertEqual((self.w.lib / "install.env").read_bytes(), record)
        self.assertTrue(os.access(self.w.home / ".local" / "bin" / "kern", os.X_OK))
        for p, b in files.items():
            self.assertEqual(p.read_bytes(), b)

    def test_running_kern_asks_retry_or_cancel(self) -> None:
        self.installed_old()
        (self.w.root / "running").touch()
        s = self.install()
        self.answer(s, b"Update to")
        self.answer(s, b"Change any settings?")
        s.expect(b"Kern is running")
        s.expect(b"Cancel")
        (self.w.root / "running").unlink()
        s.send(ENTER)  # Retry
        s.expect(b"updated to " + VERSION.encode())
        self.assertEqual(s.finish(), 0)

    def test_running_kern_cancel_changes_nothing(self) -> None:
        self.installed_old()
        (self.w.root / "running").touch()
        s = self.install()
        self.answer(s, b"Update to")
        self.answer(s, b"Change any settings?")
        self.answer(s, b"Kern is running", DOWN)
        self.assertEqual(s.finish(), 0)
        self.assertTrue((self.w.lib / OLD_VERSION).exists())

    def test_uninstall_gives_the_defaults_back_before_removing_kern(self) -> None:
        self.assertEqual(self.unattended().returncode, 0)
        self.user_data()
        (self.state / "previous-defaults.json").write_bytes(b'{"types":{}}')
        u = self.run_script(UNINSTALL)
        self.answer(u, b"Remove Kern", UP)
        self.answer(u, b"Settings, binds, pins and recents", DOWN)
        u.expect(b"Default applications given back: 2.")
        u.expect(b"removed")
        self.assertEqual(u.finish(), 0)
        self.assertIn("kern --restore-defaults", self.w.calls())
        self.assertFalse(self.config.exists())
        self.assertFalse(self.state.exists())
        self.assertFalse(self.w.lib.exists())

    def remove_everything(self) -> object:
        u = self.run_script(UNINSTALL)
        self.answer(u, b"Remove Kern", UP)
        self.answer(u, b"Settings, binds, pins and recents", DOWN)
        return u

    def test_uninstall_keeps_the_record_of_defaults_it_could_not_give_back(self) -> None:
        self.assertEqual(self.unattended().returncode, 0)
        files = self.user_data()
        record = self.state / "previous-defaults.json"
        aside = self.state / "previous-defaults.json.corrupt-1"
        record.write_bytes(b'{"types":{"application/pdf":"reader.desktop"}}')
        aside.write_bytes(b"not json")
        (self.w.root / "restore-fails").touch()
        u = self.remove_everything()
        u.expect(b"No default application was given back.")
        u.expect(b"previous-defaults.json")
        self.assertEqual(u.finish(), 0)
        self.assertEqual(sorted(p.name for p in self.state.iterdir()), [record.name, aside.name])
        self.assertEqual(record.read_bytes(), b'{"types":{"application/pdf":"reader.desktop"}}')
        for p in files:
            self.assertFalse(p.exists(), p)
        self.assertFalse(self.config.exists())
        self.assertFalse(self.w.lib.exists())

    def test_uninstall_with_nothing_recorded_removes_everything_though_giving_back_failed(self) -> None:
        self.assertEqual(self.unattended().returncode, 0)
        self.user_data()
        (self.w.root / "restore-fails").touch()
        u = self.remove_everything()
        u.expect(b"are removed.")
        self.assertEqual(u.finish(), 0)
        self.assertFalse(self.config.exists())
        self.assertFalse(self.state.exists())

    def test_uninstall_restores_the_file_manager_an_older_install_recorded(self) -> None:
        self.assertEqual(self.unattended().returncode, 0)
        record = self.w.lib / "install.env"
        record.write_text(record.read_text().replace("KERN_PREV_FM=\n", "KERN_PREV_FM=org.kde.dolphin.desktop\n"))
        (self.w.root / "default-fm").write_text(f"{APP_ID}.desktop\n")
        r = self.unattended(UNINSTALL)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual((self.w.root / "default-fm").read_text().strip(), "org.kde.dolphin.desktop")

    def test_uninstalling_a_kern_without_the_flag_never_passes_it(self) -> None:
        self.w.make_release("0.2.1+2")
        self.assertEqual(self.unattended().returncode, 0)
        r = self.unattended(UNINSTALL)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertNotIn("--restore-defaults", self.w.calls())
        self.assertFalse(self.w.lib.exists())

    def test_a_default_that_does_not_take_is_said_and_the_install_stands(self) -> None:
        (self.w.root / "make-fails").touch()
        s = self.install()
        self.answer(s, b"Install Kern for")
        self.answer(s, b"Customise Kern now?", DOWN)
        self.answer(s, b"everything it opens", UP)
        self.answer(s, b"Launch Kern now?", DOWN)
        s.expect(b"another default still stands")
        s.expect(b"is installed")
        self.assertEqual(s.finish(), 0)
        self.assertTrue((self.w.lib / VERSION / "AppRun").is_file())

    def test_an_update_that_changes_settings_asks_about_defaults_after_the_binds(self) -> None:
        self.installed_old()
        self.binds_file()
        s = self.update(change=True)
        self.walk(s)
        self.answer(s, b"Key and mouse binds")
        self.answer(s, b"everything it opens", UP)
        self.updated(s)
        self.assertIn("kern --make-default", self.w.calls())

    def test_staging_for_everyone_leaves_the_users_own_install(self) -> None:
        self.assertEqual(self.unattended().returncode, 0)
        record = (self.w.lib / "install.env").read_bytes()
        stage = self.stage()
        self.assertTrue((stage / "install.env").is_file())
        self.assertEqual((self.w.lib / "install.env").read_bytes(), record)
        self.assertTrue((self.w.lib / "current" / "AppRun").is_file())
        self.assertTrue((self.w.home / ".local" / "bin" / "kern").is_file())

    def test_uninstall_under_destdir_removes_the_stage_and_nothing_of_the_users(self) -> None:
        self.assertEqual(self.unattended().returncode, 0)
        files = self.user_data()
        stage = self.stage()
        r = self.staged_uninstall(str(self.w.sysroot))
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertFalse(stage.exists())
        self.assertTrue((self.w.lib / "install.env").is_file())
        for path, body in files.items():
            self.assertEqual(path.read_bytes(), body)
        self.assertNotIn("--restore-defaults", self.w.calls())

    def test_uninstall_under_an_empty_or_relative_destdir_leaves_the_users_own_install(self) -> None:
        self.assertEqual(self.unattended().returncode, 0)
        r = self.staged_uninstall(str(self.w.sysroot))
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("No Kern is staged under", r.stdout + r.stderr)
        r = self.staged_uninstall("stage")
        self.assertEqual(r.returncode, 1)
        self.assertIn("DESTDIR must be an absolute path", r.stderr)
        self.assertTrue((self.w.lib / "install.env").is_file())
        self.assertNotIn("--restore-defaults", self.w.calls())

    def test_uninstall_keep_leaves_kern_dirs(self) -> None:
        self.assertEqual(self.unattended().returncode, 0)
        files = self.user_data()
        u = self.run_script(UNINSTALL)
        self.answer(u, b"Remove Kern", UP)
        self.answer(u, b"Settings, binds, pins and recents")
        self.assertEqual(u.finish(), 0)
        self.assertFalse(self.w.lib.exists())
        for p, b in files.items():
            self.assertEqual(p.read_bytes(), b)

    def test_uninstall_no_changes_nothing(self) -> None:
        self.assertEqual(self.unattended().returncode, 0)
        u = self.run_script(UNINSTALL)
        self.answer(u, b"Remove Kern")
        self.assertEqual(u.finish(), 0)
        self.assertTrue(self.w.lib.exists())

    def test_ctrl_c_during_download_leaves_no_install_files(self) -> None:
        (self.w.root / "slow").touch()
        s = self.run_script(INSTALL)
        self.answer(s, b"Install Kern for")
        self.answer(s, b"Customise Kern now?", DOWN)
        self.answer(s, b"everything it opens", DOWN)
        self.answer(s, b"Launch Kern now?", DOWN)
        for _ in range(100):
            if (self.w.root / "copying").exists():
                break
            time.sleep(0.05)
        self.assertTrue((self.w.root / "copying").exists())
        s.send(CTRL_C)
        status = s.finish()
        self.assertNotEqual(status, 0)
        self.assertIn(SHOW_CURSOR, s.out)
        self.assertFalse(self.w.lib.exists())
        self.assertFalse((self.w.home / ".local" / "bin" / "kern").exists())
        leftovers = [p for p in self.w.root.iterdir() if p.name.startswith("kern-install.")]
        self.assertEqual(leftovers, [])

    def test_online_install_downloads_the_latest_release(self) -> None:
        r = subprocess.run(
            ["setsid", "bash", str(INSTALL), "--defaults"],
            capture_output=True, text=True, env=self.w.env(), stdin=subprocess.DEVNULL, timeout=60,
        )
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn(f"releases/download/{VERSION}/SHA256SUMS", self.w.calls())
        self.assertIn("--proto =https", self.w.calls())
        self.assertTrue((self.w.lib / VERSION / "AppRun").is_file())

    def test_online_tag_that_disagrees_with_the_assets_is_refused(self) -> None:
        (self.w.root / "latest-tag").write_text("0.1.0.0.9\n")
        r = subprocess.run(
            ["setsid", "bash", str(INSTALL), "--defaults"],
            capture_output=True, text=True, env=self.w.env(), stdin=subprocess.DEVNULL, timeout=60,
        )
        self.assertEqual(r.returncode, 1)
        self.assertIn("0.1.0.0.9", r.stderr)
        self.assertFalse(self.w.lib.exists())

    def test_defaults_without_a_terminal_installs(self) -> None:
        r = self.unattended()
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertTrue((self.w.lib / "install.env").is_file())
        self.assertFalse((self.w.root / "applied.json").exists())
        self.assertNotIn("launch", self.w.calls())

    def test_no_terminal_without_defaults_exits_2(self) -> None:
        r = subprocess.run(
            ["setsid", "bash", str(INSTALL), "--from", str(self.w.release)],
            capture_output=True, text=True, env=self.w.env(), stdin=subprocess.DEVNULL, timeout=60,
        )
        self.assertEqual(r.returncode, 2)
        self.assertIn("--defaults", r.stderr)
        self.assertFalse(self.w.lib.exists())

    def test_foreign_kern_is_left_alone(self) -> None:
        bin_dir = self.w.home / ".local" / "bin"
        bin_dir.mkdir(parents=True)
        os.symlink("/elsewhere/kern", bin_dir / "kern")
        r = self.unattended()
        self.assertEqual(r.returncode, 1)
        self.assertIn(str(bin_dir / "kern"), r.stderr)
        self.assertEqual(os.readlink(bin_dir / "kern"), "/elsewhere/kern")
        self.assertFalse(self.w.lib.exists())

    def test_help(self) -> None:
        for script in (INSTALL, UNINSTALL):
            r = subprocess.run(["bash", str(script), "--help"], capture_output=True, text=True,
                               env=self.w.env(), timeout=60)
            self.assertEqual(r.returncode, 0)
            self.assertIn("--defaults", r.stdout)

    def test_unknown_option_exits_2(self) -> None:
        r = subprocess.run(["bash", str(INSTALL), "--frobnicate"], capture_output=True, text=True,
                           env=self.w.env(), timeout=60)
        self.assertEqual(r.returncode, 2)


class RunningKern(unittest.TestCase):
    """kern_running asks the session bus whether Kern owns its name, with
    whichever of busctl, gdbus and dbus-send the machine has."""

    def setUp(self) -> None:
        self.w = World()
        self.addCleanup(self.w.close)
        # The only commands on the PATH: the bus tools a test chooses to
        # give, and cat, which the script's message output runs.
        self.only = self.w.root / "only"
        self.only.mkdir()
        (self.only / "cat").symlink_to("/usr/bin/cat")

    def tool(self, name: str, body: str) -> None:
        self.w.script(self.only / name, body)

    def ask(self) -> subprocess.CompletedProcess:
        return self.w.bash("kern_running", path=str(self.only))

    def test_gdbus_answers_when_there_is_no_busctl(self) -> None:
        self.tool(
            "gdbus",
            'echo "gdbus $*" >> "$W/calls.log"\n'
            'if [[ -e "$W/running" ]]; then echo "(true,)"; else echo "(false,)"; fi',
        )
        self.assertEqual(self.ask().returncode, 1)
        (self.w.root / "running").touch()
        r = self.ask()
        self.assertEqual(r.returncode, 0, r.stderr)
        call = [l for l in self.w.calls().splitlines() if l.startswith("gdbus")][-1]
        self.assertIn("--session", call)
        self.assertIn("NameHasOwner", call)
        self.assertIn("io.github.verycareful.kern", call)

    def test_dbus_send_answers_when_there_is_neither(self) -> None:
        self.tool(
            "dbus-send",
            'echo "dbus-send $*" >> "$W/calls.log"\n'
            'echo "method return time=1 sender=:1.1 -> destination=:1.2 serial=3 reply_serial=2"\n'
            'if [[ -e "$W/running" ]]; then echo "   boolean true"; else echo "   boolean false"; fi',
        )
        self.assertEqual(self.ask().returncode, 1)
        (self.w.root / "running").touch()
        r = self.ask()
        self.assertEqual(r.returncode, 0, r.stderr)
        call = [l for l in self.w.calls().splitlines() if l.startswith("dbus-send")][-1]
        self.assertIn("--session", call)
        self.assertIn("NameHasOwner", call)
        self.assertIn("string:io.github.verycareful.kern", call)

    def test_busctl_is_asked_first_when_present(self) -> None:
        self.tool("busctl", 'echo "busctl $*" >> "$W/calls.log"')
        self.tool("gdbus", 'echo "gdbus $*" >> "$W/calls.log"; echo "(false,)"')
        self.assertEqual(self.ask().returncode, 0)
        self.assertIn("busctl --user status io.github.verycareful.kern", self.w.calls())
        self.assertNotIn("gdbus", self.w.calls())

    def test_no_tool_says_so_once_and_reports_not_running(self) -> None:
        r = self.w.bash("kern_running; a=$?; kern_running; echo status=$a,$?", path=str(self.only))
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("status=1,1", r.stdout)
        self.assertEqual(r.stderr.count("busctl"), 1, r.stderr)
        for name in ("gdbus", "dbus-send"):
            self.assertIn(name, r.stderr)


class RunAsRoot(unittest.TestCase):
    """Running install.sh as root makes Just me mean root."""

    def setUp(self) -> None:
        self.w = World()
        self.addCleanup(self.w.close)

    def questions(self, root: bool) -> subprocess.CompletedProcess:
        return self.w.bash(
            f"running_as_root() {{ {'true' if root else 'false'}; }}; OPT_DEFAULTS=1; ask_install_questions ask",
            sources=("ui.sh", "common.sh", "release.sh", "layout.sh", "settings.sh", "install-main.sh"),
        )

    def test_root_is_warned_that_just_me_is_root(self) -> None:
        r = self.questions(True)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("root", r.stderr)
        self.assertIn("Everyone on this computer", r.stderr)

    def test_an_ordinary_user_is_not_warned(self) -> None:
        r = self.questions(False)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(r.stderr, "")


class Build(unittest.TestCase):
    def test_built_scripts_match_their_sources(self) -> None:
        r = subprocess.run([str(INSTALLER / "build.sh"), "--check"], capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)


if __name__ == "__main__":
    sys.exit(unittest.main())
