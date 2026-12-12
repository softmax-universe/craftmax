export const buildScript = String.raw`
  const plans = new Map();
  const voxelKey = cell => [cell.x,cell.y,cell.z].join(',');
  function rememberBuildDisclosure(open) {
    if (buildJob) savePref('build-job',{job:buildJob,open});
  }
  let planRequest = 0, planUnavailable = false, buildJob, buildPart, buildY, orbit = 0, buildPaint;
  let drawing = new Map(), selectedVoxel, previewShown = null, partTarget = null;
  const spatials = new Map();
  const spatialFor = body => object(spatials.get(body));
  function applySpatial(data) {
    if (typeof data?.body !== 'string') return;
    spatials.set(data.body,{preview:data.preview ?? null,claim:data.claim ?? null,floor_y:data.floor_y ?? null});
  }
  function seedPlans(plan) {
    plans.clear(); spatials.clear();
    planRequest++;
    if (plan?.body != null) { plans.set(plan.body,plan); applySpatial({...object(plan.spatial),body:plan.body}); }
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
  async function decidePreview(decision) {
    const shown = previewShown;
    if (!shown) return;
    $('preview-approve').disabled = $('preview-clear').disabled = true;
    try {
      await post('/api/preview',{decision,body:shown.body,preview_id:shown.preview_id,digest:shown.digest,owner_stop_epoch:shown.owner_stop_epoch});
      $('chat-notice').textContent = decision === 'approve' ? 'Preview approved' : 'Ghost cleared';
    } catch (error) {
      $('chat-notice').textContent = error.message;
      localError('Preview ' + decision + ' failed',error.message);
    } finally { scheduleRender(); }
  }
  $('preview-approve').addEventListener('click',() => decidePreview('approve'));
  $('preview-clear').addEventListener('click',() => decidePreview('clear'));
  function cellsBox(cells) {
    if (!cells.length) return null;
    const box = {min:{},max:{}};
    for (const k of ['x','y','z']) { box.min[k] = Math.min(...cells.map(c => c[k])); box.max[k] = Math.max(...cells.map(c => c[k])); }
    return box;
  }
  function partBox(plan,part) {
    const cells = list(plan?.voxels).filter(cell => cell.part === part.id);
    const mine = list(plan?.parts).find(item => item.id === part.id);
    return cellsBox(cells) ?? (mine?.min && mine?.max ? {min:mine.min,max:mine.max} : null);
  }
  // Selecting a part chip or a refused voxel pre-binds structured {part_id,bbox} steer context.
  function currentPartTarget(plan) {
    const parts = list(plan?.parts), cell = list(plan?.voxels).find(item => voxelKey(item) === selectedVoxel);
    const part = cell?.state === 'refused' && cell.part != null ? parts.find(item => item.id === cell.part)
      : buildPart != null ? parts.find(item => item.name === buildPart) : null;
    if (!part) return null;
    const refused = cell?.state === 'refused'
      ? list(plan.voxels).filter(item => item.part === part.id && item.state === 'refused') : [];
    const bbox = refused.length ? cellsBox(refused) : partBox(plan,part);
    if (!bbox) return null;
    const reach = refused.length > 0 && refused.every(item => item.code === 'out_of_reach');
    return {part_id:part.id,name:part.name,bbox,reach,cells:refused.length};
  }
  $('steer-part').addEventListener('click',() => { if (partTarget) setSteerTarget({part_id:partTarget.part_id,name:partTarget.name,bbox:partTarget.bbox}); });
  $('retry-stance').addEventListener('click',async () => {
    const target = partTarget;
    if (!target?.reach) return;
    $('retry-stance').disabled = true;
    try {
      await post('/api/chat',{text:'[retry part_id=' + target.part_id + ' part="' + target.name + '" bbox=' + bboxText(target.bbox) +
        '] Retry the ' + target.cells + ' out_of_reach cell(s) once from a closer stance within 4.0 m reach; do not change the design.'});
    } catch (error) { $('chat-notice').textContent = error.message; localError('Retry from stance failed',error.message); }
    finally { $('retry-stance').disabled = false; }
  });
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
      applySpatial({...object(plan.spatial),body});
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
  function canvasProjection(canvas, cells, colors, iso, fleet, gaze, constraints) {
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
    for (const helper of iso ? [] : fleet) points.push([helper.x - 4,helper.z - 4],[helper.x + 4,helper.z + 4]);
    const claim = !iso && constraints?.claim, floorY = !iso && constraints?.floor_y;
    if (claim) points.push([claim.min.x,claim.min.z],[claim.max.x + 1,claim.max.z + 1]);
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
    if (claim) {
      const [x0,y0] = screen([claim.min.x,claim.min.z]), [x1,y1] = screen([claim.max.x + 1,claim.max.z + 1]);
      context.setLineDash([6,3]); context.strokeStyle = '#ffd178'; context.strokeRect(x0,y0,x1-x0,y1-y0); context.setLineDash([]);
      context.fillStyle = '#ffd178'; context.fillText('claim ' + [claim.min.x,claim.min.z].join(',') + '..' + [claim.max.x,claim.max.z].join(','),x0 + 3,y0 + 11);
    }
    if (Number.isInteger(floorY)) {
      context.strokeStyle = '#b48cff'; context.setLineDash([2,2]);
      context.strokeRect(2,2,width - 4,height - 4); context.setLineDash([]);
      context.fillStyle = '#b48cff'; context.fillText('floor_y ' + floorY + (buildY === floorY ? ' · datum layer' : ' · viewing Y ' + buildY),6,height - 8);
    }
    if (!iso) for (const helper of fleet) {
      const [x,y] = screen([helper.x,helper.z]), color = helper.selected ? '#56d8ea' : '#7fa3ad';
      context.beginPath(); context.arc(x,y,4*scale,0,2*Math.PI); context.strokeStyle = color;
      context.setLineDash(helper.selected ? [] : [5,3]); context.stroke(); context.setLineDash([]);
      context.beginPath(); context.arc(x,y,4,0,2*Math.PI); context.fillStyle = color; context.fill();
      context.fillText((helper.name ?? helper.body) + ' · 4.0 m',x + 7,y - 5);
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
      buildPaint = undefined;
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
    const preview = livePreview();
    previewShown = preview;
    const previewPending = spatialFor(selectedId()).preview != null;
    rackSummary('build',previewPending ? 'Ghost preview ' + (preview ? 'pending' : 'stale') : active && total ? [name,done + '/' + total + ' blocks (' + Math.round(done/total*100) + '%)',
      working && ('Y ' + working.y),part && part !== name && part,(plan.counts?.refused ?? 0) + ' refused',
      plan.truncated && 'projection limited'].filter(Boolean).join(' · ') : planUnavailable ? 'Unavailable' : 'Idle');
    if (!panelOpen.build) return;
    const shownPreview = spatialFor(selectedId()).preview;
    $('preview-bar').hidden = !shownPreview;
    if (shownPreview) {
      const sameBar = preview !== null;
      $('preview-text').textContent = 'Ghost ' + (shownPreview.state ?? 'draft') + ' · ' + shownPreview.preview_id + ' · ' + String(shownPreview.digest).slice(0,12) +
        (shownPreview.count != null ? ' · ' + shownPreview.count + ' cells' : '') + (shownPreview.bbox ? ' · ' + bboxText(shownPreview.bbox) : '') +
        (sameBar ? '' : ' · stale — waiting for fresh preview');
      $('preview-approve').disabled = !sameBar || shownPreview.state !== 'draft';
      $('preview-clear').disabled = !sameBar;
    }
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
    if (inspected) $('voxel-inspection').textContent = json(inspected);
    partTarget = currentPartTarget(plan);
    $('part-actions').hidden = !partTarget;
    if (partTarget) {
      $('part-target').textContent = partTarget.name + ' · ' + bboxText(partTarget.bbox) + (partTarget.cells ? ' · ' + partTarget.cells + ' refused' : '');
      $('retry-stance').hidden = !partTarget.reach;
    }
    const owner = liveOwner(), selected = selectedId();
    const fleet = list(overview.bodies).map(body => ({...position(stateFor(body.body).pos),body:body.body,name:body.name,selected:body.body === selected}))
      .filter(item => Number.isFinite(item.x));
    const gaze = position(owner.snapshot?.looking_at ?? owner.looking_at);
    const spatial = spatialFor(selected), constraints = {claim:spatial.claim,floor_y:spatial.floor_y};
    const key = JSON.stringify([plan?.body,plan?.revision,buildPart,buildY,orbit,selectedVoxel,fleet,gaze,constraints]);
    if (key === buildPaint) return;
    buildPaint = key;
    const colors = new Map(materials.map(item => [item.block,item.rgb]));
    canvasProjection($('build-iso'),byPart.filter(cell => cell.y <= buildY),colors,true);
    canvasProjection($('build-floor'),byPart.filter(cell => cell.y === buildY),colors,false,fleet,gaze,constraints);
  }
`;
