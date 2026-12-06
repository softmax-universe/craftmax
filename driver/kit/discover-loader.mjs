// Inventory only: resolve test registration to a recorder, never run test bodies.
export async function resolve(specifier, context, next) {
  if (specifier === 'node:test' && /\/conformance\/[^/]+\.test\.mjs$/.test(context.parentURL ?? '')) {
    return {url: 'data:text/javascript,' + encodeURIComponent(`
      export function test(name) { console.log(JSON.stringify({check:name})); }
      export function after() {}
    `), shortCircuit:true};
  }
  return next(specifier, context);
}
