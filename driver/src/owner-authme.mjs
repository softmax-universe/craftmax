// @ts-check
// Scripted AuthMe registration/login for the test owner, and nothing else.
// Opt-in only (see joinOwner's `authme` option) and meant for a trusted, configured disposable
// server: the owner answers exactly AuthMe's own /register and /login prompts. It never
// reaches a gateway, a link flow or any product sign-in.
//
// Credential lifecycle: one random password per (host, port, lowercase name), kept in a 0700
// state directory as a regular 0600 file that is created exclusively. The password is never
// logged, never put in argv, never in an error message, and never leaves the state directory
// except in the one chat command AuthMe asked for.
//
// A login prompt with no stored password means the name belongs to someone else (or the file is
// lost): the join is refused. A register prompt with a password file already present means an
// earlier registration may or may not have happened: the join is refused too. Neither case
// invents a recovery, overwrites a file, or retries.
import {createHash, randomBytes} from 'node:crypto';
import {closeSync, constants, fstatSync, fsyncSync, linkSync, lstatSync, mkdirSync, openSync, readSync, unlinkSync, writeSync} from 'node:fs';
import {homedir} from 'node:os';
import {join} from 'node:path';

// AuthMe's stock English messages. A server that rewords them is not a configured test server.
const REGISTER_PROMPT = 'Please, register to the server with the command: /register <password> <ConfirmPassword>';
const LOGIN_PROMPT = 'Please, login with the command: /login <password>';
const REGISTERED = 'Successfully registered!';
const LOGGED_IN = 'Successful login!';
const WRONG_PASSWORD = 'Wrong password!';
const PASSWORD_PATTERN = /^[A-Za-z0-9_-]{24,128}$/;

export class AuthMeError extends Error {
  /** @param {string} code @param {string} message */
  constructor(code, message) { super(message); this.name = 'AuthMeError'; this.code = code; }
}

export function defaultAuthMeStateDir() {
  return process.env.CRAFTMAX_OWNER_AUTHME_DIR || join(homedir(), '.craftmax', 'owner-authme');
}

/** The password file for one server and name. Case-folds host and name; never includes either in clear. */
export function authMePasswordFile(stateDir, host, port, username) {
  const key = JSON.stringify([String(host).toLowerCase(), Number(port), String(username).toLowerCase()]);
  return join(stateDir, `authme-${createHash('sha256').update(key).digest('hex').slice(0, 40)}.pw`);
}

const uid = () => (typeof process.getuid === 'function' ? process.getuid() : null);
const unsafe = (what) => new AuthMeError('unsafe-state', `AuthMe state is not private: ${what}`);

/** Create the state directory if missing and require a private, real, owned directory. */
function ensureStateDir(stateDir) {
  let st = null;
  try { st = lstatSync(stateDir); } catch (e) { if (e?.code !== 'ENOENT') throw unsafe('state directory unreadable'); }
  if (!st) {
    try { mkdirSync(stateDir, {recursive: true, mode: 0o700}); } catch { throw unsafe('state directory cannot be created'); }
    st = lstatSync(stateDir);
  }
  checkDir(st);
}
function checkDir(st) {
  if (st.isSymbolicLink() || !st.isDirectory()) throw unsafe('state directory is not a real directory');
  if ((st.mode & 0o077) !== 0 || (st.mode & 0o700) !== 0o700) throw unsafe('state directory mode must be 0700');
  if (uid() !== null && st.uid !== uid()) throw unsafe('state directory is owned by another user');
}

/** @returns {string|null} the stored password, or null when no file exists. */
function readPassword(stateDir, file) {
  let dir;
  try { dir = lstatSync(stateDir); } catch (e) { if (e?.code === 'ENOENT') return null; throw unsafe('state directory unreadable'); }
  checkDir(dir);
  let fd;
  try { fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW); }
  catch (e) {
    if (e?.code === 'ENOENT') return null;
    throw unsafe(e?.code === 'ELOOP' ? 'password file is a symlink' : 'password file unreadable');
  }
  try {
    const st = fstatSync(fd);
    if (!st.isFile()) throw unsafe('password file is not a regular file');
    if ((st.mode & 0o177) !== 0) throw unsafe('password file mode must be 0600');
    if (uid() !== null && st.uid !== uid()) throw unsafe('password file is owned by another user');
    if (st.size > 256) throw unsafe('password file is malformed');
    const buf = Buffer.alloc(st.size);
    let n = 0;
    while (n < buf.length) { const r = readSync(fd, buf, n, buf.length - n, n); if (!r) break; n += r; }
    const password = buf.subarray(0, n).toString('utf8').trim();
    if (!PASSWORD_PATTERN.test(password)) throw unsafe('password file is malformed');
    return password;
  } finally { closeSync(fd); }
}

/**
 * Create a fresh password file exclusively. Written privately under a temporary name and linked
 * into place, so the final path either does not exist or holds the complete password.
 * @returns {string} the new password
 */
