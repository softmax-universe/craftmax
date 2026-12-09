// Bound receipts well below the 96-cell wire envelope and negotiated frame cap.
const key=p=>`${p.x},${p.y},${p.z}`;
const air=new Set(['minecraft:air','minecraft:cave_air','minecraft:void_air']);
export function nextBatch(cells,index) {
  const first=cells[index],batch=[first];
  if(cells.length<=96)return batch;
  const second=cells[index+1];
  if(!second||second.y!==first.y||['removed','skipped'].includes(second.outcome))return batch;
  const dx=second.x-first.x,dz=second.z-first.z;
  if(Math.abs(dx)+Math.abs(dz)!==1)return batch;
  for(let i=1;i<8;i++){
    const c=cells[index+i];
    if(!c||['removed','skipped'].includes(c.outcome)||c.y!==first.y||c.x!==first.x+dx*i||c.z!==first.z+dz*i)break;
    batch.push(c);
  }
  return batch;
}
export function creditBatch(batch,outcome,blocks) {
  const r=outcome.result,e=r?.evidence;
  const unknown=()=>{for(const c of batch)c.outcome='unknown';return 'invalid_receipt';};
  if(r?.status==='rejected') {
    if(!e||(e.changed?.length??0)||(e.skipped?.length??0)||(e.completed??0))return unknown();
    for(const c of batch)c.outcome='unknown';
    return r.code??'failed';
  }
  if(!e||!Array.isArray(e.changed)||!Array.isArray(e.skipped)||e.completed!==e.changed.length
    ||e.changed.length+e.skipped.length>batch.length)return unknown();
  const expected=new Map(batch.map(c=>[key(c),c])),updates=[];
  for(const [kind,rows] of [['removed',e.changed],['skipped',e.skipped]])for(const row of rows){
    const p=row?.pos;
    if(!p||!['x','y','z'].every(k=>Number.isInteger(p[k])))return unknown();
    const c=expected.get(key(p));if(!c)return unknown();expected.delete(key(p));
    if(kind==='removed'&&(!blocks.includes(row.from)||air.has(row.from)||!air.has(row.to)))return unknown();
    if(kind==='skipped'&&!['already_air','filtered','not_in_claim'].includes(row.code))return unknown();
    updates.push({c,kind,code:row.code});
  }
  if(batch.slice(0,updates.length).some(c=>expected.has(key(c)))
    ||r.status==='done'&&(r.code!=='area_cleared'||updates.length!==batch.length))return unknown();
  for(const c of expected.values())c.outcome='unknown';
  for(const {c,kind,code} of updates){
    c.receipt={id:outcome.id,op:'mc.clear_area',status:r.status,code:r.code};
    c.outcome=code==='not_in_claim'?'refused':kind;
    if(code)c.code=code;
  }
  return updates.some(u=>u.code==='not_in_claim')?'not_in_claim':r.status==='done'?null:r.code??'failed';
}
