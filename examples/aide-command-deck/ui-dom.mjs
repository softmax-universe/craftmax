// Text-only DOM helpers and retained details state shared by the views.
// Pure source fragments: ui.mjs composes scripts in one browser IIFE.
// Browser names resolve in that shared scope, not in this server module.

export const domScript = String.raw`  const expanded = new Map(); const list = value => Array.isArray(value) ? value : []; const object = value => value && typeof value === 'object' ? value : {};
  const json = value => JSON.stringify(value === undefined ? 'unknown' : value, null, 2); const text = value => value === undefined || value === null || value === '' ? 'unknown' : typeof value === 'object' ? json(value) : String(value); const make = (tag, value, className) => {
  const node = document.createElement(tag); if (value !== undefined) node.textContent = text(value); if (className) node.className = className;
return node; };
`;

export const detailsScript = String.raw`function rememberDetails(target) {
  for (const node of target.querySelectorAll('details[data-key]')) expanded.set(node.dataset.key, node.open); while (expanded.size > LIMIT * 8) expanded.delete(expanded.keys().next().value); }
  function details(title, value, key) { const node = make('details'); if (key !== undefined) { node.dataset.key = String(key); node.open = expanded.get(String(key)) === true; }
  node.append(make('summary', title), make('pre', json(value))); return node; }
  function empty(target, message) { target.replaceChildren(make('p', message, 'empty')); } function age(ms) { if (ms === null || !Number.isFinite(ms)) return 'unknown';
  return Math.floor(Math.max(0, ms) / 1000) + 's'; } function time(value) {
  if (value === undefined || value === null) return 'time unknown'; const date = new Date(value); return Number.isNaN(date.getTime()) ? text(value) : date.toLocaleTimeString();
  } function fields(target, values, definition) { target.replaceChildren();
  for (const [label, value] of values) { target.append(make(definition ? 'dt' : 'span', label), make(definition ? 'dd' : 'div', text(value))); }
  } `;
