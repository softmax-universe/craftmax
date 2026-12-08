// Trusted host seam. Never expose delegation/admit as model-selected arguments.
// Snapshot the emitted effect; verify current exact reducer authority at the
// transport's final socket admission (after pacing/log/text hooks).
export function dispatchInstruction(runtime, transport, emitted) {
  const action=structuredClone(emitted);
  if (!action.kind.startsWith('mc.') || !runtime.dispatchable(action)) return Promise.resolve(null);
  return transport.act(action.kind,action.body,action.payload,{
    id:action.correlation_id,
    ...(action.delegation ? {delegation:action.delegation} : {}),
    admit:()=>runtime.dispatchable(action),
  });
}
