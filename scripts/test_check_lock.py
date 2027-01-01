# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
"""Tests for check-lock.sh and the pre-commit hook that runs it.
Run: python3 -I scripts/test_check_lock.py

Each case builds a small git repository under the repo's local/ directory
(ignored by git, never the system temp directory) with the hook turned on.
"""

import os
import shutil
import subprocess
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(HERE)
SCRATCH = os.path.join(REPO, "local", "scratchpad-scripts")
LOCK = os.path.join("src-tauri", "Cargo.lock")
GIT_SOURCE = "git+https://github.com/verycareful/kernkraft?tag=1.2.3.4#abc"


def package(name: str, source: str = "") -> str:
    line = f'source = "{source}"\n' if source else ""
    return f'[[package]]\nname = "{name}"\nversion = "1.0.0"\n{line}\n'


# The app's own package has no source either, and is none of the check's business.
APP = package("kern")
GOOD = APP + package("kernkraft-bus", GIT_SOURCE) + package("kernkraft-fs", GIT_SOURCE)
ONE_BAD = APP + package("kernkraft-bus", GIT_SOURCE) + package("kernkraft-fs")


class CheckLock(unittest.TestCase):
    def setUp(self):
        os.makedirs(SCRATCH, exist_ok=True)
        tmp = tempfile.TemporaryDirectory(dir=SCRATCH)
        self.addCleanup(tmp.cleanup)
        self.root = tmp.name
        # A hook runs with git's own variables set, and they would point these cases at the
        # enclosing repository.
        self.env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
        self.env.update(GIT_CONFIG_GLOBAL=os.devnull, GIT_CONFIG_SYSTEM=os.devnull)
        os.makedirs(os.path.join(self.root, "src-tauri"))
        for path in ("scripts/check-lock.sh", ".githooks/pre-commit"):
            target = os.path.join(self.root, path)
            os.makedirs(os.path.dirname(target), exist_ok=True)
            shutil.copy(os.path.join(REPO, path), target)
        self.git("init", "-q")
        for key, value in (
            ("user.name", "t"),
            ("user.email", "t@example.invalid"),
            ("core.hooksPath", ".githooks"),
        ):
            self.git("config", key, value)

    def git(self, *args: str, ok: bool = True) -> subprocess.CompletedProcess:
        return subprocess.run(
            ["git", *args], cwd=self.root, env=self.env, capture_output=True, text=True, check=ok
        )

    def write(self, text: str) -> None:
        with open(os.path.join(self.root, LOCK), "w", encoding="utf-8") as f:
            f.write(text)

    def commit(self, *args: str) -> subprocess.CompletedProcess:
        return self.git("commit", "-q", "-m", "x", *args, ok=False)

    def check(self) -> subprocess.CompletedProcess:
        return subprocess.run(
            ["bash", "scripts/check-lock.sh"],
            cwd=self.root,
            env=self.env,
            capture_output=True,
            text=True,
            check=False,
        )

    def test_a_lock_in_git_form_commits(self):
        self.write(GOOD)
        self.git("add", ".")
        done = self.commit()
        self.assertEqual(done.returncode, 0, done.stderr)

    def test_a_path_entry_stops_the_commit_and_is_named(self):
        self.write(ONE_BAD)
        self.git("add", ".")
        done = self.commit()
        self.assertNotEqual(done.returncode, 0)
        self.assertIn("kernkraft-fs", done.stderr)
        self.assertNotIn("kernkraft-bus", done.stderr)
        self.assertIn("cargo metadata", done.stderr)
        self.assertNotEqual(self.git("rev-parse", "-q", "--verify", "HEAD", ok=False).returncode, 0)

    def test_a_path_entry_at_the_end_of_the_file_is_found(self):
        self.write(ONE_BAD.rstrip("\n"))
        self.git("add", ".")
        self.assertNotEqual(self.commit().returncode, 0)

    def test_a_source_from_elsewhere_is_refused(self):
        self.write(APP + package("kernkraft-fs", "registry+https://example.invalid/index"))
        self.git("add", ".")
        self.assertNotEqual(self.commit().returncode, 0)

    def test_the_staged_lock_counts_not_the_one_on_disk(self):
        self.write(GOOD)
        self.git("add", ".")
        self.write(ONE_BAD)
        self.assertEqual(self.commit().returncode, 0)
        # The other way round: a bad lock staged, then corrected on disk only.
        self.git("add", ".")
        self.write(GOOD)
        self.assertNotEqual(self.commit().returncode, 0)

    def test_commit_all_is_checked_too(self):
        self.write(GOOD)
        self.git("add", ".")
        self.commit()
        self.write(ONE_BAD)
        self.assertNotEqual(self.commit("-a").returncode, 0)

    def test_a_lock_without_kernkraft_or_no_lock_is_an_error(self):
        self.assertNotEqual(self.check().returncode, 0)
        self.write(APP)
        self.git("add", ".")
        self.assertNotEqual(self.check().returncode, 0)


if __name__ == "__main__":
    unittest.main()
