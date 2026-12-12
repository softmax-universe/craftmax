// Measurement-only observer: copy the SDK's already-redacted JSONL records.
// Never change trace destinations, return values, or product dispatch.
const fs = require('node:fs');
const {syncBuiltinESMExports} = require('node:module');
const append = fs.appendFileSync;
if (process.env.CRAFTMAX_REPLY_CAPTURE) {
  const destination = process.env.CRAFTMAX_REPLY_CAPTURE;
  fs.appendFileSync = function(file, data, ...options) {
    const result = append.call(this, file, data, ...options);
    if (file !== destination && typeof data === 'string') {
      let row;
      try { row = JSON.parse(data); } catch { return result; }
      if (row && Number.isInteger(row.pid) && typeof row.time === 'string' &&
          ['in', 'out', 'trace'].includes(row.direction) && Object.hasOwn(row, 'message')) {
        // State/world snapshots stay in each physical collector's own trace.
        // Retain text sends, all receipts, and incomplete-capture markers here;
        // large mc.state streams otherwise make a full70 report unbounded.
        const relevant = row.direction === 'trace' ||
          (row.direction === 'out' && ['mc.reply','villager.say','menu.open'].includes(row.message?.method)) ||
          (row.direction === 'in' && row.message && Object.hasOwn(row.message, 'id'));
        if (relevant) {
          try { append(destination, JSON.stringify(row) + '\n', {mode: 0o600}); }
          catch {
            // Observer failure must not unwind a product send/receipt callback.
            // The runner rejects this marker even if the product story passes.
            try { fs.writeFileSync(destination + '.failed', 'capture write failed\n', {mode: 0o600}); }
            catch {
              // If even the marker cannot be persisted, fail at process exit,
              // not while product dispatch/receipt handling is on the stack.
              process.once('exit', () => { process.exitCode = 1; });
            }
          }
        }
      }
    }
    return result;
  };
  syncBuiltinESMExports();
}
