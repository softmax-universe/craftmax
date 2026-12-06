// Preload with NODE_OPTIONS to guard npm ci and all test children as well.
const { syncBuiltinESMExports } = require('node:module');
const deny = () => { throw new Error('Networking disabled for T-MIND-modelport'); };
for (const [name, methods] of Object.entries({
  net: ['connect', 'createConnection', 'createServer'],
  tls: ['connect', 'createServer'],
  http: ['request', 'get', 'createServer'],
  https: ['request', 'get', 'createServer'],
  http2: ['connect', 'createServer', 'createSecureServer'],
  dgram: ['createSocket'],
  dns: ['lookup', 'resolve', 'resolve4', 'resolve6', 'reverse'],
})) {
  const module = require(`node:${name}`);
  for (const method of methods) module[method] = deny;
}
require('node:net').Socket.prototype.connect = deny;
require('node:dns').Resolver.prototype.resolve = deny;
for (const method of ['lookup', 'resolve', 'resolve4', 'resolve6', 'reverse']) require('node:dns').promises[method] = deny;
globalThis.fetch = deny;
globalThis.WebSocket = class { constructor() { deny(); } };
syncBuiltinESMExports();
