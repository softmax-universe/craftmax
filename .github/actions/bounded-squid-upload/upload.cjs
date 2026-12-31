// Keep the complete advisory upload (download, verification, network retries)
// inside the same absolute budget as install/smoke. Step timeout-minutes is
// integer-valued in the Actions runner, too coarse for the remaining seconds.
const { spawn } = require('node:child_process');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');

function remainingMs(deadline, now = Date.now()) {
  const end = Number(deadline) * 1000;
  return Number.isFinite(end) ? Math.max(0, Math.min(10000, end - now)) : 0;
}

function runBounded(command, args, budget, options = {}) {
  if (budget <= 0) return Promise.resolve(false);
  return new Promise(resolve => {
    // A separate group lets the watchdog kill curl/node and all descendants,
    // even if they ignore TERM. The timer stays alive until the child exits.
    const child = spawn(command, args, { ...options, detached: true, stdio: 'inherit' });
    let expired = false;
    const timer = setTimeout(() => {
      expired = true;
      try { process.kill(-child.pid, 'SIGKILL'); } catch (error) {
        if (error.code !== 'ESRCH') console.warn('::warning::Cannot stop advisory upload');
      }
    }, budget);
    child.on('error', () => { clearTimeout(timer); resolve(false); });
    child.on('exit', code => { clearTimeout(timer); resolve(!expired && code === 0); });
  });
}

async function main() {
  const budget = remainingMs(process.env.SQUID_DEADLINE);
  if (!budget) {
    console.warn('::warning::Advisory artifact upload budget expired');
    return;
  }
  const directory = mkdtempSync(join(tmpdir(), 'squid-upload-'));
  try {
    // Use the official v7 bundle, immutable and checksum-verified, rather than
    // reimplementing artifact retention/authentication. All commands below share
    // ONE watchdog, so registry/service retries cannot reset the deadline.
    const ok = await runBounded('bash', ['-euo', 'pipefail', '-c', `
      curl --fail --silent --show-error --max-time 5 \\
        https://raw.githubusercontent.com/actions/upload-artifact/cf430e030ddbb5b0abf93d22962f4752f3646cd9/dist/upload/index.js \\
        --output "$UPLOAD_BUNDLE"
      echo "c0e58b240360573e6d6c82ea1bb22deff4f85883e00211a52bd27822c3a22617  $UPLOAD_BUNDLE" | sha256sum --check
      exec "$UPLOAD_NODE" "$UPLOAD_BUNDLE"
    `], budget, { env: { ...process.env,
      INPUT_OVERWRITE: 'false', 'INPUT_INCLUDE-HIDDEN-FILES': 'false',
      INPUT_ARCHIVE: 'true', 'INPUT_COMPRESSION-LEVEL': '6',
      UPLOAD_NODE: process.execPath,
      UPLOAD_BUNDLE: join(directory, 'upload.mjs') } });
    if (!ok) console.warn('::warning::Advisory artifact upload failed or exhausted its budget');
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

module.exports = { remainingMs, runBounded };
if (require.main === module) main().catch(() => {
  console.warn('::warning::Advisory artifact upload could not start');
  process.exitCode = 1;
});
