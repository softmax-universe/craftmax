// Connection tests use the same real body endpoint, without editing their assertions.
import { after } from 'node:test';
import { readFileSync } from 'node:fs';
if (process.argv.some(p => /(?:^|\/)connection\.test\.mjs$/.test(p))) {
  const config = JSON.parse(readFileSync(process.env.CRAFTMAX_CONFIG, 'utf8'));
  if (config.fixture === 'player') {
    const { clientFixture } = await import('./client-fixture.mjs');
    const f = await clientFixture({ after }, config);
    await f.disconnect();
  }
}
