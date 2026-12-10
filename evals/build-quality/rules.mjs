import {axes,key,components,neighbours} from './scan.mjs';
export function formMetrics(cells) {
  if(!cells.length)return {fillRatio:1,silhouetteComplexity:0,dimensions:{x:0,y:0,z:0}};
  const dimensions=Object.fromEntries(axes.map(a=>[a,Math.max(...cells.map(c=>c[a]))-Math.min(...cells.map(c=>c[a]))+1]));
  let area=0,missing=0;
  for(const [a,b] of [['x','y'],['x','z'],['y','z']]) {
    const occupied=new Set(cells.map(c=>`${c[a]},${c[b]}`)).size,rectangle=dimensions[a]*dimensions[b];
    area+=rectangle;missing+=rectangle-occupied;
  }
  return {dimensions,fillRatio:cells.length/(dimensions.x*dimensions.y*dimensions.z),silhouetteComplexity:missing/area};
}
// Occupancy mirror agreement: matching solid cells / all solid cells. Material
// differences do not turn a geometric symmetry rule into a colour judgement.
export function symmetry(cells,axis) {
  if(!cells.length)return 0;
  const occupied=new Set(cells.map(key)),sum=Math.min(...cells.map(c=>c[axis]))+Math.max(...cells.map(c=>c[axis]));
  return cells.filter(c=>occupied.has(key({...c,[axis]:sum-c[axis]}))).length/cells.length;
}
export function quadruped(cells,groundY) {
  const contacts=cells.filter(c=>c.y===groundY+1),feet=components(contacts);
  if(feet.length<4)return false;
  // At least four disjoint grounded columns reach one connected body above the
  // foot layer. Four unrelated posts or four feet joined only on the ground fail.
  const occupied=new Set(cells.map(key));
  return components(cells.filter(c=>c.y>groundY+1)).some(body=>feet.filter(foot=>
    foot.some(c=>occupied.has(key({...c,y:c.y+1}))&&body.some(b=>b.x===c.x&&b.z===c.z&&b.y===c.y+1))).length>=4);
}
export function entrance(cells,groundY) {
  if(!cells.length)return false;
  const occupied=new Set(cells.map(key)),min={},max={};
  for(const a of axes){min[a]=Math.min(...cells.map(c=>c[a]));max[a]=Math.max(...cells.map(c=>c[a]));}
  const clear=(x,y,z)=>!occupied.has(key({x,y,z}));
  // Cap the entire contiguous wall aperture, not just its minimum 1x2 cell
  // pair. Wider/taller framed doors are valid; a missing wall/roof is not.
  for(const axis of ['x','z'])for(const edge of [min[axis],max[axis]]) {
    const other=axis==='x'?'z':'x',step=edge===min[axis]?1:-1;
    for(let n=min[other]+1;n<max[other];n++) {
      const p={[axis]:edge,[other]:n,y:groundY+1},q={...p,[axis]:edge+step};
      if(!clear(p.x,p.y,p.z)||!clear(p.x,p.y+1,p.z)||!clear(q.x,q.y,q.z)||!clear(q.x,q.y+1,q.z))continue;
      const sealed=new Set([key(p)]),aperture=[p];let framed=true;
      for(let i=0;i<aperture.length&&framed;i++)for(const r of neighbours(aperture[i])) {
        if(r[axis]!==edge||r.y<=groundY||occupied.has(key(r))||sealed.has(key(r)))continue;
        if(r[other]<=min[other]||r[other]>=max[other]||r.y>=max.y){framed=false;break;}
        sealed.add(key(r));aperture.push(r);
      }
      if(!framed)continue;
      const seen=new Set([key(q)]),queue=[q];
      let enclosed=true;
      for(let i=0;i<queue.length&&enclosed;i++)for(const r of neighbours(queue[i])) {
        if(r.y<=groundY||occupied.has(key(r))||sealed.has(key(r))||seen.has(key(r)))continue;
        if(r.x<=min.x||r.x>=max.x||r.z<=min.z||r.z>=max.z||r.y>=max.y){enclosed=false;break;}
        seen.add(key(r));queue.push(r);
      }
      if(enclosed)return true;
    }
  }
  return false;
}
export function structuralChecks(cells,rules,groundY) {
  return rules.map(rule=>({rule:rule.type,pass:rule.type==='quadruped'?quadruped(cells,groundY)
    :rule.type==='entrance'?entrance(cells,groundY):symmetry(cells,rule.type.slice(-1))>=rule.threshold}));
}
