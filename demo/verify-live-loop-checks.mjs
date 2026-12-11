// Fail-closed, dependency-free oracles for the disposable live verifier.
import assert from 'node:assert/strict';
const xyz = p => p && ['x','y','z'].every(k => Number.isFinite(p[k]));
export function distance(a,b) {
  assert(xyz(a) && xyz(b),'missing/non-finite XYZ');
  return Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
}
export function checkSequence(state, previous = -1) {
  assert(Number.isSafeInteger(previous) && previous >= -1,'invalid previous sequence');
  assert(Number.isSafeInteger(state?.seq) && state.seq > previous,'missing/stale state sequence');
  return state.seq;
}
export function checkDeck(view,{body,owner,online,previous=-1}) {
  assert.equal(view?.status?.connected,true,'Deck disconnected');
  assert.equal(view.status.play_profile,'creative-sandbox','wrong/missing play profile');
  assert(Array.isArray(view.errors),'missing error collection');
  assert.equal(view.errors.length,0,`Deck errors: ${JSON.stringify(view.errors)}`);
  assert.equal(view.state?.body,body,'wrong/missing state body');
  assert.equal(view.state?.data?.owner?.player,owner,'wrong/missing owner');
  assert.equal(view.state.data.owner.online,online,'wrong/missing owner presence');
  return checkSequence(view.state,previous);
}
export function checkGaze(snapshot,{target,notBefore,now=Date.now(),min=15,max=30}) {
  assert.equal(snapshot?.version,1,'missing owner snapshot v1');
  assert(Number.isFinite(notBefore) && Number.isFinite(now),'invalid freshness bounds');
  assert(Number.isFinite(snapshot.captured_at) && snapshot.captured_at >= notBefore && snapshot.captured_at <= now+1000,'stale/invalid owner snapshot');
  assert(xyz(snapshot.pos) && xyz(snapshot.look),'missing/non-finite owner pose');
  assert(Number.isFinite(snapshot.yaw) && Number.isFinite(snapshot.pitch),'missing/non-finite owner rotation');
  const gaze=snapshot.looking_at;
  assert(xyz(gaze),'missing/non-finite gaze target');
  for(const k of ['x','y','z'])assert.equal(gaze[k],target[k],`wrong gaze ${k}`);
  assert.equal(gaze.block,target.block,'wrong gaze block');
  assert(Number.isFinite(gaze.distance) && gaze.distance >= min && gaze.distance <= max && gaze.distance > 6,'gaze is not long-range');
  const geometric=distance(snapshot.pos,target);
  assert(geometric >= min && geometric <= max+2,'target is not independently long-range');
  assert(Math.abs(Math.hypot(snapshot.look.x,snapshot.look.y,snapshot.look.z)-1)<1e-5,'owner look is not a unit direction');
  // This verifier controls a standing, non-sneaking owner and a full stone cube.
  // Intersect the independently known cube from the standing eye, not its centre.
  const eye={...snapshot.pos,y:snapshot.pos.y+1.62};
  let entry=0,exit=Infinity;
  for(const k of ['x','y','z']) {
    const d=snapshot.look[k];
    if(Math.abs(d)<1e-8)assert(eye[k]>=target[k]-1e-5 && eye[k]<=target[k]+1+1e-5,'gaze ray misses target');
    else {
      const a=(target[k]-eye[k])/d,b=(target[k]+1-eye[k])/d;
      entry=Math.max(entry,Math.min(a,b));exit=Math.min(exit,Math.max(a,b));
    }
  }
  assert(entry<=exit+1e-4,'gaze ray misses target');
  assert(Math.abs(gaze.distance-entry)<0.05,'gaze distance contradicts target intersection');
  return snapshot;
}
export function checkOwnerReceipt(receipt,options) {
  assert.equal(receipt?.source,'adapter','query is not an adapter receipt');
  assert.equal(receipt.result?.status,'done','owner query failed');
  assert.equal(receipt.result.code,'queried','owner query wrong code');
  assert.equal(receipt.result.evidence?.what,'owner','wrong query evidence');
  return checkGaze(receipt.result.evidence.owner_snapshot,options);
}
export function checkHeard(message,{body,owner,text,previous=-1,helperPos,minDistance=20}) {
  assert.equal(message?.method,'mc.heard','not raw mc.heard');
  const p=message.params;assert.equal(p?.body,body,'foreign heard body');
  checkSequence(p,previous);
  assert.equal(p.data?.player,owner,'foreign heard owner');
  assert.equal(p.data?.text,text,'wrong heard text');
  assert.equal(p.data?.data_class,'adult','missing owner classification');
  assert(distance(p.data.owner_pos,helperPos)>minDistance,'chat was not distant');
  return p;
}
export function checkFill(receipt,{cells,block}) {
  assert.equal(receipt?.source,'adapter','fill is not an adapter receipt');
  assert.equal(receipt.result?.status,'done','fill failed');
  assert.equal(receipt.result.code,'area_filled','wrong fill code');
  const e=receipt.result.evidence;
  assert(Array.isArray(e?.changed) && Array.isArray(e.skipped),'missing fill evidence');
  assert.equal(e.skipped.length,0,'fill skipped cells');
  assert.equal(e.completed,cells.length,'incomplete fill');
  assert.equal(e.changed.length,cells.length,'wrong changed count');
  const key=p=>`${p.x},${p.y},${p.z}`;
  assert(cells.every(xyz),'invalid expected cells');
  assert.equal(new Set(cells.map(key)).size,cells.length,'duplicate expected cells');
  const expected=new Set(cells.map(key));
  for(const c of e.changed) {
    assert(xyz(c.pos) && expected.delete(key(c.pos)),'duplicate/unexpected changed cell');
    assert.equal(c.from,'minecraft:air','fill did not start from air');
    assert.equal(c.to,block,'wrong changed material');
  }
  assert.equal(expected.size,0,'missing changed cells');
  return e;
}
