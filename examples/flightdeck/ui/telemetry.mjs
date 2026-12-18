export function mountTelemetry({ window = {}, document, onVoxels, palette = {} } = {}) {
  const node = id => document.getElementById(id);
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const canvas = node('build-canvas'), timeline = node('memory-canvas');
  const context = canvas?.getContext?.('2d'), memoryContext = timeline?.getContext?.('2d');
  const view = { yaw: Math.PI / 4, pitch: Math.PI / 6, zoom: 1 };
  const memoryView = { zoom: 1, offset: 0 };
  let voxels = [], memory = [], memoryLines = [], drag;
  let pendingBuild = null, dirtyBuild = false, dirtyMemory = false, dirtySpend = false, pendingSpend;
  let rafId = null, epoch = 0, trouble = null;

  const cancelFrame = () => {
    if (rafId != null && typeof window?.cancelAnimationFrame === 'function') {
      window.cancelAnimationFrame(rafId);
    }
    rafId = null;
  };
  const schedule = fn => {
    if (typeof window?.requestAnimationFrame !== 'function') {
      fn();
      return;
    }
    if (rafId != null) return;
    const tag = epoch;
    rafId = window.requestAnimationFrame(() => {
      rafId = null;
      if (tag === epoch) fn();
    });
  };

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
        const lowX = Math.min(args.x, fill ? args.x2 : args.x), highX = Math.max(args.x, fill ? args.x2 : args.x);
        const lowY = Math.min(args.y, fill ? args.y2 : args.y), highY = Math.max(args.y, fill ? args.y2 : args.y);
        const lowZ = Math.min(args.z, fill ? args.z2 : args.z), highZ = Math.max(args.z, fill ? args.z2 : args.z);
        const sx = highX - lowX + 1, sy = highY - lowY + 1, sz = highZ - lowZ + 1;
        total += sx * sy * sz - (args.hollow ? Math.max(0, sx - 2) * Math.max(0, sy - 2) * Math.max(0, sz - 2) : 0);
        // Skip hollow interiors rather than walking an arbitrarily large volume.
        for (let x = lowX; x <= highX && cells.length < 4096; x++) {
          for (let y = lowY; y <= highY && cells.length < 4096; y++) {
            const interior = args.hollow && x > lowX && x < highX && y > lowY && y < highY;
            for (let z = lowZ; z <= highZ && cells.length < 4096; z++) {
              cells.push({ x, y, z, block: args.block, ...(args.state ? { state: args.state } : {}) });
              if (interior && z === lowZ && highZ > lowZ) z = highZ - 1;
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
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const c of voxels) {
      if (c.x < minX) minX = c.x; if (c.x > maxX) maxX = c.x;
      if (c.y < minY) minY = c.y; if (c.y > maxY) maxY = c.y;
      if (c.z < minZ) minZ = c.z; if (c.z > maxZ) maxZ = c.z;
    }
    const cx = (minX + maxX + 1) / 2, cy = (minY + maxY + 1) / 2, cz = (minZ + maxZ + 1) / 2;
    const extent = Math.max(maxX - minX + 2, maxY - minY + 2, maxZ - minZ + 2);
    const scale = Math.min(width, height) / (extent * 2.3) * view.zoom;
    const cosY = Math.cos(view.yaw), sinY = Math.sin(view.yaw);
    const cosP = Math.cos(view.pitch), sinP = Math.sin(view.pitch);
    const hw = width / 2, hh = height / 2;
    const offsets = [[0,0,0],[1,0,0],[1,1,0],[0,1,0],[0,0,1],[1,0,1],[1,1,1],[0,1,1]];
    const faceIdx = [[0,1,2,3],[4,5,6,7],[0,4,7,3],[1,5,6,2],[3,2,6,7]];
    const faceNorm = [[0,-1],[0,1],[-1,0],[1,0],[0,0]];
    const faceShade = [0.84, 0.84, 0.68, 0.68, 1];
    const baseRgb = cell => {
      if (Array.isArray(cell?.rgb) && cell.rgb.length === 3) return cell.rgb;
      const b = typeof cell?.block === 'string' ? cell.block : '';
      const p = palette?.[b] ?? palette?.[b.replace(/^minecraft:/, '')] ?? palette?.[`minecraft:${b}`];
      return Array.isArray(p) && p.length === 3 ? p : [98, 169, 205];
    };
    const rgbStr = (rgb, k) => `rgb(${Math.round(rgb[0] * k)},${Math.round(rgb[1] * k)},${Math.round(rgb[2] * k)})`;
    const n = voxels.length;
    const faces = new Array(n * 5);
    let fi = 0;
    const px = new Float64Array(8), py = new Float64Array(8), pz = new Float64Array(8);
    for (let vi = 0; vi < n; vi++) {
      const cell = voxels[vi];
      const rgb = baseRgb(cell);
      const st = cell.state;
      for (let k = 0; k < 8; k++) {
        const o = offsets[k];
        const h = cell.x + o[0] - cx, v = cell.y + o[1] - cy, d = cell.z + o[2] - cz;
        const r = h * cosY - d * sinY, f = h * sinY + d * cosY;
        px[k] = hw + r * scale;
        py[k] = hh + (f * sinP - v * cosP) * scale;
        pz[k] = f * cosP + v * sinP;
      }
      for (let f = 0; f < 5; f++) {
        const idx = faceIdx[f];
        const i0 = idx[0], i1 = idx[1], i2 = idx[2], i3 = idx[3];
        const [nx, nz] = faceNorm[f];
        const facing = f === 4 || (nx * sinY + nz * cosY) > 0;
        const alpha = st === 'planned' ? (facing ? 0.28 : 0) : 1;
        const stroke = st === 'inflight' ? '#ffd178' : st === 'refused' ? '#ff719a' : st === 'planned' ? '#8eb3c9' : '#203e53';
        faces[fi++] = {
          x0: px[i0], y0: py[i0], x1: px[i1], y1: py[i1],
          x2: px[i2], y2: py[i2], x3: px[i3], y3: py[i3],
          depth: (pz[i0] + pz[i1] + pz[i2] + pz[i3]) * 0.25,
          fill: rgbStr(rgb, faceShade[f]),
          stroke,
          alpha,
          dashed: st === 'planned',
        };
      }
    }
    faces.sort((a, b) => a.depth - b.depth);
    for (let i = 0; i < faces.length; i++) {
      const f = faces[i];
      context.globalAlpha = f.alpha;
      context.fillStyle = f.fill;
      context.strokeStyle = f.stroke;
      context.setLineDash?.(f.dashed ? [3, 2] : []);
      context.beginPath();
      context.moveTo(f.x0, f.y0);
      context.lineTo(f.x1, f.y1);
      context.lineTo(f.x2, f.y2);
      context.lineTo(f.x3, f.y3);
      context.closePath();
      context.fill();
      context.stroke();
    }
    context.globalAlpha = 1;
    context.setLineDash?.([]);
  }

  function drawMemory() {
    const shown = Math.max(1, Math.ceil(memory.length / memoryView.zoom));
    memoryView.offset = clamp(memoryView.offset, 0, Math.max(0, memory.length - shown));
    const end = memory.length - memoryView.offset;
    const start = Math.max(0, end - shown);
    const visible = memory.slice(start, end);
    node('memory-window').textContent = `Memory Timeline · ${visible.length}/${memory.length} retained events · ${memoryView.zoom.toFixed(1)}× · wheel zoom, drag to pan`;
    node('memory-detail').textContent = memoryLines.slice(start, end).join('\n') || 'Unknown · no retained memory';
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

  function applySpend(value) {
    const data = payload(value), cost = data?.cost_usd;
    const el = node('spend-total');
    if (!el) return;
    const known = typeof cost === 'number' && Number.isFinite(cost) && cost >= 0;
    el.textContent = known ? `Spend $${cost.toFixed(6)}` : 'Spend $ unknown';
    el.title = known
      ? 'daemon-reported projection; not an invoice or inferred session total'
      : 'no priced cost receipt (token counts are not dollars)';
  }

  function flush({ sync = false, force = false } = {}) {
    if (!sync && typeof window?.requestAnimationFrame === 'function') {
      schedule(() => flush({ sync: true }));
      return;
    }
    if (pendingBuild) {
      voxels = pendingBuild.cells;
      node('build-summary').textContent = `${pendingBuild.restored ? "Preview with confirmed restores" : "Planned preview only"} · ${voxels.length}/${pendingBuild.total} voxels displayed (cap 4096) · not world completion`;
      onVoxels?.(voxels);
      pendingBuild = null;
    }
    if (dirtyBuild || force) { dirtyBuild = false; drawBuild(); }
    if (dirtyMemory || force) { dirtyMemory = false; drawMemory(); }
    if (dirtySpend) { dirtySpend = false; applySpend(pendingSpend); }
  }

  function ingest(key, value) {
    const data = dataOf(value), args = data?.args ?? data;
    if (['events', 'build-plan'].includes(key)) {
      if (args?.status === 'refused' || args?.status === 'failed' || value?.type === 'error' || value?.type === 'refusal' || data?.type === 'error' || data?.error) {
        const reason = typeof args?.reason === 'string' ? args.reason.trim() : '';
        trouble = { ...args, ...(reason ? { reason } : {}) };
        if (!reason) delete trouble.reason;
      } else if (data?.capability === 'product.report') trouble = null;
    }
    if (key === 'build-plan' && value?.source === 'adapter' && value.restore) {
      const { pos, to } = value.restore;
      if (!['x', 'y', 'z'].every(k => Number.isInteger(pos?.[k])) || typeof to !== 'string') return;
      const cells = (pendingBuild?.cells ?? voxels).filter(c => c.x !== pos.x || c.y !== pos.y || c.z !== pos.z);
      if (!['minecraft:air', 'minecraft:cave_air', 'minecraft:void_air'].includes(to) && cells.length < 4096) {
        cells.push({ ...pos, block: to, state: 'restored' });
      }
      pendingBuild = { cells, total: cells.length, restored: true };
      dirtyBuild = true;
    } else if (key === 'build-plan' || (key === 'events' && value?.type === 'action')) {
      const projection = spatial(value);
      if (projection) { pendingBuild = projection; dirtyBuild = true; }
    }
    if (key === 'memory') {
      memory.push(value);
      memoryLines.push(typeof value === 'string' ? value : JSON.stringify(value));
      if (memory.length > 128) { memory.shift(); memoryLines.shift(); }
      dirtyMemory = true;
    }
    if (key === 'spend') { pendingSpend = value; dirtySpend = true; }
  }

  function update(key, value) {
    ingest(key, value);
    if (dirtyBuild || dirtyMemory || dirtySpend) flush();
  }

  canvas?.addEventListener('wheel', event => {
    event.preventDefault(); view.zoom = clamp(view.zoom * (event.deltaY < 0 ? 1.2 : 1 / 1.2), 0.4, 6);
    dirtyBuild = true; schedule(() => flush({ sync: true }));
  }, { passive: false });
  canvas?.addEventListener('pointerdown', event => {
    drag = { x: event.clientX, y: event.clientY }; canvas.setPointerCapture?.(event.pointerId);
  });
  canvas?.addEventListener('pointermove', event => {
    if (!drag) return;
    view.yaw += (event.clientX - drag.x) * 0.01;
    view.pitch = clamp(view.pitch + (event.clientY - drag.y) * 0.01, -1.4, 1.4);
    drag = { x: event.clientX, y: event.clientY };
    dirtyBuild = true; schedule(() => flush({ sync: true }));
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas?.addEventListener(type, () => { drag = undefined; });
  node('build-reset')?.addEventListener('click', () => {
    Object.assign(view, { yaw: Math.PI / 4, pitch: Math.PI / 6, zoom: 1 });
    dirtyBuild = true; flush({ sync: true });
  });
  timeline?.addEventListener('wheel', event => {
    event.preventDefault(); memoryView.zoom = clamp(memoryView.zoom * (event.deltaY < 0 ? 1.5 : 1 / 1.5), 1, 128);
    dirtyMemory = true; schedule(() => flush({ sync: true }));
  }, { passive: false });
  let memoryDrag;
  timeline?.addEventListener('pointerdown', event => { memoryDrag = event.clientX; timeline.setPointerCapture?.(event.pointerId); });
  timeline?.addEventListener('pointermove', event => {
    if (memoryDrag == null) return;
    memoryView.offset += Math.round((event.clientX - memoryDrag) * memory.length / Math.max(1, timeline.width));
    memoryDrag = event.clientX;
    dirtyMemory = true; schedule(() => flush({ sync: true }));
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) timeline?.addEventListener(type, () => { memoryDrag = undefined; });
  node('memory-reset')?.addEventListener('click', () => {
    Object.assign(memoryView, { zoom: 1, offset: 0 });
    dirtyMemory = true; flush({ sync: true });
  });

  function reset({ paint = true } = {}) {
    epoch++; cancelFrame(); trouble = null;
    memory = []; memoryLines = []; voxels = []; pendingBuild = null;
    dirtyBuild = false; dirtyMemory = false; dirtySpend = false; pendingSpend = null;
    memoryView.offset = 0;
    node('build-summary').textContent = 'Unknown · no voxel projection received';
    onVoxels?.(voxels);
    applySpend(null);
    if (paint) { drawBuild(); drawMemory(); }
  }
  reset();
  return { ingest, flush, update, reset, cancel: cancelFrame, view, memoryView, get trouble() { return trouble; } };
}
