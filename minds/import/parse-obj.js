import { MAX_VERTICES, requireThat as need, textOf, parserContext, decodePNG, relativeResource } from './texture.js';

function numbers(tokens, lengths) {
  need(lengths.includes(tokens.length), 'invalid OBJ numeric arity');
  need(tokens.every(t => /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(t)), 'invalid OBJ number');
  const n = tokens.map(Number);
  need(n.every(v => Number.isFinite(v) && Math.abs(v) <= 1e12), 'invalid OBJ numeric range');
  return n;
}
function colour(v) {
  need(v.every(n => n >= 0 && n <= 1), 'OBJ RGB must be normalized [0,1]');
  return v.map(n => Math.round(n * 255));
}
function lines(bytes) {
  const s = textOf(bytes);
  need(!s.includes('\\'), 'OBJ continuations/escaped names unsupported');
  const result = s.split(/\r?\n/);
  need(result.length <= 100000 && result.every(l => l.length <= 65536), 'OBJ line limit');
  return result;
}
function fields(line) { return line.split('#')[0].trim().split(/\s+/); }
function idx(s, size) {
  need(/^-?[1-9]\d*$/.test(s), 'invalid OBJ index');
  const n = Number(s), i = n < 0 ? size + n : n - 1;
  need(Number.isSafeInteger(n) && i >= 0 && i < size, 'OBJ index out of bounds'); return i;
}
async function materials(bytes, prefix, ctx, budget) {
  const result = new Map(); let current;
  for (const line of lines(bytes)) {
    ctx.check(); const [op, ...args] = fields(line); if (!op) continue;
    if (op === 'newmtl') {
      need(args.length === 1 && !result.has(args[0]), 'invalid/duplicate MTL material');
      current = { colour: [255,255,255] }; result.set(args[0], current);
    } else {
      need(current, 'MTL property before newmtl');
      if (op === 'Kd') current.colour = colour(numbers(args, [3]));
      else if (op === 'map_Kd') {
        need(args.length === 1 && !args[0].startsWith('-') && /\.png$/i.test(args[0]), 'only plain PNG map_Kd supported');
        const path = prefix + relativeResource(args[0]);
        current.texture = decodePNG(await ctx.read(path), budget);
      } else if (['Ka','Ks','Ke','Tf'].includes(op)) {
        const v = numbers(args, [3]);
        need(v.every(n => n === 0) || op === 'Ka', `unsupported MTL ${op}`);
      } else if (['Ns','Ni','illum','d','Tr'].includes(op)) {
        const [n] = numbers(args, [1]);
        need((op === 'd' && n === 1) || (op === 'Tr' && n === 0) || op === 'Ns' || op === 'Ni' || (op === 'illum' && [0,1,2].includes(n)), `unsupported MTL ${op}`);
      } else need(false, `unsupported MTL directive ${op}`);
    }
  }
  return result;
}
// Convex, planar polygons only; never silently fan-triangulate a concave face.
function checkPolygon(points) {
  if (points.length === 3) return;
  const sub = (a,b) => a.map((v,i) => v - b[i]);
  const cross = (a,b) => [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
  const dot = (a,b) => a.reduce((s,v,i) => s + v*b[i],0);
  const normal = cross(sub(points[1],points[0]),sub(points[2],points[0]));
  const norm = Math.hypot(...normal); need(norm > 0, 'degenerate OBJ polygon');
  const scale = Math.max(1, ...points.map(p => Math.hypot(...sub(p,points[0]))));
  for (let i=0;i<points.length;i++) {
    need(Math.abs(dot(normal,sub(points[i],points[0]))) <= norm*scale*1e-6, 'nonplanar OBJ polygon');
    const edge = sub(points[(i+1)%points.length],points[i]);
    // Every non-edge point must be strictly inside this oriented half-plane.
    // Checking turns alone would incorrectly accept self-intersecting stars.
    for (let j=0;j<points.length;j++) if (j !== i && j !== (i+1)%points.length)
      need(dot(cross(edge,sub(points[j],points[i])),normal) > 0, 'nonconvex/degenerate OBJ polygon');
  }
}
export async function parseOBJ(bytes, readResource, budget = {}) {
  const ctx = parserContext(bytes, readResource, budget), vertices = [], colours = [], uvs = [], normals = [];
  const triangles = [], mats = new Map(); let active;
  for (const line of lines(bytes)) {
    ctx.check(); const [op,...args] = fields(line); if (!op) continue;
    if (op === 'v') {
      const n = numbers(args,[3,4,6]);
      need(vertices.length < MAX_VERTICES, 'OBJ vertex limit');
      if (n.length === 4) need(n[3] === 1, 'homogeneous OBJ vertices unsupported');
      vertices.push(n.slice(0,3)); colours.push(n.length === 6 ? colour(n.slice(3)) : [255,255,255]);
    } else if (op === 'vt') {
      need(uvs.length < MAX_VERTICES, 'OBJ UV limit');
      const n = numbers(args,[2,3]); need(n.length === 2 || n[2] === 0, '3D OBJ UV unsupported'); uvs.push(n.slice(0,2));
    } else if (op === 'vn') {
      need(normals.length < MAX_VERTICES, 'OBJ normal limit'); normals.push(numbers(args,[3]));
    } else if (op === 'mtllib') {
      need(args.length > 0, 'empty mtllib');
      for (const path of args) {
        relativeResource(path); need(/\.mtl$/i.test(path), 'only .mtl material libraries supported');
        const prefix = path.includes('/') ? path.slice(0,path.lastIndexOf('/')+1) : '';
        for (const [name, mat] of await materials(await ctx.read(path),prefix,ctx,budget)) {
          need(!mats.has(name), 'duplicate MTL material'); mats.set(name,mat);
        }
      }
    } else if (op === 'usemtl') {
      need(args.length === 1 && mats.has(args[0]), 'unknown OBJ material'); active = mats.get(args[0]);
    } else if (op === 'f') {
      need(args.length >= 3 && args.length <= 256 && triangles.length + args.length - 2 <= ctx.limit, 'OBJ triangle limit/face arity');
      const refs = args.map(t => {
        const s = t.split('/'); need(s.length <= 3 && s[0] && (s.length !== 2 || s[1]) && (s.length !== 3 || s[2]), 'malformed OBJ face');
        return { v: idx(s[0], vertices.length), uv: s[1] ? idx(s[1],uvs.length) : undefined,
          n: s[2] ? idx(s[2],normals.length) : undefined };
      });
      need(refs.every(r => (r.uv !== undefined) === (refs[0].uv !== undefined)), 'mixed OBJ UV references');
      need(!active?.texture || refs[0].uv !== undefined, 'textured OBJ face needs UVs');
      checkPolygon(refs.map(r => vertices[r.v]));
      for (let i=1;i<refs.length-1;i++) {
        const rr = [refs[0],refs[i],refs[i+1]], factor = active?.colour ?? [255,255,255];
        const triangle = { positions: rr.map(r => vertices[r.v]), colours: rr.map(r => colours[r.v].map((c,k) => Math.round(c*factor[k]/255))) };
        // PNG row zero is top; OBJ v=0 is bottom. GLB UVs already use top-left convention.
        if (rr[0].uv !== undefined) triangle.uvs = rr.map(r => [uvs[r.uv][0],1-uvs[r.uv][1]]);
        if (active?.texture) triangle.texture = active.texture;
        triangles.push(triangle);
      }
    } else if (['o','g'].includes(op)) { /* Labels are inert data. */ }
    else if (op === 's') need(args.length === 1 && /^(off|on|0|[1-9]\d*)$/.test(args[0]), 'invalid OBJ smoothing');
    else need(false, `unsupported OBJ directive ${op}`);
  }
  need(triangles.length > 0, 'OBJ has no triangles'); ctx.check(); return triangles;
}
