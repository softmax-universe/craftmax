// Eval-only host simulation, NOT the future villager-ops adapter window.
export class FakeClock {
  now = 0;
  #next = 0;
  #tasks = new Map();
  setTimeout(fn, ms) {
    if (!Number.isFinite(ms) || ms < 0) throw new Error('Invalid delay');
    const id = ++this.#next;
    this.#tasks.set(id, { at: this.now + ms, fn });
    return id;
  }
  clearTimeout(id) { this.#tasks.delete(id); }
  sleep(ms) { return new Promise(resolve => this.setTimeout(resolve, ms)); }
  async advance(ms) {
    const end = this.now + ms;
    // Resolve already-ready model promises at the CURRENT time, before jumping
    // to a future deadline. A sleep(0) timer must not be required for fast replies.
    await new Promise(resolve => setImmediate(resolve));
    while (true) {
      const next = [...this.#tasks].filter(([, t]) => t.at <= end)
        .sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
      if (!next) break;
      const [id, task] = next;
      this.#tasks.delete(id);
      this.now = task.at;
      task.fn();
      // Drain port.dispatch and its host callback before moving logical time.
      await new Promise(resolve => setImmediate(resolve));
    }
    this.now = end;
    await new Promise(resolve => setImmediate(resolve));
  }
}

export function startClick({ clock, port, action, windowMs, fallback, accept }) {
  const shown = [];
  const deadline = clock.now + windowMs;
  let closed = false;
  const emit = (source, reply) => {
    if (closed) return;
    closed = true;
    shown.push({ at: clock.now, source, reply });
  };
  const timer = clock.setTimeout(() => emit('scripted_fallback', fallback), windowMs);
  const completion = port.dispatch(action).then(event => {
    if (!closed && clock.now < deadline && event.correlation_id === action.correlation_id
        && event.payload.reply && accept(event.payload.reply)) {
      clock.clearTimeout(timer);
      emit('model', event.payload.reply);
    }
    return event;
  });
  // Missing recordings/caller errors remain fatal through completion.
  return { shown, completion };
}
