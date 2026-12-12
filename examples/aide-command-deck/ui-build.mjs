export const buildScript = String.raw`
  const plans = new Map();
  const voxelKey = cell => [cell.x,cell.y,cell.z].join(',');
  function rememberBuildDisclosure(open) {
    if (buildJob) savePref('build-job',{job:buildJob,open});
  }
  let planRequest = 0, planUnavailable = false, buildJob, buildPart, buildY, buildPaint;
  const VIEW = {yaw:45,pitch:30,zoom:1,minPitch:10,maxPitch:80,minZoom:0.4,maxZoom:6,step:1.25,dragPx:4,degPerPx:0.5};
  let viewYaw = VIEW.yaw, viewPitch = VIEW.pitch, viewZoom = VIEW.zoom, suppressClick = false;
  let drawing = new Map(), selectedVoxel;
  function seedPlans(plan) {
    plans.clear();
    planRequest++;
    if (plan?.body != null) plans.set(plan.body,plan);
  }
  async function refreshBuild() {
    const request = ++planRequest, body = selectedId();
    if (body == null) return;
    try {
      const response = await fetch('/api/build-plan',{cache:'no-store'});
      if (!response.ok) throw Error('Unavailable');
      const plan = JSON.parse(await response.text());
      if (request !== planRequest || body !== selectedId()) return;
      if (plan.body !== body || !Array.isArray(plan.voxels)) throw Error('Unavailable');
      planUnavailable = false;
      if ((plans.get(body)?.revision ?? -1) <= plan.revision) plans.set(body,plan);
    } catch (_) { if (request === planRequest && body === selectedId()) planUnavailable = !plans.has(body); }
    finally { if (request === planRequest) scheduleRender(); }
  }
  function applyVoxelDelta(delta) {
    if (delta.body == null || !Number.isInteger(delta.revision)) return;
    const previous = plans.get(delta.body);
    if (previous && previous.revision >= delta.revision) return;
    if (!delta.reset && (previous?.revision ?? 0) !== delta.base_revision) {
      if (delta.body === selectedId()) void refreshBuild();
      return;
    }
    const voxels = new Map((delta.reset ? [] : list(previous?.voxels)).map(cell => [voxelKey(cell),cell]));
    const {upserts,base_revision,reset,...summary} = delta;
    for (const cell of list(upserts)) voxels.set(voxelKey(cell),cell);
    plans.set(delta.body,{...summary,voxels:[...voxels.values()]});
    if (reset && delta.body === selectedId()) {
      buildJob = undefined;
      savePref('build-job',null);
    }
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
  function canvasProjection(canvas, cells, colors, iso, helper, gaze, frame) {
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
    context.clearRect(0,0,width,height);
    drawing.set(canvas,[]);
    if (!faces.length && (iso || (!helper && !gaze))) return;
    let center, scale;
    if (iso) {
      const all = frame?.length ? frame : cells;
      const lo = [Math.min(...all.map(c => c.x)),Math.min(...all.map(c => c.y)),Math.min(...all.map(c => c.z))];
      const hi = [Math.max(...all.map(c => c.x))+1,Math.max(...all.map(c => c.y))+1,Math.max(...all.map(c => c.z))+1];
      const mid = lo.map((n,i) => (n+hi[i])/2);
      const reach = Math.hypot(hi[0]-lo[0],hi[2]-lo[2])/2, lift = (hi[1]-lo[1])/2;
      center = project(...mid);
      const fit = Math.min((width-24)/2/Math.max(0.5,reach),(height-24)/2/Math.max(0.5,reach*sinP + lift*cosP));
      scale = Math.min(42,fit)*viewZoom;
    } else {
      const points = faces.flatMap(face => face.polygons.flatMap(polygon => polygon.points.map(point => project(...point))));
      if (helper) points.push([helper.x - 4,helper.z - 4],[helper.x + 4,helper.z + 4]);
      if (gaze) points.push([gaze.x + 0.5,gaze.z + 0.5]);
      const minX = Math.min(...points.map(p => p[0])), maxX = Math.max(...points.map(p => p[0]));
      const minY = Math.min(...points.map(p => p[1])), maxY = Math.max(...points.map(p => p[1]));
      center = [(minX+maxX)/2,(minY+maxY)/2];
      scale = Math.min(42,(width-24)/Math.max(1,maxX-minX),(height-24)/Math.max(1,maxY-minY));
    }
    const screen = point => [(point[0]-center[0])*scale+width/2,(point[1]-center[1])*scale+height/2];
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
    if (!iso && helper) {
      const [x,y] = screen([helper.x,helper.z]);
      context.beginPath(); context.arc(x,y,4*scale,0,2*Math.PI); context.strokeStyle = '#56d8ea'; context.stroke();
      context.beginPath(); context.arc(x,y,4,0,2*Math.PI); context.fillStyle = '#56d8ea'; context.fill();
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
  $('orbit').addEventListener('click',() => setView(viewYaw+90,viewPitch,viewZoom));
  $('zoom-in').addEventListener('click',() => setView(viewYaw,viewPitch,viewZoom*VIEW.step));
  $('zoom-out').addEventListener('click',() => setView(viewYaw,viewPitch,viewZoom/VIEW.step));
  $('view-reset').addEventListener('click',() => setView(VIEW.yaw,VIEW.pitch,VIEW.zoom));
  $('build-y').addEventListener('input',() => {
    buildY = Number($('build-y').value);
    renderBuild();
  });
  let partPaint, materialsPaint;
  function renderBuild() {
    const plan = plans.get(selectedId());
    const cells = list(plan?.voxels), parts = list(plan?.parts);
    const active = plan?.job_status === undefined
      ? cells.some(cell => ['planned','inflight'].includes(cell.state))
      : plan.job_status === 'running';
    const job = active ? JSON.stringify([plan.body,plan.job_id ?? parts.map(part => part.id)]) : null;
    if (job !== buildJob) {
      const oldJob = buildJob;
      buildJob = job; buildPart = buildY = selectedVoxel = undefined;
      const saved = loadPref('build-job',null);
      if (job || oldJob) setDisclosure('build',job === saved?.job ? saved.open : Boolean(job),false);
      if (!job) savePref('build-job',null);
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
    rackSummary('build',active && total ? [name,done + '/' + total + ' blocks (' + Math.round(done/total*100) + '%)',
      working && ('Y ' + working.y),part && part !== name && part,(plan.counts?.refused ?? 0) + ' refused',
      plan.truncated && 'projection limited'].filter(Boolean).join(' · ') : planUnavailable ? 'Unavailable' : 'Idle');
    if (!panelOpen.build) return;
    const y = $('build-y');
    const min = byPart.length ? Math.min(...byPart.map(cell => cell.y)) : 0;
    const max = byPart.length ? Math.max(...byPart.map(cell => cell.y)) : 0;
    buildY = Math.max(min,Math.min(max,buildY ?? max));
    y.min = String(min); y.max = String(max); y.value = String(buildY); y.disabled = min === max;
    $('build-elevation').textContent = byPart.length ? String(buildY) : '—';
    $('orbit').textContent = 'Orbit · ' + Math.round(wrapYaw(viewYaw-VIEW.yaw)) + '°';
    $('orbit').disabled = !cells.length;
    $('zoom-in').disabled = !cells.length || viewZoom >= VIEW.maxZoom - 1e-9;
    $('zoom-out').disabled = !cells.length || viewZoom <= VIEW.minZoom + 1e-9;
    $('view-reset').disabled = !cells.length;
    $('view-zoom').textContent = Math.round(viewZoom*100) + '%';
    const labels = [...new Set(partNames.values())];
    const partKey = JSON.stringify([buildPart,labels]);
    if (partKey !== partPaint) {
      partPaint = partKey;
      $('build-parts').replaceChildren(...(labels.length ? [undefined,...labels] : []).map(label => {
        const name = label ?? 'All parts';
        const button = make('button',name); button.type = 'button'; button.title = name;
        button.setAttribute('aria-pressed',String(label === buildPart));
        button.addEventListener('click',() => {
          buildPart = label; buildY = selectedVoxel = undefined;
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
    const owner = liveOwner(), helper = position(selectedState().pos);
    const gaze = position(owner.snapshot?.looking_at ?? owner.looking_at);
    const key = JSON.stringify([plan?.body,plan?.revision,buildPart,buildY,viewYaw,viewPitch,viewZoom,selectedVoxel,helper,gaze]);
    if (key === buildPaint) return;
    buildPaint = key;
    const colors = new Map(materials.map(item => [item.block,item.rgb]));
    canvasProjection($('build-iso'),byPart.filter(cell => cell.y <= buildY),colors,true,undefined,undefined,byPart);
    canvasProjection($('build-floor'),byPart.filter(cell => cell.y === buildY),colors,false,helper,gaze);
  }
`;
