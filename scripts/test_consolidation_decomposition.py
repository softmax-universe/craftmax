"""Offline integration guard for the historical consolidation plan; never posts cards."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import unittest


ROOT = Path(__file__).resolve().parents[1]
SPEC = "docs/specs/active/2026-12-09-minecraft-consolidation.md"
EXPECTED = {
    "S1": ("Import skill pack", []),
    "S2": ("Merge synthesis docs", []),
    "S3": ("Clean coglet", ["S1"]),
    "S4": ("Import fast-loop daemon", []),
    "S5": ("Clean aide-harness", ["S4"]),
    "S6": ("Gateway, guide, release", []),
    "S7": ("Consume the package", ["S6"]),
    "S8": ("Refresh act-kinds fixture", []),
}


class ConsolidationDecompositionTest(unittest.TestCase):
    def test_installed_repopt_resolves_original_slice_set_offline(self):
        repopt = shutil.which("repopt")
        if repopt is None:
            reason = "repopt unavailable: install repoptimizer to validate decomposition"
            if os.environ.get("CI"):
                self.fail(reason + " (required in CI)")
            self.skipTest(reason)

        # A dry decomposition can read CP telemetry when these URLs are inherited.
        # Remove both supported discovery variables; never supply --post-cards.
        env = os.environ.copy()
        for key in ("HERMES_AURORA_CP_URL", "HERMES_CP_URL"):
            env.pop(key, None)
        result = subprocess.run(
            [repopt, "decompose", SPEC, "--path", str(ROOT), "--json"],
            cwd=ROOT, env=env, text=True, capture_output=True, timeout=30,
            check=False,
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        plan = json.loads(result.stdout)
        self.assertEqual(plan["posted_cards"], [])
        self.assertEqual(plan["slice_count"], len(EXPECTED))
        slices = {row["slice_id"]: row for row in plan["slices"]}
        self.assertEqual(len(plan["slices"]), len(slices), "duplicate slice IDs")
        self.assertEqual(set(slices), set(EXPECTED))
        for sid, (title, dependencies) in EXPECTED.items():
            with self.subTest(slice=sid):
                self.assertIn(title, slices[sid]["title"])
                self.assertEqual(slices[sid]["explicit_depends_on"], dependencies)
                self.assertTrue(set(slices[sid]["depends_on"]) <= set(EXPECTED))
                self.assertNotIn(sid, slices[sid]["depends_on"])
        # The CLI also topologically sorts inferred serialization dependencies.
        seen = set()
        for row in plan["slices"]:
            self.assertTrue(set(row["depends_on"]) <= seen)
            seen.add(row["slice_id"])


if __name__ == "__main__":
    unittest.main()
