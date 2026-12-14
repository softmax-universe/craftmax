import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import mineflayer from 'mineflayer';
import {mkdtempSync, mkdirSync, rmSync, readdirSync, readFileSync, writeFileSync, symlinkSync, chmodSync, statSync, existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {attachAuthMe, authMePasswordFile, AuthMeError} from '../src/owner-authme.mjs';
import {joinOwner} from '../src/owner.mjs';

const REG = 'Please, register to the server with the command: /register <password> <ConfirmPassword>';
const LOGIN = 'Please, login with the command: /login <password>';

function tmp() {
  const root = mkdtempSync(join(tmpdir(), 'authme-'));
  return {root, state: join(root, 'state'), done: () => rmSync(root, {recursive: true, force: true})};
}
function fakeBot() {
  const bot = new EventEmitter();
  bot.sent = [];
  bot.chat = (m) => { bot.sent.push(m); };
  bot._client = Object.assign(new EventEmitter(), {ended: false});
  bot.end = () => { bot._client.ended = true; };
  bot.say = (text, position = 'system') => bot.emit('messagestr', text, position, {});
  return bot;
}
const attach = (bot, state, extra = {}) => attachAuthMe(bot, {host: '127.0.0.1', port: 25565, username: 'Owner', stateDir: state, ...extra});
const mode = (p) => statSync(p).mode & 0o777;

test('first join registers with a random 0600 password in a 0700 dir; rejoin logs in with the same password', async () => {
  const t = tmp();
  try {
    const bot = fakeBot();
    const auth = attach(bot, t.state);
    bot.say(REG);
    assert.equal(bot.sent.length, 1);
    const [, cmd, p1, p2] = /^\/(register) (\S+) (\S+)$/.exec(bot.sent[0]) ? ['', ...bot.sent[0].slice(1).split(' ')] : assert.fail(bot.sent[0]);
    assert.equal(cmd, 'register'); assert.equal(p1, p2);
    assert.match(p1, /^[A-Za-z0-9_-]{24,}$/);
    bot.say('Successfully registered!');
    assert.equal(await auth.ready, 'registered');
    auth.dispose();
    assert.equal(mode(t.state), 0o700);
    const file = authMePasswordFile(t.state, '127.0.0.1', 25565, 'OWNER');
    assert.equal(file, authMePasswordFile(t.state, '127.0.0.1', 25565, 'owner'), 'name is case-folded');
    assert.equal(mode(file), 0o600);
    assert.equal(readFileSync(file, 'utf8').trim(), p1);
    assert.deepEqual(readdirSync(t.state), [file.split('/').pop()], 'no temp files left');

    const bot2 = fakeBot();
    const auth2 = attach(bot2, t.state);
    bot2.say(LOGIN);
    assert.deepEqual(bot2.sent, [`/login ${p1}`]);
    bot2.say('Successful login!');
    assert.equal(await auth2.ready, 'logged-in');
  } finally { t.done(); }
});

test('different host, port or name use different password files', () => {
  const t = tmp();
  try {
    const f = (h, p, n) => authMePasswordFile(t.state, h, p, n);
    const all = new Set([f('a', 1, 'x'), f('b', 1, 'x'), f('a', 2, 'x'), f('a', 1, 'y'), f('A', 1, 'x')]);
    assert.equal(all.size, 4, 'host is case-folded too');
  } finally { t.done(); }
});

test('login for a different server or with a missing file refuses as another player\'s name and sends nothing', async () => {
  const t = tmp();
  try {
    const first = fakeBot(); const a = attach(first, t.state);
    first.say(REG); first.say('Successfully registered!'); await a.ready; a.dispose();
    // wrong server: same name, other port has no stored password
    const other = fakeBot(); const b = attach(other, t.state, {port: 25566});
    other.say(LOGIN);
    await assert.rejects(b.ready, (e) => e instanceof AuthMeError && e.code === 'name-belongs-to-another-player' && /belongs to another player/.test(e.message));
    assert.deepEqual(other.sent, []);
    // missing file
    rmSync(authMePasswordFile(t.state, '127.0.0.1', 25565, 'Owner'));
    const again = fakeBot(); const c = attach(again, t.state);
    again.say(LOGIN);
    await assert.rejects(c.ready, {code: 'name-belongs-to-another-player'});
    assert.deepEqual(again.sent, []);
    assert.equal(readdirSync(t.state).length, 0, 'login never invents a password file');
  } finally { t.done(); }
});

test('register prompt with an existing password file is an uncertain registration: refuse, never retry or overwrite', async () => {
  const t = tmp();
  try {
    const b1 = fakeBot(); const a1 = attach(b1, t.state);
    b1.say(REG); // registration sent but outcome unknown (e.g. disconnect)
    b1.emit('end'); await assert.rejects(a1.ready, {code: 'closed'});
    const before = readFileSync(authMePasswordFile(t.state, '127.0.0.1', 25565, 'owner'), 'utf8');
    const b2 = fakeBot(); const a2 = attach(b2, t.state);
    b2.say(REG);
    await assert.rejects(a2.ready, {code: 'registration-uncertain'});
    assert.deepEqual(b2.sent, []);
    assert.equal(readFileSync(authMePasswordFile(t.state, '127.0.0.1', 25565, 'owner'), 'utf8'), before);
  } finally { t.done(); }
});

test('concurrent first joins: exactly one registers, the other refuses', async () => {
  const t = tmp();
  try {
    const a = fakeBot(), b = fakeBot();
    const x = attach(a, t.state), y = attach(b, t.state);
    a.say(REG); b.say(REG);
    assert.equal(a.sent.length + b.sent.length, 1);
    const winner = a.sent.length ? a : b; const loser = winner === a ? b : a;
    await assert.rejects(winner === a ? y.ready : x.ready, {code: 'registration-uncertain'});
    winner.say('Successfully registered!');
    assert.equal(await (winner === a ? x : y).ready, 'registered');
    assert.deepEqual(loser.sent, []);
  } finally { t.done(); }
});

test('rejects symlinked, loose-mode, foreign-type and malformed state', async () => {
  const t = tmp();
  try {
    // state dir is a symlink
    mkdirSync(t.root + '/real', {mode: 0o700});
    symlinkSync(t.root + '/real', t.state);
    let bot = fakeBot(); let auth = attach(bot, t.state); bot.say(REG);
    await assert.rejects(auth.ready, {code: 'unsafe-state'}); assert.deepEqual(bot.sent, []);
    rmSync(t.state);
    // loose directory
    mkdirSync(t.state, {mode: 0o755}); chmodSync(t.state, 0o755);
    bot = fakeBot(); auth = attach(bot, t.state); bot.say(REG);
    await assert.rejects(auth.ready, {code: 'unsafe-state'}); assert.deepEqual(bot.sent, []);
    chmodSync(t.state, 0o700);
    // password file is a symlink
    const file = authMePasswordFile(t.state, '127.0.0.1', 25565, 'owner');
    writeFileSync(t.root + '/elsewhere', 'A'.repeat(32) + '\n', {mode: 0o600});
    symlinkSync(t.root + '/elsewhere', file);
    bot = fakeBot(); auth = attach(bot, t.state); bot.say(LOGIN);
    await assert.rejects(auth.ready, {code: 'unsafe-state'}); assert.deepEqual(bot.sent, []);
    rmSync(file);
    // loose file mode
    writeFileSync(file, 'A'.repeat(32) + '\n', {mode: 0o644}); chmodSync(file, 0o644);
    bot = fakeBot(); auth = attach(bot, t.state); bot.say(LOGIN);
    await assert.rejects(auth.ready, {code: 'unsafe-state'}); assert.deepEqual(bot.sent, []);
    // malformed content
    chmodSync(file, 0o600); writeFileSync(file, 'short\n');
    bot = fakeBot(); auth = attach(bot, t.state); bot.say(LOGIN);
    await assert.rejects(auth.ready, {code: 'unsafe-state'}); assert.deepEqual(bot.sent, []);
    // directory in place of the file
    rmSync(file); mkdirSync(file, {mode: 0o700});
    bot = fakeBot(); auth = attach(bot, t.state); bot.say(LOGIN);
    await assert.rejects(auth.ready, {code: 'unsafe-state'});
  } finally { t.done(); }
});

test('only server system messages are prompts; player chat and unrelated prompts are never answered', async () => {
  const t = tmp();
  try {
    let bot = fakeBot(); let auth = attach(bot, t.state);
    bot.say(REG, 'chat'); bot.say('<Mallory> ' + LOGIN, 'chat');
    bot.say('Welcome to the server');
    assert.deepEqual(bot.sent, []);
    bot.say('Type /login to see the wiki, or /register for a shop'); // unrelated mention
    await assert.rejects(auth.ready, {code: 'unrecognized-prompt'});
    assert.deepEqual(bot.sent, []);
    assert.deepEqual(existsSync(t.state) ? readdirSync(t.state) : [], []);
    // answer once only: AuthMe's periodic reminder is ignored, a different step after sending fails
    bot = fakeBot(); auth = attach(bot, t.state);
    bot.say(REG); bot.say(REG); bot.say(REG);
    assert.equal(bot.sent.length, 1, 'reminders are never answered');
    bot.say(LOGIN);
    await assert.rejects(auth.ready, {code: 'unrecognized-prompt'});
    assert.equal(bot.sent.length, 1);
    // wrong password
    bot = fakeBot(); auth = attach(bot, t.state, {username: 'Other'});
    bot.say(LOGIN);
    await assert.rejects(auth.ready, {code: 'name-belongs-to-another-player'});
  } finally { t.done(); }
});

test('rejected login, already-registered and wrong password surface rejection without echoing the password', async () => {
  const t = tmp();
  try {
    const b = fakeBot(); const a = attach(b, t.state);
    b.say(REG); const pw = b.sent[0].split(' ')[1];
    b.say('Wrong password!');
    await assert.rejects(a.ready, (e) => e.code === 'rejected' && !e.message.includes(pw));
    const c = fakeBot(); const d = attach(c, t.state);
    c.say(LOGIN);
    c.say('Wrong password!');
    await assert.rejects(d.ready, (e) => e.code === 'rejected' && !JSON.stringify(e).includes(pw) && !String(e.stack).includes(pw));
  } finally { t.done(); }
});

test('teardown and session replacement fence all later sends', async () => {
  const t = tmp();
  try {
    let bot = fakeBot(); let auth = attach(bot, t.state);
    auth.dispose();
    bot.say(REG);
    assert.deepEqual(bot.sent, []);
    assert.equal(bot.listenerCount('messagestr'), 0);
    assert.equal(bot.listenerCount('end'), 0);
    await assert.rejects(auth.ready, {code: 'closed'});

    bot = fakeBot(); auth = attach(bot, t.state);
    bot._client.ended = true; bot.say(REG);
    await assert.rejects(auth.ready, {code: 'closed'}); assert.deepEqual(bot.sent, []);

    bot = fakeBot(); auth = attach(bot, t.state);
    bot.emit('kicked', 'You logged in from another location');
    bot.say(REG);
    await assert.rejects(auth.ready, {code: 'closed'}); assert.deepEqual(bot.sent, []);

    // client replaced under the same bot object
    bot = fakeBot(); auth = attach(bot, t.state);
    bot._client = Object.assign(new EventEmitter(), {ended: false});
    bot.say(REG);
    await assert.rejects(auth.ready, {code: 'closed'}); assert.deepEqual(bot.sent, []);

    // abort
    const ac = new AbortController();
    bot = fakeBot(); auth = attach(bot, t.state, {signal: ac.signal});
    ac.abort(new Error('stop'));
    await assert.rejects(auth.ready, /stop/);
    bot.say(REG); assert.deepEqual(bot.sent, []);

    // no timer left: auth timeout rejects, then no sends
    bot = fakeBot(); auth = attach(bot, t.state, {timeoutMs: 20});
    await assert.rejects(auth.ready, {code: 'timeout'});
    bot.say(REG); assert.deepEqual(bot.sent, []);
    assert.equal(existsSync(t.state) ? readdirSync(t.state).length : 0, 0);
  } finally { t.done(); }
});

test('sent messages never leak the password into attach options, errors, or argv', async () => {
  const t = tmp();
  try {
    const lines = [];
    const orig = [console.log, console.error, console.warn, console.info];
    console.log = console.error = console.warn = console.info = (...a) => lines.push(a.join(' '));
    try {
      const b = fakeBot(); const a = attach(b, t.state, {log: (m) => lines.push(m)});
      b.say(REG); const pw = b.sent[0].split(' ')[1]; b.say('Successfully registered!'); await a.ready;
      assert.ok(!lines.join('\n').includes(pw));
      assert.ok(!process.argv.join(' ').includes(pw));
    } finally { [console.log, console.error, console.warn, console.info] = orig; }
  } finally { t.done(); }
});

test('joinOwner is opt-in: without authme nothing listens; with it spawn waits for authentication', async () => {
  const t = tmp();
  const original = mineflayer.createBot;
  const bots = [];
  mineflayer.createBot = () => {
    const bot = fakeBot(); bots.push(bot);
    queueMicrotask(() => bot.emit('spawn'));
    return bot;
  };
  try {
    await joinOwner({port: 25665, endClientTicks: false});
    assert.equal(bots[0].listenerCount('messagestr'), 0);
    let joined = false;
    const p = joinOwner({port: 25665, username: 'Owner', endClientTicks: false, authme: {stateDir: t.state}}).then((o) => { joined = true; return o; });
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(joined, false, 'not joined until authenticated');
    bots[1].say(REG); bots[1].say('Successfully registered!');
    const owner = await p;
    assert.equal(owner.bot, bots[1]);
    assert.equal(bots[1].listenerCount('messagestr'), 0, 'handler detached after authentication');
    // refusal tears the join down
    const q = joinOwner({port: 25665, username: 'Owner', endClientTicks: false, authme: {stateDir: t.state}});
    await new Promise((r) => setTimeout(r, 5));
    bots[2].say(REG);
    await assert.rejects(q, {code: 'registration-uncertain'});
  } finally { mineflayer.createBot = original; t.done(); }
});
