// Opt-in real Paper + AuthMe acceptance, never a fake-bot/native substitution.
// CRAFTMAX_OWNER_PAPER=1 JAVA=/path/to/java CRAFTMAX_AUTHME_PAPER_JAR=/path/to/paper-1.21.8.jar
// CRAFTMAX_AUTHME_PLUGIN_JAR=/path/to/AuthMe-Spigot-1.21.jar node --test driver/test/owner-authme-paper.test.mjs
// Jars are operator-supplied, checksum-verified downloads; no shared server is used.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync, mkdirSync, copyFileSync, writeFileSync, readFileSync, statSync, unlinkSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import net from 'node:net';
import {setTimeout as delay} from 'node:timers/promises';
import {joinOwner} from '../src/owner.mjs';
import {authMePasswordFile} from '../src/owner-authme.mjs';

async function unusedPort() {
  const s = net.createServer();
  s.listen(0, '127.0.0.1'); await once(s, 'listening');
  const port = s.address().port; await new Promise(r => s.close(r)); return port;
}

test('real Paper/AuthMe: registration, rejoin, private file and deleted-file refusal', {
  skip: process.env.CRAFTMAX_OWNER_PAPER !== '1', timeout: 240_000,
}, async () => {
  assert.ok(process.env.CRAFTMAX_AUTHME_PAPER_JAR, 'explicit disposable Paper 1.21.8 jar required');
  assert.ok(process.env.CRAFTMAX_AUTHME_PLUGIN_JAR, 'explicit AuthMe Spigot 1.21 jar required');
  const dir = mkdtempSync(join(tmpdir(), 'owner-authme-paper-'));
  const stateDir = join(dir, 'credentials');
  const port = await unusedPort();
  let server; let owner; let output = ''; let startError;
  try {
    mkdirSync(join(dir, 'plugins'));
    copyFileSync(resolve(process.env.CRAFTMAX_AUTHME_PLUGIN_JAR), join(dir, 'plugins', 'AuthMe.jar'));
    writeFileSync(join(dir, 'eula.txt'), 'eula=true\n');
    writeFileSync(join(dir, 'bukkit.yml'), 'settings:\n  connection-throttle: 0\n');
    writeFileSync(join(dir, 'server.properties'), [
      'server-ip=127.0.0.1', `server-port=${port}`, 'online-mode=false',
      'enforce-secure-profile=false', 'spawn-protection=0', 'view-distance=2',
      'simulation-distance=2', 'level-type=minecraft:flat', 'generate-structures=false',
      'max-players=4', 'enable-rcon=false', 'sync-chunk-writes=false',
    ].join('\n'));
    server = spawn(process.env.JAVA || 'java', ['-Xms256M', '-Xmx1G', '-XX:ActiveProcessorCount=2',
      '-jar', resolve(process.env.CRAFTMAX_AUTHME_PAPER_JAR), '--nogui'], {cwd: dir, stdio: ['pipe', 'pipe', 'pipe']});
    // Never print raw server output: plugin logs may contain private commands.
    const capture = chunk => { output = (output + chunk).slice(-200_000); };
    server.stdout.on('data', capture); server.stderr.on('data', capture);
    server.on('error', e => { startError = e; });
    const deadline = Date.now() + 180_000;
    while (!output.includes('Done (')) {
      assert.ok(!startError && server.exitCode === null, 'owned Paper failed to start (raw logs withheld)');
      assert.ok(Date.now() < deadline, 'owned Paper startup deadline exceeded (raw logs withheld)');
      await delay(200);
    }
    assert.ok(/AuthMe.*(?:Enabled|enabled|Successfully)/.test(output), 'real AuthMe must load (raw logs withheld)');
    const options = {host: '127.0.0.1', port, username: 'AuthMeOwner', spawnTimeoutMs: 30_000,
      endClientTicks: false, authme: {stateDir}};
    owner = await joinOwner(options);
    const file = authMePasswordFile(stateDir, '127.0.0.1', port, 'authmeowner');
    assert.equal(statSync(stateDir).mode & 0o777, 0o700);
    assert.equal(statSync(file).mode & 0o777, 0o600);
    const saved = readFileSync(file);
    const disconnected = once(owner.bot, 'end'); owner.quit(); await disconnected; owner = null;
    await delay(1000);
    owner = await joinOwner(options);
    assert.ok(readFileSync(file).equals(saved), 'rejoin must reuse the stored file');
    const ended = once(owner.bot, 'end'); owner.quit(); await ended; owner = null;
    await delay(1000);
    unlinkSync(file);
    await assert.rejects(joinOwner(options), {code: 'name-belongs-to-another-player'});
  } finally {
    owner?.quit();
    if (server && server.exitCode === null) {
      server.stdin.write('stop\n');
      const stopped = once(server, 'exit');
      const timer = setTimeout(() => server.kill('SIGTERM'), 15_000);
      try { await stopped; } finally { clearTimeout(timer); }
    }
    rmSync(dir, {recursive: true, force: true});
  }
});
