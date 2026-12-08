// Portable batch journal. No I/O, clock, raw metadata, or implicit retransmission.
const copy = structuredClone;
const nat = n => Number.isSafeInteger(n) && n >= 0;
const item = s => typeof s === 'string' && /^minecraft:[a-z0-9_]+$/.test(s);
const point = p => p && ['x','y','z'].every(k => Number.isSafeInteger(p[k]));
const same = (a,b) => ['x','y','z'].every(k => a?.[k] === b?.[k]);
const plain = s => Object.keys(s).every(k => ['slot','item','count'].includes(k));
const total = (rows,id) => rows.filter(s => s.item === id).reduce((n,s) => n+s.count,0);
export function initialFurnaceBatch({furnacePos,inputItem,outputItem,count}) {
  if (!point(furnacePos) || !item(inputItem) || !item(outputItem) || inputItem === outputItem
    || [inputItem,outputItem].includes('minecraft:coal') || !nat(count) || count < 1 || count > 64) throw new TypeError('invalid furnace batch');
  return {version:1,furnacePos:copy(furnacePos),inputItem,outputItem,count,
    submittedCount:0,collectedCount:0,fuelBudget:Math.ceil(count/8),fuelSubmitted:0,
    sequence:0,readId:null,pending:null,status:'running',blocker:null};
}
// Snapshot is host-normalized: mc.view_container items + a fresh inventory read
// under exclusive batch custody. Every effect is preceded AND followed by a read.
function validView(v,b) {
  const rows = a => Array.isArray(a) && a.length <= 54
    && new Set(a.map(s=>s?.slot)).size === a.length
    && a.every(s=>s && plain(s) && nat(s.slot) && s.slot < 54 && item(s.item) && nat(s.count) && s.count > 0 && s.count <= 64);
  return v && same(v.furnacePos,b.furnacePos) && v.authorized === true && v.exclusive === true
    && rows(v.items) && rows(v.inventory) && v.items.every(s=>s.slot < 3)
    && v.items.every(s=>s.item === [b.inputItem,'minecraft:coal',b.outputItem][s.slot]);
}
export function furnaceBatchStep(event, memory) {
  const b=copy(memory), actions=[];
  const block=code=>{b.status='blocked';b.blocker={code};};
  const read=()=>{b.readId=`furnace:${++b.sequence}`;actions.push({kind:'mc.view_container',correlation_id:b.readId,payload:copy(b.furnacePos)});};
  if (event.kind === 'disconnect') {
    if (!['done','blocked'].includes(b.status)) b.status='disconnected';
    b.readId=null;return {memory:b,actions};
  }
  if (event.kind === 'resume' || event.kind === 'poll') {
    if (b.status==='done' || b.status==='blocked' || b.readId) return {memory:b,actions};
    if (event.kind==='poll' && (b.pending || b.status==='disconnected')) return {memory:b,actions};
    // A fresh view cannot prove that an old queued writer will not mutate later.
    if (event.kind==='resume' && event.quiescent!==true) return {memory:b,actions};
    b.status='running';read();return {memory:b,actions};
  }
  // Receipts are diagnostic only. A missing receipt never authorizes a retry.
  if (event.kind === 'transfer.result') {
    if (b.status==='running' && b.pending && event.correlation_id===b.pending.id && !b.readId) read();
    return {memory:b,actions};
  }
  if (event.kind!=='mc.result' || event.correlation_id!==b.readId || !b.readId) return {memory:b,actions};
  b.readId=null;
  if (event.payload?.status!=='done' || event.payload?.code!=='container_viewed' || !validView(event.payload.evidence,b)) {
    block('fresh_authorized_furnace_and_inventory_required');return {memory:b,actions};
  }
  const v=event.payload.evidence, input=total(v.items,b.inputItem),output=total(v.items,b.outputItem);
  if (b.pending) {
    const p=b.pending, current=total(v.inventory,p.item);
    const delta=p.kind==='furnace.collect' ? current-p.before : p.before-current;
    // Pending intent is checkpointed before dispatch. A quiescent new transport
    // plus these conservation checks disambiguates a lost ACK from no effect.
    if (!nat(delta) || delta>p.count) block('transfer_custody_changed');
    else if (p.kind==='furnace.input') b.submittedCount+=delta;
    else if (p.kind==='furnace.fuel') b.fuelSubmitted+=delta;
    else b.collectedCount+=delta;
    if (b.status==='blocked') return {memory:b,actions};
    b.pending=null;
  } else if (!b.initialized) {
    if (v.items.length) {block('furnace_not_empty');return {memory:b,actions};}
    b.initialized=true;
  }
  // Submitted input cannot disappear: one input becomes one output. Reject a
  // replaced furnace, foreign output, external withdrawals, and duplicate feeds.
  if (input+output+b.collectedCount!==b.submittedCount || b.submittedCount>b.count
    || b.collectedCount>b.count || b.fuelSubmitted>b.fuelBudget
    || total(v.items,'minecraft:coal')>b.fuelSubmitted) {
    block('furnace_conservation_failed');return {memory:b,actions};
  }
  if (b.collectedCount===b.count) { b.status='done';return {memory:b,actions}; }
  let kind,id,n;
  if (output) {kind='furnace.collect';id=b.outputItem;n=output;}
  else if (b.submittedCount<b.count) {kind='furnace.input';id=b.inputItem;n=b.count-b.submittedCount;}
  else if (b.fuelSubmitted<b.fuelBudget) {kind='furnace.fuel';id='minecraft:coal';n=b.fuelBudget-b.fuelSubmitted;}
  else return {memory:b,actions}; // Waiting for real furnace ticks; never top up a burning slot.
  if (kind!=='furnace.collect' && total(v.inventory,id)<n) {
    b.blocker={code:'missing_ingredient',item:id,count:n-total(v.inventory,id)};b.status='blocked';return {memory:b,actions};
  }
  const correlation_id=`furnace:${++b.sequence}`;
  b.pending={id:correlation_id,kind,item:id,count:n,before:total(v.inventory,id)};
  actions.push({kind,correlation_id,payload:{...copy(b.furnacePos),item:id,count:n}});
  return {memory:b,actions};
}
