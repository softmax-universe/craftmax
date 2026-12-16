export function mountTelemetry({ document }) {
  const node = id => document.getElementById(id);
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const canvas = node('build-canvas'), timeline = node('memory-canvas');
  const context = canvas?.getContext?.('2d'), memoryContext = timeline?.getContext?.('2d');
  const view = { yaw: Math.PI / 4, pitch: Math.PI / 6, zoom: 1 };
  const memoryView = { zoom: 1, offset: 0 };
  let voxels = [], memory = [], drag;
  const dataOf = value => value?.data ?? value;
  const payload = value => {
    const data = dataOf(value);
    return data?.args ?? data;
  };
  // Read-only projection of native envelopes; never dispatch or infer geometry
  // from architectural prose, dimensions, receipts or world observations.
  function spatial(value) {
    const cells = [];
    let total = 0, found = false, budget = 2048;
    const valid = cell => cell && ['x', 'y', 'z'].every(axis =>
      Number.isInteger(cell[axis]) && Math.abs(cell[axis]) <= 30000000);
    const air = cell => ['minecraft:air', 'minecraft:cave_air', 'minecraft:void_air'].includes(cell.block);
    function visit(item, depth = 0) {
      if (--budget < 0 || depth > 12 || item == null) return;
      if (typeof item === 'string') {
        if (item.length > 262144) return;
        try { visit(JSON.parse(item), depth + 1); } catch {}
        return;
      }
      if (Array.isArray(item)) { for (const entry of item.slice(0, 512)) visit(entry, depth + 1); return; }
      if (typeof item !== 'object') return;
      if (Array.isArray(item.voxels)) {
        found = true; total += item.voxels.length;
        for (const cell of item.voxels.slice(0, 4096)) {
          if (cells.length < 4096 && valid(cell) && !air(cell)) cells.push(cell);
        }
        return;
      }
      const op = item.op ?? item.skill ?? item.capability;
      let args = item.args_json ?? item.args;
      if (typeof args === 'string') {
        try { args = args.length <= 262144 ? JSON.parse(args) : null; } catch { return; }
      }
      if (['mc.place', 'place', 'mc.fill_area', 'fill_area'].includes(op)) {
        if (!valid(args) || air(args)) return;
        const fill = op === 'mc.fill_area' || op === 'fill_area';
        if (fill && (!valid({ x: args.x2, y: args.y2, z: args.z2 }) ||
            (args.hollow != null && typeof args.hollow !== 'boolean'))) return;
        found = true;
        const low = ['x', 'y', 'z'].map(axis => Math.min(args[axis], fill ? args[axis + '2'] : args[axis]));
        const high = ['x', 'y', 'z'].map(axis => Math.max(args[axis], fill ? args[axis + '2'] : args[axis]));
        const size = high.map((n, i) => n - low[i] + 1);
        total += size.reduce((a, b) => a * b, 1) - (args.hollow ? size.reduce((a, b) => a * Math.max(0, b - 2), 1) : 0);
        // Skip hollow interiors rather than walking an arbitrarily large volume.
        for (let x = low[0]; x <= high[0] && cells.length < 4096; x++) {
          for (let y = low[1]; y <= high[1] && cells.length < 4096; y++) {
            const interior = args.hollow && x > low[0] && x < high[0] && y > low[1] && y < high[1];
            for (let z = low[2]; z <= high[2] && cells.length < 4096; z++) {
              cells.push({ x, y, z, block: args.block });
              if (interior && z === low[2] && high[2] > low[2]) z = high[2] - 1;
            }
          }
        }
        return;
      }
      for (const key of ['data', 'args', 'args_json', 'build_plan', 'plan', 'preview', 'actions', 'action', 'params', 'steps', 'placement_steps']) {
        if (item[key] != null) visit(item[key], depth + 1);
      }
    }
    visit(value);
    return found ? { cells, total } : null;
  }
  function drawBuild() {
    if (!context) return;
    const width = canvas.width, height = canvas.height;
    context.clearRect(0, 0, width, height);
    if (!voxels.length) return;
    const bounds = ['x', 'y', 'z'].map(axis => {
      const values = voxels.map(cell => cell[axis]);
      return [Math.min(...values), Math.max(...values)];
    });
    const center = bounds.map(([min, max]) => (min + max + 1) / 2);
    const extent = Math.max(...bounds.map(([min, max]) => max - min + 2));
    const scale = Math.min(width, height) / (extent * 2.3) * view.zoom;
    function project(point) {
      const horizontal = point[0] - center[0], vertical = point[1] - center[1], depth = point[2] - center[2];
      const rotated = horizontal * Math.cos(view.yaw) - depth * Math.sin(view.yaw);
      const forward = horizontal * Math.sin(view.yaw) + depth * Math.cos(view.yaw);
      return [width / 2 + rotated * scale,
        height / 2 + (forward * Math.sin(view.pitch) - vertical * Math.cos(view.pitch)) * scale,
        forward * Math.cos(view.pitch) + vertical * Math.sin(view.pitch)];
    }
    const faces = [];
    for (const cell of voxels) {
      const corners = [[0,0,0],[1,0,0],[1,1,0],[0,1,0],[0,0,1],[1,0,1],[1,1,1],[0,1,1]]
        .map(offset => project([cell.x + offset[0], cell.y + offset[1], cell.z + offset[2]]));
      for (const indices of [[0,1,2,3],[4,5,6,7],[0,4,7,3],[1,5,6,2],[3,2,6,7]]) {
        const points = indices.map(index => corners[index]);
        faces.push({ points, depth: points.reduce((sum, point) => sum + point[2], 0) / 4 });
      }
    }
    faces.sort((first, second) => first.depth - second.depth);
    for (const face of faces) {
      context.beginPath(); context.moveTo(face.points[0][0], face.points[0][1]);
      for (const point of face.points.slice(1)) context.lineTo(point[0], point[1]);
      context.closePath(); context.fillStyle = '#62a9cd'; context.strokeStyle = '#203e53';
      context.fill(); context.stroke();
    }
  }
  function drawMemory() {
    const shown = Math.max(1, Math.ceil(memory.length / memoryView.zoom));
    memoryView.offset = clamp(memoryView.offset, 0, Math.max(0, memory.length - shown));
    const end = memory.length - memoryView.offset;
    const visible = memory.slice(Math.max(0, end - shown), end);
    node('memory-window').textContent = `Memory Timeline · ${visible.length}/${memory.length} retained events · ${memoryView.zoom.toFixed(1)}× · wheel zoom, drag to pan`;
    node('memory-detail').textContent = visible.map(value => typeof value === 'string' ? value : JSON.stringify(value)).join('\n') || 'Unknown · no retained memory';
    if (!memoryContext) return;
    const width = timeline.width, height = timeline.height;
    memoryContext.clearRect(0, 0, width, height);
    memoryContext.strokeStyle = '#7895a8'; memoryContext.beginPath();
    memoryContext.moveTo(12, height / 2); memoryContext.lineTo(width - 12, height / 2); memoryContext.stroke();
    visible.forEach((value, index) => {
      const horizontal = 20 + index * (width - 40) / Math.max(1, visible.length - 1);
      memoryContext.fillStyle = '#a5d7a4'; memoryContext.fillRect(horizontal - 3, height / 2 - 8, 6, 16);
      const data = payload(value);
      const label = data?.timestamp ?? data?.at ?? data?.time ?? `#${end - visible.length + index + 1}`;
      if (index % Math.max(1, Math.ceil(visible.length / 8)) === 0) memoryContext.fillText(String(label).slice(0, 24), horizontal, height / 2 + 28);
    });
  }
  function update(key, value) {
    if (key === 'build-plan' || (key === 'events' && value?.type === 'action')) {
      const projection = spatial(value);
      if (projection) {
        voxels = projection.cells;
        node('build-summary').textContent = `Planned preview only · ${voxels.length}/${projection.total} voxels displayed (cap 4096) · not world completion`;
        drawBuild();
      }
    }
    if (key === 'memory') { memory.push(value); memory = memory.slice(-128); drawMemory(); }
    if (key === 'spend') {
      const data = payload(value), cost = data?.cost_usd;
      node('spend-total').textContent = typeof cost === 'number' && Number.isFinite(cost) && cost >= 0
        ? `Spend $${cost.toFixed(6)} · daemon-reported projection; not an invoice or inferred session total`
        : 'Spend $ unknown · no priced cost receipt (token counts are not dollars)';
    }
  }
  canvas?.addEventListener('wheel', event => {
    event.preventDefault(); view.zoom = clamp(view.zoom * (event.deltaY < 0 ? 1.2 : 1 / 1.2), 0.4, 6); drawBuild();
  }, { passive: false });
  canvas?.addEventListener('pointerdown', event => {
    drag = { x: event.clientX, y: event.clientY }; canvas.setPointerCapture?.(event.pointerId);
  });
  canvas?.addEventListener('pointermove', event => {
    if (!drag) return;
    view.yaw += (event.clientX - drag.x) * 0.01;
    view.pitch = clamp(view.pitch + (event.clientY - drag.y) * 0.01, -1.4, 1.4);
    drag = { x: event.clientX, y: event.clientY }; drawBuild();
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas?.addEventListener(type, () => { drag = undefined; });
  node('build-reset')?.addEventListener('click', () => { Object.assign(view, { yaw: Math.PI / 4, pitch: Math.PI / 6, zoom: 1 }); drawBuild(); });
  timeline?.addEventListener('wheel', event => {
    event.preventDefault(); memoryView.zoom = clamp(memoryView.zoom * (event.deltaY < 0 ? 1.5 : 1 / 1.5), 1, 128); drawMemory();
  }, { passive: false });
  let memoryDrag;
  timeline?.addEventListener('pointerdown', event => { memoryDrag = event.clientX; timeline.setPointerCapture?.(event.pointerId); });
  timeline?.addEventListener('pointermove', event => {
    if (memoryDrag == null) return;
    memoryView.offset += Math.round((event.clientX - memoryDrag) * memory.length / Math.max(1, timeline.width));
    memoryDrag = event.clientX; drawMemory();
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) timeline?.addEventListener(type, () => { memoryDrag = undefined; });
  node('memory-reset')?.addEventListener('click', () => { Object.assign(memoryView, { zoom: 1, offset: 0 }); drawMemory(); });
  function reset() {
    memory = []; voxels = []; memoryView.offset = 0;
    node('build-summary').textContent = 'Unknown · no voxel projection received';
    drawBuild(); update('spend', null); drawMemory();
  }
  reset();
  return { update, reset, view, memoryView };
}
