export const buildScript = String.raw`
  const plans = new Map();
  const voxelKey = cell => [cell.x,cell.y,cell.z].join(',');
  function rememberBuildDisclosure(open) {
    if (buildJob) savePref('build-job',{job:buildJob,open});
  }
  let planRequest = 0, planUnavailable = false, buildJob, buildPart, buildY, orbit = 0, buildPaint;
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
  function canvasProjection(canvas, cells, colors, iso, helper, gaze) {
    const context = canvas.getContext?.('2d');
    if (!context) return;
    const width = canvas.width, height = canvas.height;
    const rotate = [[1,0],[0,1],[-1,0],[0,-1]][orbit];
    const project = (x,y,z) => {
      if (!iso) return [x,z];
      const a = rotate[0]*x - rotate[1]*z, b = rotate[1]*x + rotate[0]*z;
      return [a-b,(a+b)*0.5-y];
    };
    const top = (x,y,z) => [[x,y,z],[x+1,y,z],[x+1,y,z+1],[x,y,z+1]];
    const ordered = !iso ? cells : [...cells].sort((a,b) => {
      const depth = c => (rotate[0]+rotate[1])*c.x + (rotate[0]-rotate[1])*c.z + c.y*2;
      return depth(a) - depth(b);
    });
    const faces = ordered.map(cell => {
      const {x,y,z} = cell;
      const roof = top(x,y+1,z);
      if (!iso) return {cell,polygons:[roof]};
      const corner = [2,1,0,3][orbit];
      const sides = [-1,1].map(offset => {
        const a = roof[corner], b = roof[(corner + offset + 4) % 4];
        return [a,b,[b[0],y,b[2]],[a[0],y,a[2]]];
      });
      return {cell,polygons:[...sides,roof]};
    });
    const points = faces.flatMap(face => face.polygons.flat().map(point => project(...point)));
    if (!iso && helper) points.push([helper.x - 4,helper.z - 4],[helper.x + 4,helper.z + 4]);
    if (!iso && gaze) points.push([gaze.x + 0.5,gaze.z + 0.5]);
    context.clearRect(0,0,width,height);
    drawing.set(canvas,[]);
    if (!points.length) return;
    const minX = Math.min(...points.map(p => p[0])), maxX = Math.max(...points.map(p => p[0]));
    const minY = Math.min(...points.map(p => p[1])), maxY = Math.max(...points.map(p => p[1]));
    const scale = Math.min(42,(width-24)/Math.max(1,maxX-minX),(height-24)/Math.max(1,maxY-minY));
    const screen = point => [(point[0]-(minX+maxX)/2)*scale+width/2,(point[1]-(minY+maxY)/2)*scale+height/2];
    const hits = drawing.get(canvas);
    for (const face of faces) {
      const paint = paintColor(face.cell,colors);
      for (const [index,polygon] of face.polygons.entries()) {
        const vertices = polygon.map(point => screen(project(...point)));
        context.beginPath();
        vertices.forEach(([x,y],i) => i ? context.lineTo(x,y) : context.moveTo(x,y));
        context.closePath();
        context.fillStyle = paint.fill;
        context.globalAlpha = paint.alpha * (iso ? [0.68,0.84,1][index] : 1);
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
      const cell = hitVoxel(canvas,event);
      selectedVoxel = cell ? voxelKey(cell) : undefined;
      renderBuild();
    });
  }
  $('orbit').addEventListener('click',() => { orbit = (orbit+1)%4; renderBuild(); });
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
    $('orbit').textContent = 'Orbit · ' + orbit*90 + '°';
    $('orbit').disabled = !cells.length;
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
    const key = JSON.stringify([plan?.body,plan?.revision,buildPart,buildY,orbit,selectedVoxel,helper,gaze]);
    if (key === buildPaint) return;
    buildPaint = key;
    const colors = new Map(materials.map(item => [item.block,item.rgb]));
    canvasProjection($('build-iso'),byPart.filter(cell => cell.y <= buildY),colors,true);
    canvasProjection($('build-floor'),byPart.filter(cell => cell.y === buildY),colors,false,helper,gaze);
  }
`;
