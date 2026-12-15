// @ts-check
// Minecraft-only opt-in AuthMe binding; no gateway or account credentials.
import {constants, mkdirSync, lstatSync, openSync, fstatSync, readFileSync, writeFileSync, closeSync} from 'node:fs';
import {resolve, join, parse} from 'node:path';
import {createHash, randomBytes} from 'node:crypto';

/** @typedef {{stateDir:string, registerPrompt:string, loginPrompt:string, registerSuccess:string, loginSuccess:string, timeoutMs?:number}} AuthMeOptions */

function safe(stat, directory) {
  if (!(directory ? stat.isDirectory() : stat.isFile()) || stat.uid !== process.getuid?.() ||
      (stat.mode & 0o777) !== (directory ? 0o700 : 0o600) || (!directory && stat.nlink !== 1))
    throw new Error('unsafe AuthMe state');
}

/** Validate every ancestor against symlinks; never chmod or repair existing state. */
function directory(path) {
  const absolute = resolve(path);
  let current = parse(absolute).root;
  for (const part of absolute.slice(current.length).split('/').filter(Boolean)) {
    current = join(current, part);
    try { if (!lstatSync(current).isDirectory() || lstatSync(current).isSymbolicLink()) throw new Error('unsafe AuthMe state'); }
    catch (e) { if (e.code !== 'ENOENT' || current !== absolute) throw e; mkdirSync(current, {mode:0o700}); }
  }
  safe(lstatSync(absolute), true);
  return absolute;
}

/** @param {AuthMeOptions} options */
export function authMeState(options, {host, port, username}) {
  if (!options || typeof options.stateDir !== 'string' || !options.stateDir ||
      ![options.registerPrompt, options.loginPrompt, options.registerSuccess, options.loginSuccess].every(s => typeof s === 'string' && s.length > 0) ||
      new Set([options.registerPrompt, options.loginPrompt, options.registerSuccess, options.loginSuccess]).size !== 4 ||
      !Number.isFinite(options.timeoutMs ?? 30_000) || (options.timeoutMs ?? 30_000) <= 0 || (options.timeoutMs ?? 30_000) > 120_000)
    throw new Error('invalid AuthMe configuration');
  const dir = directory(options.stateDir);
  const key = createHash('sha256').update(JSON.stringify([host.toLowerCase(), port, username.toLowerCase()])).digest('hex');
  const path = join(dir, `${key}.password`);
  const password = (create) => {
    // Recheck before each access; O_NOFOLLOW also rejects a substituted final symlink.
    directory(dir);
    let fd;
    try {
      fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
      safe(fstatSync(fd), false);
      if (fstatSync(fd).size !== 31) throw new Error('unsafe AuthMe state');
      const value = readFileSync(fd, 'utf8');
      if (!/^[a-f0-9]{30}\n$/.test(value)) throw new Error('unsafe AuthMe state');
      return value.trim();
    } catch (e) {
      if (e.code !== 'ENOENT') throw new Error('unsafe AuthMe state');
      if (!create) throw new Error('name belongs to another player');
    } finally { if (fd !== undefined) closeSync(fd); }
    const value = randomBytes(15).toString('hex');
    try {
      fd = openSync(path, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
      safe(fstatSync(fd), false);
      writeFileSync(fd, `${value}\n`);
    } catch { throw new Error('unsafe AuthMe state'); }
    finally { if (fd !== undefined) closeSync(fd); }
    return value;
  };
  return {path, password};
}

/** Install before spawn: AuthMe prompts can precede or follow the spawn packet.
 * @param {import('mineflayer').Bot} bot
 * @param {AuthMeOptions} options
 */
export function listenAuthMe(bot, options, state, done, fail) {
  let sent = false, command = '';
  const onMessage = (message, position, _json, sender) => {
    // Player chat must never trigger a credential command.
    if (position !== 'system' || sender) return;
    if (sent && message === (command === 'register' ? options.registerSuccess : options.loginSuccess)) { cleanup(); done(); return; }
    if (sent || (message !== options.registerPrompt && message !== options.loginPrompt)) return;
    try {
      command = message === options.registerPrompt ? 'register' : 'login';
      const password = state.password(command === 'register');
      sent = true;
      bot.chat(command === 'register' ? `/register ${password} ${password}` : `/login ${password}`);
    } catch (e) { cleanup(); fail(new Error(e.message === 'name belongs to another player' ? e.message : 'AuthMe authentication failed')); }
  };
  const timer = setTimeout(() => { cleanup(); fail(new Error('AuthMe authentication timed out')); }, options.timeoutMs ?? 30_000);
  const cleanup = () => { clearTimeout(timer); bot.removeListener('messagestr', onMessage); };
  bot.on('messagestr', onMessage);
  return cleanup;
}
