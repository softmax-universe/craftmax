// @ts-check
// Shared bounded paths: no model or operator authority in job execution.
export const source={x:-6,y:78,z:0}, destination={x:6,y:78,z:0};
export const dirt='minecraft:dirt';
export function roofPatches() {
  const patches=[];
  for(let x=-7;x<=5;x+=2)for(let z=-7;z<=5;z+=2)
    patches.push({x,y:81,z,x2:x+1,y2:81,z2:z+1});
  patches.push({x:7,y:81,z:-1,x2:7,y2:81,z2:2});
  return patches;
}
export function pitPatches() {
  const patches=[];
  for(let y=80;y>=78;y--)for(let z=-2;z<=2;z++)patches.push({x:1,y,z,x2:5,y2:y,z2:z});
  return patches;
}
export function cells(p) {
  const out=[];
  for(let y=p.y;y<=p.y2;y++)for(let x=p.x;x<=p.x2;x++)for(let z=p.z;z<=p.z2;z++)out.push({x,y,z});
  return out;
}
export async function runJob(job,mode,act) {
  let trips=0;
  const go=p=>act('mc.goto',{...p,r:1});
  if(job==='haul') {
    // No optional haul or frozen give primitive exists. This paired control must
    // use the same required path in both modes, not invent a composite.
    for(let i=0;i<10;i++) {
      await go({x:source.x,y:79,z:1});
      await act('mc.take',{...source,item:dirt,count:64});
      await go({x:destination.x,y:79,z:1});
      await act('mc.store',{...destination,item:dirt,count:64});trips++;
    }
    return {trips,units:640};
  }
  const stock=job==='roof'?{...source,y:83}:source;
  let held=0;
  for(const patch of job==='roof'?roofPatches():pitPatches()) {
    const ps=cells(patch);
    if(job==='roof'&&held<ps.length) {
      await go({x:stock.x,y:stock.y+1,z:1});
      const count=Math.min(64,200-trips*64);
      await act('mc.take',{...stock,item:dirt,count});held+=count;trips++;
    }
    if(job==='pit'&&held+ps.length>64) {
      await go({x:0,y:84,z:0});
      await go({x:source.x,y:79,z:1});
      await act('mc.store',{...source,item:dirt,count:held});held=0;trips++;
      await go({x:0,y:84,z:0});
    }
    await go({x:Math.ceil((patch.x+patch.x2)/2),y:patch.y+(job==='roof'?3:2),z:Math.ceil((patch.z+patch.z2)/2)});
    if(mode==='optional') {
      const op=job==='roof'?'mc.fill_area':'mc.clear_area';
      const r=await act(op,{...patch,...(job==='roof'?{block:dirt}:{})});
      if(r.evidence.completed!==ps.length||r.evidence.skipped.length)throw new Error('incomplete composite');
    } else for(const p of ps)await act(job==='roof'?'mc.place':'mc.dig',
      job==='roof'?{...p,block:dirt}:{...p,expectedBlock:dirt});
    held+=job==='roof'?-ps.length:ps.length;
  }
  if(job==='pit'&&held) {
    await go({x:source.x,y:79,z:1});
    await act('mc.store',{...source,item:dirt,count:held});trips++;
  }
  return {trips,units:job==='roof'?200:75};
}
export function assertDisposable(env) {
  if(env.CRAFTMAX_THROUGHPUT_DISPOSABLE!=='yes')throw new Error('set CRAFTMAX_THROUGHPUT_DISPOSABLE=yes for an owned disposable fixture');
  // fixture.mjs resolves this override on import. Reject it before acquiring any
  // sockets: validating a different config cannot authorize destructive RCON.
  if(env.CRAFTMAX_CONFIG)throw new Error('custom CRAFTMAX_CONFIG is forbidden for throughput');
  if(!['127.0.0.1','localhost','::1'].includes(env.MC_HOST??'127.0.0.1'))throw new Error('loopback fixture only');
}
export function scene(job,final=false) {
  const roof=job==='roof',pit=job==='pit';
  const patches=roof?roofPatches():pit?pitPatches():[];
  const targets=new Set(patches.flatMap(cells).map(p=>`${p.x},${p.y},${p.z}`));
  const out=[];
  for(let x=roof?-8:pit?0:-7;x<=(roof?8:pit?6:7);x++)
    for(let y=roof?80:77;y<=(roof?82:pit?81:79);y++)
      for(let z=roof?-8:pit?-3:-1;z<=(roof?7:pit?3:1);z++) {
        let block=y===77?'minecraft:stone':'minecraft:air';
        if(roof&&y===80&&x>=-7&&x<=7&&z>=-7&&z<=6)block='minecraft:stone';
        if(targets.has(`${x},${y},${z}`))block=(roof===final)?dirt:'minecraft:air';
        if(!roof&&[source,...(job==='haul'?[destination]:[])].some(p=>p.x===x&&p.y===y&&p.z===z))block='minecraft:chest';
        out.push({pos:{x,y,z},block});
      }
  return out;
}
export function compareReports(rows,baseline,tolerance=0.10) {
  const k=r=>`${r.job}/${r.mode}/${r.addedRttMs}`;
  const keys=new Set(baseline.rows?.map(k));
  const expected=['roof','pit','haul'].flatMap(job=>['required','optional'].flatMap(mode=>[0,50,150].map(ms=>`${job}/${mode}/${ms}`)));
  if(baseline.status!=='complete'||baseline.rows?.length!==18||keys.size!==18||expected.some(x=>!keys.has(x)))
    throw new Error('baseline must contain 18 unique complete cases');
  if(!rows.length||new Set(rows.map(k)).size!==rows.length)throw new Error('empty/duplicate measured cases');
  const comparisons=[];
  for(const row of rows) {
    const old=baseline.rows.find(r=>k(r)===k(row));
    if(!Number.isFinite(old?.wallMs)||old.wallMs<=0||!old?.verified||!row.verified||row.units!==old.units||row.actions!==old.actions||row.trips!==old.trips)
      throw new Error(`baseline coverage/accounting mismatch: ${k(row)}`);
    const relativeWallDelta=Math.abs(row.wallMs-old.wallMs)/old.wallMs;
    if(!Number.isFinite(relativeWallDelta)||relativeWallDelta>tolerance)
      throw new Error(`throughput drift ${k(row)}: ${(relativeWallDelta*100).toFixed(2)}% > ${tolerance*100}%`);
    comparisons.push({case:k(row),relativeWallDelta});
  }
  return comparisons;
}
export function metrics({job,mode,latencyMs,wallMs,actions,trips,units}) {
  if(!Number.isFinite(wallMs)||wallMs<=0||!Number.isInteger(actions)||actions<=0)throw new Error('invalid measurement');
  return {job,mode,addedRttMs:latencyMs,wallMs,actions,trips,units,
    unit:job==='haul'?'items':'blocks',unitsPerMinute:units*60000/wallMs};
}