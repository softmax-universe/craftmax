// The pinned guard sends plain system messages directly to the restricted player.
// This is a refusal-only signal: silence NEVER grants permission or proves effects.
import { watchNativeBlocks } from './native-block-changes.mjs';
const rules = new Set(['frozen', 'human-block', 'human-container', 'rate-limit',
  'hazard-near-human', 'trap', 'no-harm', 'command', 'owner-only']);

export function attachGuard(bot, onRefusal, act, { messages = true } = {}) {
  let closed = false, replaced = false, corrected = false, confirmed = !['dig', 'place'].includes(act?.kind);
  const dimension = bot.game?.dimension;
  // Snapshot before body.start: Mineflayer applies inbound packets to its world
  // before this listener runs, and dig later predicts air locally. Neither is a
  // safe source for the original target once execution has started.
  let original = act?.expectedBlock;
  if (act?.kind === 'dig' && !original && bot.blockAt && bot.entity?.position) {
    const p = bot.entity.position;
    original = bot.blockAt(new p.constructor(act.x, act.y, act.z))?.name;
  }
  function blockChange(packet) {
    const p = packet.location;
    if (closed || replaced || !act || !['dig','place'].includes(act.kind) || !p || !['x', 'y', 'z'].every(k => p[k] === act[k])) return;
    if (bot.game?.dimension !== dimension) { replaced = true; onRefusal('target_changed'); return; }
    const name = bot.registry.blocksByStateId[packet.type]?.name;
    const air = ['air', 'cave_air', 'void_air'].includes(name);
    confirmed = act.kind === 'dig' ? air : name === act.block;
    corrected = !confirmed;
    if (act.kind === 'dig' && !air && original && name !== original) {
      // Refuse synchronously so the task port cancels the active dig before its
      // finish timer can break the replacement. Later air cannot undo refusal.
      replaced = true;
      onRefusal('target_changed');
    }
  }
  function message(text, position, json, sender) {
    // Player chat, whispers, action bars and signed/disguised player messages are
    // not guard callbacks. Never forward raw detail (which contains real names).
    if (!messages || closed || !['system','game_info'].includes(position) || sender != null || typeof text !== 'string') return;
    // Vanilla sends locked-container translations as an unsigned action bar.
    // Accept only that structured translation there, never action-bar text or
    // signed/disguised player chat claiming to be a protection callback.
    const raw=json?.json ?? json;

    if (raw?.translate==='container.isLocked' && ['view_container','take','store'].includes(act?.kind)) { onRefusal('container_locked'); return; }
    if (position !== 'system') return;
    const match = /^blocked: ([a-z-]+) [^\r\n]+$/.exec(text);
    if (match && rules.has(match[1])) onRefusal(match[1]);
  }
  const locked=packet=>{
    // 1.21.8 has a distinct action_bar packet which this pinned Mineflayer
    // version does not forward to messagestr. Decode only the exact structured
    // vanilla denial. No plain text, user name, or client inference is trusted.
    const text=packet.text;
    if(messages && !closed && ['view_container','take','store'].includes(act?.kind) &&
        text?.type==='compound' && text.value?.translate?.type==='string' &&
        text.value.translate.value==='container.isLocked') onRefusal('container_locked');
  };
  const respawn = () => {
    if (['dig','place'].includes(act?.kind)) { replaced = true; confirmed = false; onRefusal('target_changed'); }
  };
  bot.on('respawn', respawn);
  bot._client?.on('action_bar',locked);
  bot.on('messagestr', message);
  const unwatch=watchNativeBlocks(bot,blockChange);
  return {
    // Mineflayer dig mutates its own world to air BEFORE server acceptance.
    // Only an actual inbound target update can confirm guarded block effects.
    confirmed: () => !replaced && confirmed && bot.game?.dimension === dimension,
    rejected: () => corrected,
    close() { closed = true; bot.off('respawn', respawn); bot.off('messagestr', message); bot._client?.off('action_bar',locked); unwatch(); },
  };
}
