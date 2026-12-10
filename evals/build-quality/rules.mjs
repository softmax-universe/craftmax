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
  const base=cells.filter(c=>c.y===groundY+1);
  if(!base.length)return false;
  for(const a of ['x','z']){min[a]=Math.min(...base.map(c=>c[a]));max[a]=Math.max(...base.map(c=>c[a]));}
  const clear=(x,y,z)=>!occupied.has(key({x,y,z}));
  // Cap every framed wall aperture before testing the interior: a second
  // door or open window must not make a roofed room appear unenclosed.
  // Apertures reaching a wall edge or the roof are not bounded frames.
  const sealed=new Set(),entrances=[];
  // Recessed walls of non-rectangular buildings need not be extrema.
  for(const axis of ['x','z'])for(const edge of [...new Set(base.map(c=>c[axis]))]) {
    const other=axis==='x'?'z':'x';
    // Wall evidence may be above a narrow doorway, but must be below both
    // jamb tops. Roof-only cross-sections must not seal a missing wall/room.
    const plane=cells.filter(c=>c[axis]===edge);
    const jambTop=Math.min(...[min[other],max[other]].map(n=>
      Math.max(groundY,...plane.filter(c=>c[other]===n).map(c=>c.y))));
    if(!plane.some(c=>c[other]>min[other]&&c[other]<max[other]
      &&(c.y===groundY+1||(max[other]-min[other]===2&&c.y>groundY+1&&c.y<jambTop))))continue;
    const visited=new Set();
    for(let n=min[other]+1;n<max[other];n++)for(let y=groundY+1;y<max.y;y++) {
      const p={[axis]:edge,[other]:n,y};
      if(!clear(p.x,p.y,p.z)||visited.has(key(p)))continue;
      const local=new Set([key(p)]),aperture=[p];let framed=true;
      for(let i=0;i<aperture.length&&framed;i++)for(const r of neighbours(aperture[i])) {
        if(r[axis]!==edge||r.y<=groundY||occupied.has(key(r))||local.has(key(r)))continue;
        if(r[other]<=min[other]||r[other]>=max[other]||r.y>=max.y){framed=false;break;}
        local.add(key(r));aperture.push(r);
      }
      for(const k of local)visited.add(k);
      if(!framed)continue;
      for(const k of local)sealed.add(k);
      for(const door of aperture)for(const step of [-1,1]) {
        const q={...door,[axis]:edge+step},outside={...door,[axis]:edge-step};
        if(door.y===groundY+1&&local.has(key({...door,y:door.y+1}))
          &&clear(q.x,q.y,q.z)&&clear(q.x,q.y+1,q.z)
          &&clear(outside.x,outside.y,outside.z))entrances.push({inside:q,outside});
      }
    }
  }
  const regions=new Map();
  const enclosedAt=q=> {
      const id=key(q);
      if(regions.has(id))return regions.get(id);
      if(occupied.has(id)||sealed.has(id))return null;
      const seen=new Set([id]),queue=[q];
      let enclosed=true;
      for(let i=0;i<queue.length;i++)for(const r of neighbours(queue[i])) {
        if(r.y<=groundY||occupied.has(key(r))||sealed.has(key(r))||seen.has(key(r)))continue;
        if(r.x<min.x||r.x>max.x||r.z<min.z||r.z>max.z||r.y>=max.y){enclosed=false;continue;}
        seen.add(key(r));queue.push(r);
      }
      for(const k of seen)regions.set(k,enclosed);
      return enclosed;
  };
  return entrances.some(({inside,outside})=>enclosedAt(inside)===true&&enclosedAt(outside)===false);
}
export function structuralChecks(cells,rules,groundY) {
  return rules.map(rule=>({rule:rule.type,pass:rule.type==='quadruped'?quadruped(cells,groundY)
    :rule.type==='entrance'?entrance(cells,groundY):symmetry(cells,rule.type.slice(-1))>=rule.threshold}));
}
