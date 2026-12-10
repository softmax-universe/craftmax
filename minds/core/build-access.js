// Trusted host context, not model/job parameters. No body-kind dispatch.
import {buildPosition,cellKey} from './build-shapes.js';
const exact=(v,fields)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===[...fields].sort().join(',');
export const inClaim=(p,c)=>['x','y','z'].every(k=>p[k]>=c.min[k]&&p[k]<=c.max[k]);
export function validBuildContext(c) {
 return (exact(c,['moves','inventory_stacks','reach','claim','pos','reserved'])
    || exact(c,['moves','inventory_stacks','reach','claim','pos','reserved','creative'])&&typeof c.creative==='boolean')
  && ['walk','fly'].includes(c.moves)&&Number.isInteger(c.inventory_stacks)&&c.inventory_stacks>=1&&c.inventory_stacks<=36
  && Number.isFinite(c.reach)&&c.reach>=2&&c.reach<=4
  && exact(c.claim,['min','max'])&&buildPosition(c.claim.min)&&buildPosition(c.claim.max)
  && ['x','y','z'].every(k=>c.claim.min[k]<=c.claim.max[k])&&buildPosition(c.pos)&&inClaim(c.pos,c.claim)
  && Array.isArray(c.reserved)&&c.reserved.length>0&&c.reserved.length<=4096
  && c.reserved.every(p=>buildPosition(p)&&inClaim(p,c.claim))&&new Set(c.reserved.map(cellKey)).size===c.reserved.length;
}
// Walking access is deliberately bounded to the observed starting ground plane.
// Keep the wide-body approach out of EVERY reserved column, including teammates'.
// The server still owns actual support, route, visibility and collision checks.
// No terraform, unknown-air inference, or elevated/flying waypoint is introduced.
export function walkAccess(target,c,pos=c.pos,container=false) {
 const y=c.pos.y,candidates=[];
 for(let x=target.x-3;x<=target.x+3;x++)for(let z=target.z-3;z<=target.z+3;z++) {
  const p={x,y,z};
  if(!inClaim(p,c.claim)||y+2>c.claim.max.y)continue;
  // Approach the exposed face, never look through a teammate's planned wall.
  if(x!==target.x&&z!==target.z)continue;
  // Radius-one arrival from the positive side must not leave a wide body
  // straddling a negative face. Approach that face with an outward goal.
  if(x===target.x-1&&pos.x>=target.x-1)continue;
  if(z===target.z-1&&pos.z>=target.z-1)continue;
  if(c.reserved.some(q=>(z===target.z&&q.z===z&&q.x>Math.min(x,target.x)&&q.x<Math.max(x,target.x))
    ||(x===target.x&&q.x===x&&q.z>Math.min(z,target.z)&&q.z<Math.max(z,target.z))))continue;
  // Integer goals refer to cell corners; reserve extra clearance on +x/+z.
  if(c.reserved.some(q=>x>q.x-1&&x<q.x+3&&z>q.z-1&&z<q.z+3))continue;
  if(container&&(Math.hypot(target.x-x,target.z-z)!==2))continue;
  // Leave margin for the radius-one arrival and eye/target height difference.
  if(Math.hypot(x-(target.x+.5),z-(target.z+.5))>Math.min(2.6,c.reach-1)||Math.abs(target.y-y)>2)continue;
  candidates.push(p);
 }
 candidates.sort((a,b)=>Math.hypot(a.x-(target.x+.5),a.z-(target.z+.5))-Math.hypot(b.x-(target.x+.5),b.z-(target.z+.5))
  ||Math.hypot(a.x-pos.x,a.z-pos.z)-Math.hypot(b.x-pos.x,b.z-pos.z)||a.x-b.x||a.z-b.z);
 return candidates[0]??null;
}
