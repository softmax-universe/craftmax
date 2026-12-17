// Strict JSON reader for persisted scorecards. Unlike JSON.parse it fails closed on
// duplicate object keys (compared after escape decoding) and on number literals that do
// not survive a double round-trip, so a value is never silently rounded or overwritten.
const NUM = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;

function decimal(text) {
  const m = /^(-?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(text);
  let digits = (m[2] + (m[3] ?? '')).replace(/^0+/, '');
  let exp = Number(m[4] ?? 0) - (m[3] ?? '').length;
  if (!digits) return '0';
  const trimmed = digits.replace(/0+$/, '');
  exp += digits.length - trimmed.length;
  digits = trimmed;
  return `${m[1]}${digits}e${exp}`;
}

export function parseStrictJson(text) {
  let i = 0;
  const fail = msg => { throw new Error(`invalid JSON at offset ${i}: ${msg}`); };
  const ws = () => { while (' \t\n\r'.includes(text[i]) && i < text.length) i++; };
  function value() {
    ws();
    const c = text[i];
    if (c === '{') return object();
    if (c === '[') return array();
    if (c === '"') return string();
    for (const [word, v] of [['true', true], ['false', false], ['null', null]]) {
      if (text.startsWith(word, i)) { i += word.length; return v; }
    }
    const m = /^-?[0-9][0-9.eE+-]*/.exec(text.slice(i));
    if (!m || !NUM.test(m[0])) return fail('unexpected token');
    i += m[0].length;
    const n = Number(m[0]);
    if (!Number.isFinite(n) || decimal(m[0]) !== decimal(String(n))) fail(`number ${m[0]} is not exactly representable`);
    return n;
  }
  function string() {
    const start = i++;
    while (i < text.length && text[i] !== '"') i += text[i] === '\\' ? 2 : 1;
    if (text[i] !== '"') fail('unterminated string');
    i++;
    try { return JSON.parse(text.slice(start, i)); } catch { return fail('bad string'); }
  }
  function array() {
    const out = [];
    i++; ws();
    if (text[i] === ']') { i++; return out; }
    for (;;) {
      out.push(value()); ws();
      if (text[i] === ',') { i++; continue; }
      if (text[i] === ']') { i++; return out; }
      return fail('expected , or ]');
    }
  }
  function object() {
    const out = {};
    i++; ws();
    if (text[i] === '}') { i++; return out; }
    for (;;) {
      ws();
      if (text[i] !== '"') return fail('expected key');
      const key = string();
      if (Object.hasOwn(out, key)) fail(`duplicate key ${JSON.stringify(key)}`);
      ws();
      if (text[i++] !== ':') return fail('expected :');
      Object.defineProperty(out, key, { value: value(), enumerable: true, writable: true, configurable: true });
      ws();
      if (text[i] === ',') { i++; continue; }
      if (text[i] === '}') { i++; return out; }
      return fail('expected , or }');
    }
  }
  const result = value();
  ws();
  if (i !== text.length) fail('trailing content');
  return result;
}
