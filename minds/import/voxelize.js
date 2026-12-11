import {BUILD_PALETTE} from '../core/build-palette.js';
import {createArtifact} from '../design/index.js';
import {linearByte} from './texture.js';
const sub=(a,b)=>a.map((v,i)=>v-b[i]);
const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const mix=(p,w)=>[0,1,2].map(i=>p.reduce((s,v,j)=>s+v[i]*w[j],0));
const clamp=v=>Math.max(0,Math.min(1,v));
// Closest point on triangle, with barycentric weights (including edge regions).
function closest(p,[a,b,c]) {
  const ab=sub(b,a),ac=sub(c,a),ap=sub(p,a),d1=dot(ab,ap),d2=dot(ac,ap);
  if(d1<=0&&d2<=0)return [1,0,0];
  const bp=sub(p,b),d3=dot(ab,bp),d4=dot(ac,bp);
  if(d3>=0&&d4<=d3)return [0,1,0];
  const vc=d1*d4-d3*d2;
  if(vc<=0&&d1>=0&&d3<=0){const v=d1/(d1-d3);return [1-v,v,0];}
  const cp=sub(p,c),d5=dot(ab,cp),d6=dot(ac,cp);
  if(d6>=0&&d5<=d6)return [0,0,1];
  const vb=d5*d2-d1*d6;
  if(vb<=0&&d2>=0&&d6<=0){const w=d2/(d2-d6);return [1-w,0,w];}
  const va=d3*d6-d5*d4;
  if(va<=0&&d4-d3>=0&&d5-d6>=0){const w=(d4-d3)/((d4-d3)+(d5-d6));return [0,1-w,w];}
  const inv=1/(va+vb+vc),v=vb*inv,w=vc*inv;return [1-v-w,v,w];
}
// Separating-axis triangle/unit-cube intersection: includes thin oblique faces.
function intersects(p,centre) {
  const v=p.map(a=>sub(a,centre)),edges=[sub(v[1],v[0]),sub(v[2],v[1]),sub(v[0],v[2])];
  const axes=[[1,0,0],[0,1,0],[0,0,1],cross(edges[0],edges[1])];
  for(const e of edges)for(const a of [[1,0,0],[0,1,0],[0,0,1]])axes.push(cross(e,a));
  return axes.every(a=>{const q=v.map(p=>dot(p,a)),r=.5*a.reduce((s,n)=>s+Math.abs(n),0);return Math.min(...q)<=r+1e-9&&Math.max(...q)>=-r-1e-9;});
}
export function nearestBlock(rgb) {
  if(!Array.isArray(rgb)||rgb.length!==3||rgb.some(v=>!Number.isFinite(v)||v<0||v>255))throw new TypeError('invalid sRGB colour');
  let best,dist=Infinity;
  for(const block of Object.keys(BUILD_PALETTE).sort()) {
    const d=rgb.reduce((s,v,i)=>s+(v-BUILD_PALETTE[block][i])**2,0);
    if(d<dist){best=block;dist=d;}
  }
  return {block:best,error:Math.sqrt(dist)};
}
function colour(t,w) {
  let rgb=mix(t.colours,w);
  if(t.texture) {
    const uv=[0,1].map(i=>t.uvs.reduce((s,v,j)=>s+v[i]*w[j],0));
    const {width,height,pixels}=t.texture;
    const x=Math.min(width-1,Math.floor(((uv[0]%1+1)%1)*width));
    const y=Math.min(height-1,Math.floor(((uv[1]%1+1)%1)*height));
    const n=4*(y*width+x);
    if(pixels[n+3]!==255)throw new TypeError('transparent texture cannot be voxelized as opaque blocks');
    rgb=rgb.map((v,i)=>{
      const s=pixels[n+i]/255;
      return v*(t.colourSpace==='linear'?(s<=0.04045?s/12.92:((s+0.055)/1.055)**2.4):s);
    });
  }
  return t.colourSpace==='linear'?rgb.map(v=>linearByte(clamp(v))):rgb;
}
export function voxelize(triangles,{size,hollow=false},budget={check(){}}) {
  if(!Array.isArray(size)||size.length!==3||size.some(n=>!Number.isInteger(n)||n<1||n>128)||size.reduce((a,b)=>a*b,1)>4096)throw new RangeError('requested size must bound 1..4096 cells');
  if(typeof hollow!=='boolean')throw new TypeError('hollow must be boolean');
  if(!Array.isArray(triangles)||!triangles.length||triangles.length>8192)throw new RangeError('triangle cap');
  const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
  for(const t of triangles)for(const p of t.positions)for(let i=0;i<3;i++){if(!Number.isFinite(p[i])||Math.abs(p[i])>1e9)throw new RangeError('mesh coordinate cap');min[i]=Math.min(min[i],p[i]);max[i]=Math.max(max[i],p[i]);}
  const ext=max.map((v,i)=>v-min[i]),scale=Math.min(...ext.map((v,i)=>v>0?size[i]/v:Infinity));
  if(!Number.isFinite(scale)||scale<=0)throw new TypeError('degenerate mesh');
  const dims=ext.map((v,i)=>Math.max(1,Math.min(size[i],Math.ceil(v*scale-1e-9))));
  const [nx,ny,nz]=dims,N=nx*ny*nz,index=(x,y,z)=>(y*nz+z)*nx+x;
  const surface=new Map();let work=0,degenerate=0;
  for(const t of triangles) {
    budget.check();
    const p=t.positions.map(v=>v.map((n,i)=>(n-min[i])*scale));
    if(dot(cross(sub(p[1],p[0]),sub(p[2],p[0])),cross(sub(p[1],p[0]),sub(p[2],p[0])))<1e-20){degenerate++;continue;}
    const lo=[0,1,2].map(i=>Math.max(0,Math.ceil(Math.min(...p.map(v=>v[i])))-1));
    const hi=[0,1,2].map(i=>Math.min(dims[i]-1,Math.floor(Math.max(...p.map(v=>v[i])))));
    for(let y=lo[1];y<=hi[1];y++)for(let z=lo[2];z<=hi[2];z++)for(let x=lo[0];x<=hi[0];x++) {
      if(++work>2000000)throw new RangeError('mesh voxel work cap');
      if((work&1023)===0)budget.check();
      const centre=[x+.5,y+.5,z+.5];if(!intersects(p,centre))continue;
      const w=closest(centre,p),q=mix(p,w),d=dot(sub(q,centre),sub(q,centre)),k=index(x,y,z);
      if(!surface.has(k)||d<surface.get(k).distance)surface.set(k,{x,y,z,rgb:colour(t,w),distance:d});
    }
  }
  if(!surface.size)throw new TypeError('mesh has no nondegenerate surface');
  // Flood boundary air; only sealed cavities fill. Open meshes remain surfaces.
  const air=new Set(),queue=[];
  const add=k=>{if(!surface.has(k)&&!air.has(k)){air.add(k);queue.push(k);}};
  for(let y=0;y<ny;y++)for(let z=0;z<nz;z++)for(let x=0;x<nx;x++)if(x===0||y===0||z===0||x===nx-1||y===ny-1||z===nz-1)add(index(x,y,z));
  const neighbours=k=>{const x=k%nx,z=Math.floor(k/nx)%nz,y=Math.floor(k/(nx*nz));return [[x-1,y,z],[x+1,y,z],[x,y-1,z],[x,y+1,z],[x,y,z-1],[x,y,z+1]].filter(([x,y,z])=>x>=0&&y>=0&&z>=0&&x<nx&&y<ny&&z<nz).map(([x,y,z])=>index(x,y,z));};
  for(let q=0;q<queue.length;q++)for(const k of neighbours(queue[q]))add(k);
  const entries=[...surface].sort(([a],[b])=>a-b),mapped=new Map();let maxError=0,totalError=0;
  for(const [k,c] of entries){const {block,error}=nearestBlock(c.rgb);mapped.set(k,{x:c.x,y:c.y,z:c.z,block});maxError=Math.max(maxError,error);totalError+=error;}
  if(!hollow) {
    const fill=[...mapped.keys()];
    for(let q=0;q<fill.length;q++)for(const k of neighbours(fill[q]))if(!air.has(k)&&!mapped.has(k)) {
      mapped.set(k,{x:k%nx,y:Math.floor(k/(nx*nz)),z:Math.floor(k/nx)%nz,block:mapped.get(fill[q]).block});fill.push(k);
    }
  }
  budget.check();
  return {artifact:createArtifact([...mapped.values()]),report:{requestedSize:[...size],gridSize:dims,scale,hollow,triangles:triangles.length,degenerateTriangles:degenerate,surfaceCells:surface.size,interiorCells:mapped.size-surface.size,colourMetric:'squared sRGB byte distance; lexicographic block-ID ties',meanColourError:totalError/surface.size,maxColourError:maxError,warnings:['Lossy conservative surface voxelization; sub-cell features may merge.','Nearest palette colours are approximations, not Minecraft texture/lighting matches.','Draft only: no approval, stock, support or reach authority.']}};
}
