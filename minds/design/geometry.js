// Bounded JSON geometry interpreter. No eval, model, world or host access.
export const LIMITS = Object.freeze({cells:4096, nodes:128, depth:8, candidates:262144, coordinate:128, dimension:128});
export const key = p => `${p.x},${p.y},${p.z}`;
export const order = (a,b) => a.y-b.y || a.x-b.x || a.z-b.z;
export function fields(v, required, optional=[]) {
  if (!v || Object.getPrototypeOf(v)!==Object.prototype || required.some(k=>!Object.hasOwn(v,k))
    || Object.keys(v).some(k=>![...required,...optional].includes(k))) throw new TypeError('invalid design fields');
}
export function vector(v, low=-128, high=128) {
  if(!Array.isArray(v)||v.length!==3||!v.every(n=>Number.isSafeInteger(n)&&n>=low&&n<=high)) throw new TypeError('invalid design vector');
  return v;
}
export function blockName(b) {
  if(typeof b!=='string'||b.length>80||!/^minecraft:[a-z][a-z0-9_]*$/.test(b)) throw new TypeError('invalid block identifier');
  return b;
}
export function bounded(cells) {
  if(cells.length>LIMITS.cells) throw new RangeError('design cell cap exceeded');
  for(const p of cells) if(![p.x,p.y,p.z].every(n=>Number.isSafeInteger(n)&&Math.abs(n)<=LIMITS.coordinate)) throw new RangeError('design coordinate cap exceeded');
  return cells;
}
const offsets = [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]];
export function interpret(program) {
  fields(program,['version','parts']);
  if(program.version!==1||!Array.isArray(program.parts)||!program.parts.length) throw new TypeError('invalid design program');
  let nodes=0, candidates=0; const names=new Set();
  const spend = n => {candidates+=n;if(candidates>LIMITS.candidates)throw new RangeError('design work cap exceeded');};
  const merge = cells => {
    const map=new Map();
    for(const p of cells) {map.set(key(p),p);if(map.size>LIMITS.cells)throw new RangeError('design cell cap exceeded');}
    return bounded([...map.values()]);
  };
  const visit = (p, depth) => {
    if(++nodes>LIMITS.nodes||depth>LIMITS.depth) throw new RangeError('design program cap exceeded');
    fields(p,['id','op'],['block','min','size','from','to','shell','children','translate','scale','mirror']);
    if(typeof p.id!=='string'||!/^[-a-zA-Z0-9_]{1,48}$/.test(p.id)||names.has(p.id)) throw new TypeError('invalid or duplicate part id');
    names.add(p.id);
    const allowed = p.op==='group'?['children']:p.op==='line'?['from','to','block']:['min','size','block','shell'];
    if(!['group','line','box','ellipsoid','sphere','cylinder','cone'].includes(p.op)
      ||Object.keys(p).some(k=>!['id','op','translate','scale','mirror',...allowed].includes(k))) throw new TypeError('invalid design operation');
    let cells=[];
    if(p.op==='group') {
      if(!Array.isArray(p.children)||!p.children.length||p.children.length>LIMITS.nodes) throw new TypeError('invalid group');
      // Check each union as it grows; never allocate an unbounded expanded group.
      for(const child of p.children) cells=merge([...cells,...visit(child,depth+1)]);
    } else {
      const block=blockName(p.block), add=(x,y,z)=>{cells.push({x,y,z,block,part:p.id});if(cells.length>LIMITS.cells)throw new RangeError('design cell cap exceeded');};
      if(p.op==='line') {
        const a=vector(p.from),b=vector(p.to),steps=Math.max(...a.map((n,i)=>Math.abs(b[i]-n)));
        spend(steps+1);
        for(let i=0;i<=steps;i++) add(...a.map((n,j)=>Math.round(n+(b[j]-n)*(steps?i/steps:0))));
      } else {
        const a=vector(p.min),s=vector(p.size,1,64);
        if(p.op==='sphere'&&!(s[0]===s[1]&&s[1]===s[2]))throw new TypeError('sphere requires equal dimensions');
        if(p.shell!==undefined&&typeof p.shell!=='boolean') throw new TypeError('invalid shell');
        spend(s[0]*s[1]*s[2]);
        const inside=(x,y,z)=>{
          if(x<0||y<0||z<0||x>=s[0]||y>=s[1]||z>=s[2])return false;
          const nx=(2*x+1-s[0])/s[0],ny=(2*y+1-s[1])/s[1],nz=(2*z+1-s[2])/s[2];
          if(p.op==='box')return true;
          if(p.op==='ellipsoid'||p.op==='sphere')return nx*nx+ny*ny+nz*nz<=1;
          const r=p.op==='cone'?1-y/s[1]:1;
          return nx*nx+nz*nz<=r*r;
        };
        for(let y=0;y<s[1];y++)for(let x=0;x<s[0];x++)for(let z=0;z<s[2];z++) {
          if(inside(x,y,z)&&(!p.shell||offsets.some(([dx,dy,dz])=>!inside(x+dx,y+dy,z+dz))))add(x+a[0],y+a[1],z+a[2]);
        }
      }
    }
    bounded(cells);
    if(p.mirror!==undefined) {
      fields(p.mirror,['axis','at'],['keep']);
      if(!['x','y','z'].includes(p.mirror.axis)||!Number.isSafeInteger(p.mirror.at)||Math.abs(p.mirror.at)>128
        ||(p.mirror.keep!==undefined&&typeof p.mirror.keep!=='boolean'))throw new TypeError('invalid mirror');
      spend(cells.length);
      const reflected=cells.map(c=>({...c,[p.mirror.axis]:2*p.mirror.at-c[p.mirror.axis]}));
      cells=merge(p.mirror.keep?[...cells,...reflected]:reflected);
    }
    if(p.scale!==undefined) {
      const s=vector(p.scale,1,16), scaled=[]; spend(cells.length*s[0]*s[1]*s[2]);
      if(cells.length*s[0]*s[1]*s[2]>LIMITS.cells)throw new RangeError('design cell cap exceeded');
      for(const c of cells)for(let x=0;x<s[0];x++)for(let y=0;y<s[1];y++)for(let z=0;z<s[2];z++)scaled.push({...c,x:c.x*s[0]+x,y:c.y*s[1]+y,z:c.z*s[2]+z});
      cells=bounded(scaled);
    }
    if(p.translate!==undefined) {
      const t=vector(p.translate); cells=bounded(cells.map(c=>({...c,x:c.x+t[0],y:c.y+t[1],z:c.z+t[2]})));
    }
    return cells;
  };
  if(program.parts.length>LIMITS.nodes)throw new RangeError('design program cap exceeded');
  let cells=[];
  for(const p of program.parts)cells=merge([...cells,...visit(p,1)]);
  if(!cells.length)throw new TypeError('empty design');
  return cells.sort(order);
}
