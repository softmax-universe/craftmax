import { bytesOf, textOf, parserContext, MAX_VERTICES, requireThat as need, decodePNG } from './texture.js';
const identity = () => [1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1];
const integer = (v, lo, hi, label) => { need(Number.isSafeInteger(v) && v >= lo && v <= hi, `invalid ${label}`); return v; };
function vector(v, length, label) {
  need(Array.isArray(v) && v.length === length && v.every(n => Number.isFinite(n) && Math.abs(n) <= 1e12), `invalid ${label}`); return v;
}
function multiply(a,b) {
  const m = Array(16).fill(0);
  for (let c=0;c<4;c++) for (let r=0;r<4;r++) for (let k=0;k<4;k++) m[c*4+r] += a[k*4+r]*b[c*4+k];
  need(m.every(Number.isFinite), 'transform overflow'); return m;
}
function transform(node) {
  if (node.matrix !== undefined) {
    need(node.translation === undefined && node.rotation === undefined && node.scale === undefined, 'matrix plus TRS');
    const m = vector(node.matrix,16,'node matrix');
    need(m[3] === 0 && m[7] === 0 && m[11] === 0 && m[15] === 1, 'non-affine node matrix'); return m;
  }
  const [x,y,z,w] = vector(node.rotation ?? [0,0,0,1],4,'rotation');
  need(Math.abs(Math.hypot(x,y,z,w)-1) < 1e-5, 'unnormalized quaternion');
  const s = vector(node.scale ?? [1,1,1],3,'scale'), t = vector(node.translation ?? [0,0,0],3,'translation');
  return [(1-2*y*y-2*z*z)*s[0],(2*x*y+2*z*w)*s[0],(2*x*z-2*y*w)*s[0],0,
    (2*x*y-2*z*w)*s[1],(1-2*x*x-2*z*z)*s[1],(2*y*z+2*x*w)*s[1],0,
    (2*x*z+2*y*w)*s[2],(2*y*z-2*x*w)*s[2],(1-2*x*x-2*y*y)*s[2],0,...t,1];
}
function position(m,p) {
  const result = [0,1,2].map(r => m[r]*p[0]+m[4+r]*p[1]+m[8+r]*p[2]+m[12+r]);
  need(result.every(n => Number.isFinite(n) && Math.abs(n) <= 1e12), 'position range'); return result;
}
function noExtensions(value, ctx, depth = 0) {
  need(depth <= 64, 'GLB JSON nesting limit');
  if (!value || typeof value !== 'object') return;
  ctx.check();
  need(!Object.hasOwn(value,'extensions'), 'GLB extensions unsupported');
  need(!Object.hasOwn(value,'uri'), 'GLB URI forbidden (including data URI)');
  for (const [k,v] of Object.entries(value)) if (k !== 'extras') noExtensions(v,ctx,depth+1);
}
export async function parseGLB(input, readResource, budget = {}) {
  const b = bytesOf(input), ctx = parserContext(b,readResource,budget);
  need(b.length >= 28 && b.readUInt32LE(0) === 0x46546c67 && b.readUInt32LE(4) === 2 && b.readUInt32LE(8) === b.length, 'invalid GLB header');
  let p=12, json, bin;
  while (p < b.length) {
    ctx.check(); need(p+8 <= b.length, 'truncated GLB chunk');
    const len=b.readUInt32LE(p), type=b.readUInt32LE(p+4); p+=8;
    need(len % 4 === 0 && p+len <= b.length, 'GLB chunk bounds/alignment');
    if (type === 0x4e4f534a) {
      need(json === undefined && p === 20, 'GLB JSON order/duplicate');
      json=JSON.parse(textOf(b.subarray(p,p+len)));
    } else if (type === 0x004e4942) {
      need(json && bin === undefined, 'GLB BIN order/duplicate'); bin=b.subarray(p,p+len);
    } else need(false,'unsupported GLB chunk');
    p+=len;
  }
  need(json && typeof json === 'object' && !Array.isArray(json) && json.asset?.version === '2.0', 'invalid glTF asset');
  need(json.asset.minVersion === undefined || json.asset.minVersion === '2.0', 'unsupported glTF minVersion');
  noExtensions(json,ctx);
  need(!json.extensionsRequired?.length && !json.extensionsUsed?.length, 'GLB extensions unsupported');
  need(!json.animations?.length && !json.skins?.length && !json.cameras?.length, 'animated/skinned/camera GLB unsupported');
  const list = (name, limit = MAX_VERTICES) => {
    const v = json[name] ?? []; need(Array.isArray(v) && v.length <= limit, `invalid/oversized ${name}`); return v;
  };
  const buffers=list('buffers',1), views=list('bufferViews'), accessors=list('accessors');
  const meshes=list('meshes',8192), nodes=list('nodes',4096), scenes=list('scenes',4096);
  const materials=list('materials',8192), images=list('images',32), textures=list('textures',32), samplers=list('samplers',32);
  need(buffers.length === 1 && bin && buffers[0] && buffers[0].uri === undefined, 'GLB needs one embedded BIN buffer');
  const length=integer(buffers[0].byteLength,1,8*1024*1024,'buffer length');
  need(bin.length >= length && bin.length <= length+3 && bin.subarray(length).every(v => v === 0), 'BIN length/padding mismatch');
  function view(index) {
    const v=views[integer(index,0,views.length-1,'bufferView index')];
    need(v && v.buffer === 0, 'invalid bufferView buffer');
    const start=integer(v.byteOffset ?? 0,0,length,'bufferView offset'), size=integer(v.byteLength,1,length,'bufferView length');
    need(start+size <= length, 'bufferView out of bounds');
    if (v.byteStride !== undefined) integer(v.byteStride,4,252,'byteStride');
    return { v, start, size };
  }
  for (let i=0;i<views.length;i++) view(i);
  const cached=new Map(); let vertexCount=0, decodedRows=0;
  function accessor(index, semantic, validateOnly = false) {
    const a=accessors[integer(index,0,accessors.length-1,'accessor index')];
    need(a && !a.sparse && a.bufferView !== undefined, 'sparse/missing accessor bufferView unsupported');
    const expected = semantic === 'POSITION' || semantic === 'NORMAL' ? ['VEC3'] : semantic === 'COLOR_0' ? ['VEC3','VEC4'] : semantic === 'TEXCOORD_0' ? ['VEC2'] : ['SCALAR'];
    need(expected.includes(a.type), `invalid ${semantic} accessor type`);
    const component = ({5121:[1,'getUint8'],5123:[2,'getUint16'],5125:[4,'getUint32'],5126:[4,'getFloat32']})[a.componentType];
    need(component, 'unsupported accessor component type');
    const isIndex=semantic === 'indices', size=component[0], n=({SCALAR:1,VEC2:2,VEC3:3,VEC4:4})[a.type];
    need(isIndex ? [5121,5123,5125].includes(a.componentType) && !a.normalized :
      semantic === 'POSITION' || semantic === 'NORMAL' ? a.componentType === 5126 && !a.normalized :
      a.componentType === 5126 ? !a.normalized : [5121,5123].includes(a.componentType) && a.normalized === true,
    `unsupported ${semantic} component encoding`);
    const count=integer(a.count,1,MAX_VERTICES,'accessor count'), {v,start,size:len}=view(a.bufferView);
    const offset=integer(a.byteOffset ?? 0,0,len,'accessor offset'), stride=v.byteStride ?? n*size;
    need(offset % size === 0 && (start+offset)%size === 0 && stride >= n*size && stride%size === 0 &&
      offset+(count-1)*stride+n*size <= len && (!isIndex || v.byteStride === undefined), 'accessor bounds/stride/alignment');
    if (validateOnly) return;
    const key=`${index}:${semantic}`; if (cached.has(key)) return cached.get(key);
    // BIN aliases can be tiny on disk but expand into distinct cached arrays.
    // Charge every uncached semantic, not only POSITION, before allocating rows.
    decodedRows+=count; need(decodedRows <= MAX_VERTICES*5, 'GLB decoded attribute limit');
    if (semantic === 'POSITION') { vertexCount+=count; need(vertexCount <= MAX_VERTICES, 'GLB vertex limit'); }
    const dv=new DataView(bin.buffer,bin.byteOffset,bin.length), result=[];
    for (let i=0;i<count;i++) {
      ctx.check(); const row=[];
      for (let k=0;k<n;k++) {
        let value=dv[component[1]](start+offset+i*stride+k*size,true);
        if (a.normalized) value/=a.componentType === 5121 ? 255 : 65535;
        need(Number.isFinite(value) && Math.abs(value) <= 1e12, 'nonfinite/out-of-range accessor value'); row.push(value);
      }
      result.push(row);
    }
    cached.set(key,result); return result;
  }
  // Validate all accessors, including unreachable entries, before any mesh use.
  for (const [i,a] of accessors.entries()) {
    ctx.check();
    need(a && !a.sparse && a.bufferView !== undefined, 'unsupported sparse/missing accessor');
    const semantic = a.type === 'SCALAR' ? 'indices' : a.type === 'VEC2' ? 'TEXCOORD_0' :
      a.type === 'VEC3' && a.componentType === 5126 ? 'NORMAL' : 'COLOR_0';
    accessor(i,semantic,true);
  }
  const imageCache=new Map();
  function texture(index) {
    const tex=textures[integer(index,0,textures.length-1,'texture index')]; need(tex, 'missing texture');
    if (tex.sampler !== undefined) {
      const s=samplers[integer(tex.sampler,0,samplers.length-1,'sampler index')]; need(s, 'missing sampler');
      need((s.wrapS ?? 10497) === 10497 && (s.wrapT ?? 10497) === 10497, 'only repeat texture wrapping supported');
      need(s.magFilter === undefined || [9728,9729].includes(s.magFilter), 'invalid magFilter');
      need(s.minFilter === undefined || [9728,9729,9984,9985,9986,9987].includes(s.minFilter), 'invalid minFilter');
    }
    const i=integer(tex.source,0,images.length-1,'image index');
    if (!imageCache.has(i)) {
      const image=images[i]; need(image && image.mimeType === 'image/png' && image.uri === undefined, 'only embedded PNG images supported');
      const {v,start,size}=view(image.bufferView); need(v.byteStride === undefined,'strided image');
      imageCache.set(i,decodePNG(bin.subarray(start,start+size),budget));
    }
    return imageCache.get(i);
  }
  function material(index) {
    if (index === undefined) return { factor:[1,1,1,1] };
    const m=materials[integer(index,0,materials.length-1,'material index')]; need(m, 'missing material');
    need((m.alphaMode ?? 'OPAQUE') === 'OPAQUE', 'transparent GLB materials unsupported');
    need(!m.normalTexture && !m.occlusionTexture && !m.emissiveTexture && (!m.emissiveFactor || vector(m.emissiveFactor,3,'emissiveFactor').every(v => v === 0)), 'unsupported GLB material shading');
    const pbr=m.pbrMetallicRoughness ?? {};
    need(!pbr.metallicRoughnessTexture, 'metallicRoughnessTexture unsupported');
    const factor=vector(pbr.baseColorFactor ?? [1,1,1,1],4,'baseColorFactor');
    need(factor.every(v => v >= 0 && v <= 1) && factor[3] === 1, 'invalid/transparent baseColorFactor');
    let image;
    if (pbr.baseColorTexture !== undefined) {
      need((pbr.baseColorTexture.texCoord ?? 0) === 0, 'only TEXCOORD_0 supported');
      image=texture(pbr.baseColorTexture.index);
    }
    return {factor, image};
  }
  const triangles=[];
  function emit(meshIndex,matrix) {
    const mesh=meshes[integer(meshIndex,0,meshes.length-1,'mesh index')];
    need(mesh && !mesh.weights && Array.isArray(mesh.primitives) && mesh.primitives.length > 0 && mesh.primitives.length <= 8192, 'invalid mesh primitives/morph weights');
    for (const prim of mesh.primitives) {
      ctx.check(); need(prim && (prim.mode ?? 4) === 4 && !prim.targets && prim.attributes && typeof prim.attributes === 'object', 'only static triangle primitives supported');
      need(Object.keys(prim.attributes).every(k => ['POSITION','NORMAL','COLOR_0','TEXCOORD_0'].includes(k)), 'unsupported GLB attribute');
      const positions=accessor(prim.attributes.POSITION,'POSITION');
      const colours=prim.attributes.COLOR_0 === undefined ? undefined : accessor(prim.attributes.COLOR_0,'COLOR_0');
      const uvs=prim.attributes.TEXCOORD_0 === undefined ? undefined : accessor(prim.attributes.TEXCOORD_0,'TEXCOORD_0');
      const normals=prim.attributes.NORMAL === undefined ? undefined : accessor(prim.attributes.NORMAL,'NORMAL');
      for (const a of [colours,uvs,normals]) need(!a || a.length === positions.length, 'attribute count mismatch');
      const indices=prim.indices === undefined ? positions.map((_,i) => [i]) : accessor(prim.indices,'indices');
      need(indices.length%3 === 0 && triangles.length+indices.length/3 <= ctx.limit, 'GLB triangle limit/count');
      const mat=material(prim.material); need(!mat.image || uvs, 'textured GLB needs UVs');
      for (let i=0;i<indices.length;i+=3) {
        ctx.check(); const ids=indices.slice(i,i+3).map(a => integer(a[0],0,positions.length-1,'vertex index'));
        const t={colourSpace:'linear',positions:ids.map(j => position(matrix,positions[j])), colours:ids.map(j => {
          const c=colours?.[j] ?? [1,1,1];
          need(c.every(v => v >= 0 && v <= 1) && (c.length !== 4 || c[3] === 1), 'invalid/transparent vertex colour');
          return c.slice(0,3).map((v,k) => v*mat.factor[k]);
        })};
        if (uvs) t.uvs=ids.map(j => uvs[j]); if (mat.image) t.texture=mat.image;
        triangles.push(t);
      }
    }
  }
  need(scenes.length > 0, 'GLB scene required');
  const scene=scenes[integer(json.scene ?? 0,0,scenes.length-1,'scene index')];
  need(scene && Array.isArray(scene.nodes) && scene.nodes.length > 0 && scene.nodes.length <= nodes.length, 'invalid scene roots');
  // Bound traversal and forbid DAG reuse/cycles (node instancing must use distinct nodes).
  const seen=new Set(); let instancedVertices=0;
  function visit(index,parent,depth) {
    ctx.check(); integer(index,0,nodes.length-1,'node index'); need(depth <= 64 && !seen.has(index), 'node cycle/reuse/depth limit'); seen.add(index);
    const node=nodes[index]; need(node && node.skin === undefined && node.weights === undefined && node.camera === undefined, 'unsupported node');
    const matrix=multiply(parent,transform(node));
    if (node.mesh !== undefined) {
      const before=triangles.length; emit(node.mesh,matrix); instancedVertices+=(triangles.length-before)*3;
      need(instancedVertices <= MAX_VERTICES,'instanced vertex limit');
    }
    const children=node.children ?? []; need(Array.isArray(children) && children.length <= nodes.length, 'invalid node children');
    for (const child of children) visit(child,matrix,depth+1);
  }
  for (const root of scene.nodes) visit(root,identity(),0);
  need(triangles.length > 0,'GLB has no triangles'); ctx.check(); return triangles;
}
