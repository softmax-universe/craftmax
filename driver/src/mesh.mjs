// @ts-check
// Driver-side routing only: one schema-validating connection per mesh server.
// Never replay an uncertain task. A crossing result requires a fresh next task.
export class MeshRoutes {
  constructor() { this.routes = new Map(); }
  observe(server, message) {
    const { method, params } = message;
    if (!params?.body) return;
    if (method === 'body.appeared' || method === 'body.arrived') this.routes.set(params.body, server);
    else if ((method === 'body.departed' || method === 'body.gone') && this.routes.get(params.body) === server)
      this.routes.delete(params.body); // a delayed old departure cannot erase a newer arrival
  }
  server(body) {
    const server = this.routes.get(body);
    if (!server) throw new Error(`no current route for ${body}`);
    return server;
  }
  act(connections, op, body, args = {}, options = {}) {
    const connection = connections.get(this.server(body));
    if (!connection) throw new Error('route has no live connection');
    return connection.act(op, body, args, options);
  }
}
