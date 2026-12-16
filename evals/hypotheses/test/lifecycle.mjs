// Test-only lifetime: cancellation fences continuations; never race resource
// teardown against outstanding I/O. Underlying fixture operations have timeouts.
import {performance} from 'node:perf_hooks';
import {openSync,closeSync,writeFileSync} from 'node:fs';

export function reserveReport(path) {
  closeSync(openSync(path,'wx',0o600)); // Never truncate evidence from another run.
  return report=>writeFileSync(path,JSON.stringify(report,null,2)+'\n',{mode:0o600});
}

export class FixtureLifetime {
  #hooks=[];
  #cancelled=false;
  constructor({budgetMs=120000,clock=()=>performance.now()}={}) {
    this.clock=clock; this.end=clock()+budgetMs;
  }
  after(fn) { this.#hooks.push(fn); }
  cancel() { this.#cancelled=true; }
  check() {
    if(this.#cancelled || this.clock()>=this.end) throw Error('fixture deadline exceeded');
  }
  async step(fn) {
    this.check();
    const result=await fn(); // Drain the bounded operation before cleanup.
    this.check();
    return result;
  }
  async close() {
    this.cancel();
    const errors=[];
    for(const hook of this.#hooks) {try {await hook();} catch(error) {errors.push(error);}}
    if(errors.length) throw new AggregateError(errors,'fixture teardown failed');
  }
}
