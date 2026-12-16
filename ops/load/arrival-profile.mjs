// Synthetic owner workload only: no capacity, physical or soak acceptance.
// One cursor per owner; no pre-expanded event queue and no catch-up backlog.
// CLI: node ops/load/fleet.mjs --profile arrival --size 6 --adapters 2
//   --rounds 3 --interval-ms 200 --arrival-ms 60 --max-batch 32
//   --max-late-ms 100 --click-percent 25
// owner i arrives at i*arrivalMs, inputs at arrival+k*intervalMs (k<rounds),
// and leaves at arrival+rounds*intervalMs. All values are wall milliseconds.
// scheduled = emitted + missed after the last departure; late counts emitted
// inputs after their deadline (up to maxLateMs). Busy sockets count as misses.
// passed-fixture-only means emitted inputs have receipts, NOT zero misses.
export function arrivalParameters({arrivalMs=100, maxBatch=32, maxLateMs=100, clickPercent=0}={}) {
  for(const [key,value,min,max] of [['arrivalMs',arrivalMs,0,60000],['maxBatch',maxBatch,1,3000],
    ['maxLateMs',maxLateMs,0,60000],['clickPercent',clickPercent,0,100]])
    if(!Number.isSafeInteger(value)||value<min||value>max)throw Error(`invalid ${key}`);
  return {arrivalMs,maxBatch,maxLateMs,clickPercent};
}

// Equal-time ordering is departures, arrivals, then inputs, each by owner index.
// A delayed wake keeps only the latest due input per still-active owner. Older
// inputs and batch overflow are missed, never queued for the next wake.
export class ArrivalProfile {
  constructor({size,rounds,intervalMs,...options}) {
    for(const [key,value,max] of [['size',size,3000],['rounds',rounds,3600],['intervalMs',intervalMs,60000]])
      if(!Number.isSafeInteger(value)||value<1||value>max)throw Error(`invalid ${key}`);
    Object.assign(this,{size,rounds,intervalMs},arrivalParameters(options));
    this.owners=Array.from({length:size},(_,owner)=>({owner,arrive:owner*this.arrivalMs,
      depart:owner*this.arrivalMs+rounds*intervalMs,next:0,online:false,ended:false}));
    this.endMs=(size-1)*this.arrivalMs+rounds*intervalMs;
    this.last=-1;
    this.stats={scheduled:size*rounds,emitted:0,late:0,missed:0,expectedActive:0,peakExpectedActive:0};
  }
  nextAt() {
    let at=Infinity;
    for(const o of this.owners)if(!o.ended)at=Math.min(at,!o.online?o.arrive:
      Math.min(o.depart,o.next<this.rounds?o.arrive+o.next*this.intervalMs:Infinity));
    return at;
  }
  // emit returns false when the fixture cannot admit an input immediately.
  // No await: receipt latency must not shift the scheduled clock.
  advance(now,{arrive=()=>{},depart=()=>{},emit=()=>true}={}) {
    if(!Number.isFinite(now)||now<0||now<this.last)throw Error('invalid profile clock');
    this.last=now;
    for(const o of this.owners)if(!o.ended&&now>=o.depart){
      this.stats.missed+=this.rounds-o.next;o.next=this.rounds;o.ended=true;
      if(o.online){o.online=false;depart(o.owner);}
    }
    for(const o of this.owners)if(!o.ended&&!o.online&&now>=o.arrive){o.online=true;arrive(o.owner);}
    const due=[];
    for(const o of this.owners)if(o.online&&o.next<this.rounds){
      const ordinal=Math.min(this.rounds-1,Math.floor((now-o.arrive)/this.intervalMs));
      if(ordinal<o.next)continue;
      this.stats.missed+=ordinal-o.next;o.next=ordinal+1;
      const at=o.arrive+ordinal*this.intervalMs;
      if(now-at>this.maxLateMs){this.stats.missed++;continue;}
      due.push({owner:o.owner,ordinal,at,kind:(o.owner*37+ordinal*17)%100<this.clickPercent?'click':'instruction'});
    }
    due.sort((a,b)=>a.at-b.at||a.owner-b.owner);
    for(let i=0;i<due.length;i++){
      const input=due[i];
      if(i>=this.maxBatch||emit(input)===false){this.stats.missed++;continue;}
      this.stats.emitted++;if(now>input.at)this.stats.late++;
    }
    this.stats.expectedActive=this.owners.filter(o=>o.arrive<=now&&now<o.depart).length;
    this.stats.peakExpectedActive=Math.max(this.stats.peakExpectedActive,this.stats.expectedActive);
    return {...this.stats};
  }
}
