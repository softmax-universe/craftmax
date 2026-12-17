#!/usr/bin/env node
// Source-only declarations. Numeric bounds, patterns and semantic constraints stay
// in the runtime validator; unsupported schema constructs fail generation closed.
import {readFileSync, writeFileSync, readdirSync, existsSync} from 'node:fs';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {resolve, dirname} from 'node:path';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const spec = new URL('../../spec/v0.1/', import.meta.url);
const quote = JSON.stringify;
const union = values => values.length ? values.join(' | ') : 'never';

const sourceRules = new URL('../../minds/reply-filter/rules.json', import.meta.url);
const defaultRules = existsSync(sourceRules) ? sourceRules : new URL('../vendor/reply-filter/rules.json', import.meta.url);

export function generateTypes(specDir = spec, rulesFile = defaultRules) {
  const base = specDir instanceof URL ? specDir : pathToFileURL(resolve(specDir) + '/');
  const cache = new Map();
  function load(url) {
    const file = new URL(url, base); file.hash = '';
    if (!file.href.startsWith(base.href)) throw Error(`reference outside spec: ${url}`);
    if (!cache.has(file.href)) cache.set(file.href, JSON.parse(readFileSync(file, 'utf8')));
    return cache.get(file.href);
  }
  function refSchema(ref, file) {
    const url = new URL(ref, file), hash = url.hash.slice(1); url.hash = '';
    let node = load(url);
    for (const key of hash ? decodeURIComponent(hash).slice(1).split('/') : []) {
      node = node?.[key.replaceAll('~1', '/').replaceAll('~0', '~')];
    }
    if (node === undefined) throw Error(`unresolved ref: ${ref}`);
    return [node, url];
  }
  const annotations = new Set(['$schema','$id','$comment','$defs','title','description','default','examples',
    'minimum','maximum','exclusiveMinimum','exclusiveMaximum','minLength','maxLength','pattern',
    'minItems','maxItems','uniqueItems','minProperties','maxProperties','propertyNames']);
  function refine(parent, child) {
    // Refinement intersects schemas: false forbids, true adds no constraint.
    if (parent === false || child === false) return false;
    if (parent === true) return child;
    if (child === true) return parent;
    const merged = {...parent, ...child};
    if (parent.required || child.required) merged.required = [...new Set([...(parent.required ?? []), ...(child.required ?? [])])];
    if (parent.properties || child.properties) {
      merged.properties = {...parent.properties};
      for (const [key, value] of Object.entries(child.properties ?? {})) merged.properties[key] = refine(parent.properties?.[key] ?? {}, value);
    }
    return merged;
  }
  function type(s, file) {
    if (s === true) return 'unknown';
    if (s === false) return 'never';
    for (const key of Object.keys(s)) {
      if (!annotations.has(key) && !['$ref','const','enum','type','properties','required','additionalProperties','items','oneOf','anyOf','allOf','not'].includes(key))
        throw Error(`unsupported schema keyword ${key} in ${file}`);
    }
    if (s.$ref) {
      const [node, target] = refSchema(s.$ref, file);
      const siblings = Object.fromEntries(Object.entries(s).filter(([k]) => k !== '$ref' && !annotations.has(k)));
      return Object.keys(siblings).length ? `(${type(node, target)} & ${type(siblings, file)})` : type(node, target);
    }
    // These spec variants refine inherited properties/required and prohibit
    // other variant fields. Merge before rendering to retain discrimination.
    if (s.oneOf || s.anyOf || s.allOf) {
      const key = s.oneOf ? 'oneOf' : s.anyOf ? 'anyOf' : 'allOf';
      const rest = {...s}; delete rest[key];
      const variants = s[key].map(branch => {
        if ((rest.properties || rest.type === 'object') && (branch.properties || branch.required || branch.not)) {
          return type(refine(rest, branch), file);
        }
        const a = type(rest, file), b = type(branch, file);
        return a === 'unknown' ? b : `(${a} & ${b})`;
      });
      return `(${variants.join(key === 'allOf' ? ' & ' : ' | ')})`;
    }
    if (s.not && !(s.properties || s.type === 'object')) throw Error(`unsupported not in ${file}`);
    if ('const' in s) return quote(s.const);
    if (s.enum) return union(s.enum.map(quote));
    if (Array.isArray(s.type)) return union(s.type.map(t => type({...s, type:t}, file)));
    if (s.type === 'null') return 'null';
    if (s.type === 'string' || s.type === 'boolean') return s.type;
    if (s.type === 'integer' || s.type === 'number') return 'number';
    if (s.type === 'array') return `Array<${type(s.items ?? {}, file)}>`;
    if (s.type === 'object' || s.properties || s.required) {
      const required = new Set(s.required ?? []);
      const forbidden = new Set();
      if (s.not) {
        const branches = s.not.anyOf ?? [s.not];
        for (const b of branches) {
          if (b.required?.length !== 1) throw Error(`unsupported compound not in ${file}`);
          forbidden.add(b.required[0]);
        }
      }
      const fields = Object.entries(s.properties ?? {}).sort(([a],[b]) => a.localeCompare(b, 'en')).map(([name, value]) =>
        `${quote(name)}${required.has(name) ? '' : '?'}: ${forbidden.has(name) ? 'never' : type(value, file)};`);
      for (const name of forbidden) if (!(name in (s.properties ?? {}))) fields.push(`${quote(name)}?: never;`);
      if (s.additionalProperties !== false) {
        const value = type(s.additionalProperties ?? {}, file);
        fields.push(`[key: string]: ${value};`);
      }
      return fields.length ? `{ ${fields.join(' ')} }` : 'Record<string, never>';
    }
    return 'unknown';
  }
  const index = load('index.json'), codes = load(index.codes);
  load('defs.json');
  const render = (s, f) => type(s, new URL(f, base));
  const map = (name, entries) => `export interface ${name} {\n${entries.map(([k,v]) => `  ${quote(k)}: ${v};`).join('\n')}\n}\n`;
  const ops = Object.entries(index.ops).sort(([a],[b]) => a.localeCompare(b, 'en'));
  const events = Object.entries(index.events).sort(([a],[b]) => a.localeCompare(b, 'en'));
  // Catch unindexed additions rather than silently omitting new wire methods.
  for (const [dir, entries] of [['ops',ops], ['events',events]]) {
    const files = readdirSync(new URL(`${dir}/`,base)).filter(n => n.endsWith('.json')).sort();
    if (JSON.stringify(files) !== JSON.stringify(entries.map(([,v]) => v.file.split('/').at(-1)).sort())) throw Error(`index/${dir} mismatch`);
  }
  const rules = existsSync(rulesFile) ? JSON.parse(readFileSync(rulesFile,'utf8')).surfaces : null;
  const labels = rules?.menuLabels ?? {};
  const approved = rules ? [
    `export type ApprovedMenuTitle = ${union(rules.menuTitles.map(quote))};`,
    map('ApprovedMenuLabels', Object.entries(labels).map(([job,label]) => [job,union((Array.isArray(label) ? label : [label]).map(quote))])),
    'export type ApprovedMenuJob = keyof ApprovedMenuLabels;',
    'export type ApprovedMenuItem = { [J in ApprovedMenuJob]: Omit<WireMenuItem, "job" | "label"> & { job: J; label: ApprovedMenuLabels[J] } }[ApprovedMenuJob];',
    'type WireMenuItem = WireMenuArgs["items"][number];',
  ] : ['export type ApprovedMenuTitle = string;', 'export type ApprovedMenuJob = string;', 'export type ApprovedMenuLabels = Record<string, string>;'];
  const args = ops.map(([op,{file}]) => [op, render(load(file).properties.args,file)]);
  const menu = args.find(([op]) => op === 'menu.open');
  const lines = ['// Generated by driver/bin/gen-types.mjs; do not edit.',
    '// Runtime schemas still enforce bounds, patterns and semantic constraints.\n',
    ...approved,
    ...(rules && menu ? [`type WireMenuArgs = ${menu[1]};`] : []),
    map('OpArgsMap',args.map(([op,t]) => [op,rules && op === 'menu.open' ? 'Omit<WireMenuArgs, "title" | "items"> & { title: ApprovedMenuTitle; items: ApprovedMenuItem[] }' : t])),
    map('OpDoneEvidenceMap',ops.map(([op,{file}]) => [op,render(load(file).$defs.done.properties.evidence,file)])),
    map('OpDoneCodeMap',ops.map(([op]) => [op,quote(codes.done_code_by_op[op])])),
    `type ResultEvidence = ${render(load(index.result).properties.evidence,index.result)};`,
    'export type OpResult<K extends keyof OpArgsMap> = K extends keyof OpArgsMap ?',
    '  | { status: "done"; code: OpDoneCodeMap[K]; note: string; evidence: OpDoneEvidenceMap[K] }',
    ...Object.entries(codes.status).filter(([status]) => status !== 'done').map(([status,list]) => `  | { status: ${quote(status)}; code: ${union(list.map(quote))}; note: string; evidence: ResultEvidence }`),
    '  : never;\n',
    `export type HelloParams = ${render(load(index.hello.params),index.hello.params)};`,
    `export type HelloResult = ${render(load(index.hello.result),index.hello.result)};`,
    map('EventDataMap', events.map(([name,{file}]) => [name,render(load(file).properties.data ?? load(file),file)])),
    map('EventParamsMap', events.map(([name,{file}]) => [name,render(load(file),file)])),
    'export type WireEvent<K extends keyof EventDataMap = keyof EventDataMap> = { [E in K]: { jsonrpc: "2.0"; method: E; params: EventParamsMap[E] } }[K];',
    `export type WireErrorResponse = ${render(load('jsonrpc/error.json'),'jsonrpc/error.json')};`,
    'export type OpResponse<K extends keyof OpArgsMap> = { jsonrpc: "2.0"; id: string | number; result: OpResult<K>; error?: never } | (WireErrorResponse & { result?: never });',
  ];
  return lines.join('\n') + '\n';
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const output = generateTypes();
  if (process.argv.includes('--stdout')) process.stdout.write(output);
  else if (process.argv.includes('--check')) {
    if (readFileSync(resolve(root,'driver/src/protocol.d.ts'),'utf8') !== output ||
        (existsSync(resolve(root,'sdk/js/src/protocol.d.ts')) && readFileSync(resolve(root,'sdk/js/src/protocol.d.ts'),'utf8') !== output)) throw Error('protocol.d.ts is stale; run npm --prefix driver run gen:types');
  } else {
    writeFileSync(resolve(root,'driver/src/protocol.d.ts'),output);
    if (existsSync(resolve(root,'sdk/js/src'))) writeFileSync(resolve(root,'sdk/js/src/protocol.d.ts'),output);
  }
}
