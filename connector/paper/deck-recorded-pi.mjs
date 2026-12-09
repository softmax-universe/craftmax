// Test-only recorded Pi RPC transport. No network/provider or production intent router.
import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { createInterface } from 'node:readline';
import { readFileSync, appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const here = fileURLToPath(import.meta.url);
if (process.argv[1] !== here) {
  const realSpawn = childProcess.spawn;
  childProcess.spawn = (program, args, options) => program === 'bwrap'
    ? realSpawn(process.execPath, [here], { stdio: options.stdio,
      env: { PATH: process.env.PATH, DECK_RECORDED_TAPE: process.env.DECK_RECORDED_TAPE } })
    : realSpawn(program, args, options);
  syncBuiltinESMExports();
} else {
  const tape = JSON.parse(readFileSync(process.env.DECK_RECORDED_TAPE, 'utf8'));
  const out = frame => console.log(JSON.stringify(frame));
  const settle = () => { out({ type:'message_end', message:{ role:'assistant', stopReason:'stop' } }); out({ type:'agent_settled' }); };
  let pending = [], count = 0;
  const advance = () => {
    if (!pending.length) return settle();
    const call = pending.shift(), id = 'recorded-' + ++count;
    out({ type:'extension_ui_request', id, title:'speaker_tool', placeholder:JSON.stringify({ ...call, id }) });
  };
  for await (const line of createInterface({ input:process.stdin })) {
    const frame = JSON.parse(line);
    if (frame.type === 'prompt') {
      out({ type:'response', id:frame.id, success:true });
      const context = JSON.parse(frame.message.slice(frame.message.indexOf('\n') + 1));
      const message = context.messages.find(m => m.role === 'user');
      pending = structuredClone(tape.requests[message?.content] ?? []);
      if (message && !pending.length) throw Error('Unrecorded fixture request');
      advance();
    } else if (frame.type === 'extension_ui_response') {
      appendFileSync(process.env.DECK_RECORDED_TAPE + '.results', JSON.stringify(frame) + '\n');
      advance();
    } else if (frame.type === 'steer') throw Error('Unexpected fixture steering');
  }
}
