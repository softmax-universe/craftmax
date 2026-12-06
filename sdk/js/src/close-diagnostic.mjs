// @ts-check
// Disposable-fixture metadata, not wire tracing. Never retain args, tokens or close reasons.
import {appendFileSync} from 'node:fs';
let sequence = 0;
export const diagnosticConnection = () => `${process.pid}-${++sequence}`;
export function closeDiagnostic(event, fields) {
  if (!process.env.CRAFTMAX_CLOSE_DIAGNOSTIC) return;
  try {
    appendFileSync(process.env.CRAFTMAX_CLOSE_DIAGNOSTIC, JSON.stringify({time:Date.now(), event, ...fields})+'\n', {mode:0o600});
  } catch { /* Observation must not change wire/test behavior. */ }
}