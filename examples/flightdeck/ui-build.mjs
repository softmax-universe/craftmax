import {spatialTarget} from './spatial-target.mjs';

export const buildScript = String.raw`
  const spatialTarget = ${spatialTarget.toString()};
  const plans = new Map();
  const voxelKey = cell => [cell.x,cell.y,cell.z].join(',');
  let planRequest = 0, planUnavailable = false, buildJob, buildPart, buildY, buildPaint;
  const VIEW = {yaw:45,pitch:30,zoom:1,minPitch:10,maxPitch:80,minZoom:0.4,maxZoom:6,step:1.25,dragPx:4,degPerPx:0.5};
  let viewYaw = VIEW.yaw, viewPitch = VIEW.pitch, viewZoom = VIEW.zoom, suppressClick = false;
  let drawing = new Map(), selectedVoxel, previewShown = null, partTarget = null;
  const spatials = new Map();
  const spatialFor = body => object(spatials.get(body));
  function applySpatial(data) {
    if (typeof data?.body !== 'string') return;
    spatials.set(data.body,{preview:data.preview ?? null,claim:data.claim ?? null,floor_y:data.floor_y ?? null,floor_bounds:data.floor_bounds ?? null});
  }
  function seedPlans(plan) {
    plans.clear(); spatials.clear();
    planRequest++;
    if (plan?.body != null) { storePlan(plan); applySpatial({...object(plan.spatial),body:plan.body}); }
  }
  function storePlan(plan) {
    for (const member of [plan,...list(plan.collaborators)]) {
      if (member?.body && (plans.get(member.body)?.revision ?? -1) <= member.revision) plans.set(member.body,member);
    }
  }
  function sameBuild(a,b) {
    return !!a?.build_group && !!a.owner && a.build_group === b?.build_group && a.owner === b.owner;
  }
  // Display-only union; retain the original body plan for every steering request.
  function unifiedPlan() {
    const selected = plans.get(selectedId());
    const members = [...plans.values()].filter(plan => sameBuild(selected,plan));
    if (members.length < 2) return selected;
    const incomplete = members.some(plan => plan.truncated || plan.next_cursor != null || plan.reported_total > list(plan.voxels).length);
    const voxels = new Map(), parts = [], colors = new Map(), solid = new Set();
    const air = block => ['minecraft:air','minecraft:cave_air','minecraft:void_air'].includes(block);
    const priority = {planned:0,inflight:1,refused:2,confirmed:3};
    for (const plan of members) {
      for (const part of list(plan.parts)) parts.push({...part,id:plan.body + ':' + part.id});
      for (const item of list(plan.materials)) colors.set(item.block,item.rgb);
      for (const cell of list(plan.voxels)) {
        const key = voxelKey(cell), old = voxels.get(key);
        if (!air(cell.block)) solid.add(key);
        const newer = cell.state === 'confirmed' && old?.state === 'confirmed' &&
          (cell.confirmed_order ?? 0) > (old.confirmed_order ?? 0);
        if (!old || priority[cell.state] > priority[old.state] || newer) {
          voxels.set(key,{...cell,body:plan.body,part:plan.body + ':' + cell.part});
        }
      }
    }
    const counts = {planned:0,inflight:0,refused:0,confirmed:0}, materials = new Map();
    let done = 0;
    for (const [key,cell] of voxels) {
      counts[cell.state]++;
      if (cell.state === 'confirmed') {
        if (air(cell.block) && solid.has(key)) cell.removed = true;
        else done++;
      }
      const item = materials.get(cell.block) ?? {block:cell.block,rgb:colors.get(cell.block),total:0,placed:0,observed:0};
      item.total++;
      if (cell.state === 'confirmed') { if (cell.outcome === 'placed') item.placed++; else item.observed++; }
      materials.set(cell.block,item);
    }
    return {...selected,revision:members.map(plan => plan.body + ':' + plan.revision).sort().join('|'),parts,
      job_status:members.some(plan => plan.job_status === 'running') ? 'running' : selected.job_status,
      incomplete,reported_total:null,total:voxels.size,done,counts,materials:[...materials.values()],voxels:[...voxels.values()]};
  }
  // Display-only: the adapter still enforces claim. Out-of-claim gaze is a pre-flight warning.
  function gazeOutsideClaim(gaze) {
    const claim = spatialFor(selectedId()).claim, g = position(gaze);
    if (!claim || !g) return false;
    return ['x','y','z'].some(k => Math.floor(g[k]) < claim.min[k] || Math.floor(g[k]) > claim.max[k]);
  }
  function livePreview() {
    const preview = spatialFor(selectedId()).preview;
    if (!preview || !(preview.expires_at > Date.now())) return null;
    const epoch = liveOwner().stop_epoch;
    return typeof epoch === 'string' && epoch && epoch === preview.owner_stop_epoch ? preview : null;
  }
  async function clearPreview() {
    const shown = previewShown;
    if (!shown || shown.state !== 'draft' || livePreview() !== shown) return;
    $('preview-clear').disabled = true;
    try {
      await post('/api/preview',{decision:'clear',body:shown.body,preview_id:shown.preview_id,digest:shown.digest,owner_stop_epoch:shown.owner_stop_epoch});
      $('chat-notice').textContent = 'Ghost cleared';
    } catch (error) {
      $('chat-notice').textContent = error.message;
      localError('Ghost clear failed',error.message);
    } finally { scheduleRender(); }
  }
  $('preview-clear').addEventListener('click',clearPreview);
  function currentPartTarget(plan) {
    const scope = overview.status?.steering_scope;
    if (!plan || !scope) return null;
    const selected = list(plan.voxels).find(cell => voxelKey(cell) === selectedVoxel);
    const part = list(plan.parts).find(item => item.name === buildPart);
    const pick = selected?.state === 'refused' ? {seed:selectedVoxel} : {part_id:part?.id};
    const actual = spatialTarget(plan,pick);
    if (!actual) return null;
    const {cells,part_id,name,bbox,reach} = actual;
    return {name,bbox,reach,request:{body:plan.body,scope,revision:plan.revision,job_id:plan.job_id ?? null,
      ...pick,part_id,cells}};
  }
  function currentSteer(request) {
    const plan = plans.get(selectedId());
    return request.body === selectedId() && request.scope === overview.status?.steering_scope &&
      request.revision === plan?.revision && request.job_id === (plan?.job_id ?? null);
  }
  $('steer-part').addEventListener('click',() => { if (partTarget) setSteerTarget(partTarget); });
  let undoPending=false;
  async function undoBuild(partOnly) {
    const plan=plans.get(selectedId()), rows=list(plan?.undo?.cells), last=rows.at(-1);
    const part=list(plan?.parts).find(p=>p.name===buildPart);
    if(undoPending || !last || partOnly && !part)return;
    undoPending=true;
    try {
      await post('/api/creative-undo',{body:plan.body,revision:plan.undo.revision,task_id:last.task_id,
        ...(partOnly?{part_id:part.id}:{})});
      await refreshBuild();
      $('chat-input').value='Re-steer '+(partOnly?part.name:'task')+'…';$('chat-input').focus();
    } catch(error) {$('chat-notice').textContent=error.message;}
    finally {undoPending=false;renderBuild();}
  }
  $('revert-part').addEventListener('click',()=>undoBuild(true));
  $('undo-task').addEventListener('click',()=>undoBuild(false));
  let retryPending = false;
  $('retry-stance').addEventListener('click',async () => {
    const target = partTarget;
    if (!target?.reach || retryPending || !currentSteer(target.request)) return;
    retryPending = $('retry-stance').disabled = true;
    try {
      await post('/api/chat',{text:'Retry from stance',steer:{...target.request,mode:'retry'}});
    } catch (error) { $('chat-notice').textContent = error.message; localError('Retry from stance failed',error.message); }
    finally { retryPending = $('retry-stance').disabled = false; }
  });
  async function refreshBuild() {
    const request = ++planRequest, body = selectedId();
    if (body == null) return;
    const cached = new Map(plans);
    try {
      const response = await fetch('/api/build-plan',{cache:'no-store'});
      if (!response.ok) throw Error('Unavailable');
      const plan = JSON.parse(await response.text());
      if (request !== planRequest || body !== selectedId()) return;
      if (plan.body !== body || !Array.isArray(plan.voxels)) throw Error('Unavailable');
      planUnavailable = false;
      const members = new Set(list(plan.collaborators).map(member => member.body));
      for (const [other,member] of cached) {
        if (other !== body && sameBuild(plan,member) && !members.has(other) && plans.get(other) === member) plans.delete(other);
      }
      storePlan(plan);
      applySpatial({...object(plan.spatial),body});
    } catch (_) { if (request === planRequest && body === selectedId()) planUnavailable = !plans.has(body); }
    finally { if (request === planRequest) scheduleRender(); }
  }
  function applyVoxelDelta(delta) {
    if (delta.body == null || !Number.isInteger(delta.revision)) return;
    const previous = plans.get(delta.body);
    if (previous && previous.revision >= delta.revision) return;
    if (!delta.reset && (previous?.revision ?? 0) !== delta.base_revision) {
      const selected = plans.get(selectedId());
      if (delta.body === selectedId() || sameBuild(selected,previous) || sameBuild(selected,delta)) void refreshBuild();
      return;
    }
    const voxels = new Map((delta.reset ? [] : list(previous?.voxels)).map(cell => [voxelKey(cell),cell]));
    const {upserts,base_revision,reset,...summary} = delta;
    for (const cell of list(upserts)) voxels.set(voxelKey(cell),cell);
    plans.set(delta.body,{...summary,voxels:[...voxels.values()]});
    if (delta.body === selectedId()) planUnavailable = false;
    if (reset && delta.body === selectedId()) buildJob = undefined;
  }
  function paintColor(cell, colors) {
    const rgb = colors.get(cell.block);
    const material = Array.isArray(rgb) && rgb.length === 3 && rgb.every(n => Number.isInteger(n) && n >= 0 && n <= 255)
      ? 'rgb(' + rgb.join(',') + ')' : '#8491a2';
    return {
      fill:cell.state === 'refused' ? '#af3964' : material,
      stroke:cell.state === 'refused' ? '#ff719a' : cell.state === 'inflight' ? '#ffd178' : '#a2bac8',
      alpha:cell.state === 'planned' ? 0.23 : cell.state === 'inflight' ? 0.55 : 1
    };
  }
  function canvasProjection(canvas, cells, colors, iso, fleet, gaze, frame, constraints) {
    const context = canvas.getContext?.('2d');
    if (!context) return;
    const width = canvas.width, height = canvas.height;
    const yaw = viewYaw*Math.PI/180, pitch = viewPitch*Math.PI/180;
    const cosY = Math.cos(yaw), sinY = Math.sin(yaw), cosP = Math.cos(pitch), sinP = Math.sin(pitch);
    const project = (x,y,z) => iso ? [x*cosY - z*sinY,(x*sinY + z*cosY)*sinP - y*cosP] : [x,z];
    const top = (x,y,z) => [[x,y,z],[x+1,y,z],[x+1,y,z+1],[x,y,z+1]];
    const near = c => ((c.x+0.5)*sinY + (c.z+0.5)*cosY)*cosP + (c.y+0.5)*sinP;
    const ordered = !iso ? cells : [...cells].sort((a,b) => near(a) - near(b));
    const sideFaces = [[1,0,1,2],[-1,0,3,0],[0,1,2,3],[0,-1,0,1]];
    const faces = ordered.map(cell => {
      const {x,y,z} = cell;
      const roof = top(x,y+1,z);
      if (!iso) return {cell,polygons:[{points:roof,shade:1}]};
      const sides = sideFaces.filter(([nx,nz]) => nx*sinY + nz*cosY > 1e-6).map(([nx,nz,i,j]) => {
        const a = roof[i], b = roof[j];
        return {points:[a,b,[b[0],y,b[2]],[a[0],y,a[2]]],shade:nx*cosY - nz*sinY > 0 ? 0.84 : 0.68};
      });
      return {cell,polygons:[...sides,{points:roof,shade:1}]};
    });
    const claim = !iso && constraints?.claim, floorY = constraints?.floor_y;
    const floorBounds = Number.isInteger(floorY) ? constraints?.floor_bounds : null;
    context.clearRect(0,0,width,height);
    drawing.set(canvas,[]);
    if (!faces.length && !floorBounds && (iso || (!fleet?.length && !gaze && !claim))) return;
    let center, scale;
    if (iso) {
      const all = frame?.length ? frame : cells;
      const lo = [Math.min(...all.map(c => c.x)),Math.min(...all.map(c => c.y)),Math.min(...all.map(c => c.z))];
      const hi = [Math.max(...all.map(c => c.x))+1,Math.max(...all.map(c => c.y))+1,Math.max(...all.map(c => c.z))+1];
      if (floorBounds) {
        lo[0] = Math.min(lo[0],floorBounds.min.x); hi[0] = Math.max(hi[0],floorBounds.max.x + 1);
        lo[1] = Math.min(lo[1],floorY); hi[1] = Math.max(hi[1],floorY);
        lo[2] = Math.min(lo[2],floorBounds.min.z); hi[2] = Math.max(hi[2],floorBounds.max.z + 1);
      }
      const mid = lo.map((n,i) => (n+hi[i])/2);
      const reach = Math.hypot(hi[0]-lo[0],hi[2]-lo[2])/2, lift = (hi[1]-lo[1])/2;
      center = project(...mid);
      const fit = Math.min((width-24)/2/Math.max(0.5,reach),(height-24)/2/Math.max(0.5,reach*sinP + lift*cosP));
      scale = Math.min(42,fit)*viewZoom;
    } else {
      const points = faces.flatMap(face => face.polygons.flatMap(polygon => polygon.points.map(point => project(...point))));
      for (const helper of fleet ?? []) points.push([helper.x - 4,helper.z - 4],[helper.x + 4,helper.z + 4]);
      if (floorBounds) points.push([floorBounds.min.x,floorBounds.min.z],[floorBounds.max.x + 1,floorBounds.max.z + 1]);
      if (claim)
        points.push([claim.min.x,claim.min.z],[claim.max.x + 1,claim.max.z + 1]);
      if (gaze) points.push([gaze.x + 0.5,gaze.z + 0.5]);
      const minX = Math.min(...points.map(p => p[0])), maxX = Math.max(...points.map(p => p[0]));
      const minY = Math.min(...points.map(p => p[1])), maxY = Math.max(...points.map(p => p[1]));
      center = [(minX+maxX)/2,(minY+maxY)/2];
      scale = Math.min(42,(width-24)/Math.max(1,maxX-minX),(height-24)/Math.max(1,maxY-minY));
    }
    const screen = point => [(point[0]-center[0])*scale+width/2,(point[1]-center[1])*scale+height/2];
    if (iso && floorBounds) {
      const {min,max} = floorBounds;
      const corners = [[min.x,min.z],[max.x + 1,min.z],[max.x + 1,max.z + 1],[min.x,max.z + 1]];
      context.beginPath();
      corners.forEach(([x,z],i) => {
        const [px,py] = screen(project(x,floorY,z));
        if (i) context.lineTo(px,py);
        else context.moveTo(px,py);
      });
      context.closePath();
      context.strokeStyle = '#b48cff';
      context.setLineDash([2,2]); context.stroke(); context.setLineDash([]);
    }
    const hits = drawing.get(canvas);
    for (const face of faces) {
      const paint = paintColor(face.cell,colors);
      for (const polygon of face.polygons) {
        const vertices = polygon.points.map(point => screen(project(...point)));
        context.beginPath();
        vertices.forEach(([x,y],i) => i ? context.lineTo(x,y) : context.moveTo(x,y));
        context.closePath();
        context.fillStyle = paint.fill;
        context.globalAlpha = paint.alpha * (iso ? polygon.shade : 1);
        context.fill();
        context.globalAlpha = 1;
        context.strokeStyle = voxelKey(face.cell) === selectedVoxel ? '#fff' : paint.stroke;
        context.setLineDash(face.cell.state === 'planned' ? [3,2] : []);
        context.stroke();
        hits.push({cell:face.cell,vertices});
      }
    }
    context.setLineDash([]);
    if (claim) {
      const [x0,y0] = screen([claim.min.x,claim.min.z]), [x1,y1] = screen([claim.max.x + 1,claim.max.z + 1]);
      context.setLineDash([6,3]); context.strokeStyle = '#ffd178'; context.strokeRect(x0,y0,x1-x0,y1-y0); context.setLineDash([]);
      context.fillStyle = '#ffd178'; context.fillText('claim ' + [claim.min.x,claim.min.z].join(',') + '..' + [claim.max.x,claim.max.z].join(','),Math.max(3,x0 + 3),Math.max(11,y0 + 11));
    }
    if (!iso && floorBounds) {
      const [x0,y0] = screen([floorBounds.min.x,floorBounds.min.z]), [x1,y1] = screen([floorBounds.max.x + 1,floorBounds.max.z + 1]);
      context.strokeStyle = '#b48cff'; context.setLineDash([2,2]);
      context.strokeRect(x0,y0,x1-x0,y1-y0); context.setLineDash([]);
      context.fillStyle = '#b48cff'; context.fillText('floor_y ' + floorY + (buildY === floorY ? ' · datum layer' : ' · viewing Y ' + buildY),x0 + 3,y1 - 4);
    }
    for (const helper of fleet ?? []) {
      const [x,y] = screen(iso ? project(helper.x,helper.y,helper.z) : [helper.x,helper.z]), color = helper.selected ? '#56d8ea' : '#7fa3ad';
      if (!iso) {
        context.beginPath(); context.arc(x,y,4*scale,0,2*Math.PI); context.strokeStyle = color;
        context.setLineDash(helper.selected ? [] : [5,3]); context.stroke(); context.setLineDash([]);
      }
      context.beginPath(); context.arc(x,y,4,0,2*Math.PI); context.fillStyle = color; context.fill();
      context.fillText((helper.name ?? helper.body) + (iso ? '' : ' · 4.0 m'),x + 7,y - 5);
    }
    if (!iso && gaze && Math.floor(gaze.y) === buildY) {
      const [x,y] = screen([gaze.x+0.5,gaze.z+0.5]);
      context.beginPath(); context.moveTo(x-6,y); context.lineTo(x+6,y);
      context.moveTo(x,y-6); context.lineTo(x,y+6); context.strokeStyle = '#fff'; context.stroke();
    }
  }
  function hitVoxel(canvas,event) {
    const bounds = canvas.getBoundingClientRect();
    const p = [(event.clientX-bounds.left)/bounds.width*canvas.width,(event.clientY-bounds.top)/bounds.height*canvas.height];
    return drawing.get(canvas)?.findLast(({vertices}) => {
      let inside = false;
      for (let i=0,j=vertices.length-1; i<vertices.length; j=i++) {
        const [x,y] = vertices[i], [a,b] = vertices[j];
        if ((y>p[1]) !== (b>p[1]) && p[0] < (a-x)*(p[1]-y)/(b-y)+x) inside = !inside;
      }
      return inside;
    })?.cell;
  }
  for (const id of ['build-iso','build-floor']) {
    const canvas = $(id);
    canvas.addEventListener('pointermove',event => {
      const cell = hitVoxel(canvas,event);
      $('voxel-hover').textContent = cell ? xyz(cell) + ' · ' + cell.block + ' · ' + cell.state : '';
    });
    canvas.addEventListener('pointerleave',() => { $('voxel-hover').textContent = ''; });
    canvas.addEventListener('click',event => {
      if (id === 'build-iso' && suppressClick) { suppressClick = false; return; }
      const cell = hitVoxel(canvas,event);
      selectedVoxel = cell ? voxelKey(cell) : undefined;
      buildPaint = undefined;
      renderBuild();
    });
  }
  const clamp = (value,min,max) => Math.max(min,Math.min(max,value));
  const wrapYaw = degrees => ((degrees % 360) + 360) % 360;
  function setView(yaw,pitch,zoom) {
    viewYaw = wrapYaw(yaw);
    viewPitch = clamp(pitch,VIEW.minPitch,VIEW.maxPitch);
    viewZoom = clamp(zoom,VIEW.minZoom,VIEW.maxZoom);
    renderBuild();
  }
  const pointers = new Map();
  let gesture;
  const isoCanvas = $('build-iso');
  isoCanvas.addEventListener('pointerdown',event => {
    if (event.button > 0) return;
    suppressClick = false;
    pointers.set(event.pointerId ?? 0,{x:event.clientX,y:event.clientY});
    isoCanvas.setPointerCapture?.(event.pointerId);
    const points = [...pointers.values()];
    gesture = {startX:event.clientX,startY:event.clientY,dragging:false,
      pinch:points.length === 2 ? Math.hypot(points[0].x-points[1].x,points[0].y-points[1].y) : 0};
    if (gesture.pinch) gesture.dragging = true;
  });
  isoCanvas.addEventListener('pointermove',event => {
    const id = event.pointerId ?? 0, last = pointers.get(id);
    if (!last || !gesture) return;
    const dx = event.clientX-last.x, dy = event.clientY-last.y;
    pointers.set(id,{x:event.clientX,y:event.clientY});
    if (pointers.size >= 2) {
      const [a,b] = [...pointers.values()], span = Math.hypot(a.x-b.x,a.y-b.y);
      if (gesture.pinch > 0 && span > 0) setView(viewYaw,viewPitch,viewZoom*span/gesture.pinch);
      gesture.pinch = span;
      return;
    }
    if (!gesture.dragging) {
      if (Math.hypot(event.clientX-gesture.startX,event.clientY-gesture.startY) <= VIEW.dragPx) return;
      gesture.dragging = true;
      isoCanvas.style.cursor = 'grabbing';
    }
    setView(viewYaw - dx*VIEW.degPerPx,viewPitch + dy*VIEW.degPerPx,viewZoom);
  });
  const endPointer = (event,released) => {
    pointers.delete(event.pointerId ?? 0);
    if (released && gesture && (gesture.dragging ||
      Math.hypot(event.clientX-gesture.startX,event.clientY-gesture.startY) > VIEW.dragPx)) suppressClick = true;
    if (!pointers.size) { gesture = undefined; isoCanvas.style.cursor = ''; }
  };
  isoCanvas.addEventListener('pointerup',event => endPointer(event,true));
  isoCanvas.addEventListener('pointercancel',event => endPointer(event,false));
  isoCanvas.addEventListener('wheel',event => {
    event.preventDefault?.();
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 100 : 1;
    setView(viewYaw,viewPitch,viewZoom*Math.exp(-event.deltaY*unit*(event.ctrlKey ? 0.01 : 0.0015)));
  },{passive:false});
  $('view-reset').addEventListener('click',() => setView(VIEW.yaw,VIEW.pitch,VIEW.zoom));
  let partPaint, materialsPaint;
  function renderBuild() { return retainUI($('build-body'),paintBuild); }
  function paintBuild() {
    const plan = unifiedPlan();
    const cells = list(plan?.voxels), parts = list(plan?.parts);
    const active = plan?.job_status === undefined
      ? cells.some(cell => ['planned','inflight'].includes(cell.state))
      : plan.job_status === 'running';
    const job = active ? JSON.stringify([plan.body,plan.job_id ?? parts.map(part => part.id)]) : null;
    if (job !== buildJob) {
      buildJob = job; buildPart = buildY = selectedVoxel = undefined;
    }
    const partNames = new Map(parts.map(part => [part.id,part.name]));
    const byPart = buildPart == null ? cells : cells.filter(cell => partNames.get(cell.part) === buildPart);
    const working = byPart.findLast(cell => cell.state === 'inflight') ??
      byPart.findLast(cell => cell.state === 'planned') ?? byPart.at(-1);
    const part = buildPart ?? partNames.get(working?.part);
    const total = plan?.reported_total ?? plan?.total ?? 0, done = plan?.done ?? 0;
    const operation = [...actions.values()].findLast(action =>
      (action.body ?? action.args?.body) === selectedId() && /^(mc[._])(build|place|fill_area|blueprint)$/.test(action.op));
    const name = plan?.name ?? plan?.landmark?.name ?? (typeof plan?.landmark === 'string' ? plan.landmark : null) ??
      operation?.landmark?.name ?? operation?.args?.landmark?.name ??
      part ?? plan?.job_id ?? 'Build';
    const preview = livePreview();
    previewShown = preview;
    const previewPending = spatialFor(selectedId()).preview != null;
    const progress = plan?.incomplete ? done + ' confirmed · ' + total + ' shown (incomplete projection)'
      : done + '/' + total + ' blocks (' + Math.round(done/total*100) + '%)';
    rackSummary('build',previewPending ? 'Ghost preview ' + (preview ? 'pending' : 'stale') : active && total ? [name,progress,
      working && ('Y ' + working.y),part && part !== name && part,(plan.counts?.refused ?? 0) + ' refused',
      plan.truncated && 'projection limited'].filter(Boolean).join(' · ') : planUnavailable ? 'Unavailable' : 'Idle');
    const undoPlan=plans.get(selectedId()), undo=undoPlan?.undo;
    const creative=list(overview.bodies).find(b=>b.body===selectedId())?.capabilities?.creative===true;
    $('creative-undo-controls').hidden=!creative || !undo?.total;
    $('undo-count').textContent=undo ? undo.restorable+'/'+undo.total+' restorable'+(undo.truncated?' · ledger limited':'') : '';
    $('revert-part').hidden=buildPart==null;
    $('revert-part').disabled=$('undo-task').disabled=undoPending || !undo?.restorable;
    if (!panelOpen.build) return;
    const shownPreview = spatialFor(selectedId()).preview;
    $('preview-bar').hidden = !shownPreview;
    if (shownPreview) {
      const sameBar = preview !== null;
      $('preview-text').textContent = 'Ghost ' + (shownPreview.state ?? 'draft') + ' · ' + shownPreview.preview_id + ' · ' + String(shownPreview.digest).slice(0,12) +
        (shownPreview.count != null ? ' · ' + shownPreview.count + ' cells' : '') + (shownPreview.bbox ? ' · ' + bboxText(shownPreview.bbox) : '') +
        (sameBar && shownPreview.state === 'draft' ? ' · confirm in Minecraft: /helper preview ' + shownPreview.preview_id + ' confirm' : '') +
        (sameBar ? '' : ' · stale — waiting for fresh preview');
      $('preview-clear').disabled = !sameBar || shownPreview.state !== 'draft';
    }
    // The 3D view always shows the whole structure; the floor follows active work.
    buildY = working?.y ?? 0;
    $('build-elevation').textContent = byPart.length ? String(buildY) : '—';
    $('view-reset').disabled = !cells.length;
    const labels = [...new Set(partNames.values())];
    const partKey = JSON.stringify([buildPart,labels]);
    if (partKey !== partPaint) {
      partPaint = partKey;
      $('build-parts').replaceChildren(...(labels.length ? [undefined,...labels] : []).map(label => {
        const name = label ?? 'All parts';
        const button = make('button',name); button.type = 'button'; button.title = name;
        button.setAttribute('aria-pressed',String(label === buildPart));
        button.addEventListener('click',() => {
          buildPart = label; buildY = selectedVoxel = undefined; buildPaint = undefined;
          renderBuild();
          $('build-parts').children[labels.indexOf(label)+1]?.focus();
        });
        return button;
      }));
    }
    const materials = list(plan?.materials), materialKey = JSON.stringify(materials);
    if (materialKey !== materialsPaint) {
      materialsPaint = materialKey;
      $('material-list').replaceChildren(...materials.map(item =>
        make('li',item.block + ' · ' + item.placed + ' placed · ' + item.observed + ' observed · ' + item.total + ' planned/observed')));
    }
    const inspected = cells.find(cell => voxelKey(cell) === selectedVoxel);
    $('voxel-inspection').hidden = !inspected;
    if (inspected) $('voxel-inspection').replaceChildren(inspection(inspected));
    partTarget = currentPartTarget(plans.get(selectedId()));
    $('part-actions').hidden = !partTarget;
    if (partTarget) {
      $('part-target').textContent = partTarget.name + ' · ' + bboxText(partTarget.bbox) + (partTarget.request.cells.length ? ' · ' + partTarget.request.cells.length + ' refused' : '');
      $('retry-stance').hidden = !partTarget.reach;
    }
    const owner = liveOwner(), selected = selectedId();
    const fleet = list(overview.bodies).map(body => ({...position(body.pos ?? stateFor(body.body).pos),body:body.body,name:body.name,selected:body.body === selected}))
      .filter(item => Number.isFinite(item.x));
    const gaze = position(owner.snapshot?.looking_at ?? owner.looking_at);
    const spatial = spatialFor(selected), constraints = {claim:spatial.claim,floor_y:spatial.floor_y,floor_bounds:spatial.floor_bounds};
    const key = JSON.stringify([plan?.body,plan?.revision,buildPart,buildY,viewYaw,viewPitch,viewZoom,selectedVoxel,fleet,gaze,constraints]);
    if (key === buildPaint) return;
    buildPaint = key;
    const colors = new Map(materials.map(item => [item.block,item.rgb]));
    const visible = byPart.filter(cell => !cell.removed);
    canvasProjection($('build-iso'),visible,colors,true,fleet,undefined,byPart,constraints);
    canvasProjection($('build-floor'),visible.filter(cell => cell.y === buildY),colors,false,fleet,gaze,undefined,constraints);
  }
`;