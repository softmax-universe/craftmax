// Text-only DOM helpers and retained details state shared by the views.
// Pure source fragments: ui.mjs composes scripts in one browser IIFE.
// Browser names resolve in that shared scope, not in this server module.

export const domScript = String.raw`  const expanded = new Map(); const list = value => Array.isArray(value) ? value : []; const object = value => value && typeof value === 'object' ? value : {};
  const json = value => JSON.stringify(value === undefined ? null : value, null, 2);
  const text = value => value === undefined || value === null || value === '' ? '—' : typeof value === 'boolean' ? (value ? 'yes' : 'no') :
    Array.isArray(value) ? value.length + (value.length === 1 ? ' item' : ' items') :
    typeof value === 'object' ? Object.keys(value).length + (Object.keys(value).length === 1 ? ' field' : ' fields') : String(value);
  const make = (tag, value, className) => {
    const node = document.createElement(tag); if (value !== undefined) node.textContent = text(value); if (className) node.className = className;
    return node;
  };
  const statusTone = status => /failed|refused|rejected|stuck|error|deadline|timed_out|snag/.test(status ?? '') ? 'error' :
    /done|completed|succeeded|celebrat/.test(status ?? '') ? 'success' : /thinking|revising/.test(status ?? '') ? 'thinking' :
    /listening/.test(status ?? '') ? 'listening' : 'working';
  function feedMark(icon,label) { const node = make('span',icon,'feed-icon'); node.setAttribute('aria-label',label); return node; }
  const milliseconds = value => !Number.isFinite(value) ? '—' : value > 0 && value < 1 ? '<1ms' : Math.round(value) + 'ms';
  function copyJSON(value) {
    const button = make('button','Copy JSON','copy-json'); button.type = 'button';
    button.setAttribute('aria-label','Copy JSON'); button.setAttribute('aria-live','polite');
    button.addEventListener('click',async () => {
      try { await navigator.clipboard.writeText(json(value)); button.textContent = 'Copied'; }
      catch (_) { button.textContent = 'Copy failed'; }
      setTimeout(() => { button.textContent = 'Copy JSON'; },1500);
    });
    return button;
  }
  function structured(value, key = '') {
    // Tool results may arrive as serialized objects; never display their JSON syntax.
    if (typeof value === 'string' && /^\s*[\[{]/.test(value)) {
      try { const parsed = JSON.parse(value); if (parsed && typeof parsed === 'object') value = parsed; } catch (_) {}
    }
    if (!value || typeof value !== 'object') return make('span',
      typeof value === 'number' && /(?:^|_)ms$/.test(key) ? milliseconds(value) : text(value),'structured-scalar');
    // Absent (null/undefined) fields are omitted, never rendered as a placeholder value.
    const entries = Object.entries(value).filter(([,item]) => Array.isArray(value) || (item !== undefined && item !== null));
    if (!entries.length) return make('span',Array.isArray(value) ? 'No items' : 'No fields','muted');
    if (key === 'blocks' && Array.isArray(value) && value.every(item => item && typeof item === 'object' && typeof (item.block ?? item.type) === 'string')) {
      const groups = new Map(), root = make('div',undefined,'block-evidence');
      for (const item of value) { const type = item.block ?? item.type; if (!groups.has(type)) groups.set(type,[]); groups.get(type).push(item); }
      for (const [type,items] of groups) {
        const group = make('details'); group.append(make('summary',type + ' × ' + items.length));
        const chips = make('div',undefined,'coordinate-chips');
        for (const item of items) {
          const pos = item.pos ?? item.position ?? item;
          const chip = make('details',undefined,'coordinate-chip');
          chip.append(make('summary',[pos.x,pos.y,pos.z].every(Number.isFinite) ? [pos.x,pos.y,pos.z].join(' / ') : 'Block details'),structured(item));
          chips.append(chip);
        }
        group.append(chips); root.append(group);
      }
      return root;
    }
    const array = Array.isArray(value), root = make(array ? 'ol' : 'dl',undefined,'structured');
    for (const [label,item] of entries) {
      const cell = make(array ? 'li' : 'dd');
      if (!array) root.append(make('dt',label.replace(/_/g,' ')));
      if (item && typeof item === 'object' && Object.values(item).some(child => child && typeof child === 'object') && label !== 'blocks') {
        const nested = make('details'); nested.append(make('summary',text(item)));
        // Lazy recursion keeps large receipts compact and avoids deep eager DOM trees.
        nested.addEventListener('toggle',() => {
          if (nested.open && nested.children.length === 1) nested.append(structured(item,label));
        });
        cell.append(nested);
      } else cell.append(structured(item,label));
      root.append(cell);
    }
    return root;
  }
  function inspection(value) {
    const root = make('div',undefined,'inspection'); root.append(copyJSON(value),structured(value)); return root;
  }
`;

export const detailsScript = String.raw`function rememberDetails(target) {
  for (const node of target.querySelectorAll('details[data-key]')) expanded.set(node.dataset.key, node.open); while (expanded.size > LIMIT * 8) expanded.delete(expanded.keys().next().value); }
  function details(title, value, key) { const node = make('details'); if (key !== undefined) { node.dataset.key = String(key); node.open = expanded.get(String(key)) === true; }
  node.append(make('summary', title), inspection(value)); return node; }
  function empty(target, message) { target.replaceChildren(make('p', message, 'empty')); } function age(ms) { if (ms === null || !Number.isFinite(ms)) return '—';
  return Math.floor(Math.max(0, ms) / 1000) + 's'; } function time(value) {
  if (value === undefined || value === null) return '—'; const date = new Date(value); return Number.isNaN(date.getTime()) ? text(value) : date.toLocaleTimeString();
  } function fields(target, values, definition) { target.replaceChildren();
  for (const [label, value] of values) { if (value === undefined || value === null || value === '') continue; const cell = make(definition ? 'dd' : 'div'); cell.append(structured(value,label)); target.append(make(definition ? 'dt' : 'span', label),cell); }
  } `;
