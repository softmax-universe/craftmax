import assert from 'node:assert/strict';

// restart() may already have closed every fixture socket when it fails. Acquire
// independent operator custody for restoration; never reuse f.r or edit policy files.
export async function restoreOpening(connect) {
  const r = await connect();
  try {
    assert.match(await r.run('helper open all'), /helper: opening /);
  } finally {
    r.close();
  }
}
