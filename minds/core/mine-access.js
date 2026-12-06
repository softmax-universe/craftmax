// Pure capability-driven ground access. The adapter remains route/collision authority.
const key=p=>`${p.x},${p.y},${p.z}`;
const inClaim=(p,c)=>['x','y','z'].every(k=>p[k]>=c.min[k]&&p[k]<=c.max[k]);
export function validMineCapabilities(c) {
 return c&&Object.keys(c).sort().join(',')==='inventory_stacks,moves,reach'
  && ['walk','fly'].includes(c.moves)&&Number.isInteger(c.inventory_stacks)&&c.inventory_stacks>=1&&c.inventory_stacks<=36
  && Number.isFinite(c.reach)&&c.reach>=3&&c.reach<=4;
}
// Goals on the admitted starting plane delegate support/collision to the server,
// as typed build does. Lower goals need explicit observed plain solid support.
// Neither path sends an overhead flight waypoint or infers cleared cells.
// Do not stand on the block being removed. Unknown clearance still belongs to
// server pathfinding: failure stops, never retries or falls back to flight.
export function mineWalkAccess(target,context,pos,observed,plain,container=false,reserved=[],excluded=[]) {
 const known=new Map(observed.map(b=>[key(b.pos),b.block])),choices=[];
 for(let y=Math.min(context.pos.y,target.y+1);y>=Math.max(context.claim.min.y,target.y-2);y--)
 for(let x=target.x-3;x<=target.x+3;x++)for(let z=target.z-3;z<=target.z+3;z++) {
  const p={x,y,z};
  if(excluded.some(q=>key(q)===key(p)))continue;
  if(!inClaim(p,context.claim)||y+3>context.claim.max.y)continue;
  // Cardinal exposed-face access avoids diagonal container ray failures.
  if(x!==target.x&&z!==target.z)continue;
  const offset=Math.hypot(x-target.x,z-target.z);
  if(offset<1||offset>3||(container&&offset!==2))continue;
  // Do not stop short on the far side of a radius-one negative-face goal.
  if(x<target.x&&pos.x<x)continue;
  if(z<target.z&&pos.z<z)continue;
  if(observed.some(b=>plain.includes(b.block)&&b.pos.y>=y&&b.pos.y<=y+2&&x>b.pos.x-1&&x<b.pos.x+3&&z>b.pos.z-1&&z<b.pos.z+3))continue;
  if(reserved.some(q=>q.y>=y&&q.y<=y+2&&x>q.x-1&&x<q.x+3&&z>q.z-1&&z<q.z+3))continue;
  if(y!==context.pos.y&&!plain.includes(known.get(key({x,y:y-1,z}))))continue;
  // Leave an arrival-radius margin within the advertised reach. Eye height is
  // deliberately not guessed from body kind; the server verifies actual reach.
  if(Math.hypot(x-(target.x+.5),z-(target.z+.5))>context.capabilities.reach-1||Math.abs(y-target.y)>2)continue;
  if(container&&y!==target.y)continue;
  choices.push(p);
 }
 choices.sort((a,b)=>Math.hypot(a.x-(target.x+.5),a.z-(target.z+.5))-Math.hypot(b.x-(target.x+.5),b.z-(target.z+.5))||Math.hypot(a.x-pos.x,a.y-pos.y,a.z-pos.z)-Math.hypot(b.x-pos.x,b.y-pos.y,b.z-pos.z)||b.y-a.y||a.x-b.x||a.z-b.z);
 return choices[0]??null;
}
