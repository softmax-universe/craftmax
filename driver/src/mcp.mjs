// @ts-check
// Tools are projections of the action schemas, not a second operation registry.
import Ajv2020Module from 'ajv/dist/2020.js';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { schemas, opNames, actionSchema } from './schema.mjs';

const Ajv2020 = /** @type {typeof import('ajv/dist/2020.js').Ajv2020} */ (Ajv2020Module.default ?? Ajv2020Module);
const ajv = new Ajv2020({ strict: false, allErrors: true });
// Same model-facing authoring surface as AIDE. Lease custody and cleanup stay
// on trusted session/connector paths, not tools supplied to a model.
const previewAuthoringOps = Object.freeze(['show', 'begin', 'append', 'commit', 'status']);

// MCP clients must not need access to our filesystem or schema URLs. Inline refs
// (including nested constraints) relative to the containing schema's canonical ID.
export function inlineSchema(value, base, registry = schemas) {
  if (Array.isArray(value)) return value.map(v => inlineSchema(v, base, registry));
  if (!value || typeof value !== 'object') return value;
  if (value.$ref) {
    const url = new URL(value.$ref, base);
    const documentId = url.href.split('#')[0];
    const document = [...registry.values()].find(s => s.$id === documentId);
    if (!document) throw new Error(`unresolved schema ${documentId}`);
    const target = url.hash.slice(1).split('/').slice(1).reduce((v, part) => v[decodeURIComponent(part).replace(/~1/g, '/').replace(/~0/g, '~')], document);
    const { $ref, ...siblings } = value;
    return { ...inlineSchema(target, documentId, registry), ...inlineSchema(siblings, base, registry) };
  }
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, inlineSchema(v, base, registry)]));
}

export function actionTools(names = opNames(), lookup = actionSchema) {
  return names.map(op => {
    const schema = lookup(op);
    const args = inlineSchema(schema.properties.args, schema.$id);
    if (op === 'mc.preview') {
      args.properties.op.enum = [...previewAuthoringOps];
      args.oneOf = args.oneOf.filter(branch => previewAuthoringOps.includes(branch.properties.op.const));
      for (const key of ['approval', 'digest', 'lease']) delete args.properties[key];
    }
    const envelope={
      body: { ...inlineSchema(schema.properties.body, schema.$id), description: 'Helper ID; optional only when exactly one helper is available.' },
      deadline_s: { ...inlineSchema(schema.properties.deadline_s, schema.$id), default: 10 },
    };
    // Discriminated root object unions still need body/deadline accepted by
    // each closed branch. Do not loosen additionalProperties or nested terms.
    const extend=value=>{
      if ('body' in (value.properties??{}) || 'deadline_s' in (value.properties??{})) throw new Error(`reserved MCP argument in ${op}`);
      return {...value,type:'object',properties:{...value.properties,...envelope},
        ...(value.oneOf?{oneOf:value.oneOf.map(extend)}:{})};
    };
    return { name: op.replaceAll('.', '_'), description: schema.description ?? op, inputSchema: extend(args) };
  });
}
const observationTools = [
  { name: 'helpers', description: 'Available helpers, their capabilities, and last mc.state.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false } },
  { name: 'events', description: 'Read retained events after cursor (default 0). Return the new cursor, and truncated=true if older events were lost. Optional op filter; waits for the first matching event.',
    inputSchema: { type: 'object', additionalProperties: false, properties: {
      cursor: { type: 'integer', minimum: 0 }, op: { type: 'string', minLength: 1 },
      wait_s: { type: 'number', minimum: 0, maximum: 60 } } } },
];

export function createMcpServer(session) {
  const generated = actionTools();
  const mapping = new Map(opNames().map((op, i) => [generated[i].name, op]));
  if (mapping.size !== generated.length) throw new Error('MCP tool name collision');
  const tools = [...generated, ...observationTools];
  const validators = new Map(tools.map(tool => [tool.name, ajv.compile(tool.inputSchema)]));
  const server = new Server({ name: 'craftmax', version: '0.1.0' }, { capabilities: { tools: {} } });
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools }));
  server.setRequestHandler(CallToolRequestSchema, async request => {
    const { name, arguments: input = {} } = request.params;
    const validate = validators.get(name);
    if (!validate) return failure(`unknown tool ${name}`);
    // Enforce custody independently of discovery/schema validation: a caller
    // may invoke a tool directly without ever requesting the advertised schema.
    if (mapping.get(name) === 'mc.preview' && (typeof input.op !== 'string' || !previewAuthoringOps.includes(input.op)))
      return failure('preview operation is not available to model-facing tools');
    if (!validate(input)) return failure(`invalid tool arguments: ${ajv.errorsText(validate.errors)}`);
    try {
      session.check();
      let result;
      if (name === 'helpers') result = { helpers: [...session.helpers.values()] };
      else if (name === 'events') result = await session.events(input);
      else {
        const { body, deadline_s = 10, ...args } = input;
        result = await session.act(mapping.get(name), body, args, deadline_s);
      }
      // Refusals are successful tool exchanges: inspect the adapter's status/code.
      return { content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: result };
    } catch (error) { return failure(error.message); }
  });
  return server;
}
const failure = text => ({ isError: true, content: [{ type: 'text', text }] });
