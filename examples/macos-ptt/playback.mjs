// Bounded NDJSON bridge to AVAudioPlayerNode. Receipts mean played-back, not
// merely written to the pipe: at most three 100ms buffers can be scheduled.
export class PCMPlayer {
  constructor(input,{timeoutMs=5000}={}){this.input=input;this.timeoutMs=timeoutMs;this.nextId=0;this.current=null;}
  event(event) {
    const run=this.current;if(!run || event.id!==run.id)return false;
    if(event.type==='pcm.error'){run.fail(Error('Native PCM playback failed'));return true;}
    const key=event.type==='pcm.ready'?'ready':event.type==='pcm.ack'?event.seq:null;
    if(key!==null){run.waiters.get(key)?.resolve();return true;}return false;
  }
  stop(){this.current?.fail(Error('PCM playback stopped'));}
  async play(chunks,signal,gate) {
    signal.throwIfAborted();this.stop();
    if(this.input.destroyed)throw Error('Native PCM pipe closed');
    const run={id:++this.nextId,waiters:new Map(),error:null,writes:0};this.current=run;
    let rejectFailure;
    const failure=new Promise((_,reject)=>{rejectFailure=reject;});
    void failure.catch(()=>{});
    const race=work=>Promise.race([work,failure]);
    const write=value=>race(new Promise((resolve,reject)=>{
      if(run.error)return reject(run.error);
      run.writes++;
      this.input.write(JSON.stringify({...value,id:run.id})+'\n',error=>{
        run.writes--;error?reject(error):resolve();
      });
    }));
    run.fail=error=>{
      if(run.error)return;run.error=error;rejectFailure(error);
      chunks.cancel?.(error);
      // A blocked write cannot deliver a stop either. Close the pipe (native
      // EOF shuts down devices), and forbid accumulating subsequent runs.
      if(run.writes)this.input.destroy();
      else if(!this.input.destroyed)this.input.write(JSON.stringify({type:'pcm.stop',id:run.id})+'\n',()=>{});
      for(const waiter of run.waiters.values())waiter.reject(error);
    };
    const receipt=key=>{
      let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});
      const timer=setTimeout(()=>run.fail(Error('Native PCM receipt timeout')),this.timeoutMs);
      run.waiters.set(key,{resolve,reject});
      const tracked=promise.finally(()=>{clearTimeout(timer);run.waiters.delete(key);});
      void tracked.catch(()=>{});return tracked;
    };
    const abort=()=>run.fail(signal.reason??Error('PCM aborted'));
    signal.addEventListener('abort',abort,{once:true});
    const inputError=error=>run.fail(error);
    this.input.on('error',inputError);
    const iterator=chunks[Symbol.asyncIterator]();
    try {
      const ready=receipt('ready');await write({type:'pcm.start',gate});await race(ready);
      let seq=0;const pending=[];
      while(true){
        const {value:chunk,done}=await race(iterator.next());if(done)break;
        signal.throwIfAborted();if(run.error)throw run.error;
        if(!Buffer.isBuffer(chunk) || !chunk.length || chunk.length>4800 || chunk.length%2)throw Error('Invalid PCM frame');
        const ack=receipt(++seq);await write({type:'pcm.chunk',seq,audio:chunk.toString('base64')});pending.push(ack);
        if(pending.length===3)await race(pending.shift());
      }
      await race(Promise.all(pending));if(run.error)throw run.error;
    } finally {
      // Cancel transport before returning the iterator: return alone may wait
      // behind next(). Cleanup never holds the serial speech queue hostage.
      run.fail(Error('PCM stream ended'));
      void iterator.return?.().catch(()=>{});
      signal.removeEventListener('abort',abort);this.input.off('error',inputError);
      if(this.current===run)this.current=null;
    }
  }
}
