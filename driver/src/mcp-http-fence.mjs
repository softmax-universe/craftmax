// @ts-check
// Process-local MCP HTTP custody. No durable or cross-process replay promise.
const fail = code => { throw Error(code); };
const integer = value => typeof value === 'string' && /^[1-9][0-9]{0,15}$/.test(value)
  && Number.isSafeInteger(Number(value)) ? Number(value) : fail('invalid_operation_id');
const canonical = value => JSON.stringify(value, (_, v) => v && typeof v === 'object' && !Array.isArray(v)
  ? Object.fromEntries(Object.keys(v).sort().map(k => [k,v[k]])) : v);

export class McpHttpFence {
  constructor(session, { capacity=256, resultBytes=65536 }={}) {
    if(!Number.isSafeInteger(capacity)||capacity<1||capacity>4096)throw Error('invalid capacity');
    this.session=session; this.capacity=capacity; this.resultBytes=resultBytes;
    this.generation=0; this.holder=null; this.closed=false;
  }
  select(generation) {
    if(this.closed)fail('http_closed');
    if(generation<this.generation)fail('stale_generation');
    if(generation===this.generation)return this.holder;
    const old=this.holder;
    this.generation=generation;
    const holder={generation,records:new Map(),highest:0,active:new Set(),ready:null,failed:false};
    this.holder=holder;
    // Publish the new fence before awaiting Stop. Newer holders also wait for
    // the previous barrier; an unconfirmed Stop permanently denies replacement.
    holder.ready=(async()=>{
      try {
        if(old) {
          await old.ready;
          await Promise.all([...old.active].map(record=>this.cancel(record)));
        }
      } catch { holder.failed=true; }
    })();
    return holder;
  }
  current(holder) { return !this.closed && this.holder===holder && !holder.failed; }
  async cancel(record) {
    record.cancelled=true;
    if(!record.started)return;
    record.stop??=Promise.resolve().then(()=>record.pin.stop()).then(result=>{
      if(!result)throw Error('cancellation_unconfirmed');
    });
    try { await record.stop; }
    catch { this.closed=true; throw Error('cancellation_unconfirmed'); }
    // An acknowledged follow has already run its finally block. Retire only
    // known, settled custody after confirmed Stop; keep its cancelled tombstone.
    if(record.settled && !record.unknown)record.holder.active.delete(record);
  }
  async cancelRequest(holder, requestId) {
    if(!this.current(holder))return;
    await Promise.all([...holder.active].filter(r=>r.requestIds.has(requestId)).map(r=>this.cancel(r)));
  }
  async action(holder, {op,body,args,deadline_s,input,request,extra}) {
    if(!this.current(holder))fail('stale_generation');
    const header=extra.requestInfo?.headers?.['x-craftmax-operation-id'];
    const meta=request.params._meta?.operation_id;
    const raw=header??meta??String(extra.requestId);
    if(header!==undefined && meta!==undefined && header!==String(meta))fail('operation_conflict');
    const id=integer(String(raw));
    const fingerprint=canonical({op,input});
    let record=holder.records.get(id);
    if(record) {
      if(record.fingerprint!==fingerprint)fail('operation_conflict');
      if(record.unknown||record.cancelled||!record.pin.current())fail('operation_outcome_unknown');
      if(record.requestIds.size>=32 && !record.requestIds.has(extra.requestId))fail('operation_capacity');
      record.requestIds.add(extra.requestId);
      return record.promise;
    }
    // Numeric operation IDs must increase. Eviction can never make an old ID
    // eligible for replay: absent IDs below the high-water mark fail closed.
    if(id<=holder.highest)fail('operation_outcome_unknown');
    if(holder.records.size>=this.capacity) {
      const victim=[...holder.records].find(([,r])=>r.settled && !r.unknown && !holder.active.has(r));
      if(!victim)fail('operation_capacity');
      holder.records.delete(victim[0]);
    }
    const pin=this.session.mcpFence(body);
    record={holder,fingerprint,pin,requestIds:new Set([extra.requestId]),cancelled:false,started:false,unknown:false,settled:false,promise:null,stop:null};
    holder.records.set(id,record); holder.highest=id; holder.active.add(record);
    const abort=()=>{ void this.cancel(record).catch(()=>{}); };
    extra.signal.addEventListener('abort',abort,{once:true});
    record.promise=(async()=>{
      try {
        if(extra.signal.aborted)abort();
        await holder.ready;
        if(record.cancelled||!this.current(holder)||!pin.current())fail('operation_outcome_unknown');
        record.started=true;
        const result=await pin.act(op,args,deadline_s,()=>this.current(holder)&&!record.cancelled);
        if(record.cancelled||!this.current(holder)||!pin.current())fail('operation_outcome_unknown');
        if(Buffer.byteLength(JSON.stringify(result))>this.resultBytes)fail('operation_outcome_unknown');
        return structuredClone(result);
      } catch { record.unknown=true; fail('operation_outcome_unknown'); }
      finally {
        record.settled=true;
        // Cancellation keeps the record active until its Stop has settled.
        if(record.stop)await record.stop.catch(()=>{});
        // Follow may acknowledge while its physical controller remains live.
        if(!record.unknown && op!=='mc.follow')holder.active.delete(record);
        extra.signal.removeEventListener('abort',abort);
      }
    })();
    return record.promise;
  }
  async close() {
    this.closed=true;
    if(this.holder)await Promise.all([...this.holder.active].map(r=>this.cancel(r)));
  }
}