function createPassword(stateDir, file) {
  ensureStateDir(stateDir);
  const password = randomBytes(18).toString('base64url');
  const tmp = join(stateDir, `.tmp-${randomBytes(8).toString('hex')}`);
  const fd = openSync(tmp, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
  try {
    writeSync(fd, `${password}\n`);
    fsyncSync(fd);
    closeSync(fd);
    try { linkSync(tmp, file); }
    catch (e) {
      if (e?.code === 'EEXIST') throw new AuthMeError('registration-uncertain', 'an AuthMe password file already exists for this server and name; an earlier registration may have happened');
      throw unsafe('password file cannot be created');
    }
  } catch (e) {
    try { closeSync(fd); } catch { /* already closed */ }
    throw e;
  } finally { try { unlinkSync(tmp); } catch { /* tmp already gone */ } }
  return password;
}

/**
 * Answer AuthMe's prompts on a Mineflayer bot, once.
 * `ready` resolves 'registered' | 'logged-in', or rejects with an AuthMeError. The handler is
 * detached on any outcome; `dispose()` ends it early and rejects a pending `ready` as 'closed'.
 * @param {import('node:events').EventEmitter & {chat: (m: string) => void, _client: any}} bot
 * @param {{host: string, port: number, username: string, stateDir?: string, signal?: AbortSignal, timeoutMs?: number, log?: (m: string) => void}} o
 */
export function attachAuthMe(bot, {host, port, username, stateDir = defaultAuthMeStateDir(), signal, timeoutMs = 30_000, log}) {
  const file = authMePasswordFile(stateDir, host, port, username);
  const client = bot._client;
  /** @type {'waiting'|'registering'|'logging-in'|'done'} */
  let state = 'waiting';
  /** @type {(v: 'registered'|'logged-in') => void} */ let resolve;
  /** @type {(e: Error) => void} */ let reject;
  const ready = new Promise((res, rej) => { resolve = res; reject = rej; });
  ready.catch(() => {}); // callers observe it through `ready`; never an unhandled rejection

  const detach = () => {
    clearTimeout(timer);
    bot.removeListener('messagestr', onMessage);
    bot.removeListener('end', onEnd);
    bot.removeListener('kicked', onEnd);
    signal?.removeEventListener('abort', onAbort);
  };
  /** @param {Error} e */
  const fail = (e) => { if (state === 'done') return; state = 'done'; detach(); reject(e); };
  const succeed = (/** @type {'registered'|'logged-in'} */ v) => { if (state === 'done') return; state = 'done'; detach(); log?.(`authme: ${v}`); resolve(v); };
  const closed = () => new AuthMeError('closed', 'connection ended before AuthMe finished');
  const live = () => bot._client === client && !client.ended;
  function onEnd() { fail(closed()); }
  function onAbort() { fail(signal?.reason instanceof Error ? signal.reason : new Error('aborted')); }
  /** @param {string} message */
  const send = (message) => {
    if (!live()) { fail(closed()); return false; }
    bot.chat(message);
    return true;
  };

  /** @param {string} text @param {string} position */
  function onMessage(text, position) {
    if (state === 'done') return;
    if (!live()) return fail(closed());
    if (position !== 'system') return; // player chat can never be a prompt
    const message = String(text).trim();
    try {
      if (message === REGISTER_PROMPT || message === LOGIN_PROMPT) {
        // AuthMe re-sends its prompt every few seconds until the player authenticates. The same
        // prompt for the command already sent is a reminder: never answer it twice, just wait.
        if (state === 'registering' && message === REGISTER_PROMPT) return;
        if (state === 'logging-in' && message === LOGIN_PROMPT) return;
        if (state !== 'waiting') return fail(new AuthMeError('unrecognized-prompt', 'AuthMe asked for a different step after the prompt was answered'));
        if (message === REGISTER_PROMPT) {
          const password = createPassword(stateDir, file);
          state = 'registering';
          log?.('authme: registering');
          send(`/register ${password} ${password}`);
        } else {
          const password = readPassword(stateDir, file);
          if (password === null) return fail(new AuthMeError('name-belongs-to-another-player', `${username} belongs to another player: AuthMe asked to log in but no password is stored for this server and name`));
          state = 'logging-in';
          log?.('authme: logging in');
          send(`/login ${password}`);
        }
      } else if (state === 'registering' && message === REGISTERED) succeed('registered');
      else if (state === 'logging-in' && message === LOGGED_IN) succeed('logged-in');
      else if (state !== 'waiting' && message === WRONG_PASSWORD) fail(new AuthMeError('rejected', 'AuthMe rejected the stored password'));
      else if (/\/(?:login|register)\b/i.test(message)) fail(new AuthMeError('unrecognized-prompt', 'unrecognized AuthMe prompt; refusing to answer'));
    } catch (e) { fail(e instanceof Error ? e : new Error(String(e))); }
  }

  const timer = setTimeout(() => fail(new AuthMeError('timeout', `AuthMe did not finish within ${timeoutMs} ms`)), timeoutMs);
  bot.on('messagestr', onMessage);
  bot.once('end', onEnd);
  bot.once('kicked', onEnd);
  signal?.addEventListener('abort', onAbort, {once: true});
  if (signal?.aborted) onAbort();
  return {ready, dispose: () => fail(closed())};
}
