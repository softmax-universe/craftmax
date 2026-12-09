// Own command lifetime without forwarding an operator signal into teardown.
import { spawn as nativeSpawn } from 'node:child_process';
export function commandRunner({ cwd, env, spawn = nativeSpawn, signals = process }) {
  let current, interrupted = false;
  const interrupt = () => { interrupted = true; if (!current?.cleanup) current?.child.kill('SIGTERM'); };
  signals.on('SIGINT', interrupt); signals.on('SIGTERM', interrupt);
  return {
    run(command, args, { cleanup = false } = {}) {
      if (interrupted && !cleanup) return Promise.reject(Error('launcher interrupted'));
      return new Promise((resolve, reject) => {
        const child = spawn(command, args, { cwd, env, stdio: ['ignore', 'inherit', 'inherit'],
          // A terminal sends Ctrl-C to the whole foreground process group. Merely
          // suppressing parent forwarding does not protect down from that signal.
          detached: cleanup });
        const held = current = { child, cleanup };
        child.once('error', error => { if (current === held) current = null; reject(error); });
        child.once('exit', (code, signal) => {
          if (current === held) current = null;
          code === 0 ? resolve() : reject(Error(`${command} exited ${code ?? signal}`));
        });
      });
    },
    dispose() { signals.removeListener('SIGINT', interrupt); signals.removeListener('SIGTERM', interrupt); },
  };
}
