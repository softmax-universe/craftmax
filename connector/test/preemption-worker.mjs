#!/usr/bin/env node
// Authored test-only delegated job. Never a production agent or live model.
import { randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline';
import { existsSync, writeFileSync } from 'node:fs';
let job, active = true, timer;
const data = process.env.AIDE_COGLET_DATA;
const write = frame => console.log(JSON.stringify(frame));
function act() {
  if (!active || !job) return;
  write({ call_id: randomUUID(), event: { id: randomUUID(), type: 'act', to: {frontend_id:job.frontend}, params: {
    actuator: 'mc_clear_area', args: { body: job.body, deadline_s: 60,
      args: job.box } } } });
}
process.on('SIGTERM', () => {
  active = false; clearTimeout(timer);
  writeFileSync(`${data}/retired`, '');
  // Causally release a stale action after cancellation + adapter Stop receipts.
  timer = setInterval(() => {
    if (!existsSync(`${data}/release`)) return;
    clearInterval(timer); active = true; act(); active = false;
  }, 10);
});
for await (const line of createInterface({ input: process.stdin })) {
  const frame = JSON.parse(line);
  if (frame.event?.type === 'test.job') {
    job = frame.event.params; act();
    write({ call_id: frame.call_id, result: {} });
  } else if (frame.event?.type === 'answered') {
    if (active) timer = setTimeout(act, 250);
    write({ call_id: frame.call_id, result: {} });
  } else if (frame.event) write({ call_id: frame.call_id, result: {} });
  else if (frame.error?.data?.code === 'retired_generation') {
    writeFileSync(`${data}/late-refused`, ''); process.exit(0);
  }
}
