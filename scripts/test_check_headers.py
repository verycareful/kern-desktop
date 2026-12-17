# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
"""Tests for check-headers.sh. Run: python3 -I scripts/test_check_headers.py

Each case builds a small git repository under the repo's local/ directory
(ignored by git, never the system temp directory) and runs the script on it.
"""

import datetime
import os
import subprocess
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(HERE)
SCRIPT = os.path.join(HERE, "check-headers.sh")
SCRATCH = os.path.join(REPO, "local", "scratchpad-scripts")

SPDX = "SPDX-License-Identifier: AGPL-3.0-or-later"
HOLDER = "Sricharan Suresh (github.com/verycareful)"
FIRST_YEAR = 2026
COPY_FORM = f"Copyright (c) YYYY {HOLDER}"


def copy_line(year: object = FIRST_YEAR) -> str:
    return f"Copyright (c) {year} {HOLDER}"


COPY = copy_line()


def header(prefix: str = "// ", suffix: str = "", year: object = FIRST_YEAR) -> str:
    return f"{prefix}{SPDX}{suffix}\n{prefix}{copy_line(year)}{suffix}\n"


def run(root: str, path_first: str = "") -> subprocess.CompletedProcess:
    env = dict(os.environ)
    if path_first:
        env["PATH"] = path_first + os.pathsep + env["PATH"]
    # Keep git from finding the enclosing repository when the case is a plain directory.
    env["GIT_CEILING_DIRECTORIES"] = SCRATCH
    return subprocess.run(
        ["bash", SCRIPT, root], capture_output=True, text=True, env=env, check=False
    )


