// Pause only unstarted operations while Fast classifies a busy owner's input.
// Current adapter work retains receipt custody; status-only input resumes it.
export function holdForSteer(maxMs = 15_000) {
  if (!this.turnBusy || this.closed || this.pausing || this.needsRecovery) return () => {};
  let hold = this.steerHold;
  if (!hold) {
    let resolve;
    const promise = new Promise(r => { resolve = r; });
    hold = this.steerHold = { promise, resolve, holders: 0 };
    hold.timer = setTimeout(() => releaseSteerHold.call(this, hold), maxMs);
    hold.timer.unref?.();
  }
  hold.holders++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--hold.holders <= 0) releaseSteerHold.call(this, hold);
  };
}
export function releaseSteerHold(hold = this.steerHold) {
  if (!hold || this.steerHold !== hold) return;
  this.steerHold = undefined;
  clearTimeout(hold.timer);
  hold.resolve();
}
export async function drainSteering(epoch, source) {
  while (this.steering?.length) {
    this.check(epoch);
    const { goal, reply, payload } = this.steering.shift();
    this.outputs = this.outputs.filter(output => output.type !== 'llm.complete');
    await this.flushObservation(this.turnCorrelation);
    const shown = reply();
    if (shown) payload.concierge_reply = shown;
    await this.native('product', source, 'user.steer', payload, this.turnCorrelation, goal);
  }
}
export function flushSteering(epoch) {
  if (this.steeringFlush) return this.steeringFlush;
  const pending = Promise.resolve().then(() => this.drainSteering(epoch));
  this.steeringFlush = pending;
  pending.finally(() => { if (this.steeringFlush === pending) this.steeringFlush = undefined; }).catch(() => {});
  return pending;
}
