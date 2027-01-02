"""Execute the advisory action with stalled download/upload service fakes."""
import os
import subprocess
import tempfile
import time
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ACTION = ROOT / '.github/actions/bounded-squid-upload/upload.cjs'


class SquidUpload(unittest.TestCase):
    def test_workflow_upload_uses_watchdog_and_preserves_artifact_inputs(self):
        workflow = (ROOT / '.github/workflows/demo.yml').read_text()
        job = workflow.split('\n  connector-unit:\n')[1].split('\n  connector-runtime-unit:')[0]
        upload = job.split('      - name: Retain path-only evidence (including failures)\n')[1]
        self.assertIn('continue-on-error: true', upload)
        self.assertIn("if: always() && github.event_name != 'workflow_dispatch'", upload)
        self.assertIn('uses: ./.github/actions/bounded-squid-upload', upload)
        for value in ('path: flying-squid-evidence/', 'retention-days: 7',
                      'if-no-files-found: warn', 'github.run_attempt'):
            self.assertIn(value, upload)
        action = ACTION.with_name('action.yml').read_text()
        self.assertIn('using: node24\n  main: upload.cjs', action)
        self.assertIn('SQUID_DEADLINE', ACTION.read_text())
        self.assertIn('sha256sum --check', ACTION.read_text())
        hygiene = (ROOT / '.github/workflows/repopt.yml').read_text()
        self.assertIn('test_squid_upload.py', hygiene)

    def test_remaining_budget_is_shared_capped_and_fail_closed(self):
        script = '''const {remainingMs} = require(process.argv[1]);
        const assert = require('node:assert/strict');
        assert.equal(remainingMs('100', 100000), 0);
        assert.equal(remainingMs(undefined, 0), 0);
        assert.equal(remainingMs('bad', 0), 0);
        assert.equal(remainingMs('100', 99500), 500);
        assert.equal(remainingMs('100', 0), 10000);'''
        subprocess.run(['node', '-e', script, str(ACTION)], check=True)

    def test_complete_action_bounds_download_and_upload_and_skips_expired_budget(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            calls = root / 'calls'
            armed = root / 'armed'
            stalled = root / 'stalled'
            # Pin the action's clock, and start a stalled mode's watchdog only
            # once the fake service hangs. Otherwise process startup on a loaded
            # runner spends the budget before the stage under test is reached.
            # The action's own delay and kill still run on real timers.
            clock = root / 'clock.cjs'
            clock.write_text('''const fs = require('node:fs');
            const realTimeout = global.setTimeout;
            Date.now = () => 100000;
            global.setTimeout = (fire, ms) => {
              fs.appendFileSync(process.env.ARMED, `${ms}\\n`);
              if (!['download', 'upload'].includes(process.env.MODE)) return realTimeout(fire, ms);
              const poll = setInterval(() => {
                if (!fs.existsSync(process.env.STALLED)) return;
                clearInterval(poll);
                realTimeout(fire, ms);
              }, 10);
              return poll;
            };
            ''')
            # The bundle download and checksum are faked only in this fixture.
            # Production always verifies the pinned official bundle checksum.
            (root / 'curl').write_text('''#!/bin/bash
            echo download >> "$CALLS"
            if [[ "$MODE" == download ]]; then
              trap '' TERM
              : > "$STALLED"
              while :; do sleep 1; done
            fi
            printf '%s\n' 'import fs from "node:fs";' \
              'for (const [key, value] of Object.entries({INPUT_OVERWRITE:"false", "INPUT_INCLUDE-HIDDEN-FILES":"false", INPUT_ARCHIVE:"true", "INPUT_COMPRESSION-LEVEL":"6"})) { if (process.env[key] !== value) throw Error(key); }' \
              'fs.appendFileSync(process.env.CALLS, "upload\\n");' \
              'if (process.env.MODE === "upload") { process.on("SIGTERM", () => {}); fs.writeFileSync(process.env.STALLED, ""); setInterval(() => {}, 1000); }' \
              > "$UPLOAD_BUNDLE"
            ''')
            # Like the real one, read the checksum line: exiting first can kill
            # the action's echo with SIGPIPE, which pipefail reports as failure.
            (root / 'sha256sum').write_text('#!/bin/sh\ncat >/dev/null\n')
            for file in ('curl', 'sha256sum'):
                (root / file).chmod(0o755)
            env = {**os.environ, 'PATH': f'{root}:' + os.environ['PATH'], 'CALLS': str(calls),
                   'ARMED': str(armed), 'STALLED': str(stalled)}
            for mode, budget in [('expired', -1), ('download', .5), ('upload', .5), ('success', 5)]:
                with self.subTest(mode=mode):
                    for file in (calls, armed, stalled):
                        file.unlink(missing_ok=True)
                    start = time.time()
                    result = subprocess.run(['node', '--require', str(clock), str(ACTION)], check=False,
                        env={**env, 'MODE': mode, 'SQUID_DEADLINE': str(100 + budget)},
                        capture_output=True, text=True, timeout=3)
                    end = time.time()
                    self.assertEqual(result.returncode, 0, result.stderr)
                    if mode in ('download', 'upload'):
                        self.assertTrue(stalled.exists(), result.stderr)
                        start = stalled.stat().st_mtime
                    self.assertLess(end - start, 2)
                    watchdog = armed.read_text() if armed.exists() else ''
                    self.assertEqual(watchdog, '' if mode == 'expired' else f'{int(budget * 1000)}\n')
                    recorded = calls.read_text() if calls.exists() else ''
                    self.assertEqual('download' in recorded, mode != 'expired')
                    self.assertEqual('upload' in recorded, mode in ('upload', 'success'))
                    self.assertEqual('::warning::' in result.stderr, mode != 'success')


if __name__ == '__main__':
    unittest.main()
