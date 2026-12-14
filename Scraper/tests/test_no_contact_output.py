"""The monthly run keeps contact details out of GitHub (audit C12).

Nothing the run makes is uploaded as an artifact, the job runs in the `scraper`
environment, and a crash prints where it failed but not the error's text, which can
carry a database row (a duplicate email, for one).
"""

import contextlib
import io
import os
import re
import tempfile
import unittest
from pathlib import Path

import main
import run_audit

WORKFLOW = Path(__file__).resolve().parents[2] / ".github" / "workflows" / "monthly-scraper.yml"
EMAIL = "plee@alpha.org"


class WorkflowTests(unittest.TestCase):
    def setUp(self):
        self.text = WORKFLOW.read_text(encoding="utf-8")

    def test_no_artifacts_are_uploaded(self):
        self.assertNotRegex(self.text, r"upload-artifact")

    def test_job_runs_in_the_scraper_environment(self):
        self.assertRegex(self.text, r"(?m)^    environment: scraper\s*$")


class CrashOutputTests(unittest.TestCase):
    def crash(self, entry):
        def boom(*args, **kwargs):
            raise RuntimeError(f'duplicate key value violates unique constraint\nDETAIL:  Key (email)=({EMAIL}) already exists.')
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            with self.assertRaises(SystemExit) as stop:
                entry(boom)
        return stop.exception.code, out.getvalue() + err.getvalue()

    def test_scraper_crash_hides_the_error_text(self):
        code, text = self.crash(main.run_main)
        self.assertEqual(code, 1)
        self.assertNotIn(EMAIL, text)
        self.assertIn("RuntimeError", text)

    def test_audit_crash_hides_the_error_text(self):
        code, text = self.crash(run_audit.run_main)
        self.assertEqual(code, 1)
        self.assertNotIn(EMAIL, text)
        self.assertIn("RuntimeError", text)


class ChangeSummaryTests(unittest.TestCase):
    def test_summary_is_counts_only_and_names_no_artifact(self):
        lines = [("staff", "7", "email", '"old@alpha.org"', f'"{EMAIL}"')]
        summary = {"staff": {"added": 0, "gone": 0, "rows_changed": 1, "values_changed": 1, "stamped_only": 0}}
        with tempfile.TemporaryDirectory() as folder:
            page = Path(folder) / "summary.md"
            out = io.StringIO()
            old = os.environ.get("GITHUB_STEP_SUMMARY")
            os.environ["GITHUB_STEP_SUMMARY"] = str(page)
            try:
                with contextlib.redirect_stdout(out):
                    run_audit.write_changes(lines, summary, folder)
            finally:
                if old is None:
                    os.environ.pop("GITHUB_STEP_SUMMARY")
                else:
                    os.environ["GITHUB_STEP_SUMMARY"] = old
            shown = out.getvalue() + page.read_text()
        self.assertNotIn(EMAIL, shown)
        self.assertNotIn("old@alpha.org", shown)
        self.assertNotRegex(shown, re.compile("artifact", re.I))


if __name__ == "__main__":
    unittest.main()
