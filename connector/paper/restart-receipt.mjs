// Fixture-only fault rule. Install synchronously after act() logs its request ID,
// before yielding to incoming frames; never match an unbound ID to a notification.
export function holdRestartReceipt(proxy, id) {
  if (typeof id !== 'string' || !id.length) throw new Error('restart receipt ID must be bound');
  proxy.rules.push({ direction: 'down', action: 'hold', key: 'restart-receipt', id });
}
