// Trusted local inherited IPC only. No game policy, model selection or actuator.
import {spawn} from 'node:child_process';
import {performance} from 'node:perf_hooks';

// Calibrate conservatively against the SEND instant, not the receipt instant.
// The native sample is taken after send: sample - sentAt overestimates the true
// epoch offset. Last-hop time can therefore refuse early but never gain budget
// from IPC latency. Both processes must be on this machine's monotonic clock.
export class NativeClock {
  #offset=Infinity; #last=0;
  observe(nativeUs,sentAtMs) {
    if(!Number.isSafeInteger(nativeUs)||nativeUs<1||!Number.isFinite(sentAtMs)||sentAtMs<0)
      throw Error('invalid native clock sample');
    this.#offset=Math.min(this.#offset,nativeUs-sentAtMs*1000+1000); // rounding margin, microseconds
  }
  now(atMs=performance.now()) {
    if(!Number.isFinite(this.#offset)||!Number.isFinite(atMs)||atMs<0)throw Error('uncalibrated native clock');
    this.#last=Math.max(this.#last,Math.ceil(atMs*1000+this.#offset));
    return this.#last;
  }
}

export class NativeBody {
  #child; #pending; #buffer=Buffer.alloc(0); #failed=false; #expectedExit=false; #onLoss;
  #exit; #ready; #closed=false; #closing;
  clock=new NativeClock();
  config;
  static async start({binary,args,onLoss,timeoutMs=30_000}) {
    let body;
    try {body=new NativeBody({binary,args,onLoss,timeoutMs});}
    catch(error) {if(typeof onLoss==='function')onLoss(error);throw error;}
    try {
      const ready=await body.#ready;
      if(ready?.ready!==true||!/^coglet:[0-9a-f]{64}$/.test(ready.config?.coglet??'')||
          !/^coglet:[0-9a-f]{64}$/.test(ready.config?.executor??''))throw Error('invalid native ready');
      body.config=structuredClone(ready.config);
      await body.calibrate();
      return body;
    } catch(error) {body.#fail(error);await body.#exit;throw error;}
  }
  constructor({binary,args,onLoss,timeoutMs}) {
    if(typeof binary!=='string'||!Array.isArray(args)||args.some(a=>typeof a!=='string')||
        typeof onLoss!=='function'||!Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>120_000)
      throw Error('invalid native body provisioning');
    this.#onLoss=onLoss;this.timeoutMs=timeoutMs;
    // Never copy broker/provider credentials into a guest host. No shell, no
    // network listener and no inherited descriptors beyond private stdio.
    this.#child=spawn(binary,args,{stdio:['pipe','pipe','pipe'],env:{LANG:'C',TMPDIR:process.env.TMPDIR??''}});
    this.#ready=this.#waiting(null);
    this.#exit=new Promise(resolve=>this.#child.once('close',(code,signal)=>{
      if(!this.#expectedExit||code!==0||signal)this.#fail(Error('native body exited without a clean shutdown'));
      resolve({code,signal});
    }));
    this.#child.once('error',()=>this.#fail(Error('native body spawn failed')));
    this.#child.stdin.on('error',()=>this.#fail(Error('native body input failed')));
    // Bound/drain diagnostics, but never relay raw private runtime/model data.
    this.#child.stderr.on('data',()=>{});
    this.#child.stdout.on('error',()=>this.#fail(Error('native body output failed')));
    this.#child.stdout.once('end',()=>{
      if(!this.#expectedExit||this.#buffer.length)this.#fail(Error('native body output ended unexpectedly'));
    });
    this.#child.stdout.on('data',chunk=>{
      if(this.#failed)return;
      if(this.#buffer.length+chunk.length>32768)return this.#fail(Error('native body output exceeded limit'));
      this.#buffer=Buffer.concat([this.#buffer,chunk]);
      const end=this.#buffer.indexOf(10);
      if(end<0)return;
      if(end!==this.#buffer.length-1)return this.#fail(Error('unsolicited native body output'));
      let value;
      try {value=JSON.parse(this.#buffer.subarray(0,end).toString('utf8'));}
      catch {return this.#fail(Error('invalid native body output'));}
      this.#buffer=Buffer.alloc(0);
      if(!this.#pending)return this.#fail(Error('unsolicited native body reply'));
      const pending=this.#pending;this.#pending=null;clearTimeout(pending.timer);
      if(pending.op==='shutdown'&&value?.stopped===true)this.#expectedExit=true;
      pending.resolve(value);
    });
  }
  #waiting(op) {
    return new Promise((resolve,reject)=>{
      this.#pending={resolve,reject,op,timer:setTimeout(()=>this.#fail(Error('native body deadline exceeded')),this.timeoutMs)};
    });
  }
  #fail(error) {
    if(this.#failed)return;
    this.#failed=true;
    // Mandatory synchronous callback fences the shared Paper session BEFORE
    // promise rejection, await or process termination. The caller owns policy.
    try {this.#onLoss(error);} catch { /* Still retire this child on callback failure. */ }
    if(this.#pending){clearTimeout(this.#pending.timer);this.#pending.reject(error);this.#pending=null;}
    this.#child?.kill('SIGKILL');
  }
  exchange(value) {
    if(this.#failed||this.#closed)return Promise.reject(Error('native body is closed'));
    if(this.#pending)return Promise.reject(Error('native body already has an exchange'));
    let bytes;
    try {bytes=Buffer.from(JSON.stringify(value)+'\n');}
    catch {return Promise.reject(Error('invalid private body message'));}
    if(bytes.length>32768)return Promise.reject(Error('private body message exceeded limit'));
    const response=this.#waiting(value.op);
    this.#child.stdin.write(bytes);
    return response;
  }
  async calibrate() {
    const sent=performance.now();
    const sample=await this.exchange({op:'clock'});
    this.clock.observe(sample.logical_time_us,sent);
  }
  close() {
    if(!this.#closing)this.#closing=this.#close();
    return this.#closing;
  }
  async #close() {
    try {
      const response=await this.exchange({op:'shutdown'});
      if(response?.stopped!==true)throw Error('native body refused shutdown');
      this.#closed=true;this.#child.stdin.end();
      const timer=setTimeout(()=>this.#fail(Error('native body did not exit')),1000);
      try {
        const exit=await this.#exit;
        if(exit.code!==0||exit.signal)throw Error('native body exited without a clean shutdown');
        return exit;
      } finally {clearTimeout(timer);}
    } catch(error) {this.#fail(error);await this.#exit;throw error;}
  }
  // Caller fences its actuator first. Abort never claims graceful guest stop.
  async abort() {this.#fail(Error('native body aborted'));return this.#exit;}
}
