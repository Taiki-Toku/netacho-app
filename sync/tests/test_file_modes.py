import datetime as dt
import os
import stat
import sys
import tempfile
import unittest
from pathlib import Path


@unittest.skipUnless(sys.platform == "linux", "Linux file permissions")
class TestFileModes(unittest.TestCase):
    def setUp(self) -> None:
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        previous = os.umask(0o022)
        self.addCleanup(os.umask, previous)

    def test_pref_summary(self) -> None:
        from nodal_sync import prefsummary

        prefsummary.write_file(str(self.root), {})
        path = self.root / "prefs" / "summary.json"
        self.assertEqual(stat.S_IMODE(path.stat().st_mode), 0o600)

    def test_feed_digest(self) -> None:
        from nodal_sync import feeddigest

        digest = feeddigest.Digest(day=dt.date(2026, 12, 1), entries=[])
        path = self.root / feeddigest.write_file(str(self.root), digest)
        self.assertEqual(stat.S_IMODE(path.stat().st_mode), 0o600)

    def test_feed_backup(self) -> None:
        from nodal_sync import feedbackup

        feedbackup.write_backup(str(self.root), [], [])
        path = self.root / "usage.jsonl"
        self.assertEqual(stat.S_IMODE(path.stat().st_mode), 0o600)
