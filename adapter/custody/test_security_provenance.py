"""Offline exact-line provenance for PR80 GitGuardian incident 42747904.

Never prints detector values. Historical artifacts/source bytes stay unchanged.
This is proof of source hashes, NOT a passing remote security check.
"""
import hashlib
import json
from pathlib import Path
import subprocess
import unittest

ROOT = Path(__file__).resolve().parents[2]
SOURCE = "adapter/src/main/java/com/softmax/craftmax/adapter/wire/TokenFile.java"
CASES = (
    ("ce8da6cd208a8896f409af253c9b8aedb943bbf7", "native-language-table-paper.json", 222),
    ("be9692502c267ec43ba781d016d29b566be2e858", "native-ordinary-item-refusal-paper.json", 96),
)


def blob(commit, path):
    return subprocess.check_output(["git", "show", f"{commit}:{path}"], cwd=ROOT)


def verify(artifact, source, line):
    """Verify the entire reported scalar, including its sourceSha256 parent."""
    data = json.loads(artifact)
    value = data["sourceSha256"][SOURCE]
    reported = artifact.decode().splitlines()[line - 1].strip().rstrip(",")
    if reported != json.dumps(SOURCE) + ": " + json.dumps(value):
        raise AssertionError("reported line is not the exact source manifest entry")
    if len(value) != 64 or any(c not in "0123456789abcdef" for c in value):
        raise AssertionError("reported value is not a SHA256 hex digest")
    if value != hashlib.sha256(source).hexdigest():
        raise AssertionError("reported digest differs from original committed source")


class SecurityProvenanceTest(unittest.TestCase):
    def test_both_exact_reported_occurrences_are_historical_source_hashes(self):
        for commit, name, line in CASES:
            with self.subTest(commit=commit, artifact=name, line=line):
                verify(blob(commit, "adapter/custody/evidence/" + name), blob(commit, SOURCE), line)

    def test_changed_source_or_manifest_or_wrong_line_is_rejected(self):
        for commit, name, line in CASES:
            artifact = blob(commit, "adapter/custody/evidence/" + name)
            source = blob(commit, SOURCE)
            with self.assertRaises(AssertionError):
                verify(artifact, source + b"\n", line)
            with self.assertRaises(AssertionError):
                verify(artifact, source, line - 1)
            data = json.loads(artifact)
            data["sourceSha256"][SOURCE] = "not-a-digest"
            with self.assertRaises(AssertionError):
                verify(json.dumps(data, indent=2).encode(), source, line)

    def test_gitguardian_config_ignores_only_exact_historical_source_hashes(self):
        """The config may ignore ONLY exact SHA256 digests of historical TokenFile.java
        source bytes: no paths/patterns for this artifact family, no unrelated value."""
        config = (ROOT / ".gitguardian.yaml").read_text()
        matches = [line.split("match:", 1)[1].strip().strip("'\"")
                   for line in config.splitlines() if line.strip().startswith("match:")]
        self.assertTrue(matches)
        paths = [line.strip() for line in config.splitlines() if line.strip().startswith("- \"")]
        self.assertEqual(paths, ['- "docs/evidence/**"'])  # no new path exclusion
        history = subprocess.check_output(["git", "log", "--format=%H", "--", SOURCE], cwd=ROOT, text=True).split()
        digests = {hashlib.sha256(blob(commit, SOURCE)).hexdigest() for commit in history}
        for value in matches:
            self.assertEqual(len(value), 64)
            self.assertIn(value, digests)
        # Every manifest entry that the check can report must be among the ignored exact digests.
        for path in (ROOT / "adapter/custody/evidence").glob("native-*-paper.json"):
            reported = json.loads(path.read_text()).get("sourceSha256", {}).get(SOURCE)
            if reported:
                self.assertIn(reported, matches, path.name)


if __name__ == "__main__":
    unittest.main()
