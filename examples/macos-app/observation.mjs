// Observations from the existing authenticated Connector only. Never dial a
// second adapter connection or substitute an environment world/version label.
export function workspaceObservation(connector, route, state) {
  const transport = connector.servers?.get(route?.server);
  if (!route || !transport?.ready || transport.draining || route.generation !== transport.generation) return null;
  const hello = transport.hello;
  const world = state?.data?.world_id;
  if (!hello?.extensions?.includes('world_identity_v1') || !hello?.session || !hello.version || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(world ?? '')) return null;
  return {world, version: hello.version, session: hello.session, server: hello.server};
}
