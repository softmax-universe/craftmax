// Explicit scripted-owner subset. Existing full Mineflayer fixtures are unchanged.
export async function joinScriptedOwner(options, client = process.env.OWNER_CLIENT ?? 'mineflayer') {
  if (client === 'azalea') {
    const { joinAzaleaOwner } = await import('./azalea-scripted-owner.mjs');
    return joinAzaleaOwner(options);
  }
  if (client !== 'mineflayer') throw new Error(`unsupported OWNER_CLIENT: ${client}`);
  const { joinOwner } = await import('../src/owner.mjs');
  const owner = await joinOwner(options);
  return {
    chat: async text => owner.bot.chat(text),
    look: (yaw, pitch) => owner.bot.look(Math.PI - yaw * Math.PI / 180, -pitch * Math.PI / 180, true),
    point: (x, y, z) => owner.bot.lookAt(new owner.bot.entity.position.constructor(x, y, z), true),
    async walk(direction, durationMs) {
      if (!['forward', 'backward', 'left', 'right'].includes(direction) ||
          !Number.isInteger(durationMs) || durationMs < 1 || durationMs > 5000) throw new Error('invalid walk');
      const control = direction === 'backward' ? 'back' : direction;
      owner.bot.setControlState(control, true);
      try { await new Promise(resolve => setTimeout(resolve, durationMs)); }
      finally { owner.bot.setControlState(control, false); }
    },
    async quit() { owner.quit(); },
  };
}
