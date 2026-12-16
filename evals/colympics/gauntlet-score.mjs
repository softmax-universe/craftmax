// Offline projection of Combat.java at coworld-minecraft@736906bc661d367a6406601f13cbae9d678f955e.
// Authority is supplied by the recorder, never inferred from a final entity list.
export const GAUNTLET_LIMITS = Object.freeze({ players: 4, level: 3, age: 1201, events: 4096 });

function need(ok, why) {
  if (!ok) throw new TypeError(`Invalid gauntlet evidence: ${why}`);
}
function id(value) {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(value);
}

export function gauntletMobTypes(level) {
  need(Number.isInteger(level) && level >= 1 && level <= 3, 'level');
  return Array.from({ length: level + 1 }, (_, i) =>
    i === level && level >= 2 ? 'HUSK' : i % 3 === 1 ? 'SKELETON' : 'ZOMBIE');
}

/** Trusted context and complete ordered recorder events; not player-submitted claims. */
export function scoreGauntletWave(context, events) {
  need(context && id(context.waveId), 'wave identity');
  const { waveId, level, roster, mobs } = context;
  const types = gauntletMobTypes(level);
  need(Array.isArray(roster) && roster.length >= 1 && roster.length <= 4 &&
    roster.every(id) && new Set(roster).size === roster.length, 'trusted roster');
  need(Array.isArray(mobs) && mobs.length === types.length &&
    mobs.every((m, i) => m && id(m.id) && m.type === types[i]) &&
    new Set(mobs.map(m => m.id)).size === mobs.length &&
    mobs.every(m => !roster.includes(m.id)), 'identified spawn manifest');
  need(Array.isArray(events) && events.length <= GAUNTLET_LIMITS.events, 'bounded history');
  const actors = Object.fromEntries(roster.map(p => [p, {
    status: 'active', knockdowns: 0, soloRecoveries: 0, kills: 0, revives: 0,
    waveXp: 0, stake: 0, lossReason: null,
  }]));
  const dead = new Set();
  let age = 0;
  let status = 'incomplete';
  let reason = 'missing terminal history';
  let terminalAge = null;
  const active = () => roster.filter(p => actors[p].status !== 'lost');
  const lose = (p, why) => {
    actors[p].status = 'lost';
    actors[p].lossReason = why;
    if (active().length === 0) {
      status = 'lost'; reason = why; terminalAge = age;
    }
  };
  for (let i = 0; i < events.length; i++) {
    const e = events[i];
    need(e && e.waveId === waveId && e.seq === i + 1, 'wave/sequence or missing prefix');
    need(status === 'incomplete', 'events after terminal');
    need(Number.isInteger(e.age) && e.age >= 0 && e.age <= GAUNTLET_LIMITS.age, 'age');
    if (e.type === 'tick') {
      need(e.age === age + 1, 'missing or reordered tick');
      age = e.age;
      // Combat.tick checks actual identified deaths BEFORE the strict >1200 deadline.
      if (dead.size === mobs.length) {
        for (const p of active()) {
          actors[p].status = 'cleared'; actors[p].waveXp = 1; actors[p].stake = level;
        }
        status = 'cleared'; reason = 'wave cleared'; terminalAge = age;
      } else if (age > 1200) {
        for (const p of active()) lose(p, 'unfinished wave');
      }
      continue;
    }
    need(e.age === age, 'event age must follow current tick');
    if (e.type === 'mob_death' || e.type === 'mob_despawn') {
      need(id(e.mobId), 'mob identity');
      need(e.killer === undefined || e.killer === null || id(e.killer), 'killer identity');
      if (!mobs.some(m => m.id === e.mobId)) continue; // Foreign mobs never satisfy this wave.
      need(!dead.has(e.mobId), 'duplicate death or despawn after death');
      if (e.type === 'mob_despawn') continue; // Entity absence is not Entity.isDead().
      dead.add(e.mobId);
      // A foreign/environmental death still satisfies isDead, but earns no actor credit.
      if (roster.includes(e.killer) && actors[e.killer].status !== 'lost')
        actors[e.killer].kills++;
    } else if (e.type === 'knockdown') {
      need(roster.includes(e.actor), 'knockdown actor');
      const a = actors[e.actor];
      need(a.status !== 'lost', 'knockdown after actor exit');
      if (a.status === 'down') continue; // Combat.death ignores repeated damage while down.
      if (++a.knockdowns >= 2) lose(e.actor, 'knocked out');
      else if (active().length === 1) a.soloRecoveries++;
      else {
        a.status = 'down';
        if (active().every(p => actors[p].status === 'down'))
          for (const p of active()) lose(p, 'whole team down');
      }
    } else if (e.type === 'revive') {
      need(roster.includes(e.actor) && roster.includes(e.target), 'revival actors');
      need(e.actor !== e.target && actors[e.actor].status === 'active' &&
        actors[e.target].status === 'down', 'revival requires standing active teammate');
      // Recorder must witness the red-block interaction, not merely a health snapshot.
      need(e.x === 4 + roster.indexOf(e.target) && e.y === 0 && e.z === 4, 'revival block');
      actors[e.target].status = 'active'; actors[e.actor].revives++;
    } else {
      need(false, 'unknown event type');
    }
  }
  return { evidence: 'offline', waveId, level, status, reason, terminalAge, age,
    deadMobs: mobs.filter(m => dead.has(m.id)).map(m => m.id), actors };
}