class CheckHeaders(unittest.TestCase):
    def setUp(self) -> None:
        os.makedirs(SCRATCH, exist_ok=True)
        self._tmp = tempfile.TemporaryDirectory(dir=SCRATCH)
        self.addCleanup(self._tmp.cleanup)
        self.root = self._tmp.name

    def write(self, name: str, text: str) -> None:
        path = os.path.join(self.root, name)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w", encoding="utf-8") as f:
            f.write(text)

    def git_init(self) -> None:
        subprocess.run(["git", "init", "-q", self.root], check=True)

    def expect_fail(self, name: str) -> str:
        r = run(self.root)
        self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
        self.assertIn(name, r.stderr)
        return r.stderr

    def test_all_headers_present_passes(self) -> None:
        self.git_init()
        self.write("a.ts", header() + "export {};\n")
        self.write("src/b.test.tsx", header() + "test;\n")
        self.write("s.css", header("/* ", " */") + "a{}\n")
        self.write("run.sh", "#!/usr/bin/env bash\n" + header("# "))
        self.write(".gitignore", header("# ") + "dist\n")
        self.write("icon.svg", '<?xml version="1.0"?>\n' + header("<!-- ", " -->") + "<svg/>\n")
        self.write("k.desktop", header("# ") + "[Desktop Entry]\n")
        r = run(self.root)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn("ok", r.stdout)

    def test_missing_spdx_line(self) -> None:
        self.git_init()
        self.write("a.ts", f"// {COPY}\nexport {{}};\n")
        self.assertIn(SPDX, self.expect_fail("a.ts"))

    def test_missing_copyright_line(self) -> None:
        self.git_init()
        self.write("a.ts", f"// {SPDX}\nexport {{}};\n")
        self.assertIn(COPY_FORM, self.expect_fail("a.ts"))

    def test_current_year_passes(self) -> None:
        self.git_init()
        self.write("a.ts", header(year=datetime.date.today().year))
        r = run(self.root)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)

    def test_files_of_different_years_pass_together(self) -> None:
        self.git_init()
        for year in range(FIRST_YEAR, datetime.date.today().year + 1):
            self.write(f"y{year}.ts", header(year=year))
        r = run(self.root)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)

    def test_the_clock_sets_the_latest_year(self) -> None:
        # A stand-in `date` puts the script in a later year than this one.
        later = datetime.date.today().year + 1
        clock = tempfile.TemporaryDirectory(dir=SCRATCH)
        self.addCleanup(clock.cleanup)
        date = os.path.join(clock.name, "date")
        with open(date, "w", encoding="utf-8") as f:
            f.write(f"#!/bin/sh\necho {later}\n")
        os.chmod(date, 0o755)
        self.git_init()
        self.write("old.ts", header())
        self.write("new.ts", header(year=later))
        r = run(self.root, path_first=clock.name)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)

    def test_future_year_fails(self) -> None:
        self.git_init()
        future = datetime.date.today().year + 1
        self.write("a.ts", header(year=future))
        self.assertIn(f"copyright year {future} is outside", self.expect_fail("a.ts"))

    def test_year_before_first_year_fails(self) -> None:
        self.git_init()
        self.write("a.ts", header(year=FIRST_YEAR - 1))
        stderr = self.expect_fail("a.ts")
        self.assertIn(f"copyright year {FIRST_YEAR - 1} is outside", stderr)

    def test_year_range_fails(self) -> None:
        self.git_init()
        self.write("a.ts", header(year=f"{FIRST_YEAR}-{FIRST_YEAR + 1}"))
        self.assertIn(COPY_FORM, self.expect_fail("a.ts"))

    def test_malformed_years_fail(self) -> None:
        for year in ["26", "02026", "", "YYYY"]:
            with self.subTest(year=year):
                case_dir = tempfile.TemporaryDirectory(dir=SCRATCH)
                self.addCleanup(case_dir.cleanup)
                self.root = case_dir.name
                self.git_init()
                self.write("a.ts", header(year=year))
                self.assertIn(COPY_FORM, self.expect_fail("a.ts"))

    def test_other_holder_does_not_count(self) -> None:
        self.git_init()
        self.write("a.ts", f"// {SPDX}\n// Copyright (c) {FIRST_YEAR} Someone Else\n")
        self.assertIn(COPY_FORM, self.expect_fail("a.ts"))

    def test_a_second_copyright_line_beneath_passes(self) -> None:
        self.git_init()
        self.write("a.ts", header() + f"// Copyright (c) {FIRST_YEAR} A Contributor\n")
        r = run(self.root)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)

    def test_css_file_without_header(self) -> None:
        self.git_init()
        self.write("ok.ts", header())
        self.write("style.css", "a { color: red; }\n")
        self.expect_fail("style.css")

    def test_test_file_without_header(self) -> None:
        self.git_init()
        self.write("src/x.test.ts", "test('x', () => {});\n")
        self.expect_fail("src/x.test.ts")

    def test_other_kinds_without_header(self) -> None:
        # Every kind the script claims to check, as check-headers.sh lists them.
        extensions = (
            "ts tsx js jsx mjs cjs mts cts rs css html svg xml sh py yml yaml toml desktop"
        ).split()
        names = [f"a.{ext}" for ext in extensions]
        names += [".gitignore", ".prettierignore", "sub/.gitignore", "sub/.prettierignore"]
        for name in names:
            with self.subTest(name=name):
                case_dir = tempfile.TemporaryDirectory(dir=SCRATCH)
                self.addCleanup(case_dir.cleanup)
                self.root = case_dir.name
                self.git_init()
                self.write(name, "x\n")
                self.expect_fail(name)

    def test_non_ascii_name_is_checked(self) -> None:
        self.git_init()
        self.write("ok.ts", header())
        self.write("src/ä.ts", "export {};\n")
        self.expect_fail("src/ä.ts")

    def test_non_ascii_name_with_header_passes(self) -> None:
        self.git_init()
        self.write("src/ä.ts", header())
        self.assertEqual(run(self.root).returncode, 0)

    def test_not_a_git_work_tree_fails(self) -> None:
        self.write("a.ts", header())
        r = run(self.root)
        self.assertNotEqual(r.returncode, 0)
        self.assertNotIn("ok", r.stdout)

    def test_zero_checked_files_fails(self) -> None:
        self.git_init()
        self.write("README.md", "# readme\n")
        self.write("data.json", "{}\n")
        r = run(self.root)
        self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
        self.assertNotIn("ok", r.stdout)

    def test_ignored_files_are_not_checked(self) -> None:
        self.git_init()
        self.write(".gitignore", header("# ") + "skip.ts\n")
        self.write("skip.ts", "no header\n")
        self.write("a.ts", header())
        self.assertEqual(run(self.root).returncode, 0)


if __name__ == "__main__":
    unittest.main()
