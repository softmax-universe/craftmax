// No wall sleeps or live models. Flush bounded promise chains between ticks.
export class FakeClock {
  time = 0;
  nextId = 0;
  timers = new Map();
  now = () => this.time;
  setTimeout = (fn, ms) => {
    const id = ++this.nextId;
    this.timers.set(id, { at: this.time + ms, fn });
    return id;
  };
  clearTimeout = id => this.timers.delete(id);
  async flush() { for (let i = 0; i < 100; i++) await Promise.resolve(); }
  async advance(ms) {
    await this.flush();
    const end = this.time + ms;
    while (true) {
      const next = [...this.timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
      if (!next) break;
      const [id, timer] = next;
      this.time = timer.at;
      this.timers.delete(id);
      timer.fn();
      await this.flush();
    }
    this.time = end;
    await this.flush();
  }
}

export function fakeStream() {
  const queued = [];
  let resolve, closed = false;
  const deliver = value => { if (resolve) { const r = resolve; resolve = null; r(value); } else queued.push(value); };
  return {
    returned: 0,
    push(value) { deliver({ value, done: false }); },
    end() { deliver({ done: true }); },
    [Symbol.asyncIterator]() { return this; },
    next() { return closed ? Promise.resolve({ done: true }) : queued.length ? Promise.resolve(queued.shift()) : new Promise(r => { resolve = r; }); },
    return() { this.returned++; closed = true; deliver({ done: true }); return Promise.resolve({ done: true }); },
  };
}
