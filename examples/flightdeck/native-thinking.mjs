// Presentation-only turn lifetimes. Old settlements cannot clear newer work.
export function nativeThinking({hudFor, sidecar, selected, refresh}) {
  const turns = new Map();
  const project = () => {
    const body = selected();
    if (turns.get(body)?.size && !['working','snag','revising','done'].includes(sidecar.view?.presence?.mood) && !sidecar.view?.status?.watchdog) sidecar.emit('presence.update', {
      body, mood:'thinking', label:'💭 Thinking…', detail:'', milestoneText:null,
    });
  };
  const clear = body => {
    if (!turns.delete(body)) return;
    void hudFor(body)?.thinking?.(false);
    refresh();
  };
  const begin = body => {
    const token = {}, set = turns.get(body) ?? new Set();
    if (!set.size) void hudFor(body)?.thinking?.(true);
    set.add(token); turns.set(body,set); refresh(); project();
    return () => {
      if (turns.get(body) !== set || !set.delete(token)) return;
      if (!set.size) clear(body);
    };
  };
  return {begin, clear, project, hide: body => { void hudFor(body)?.thinking?.(false); }, resume: body => { if (turns.get(body)?.size) void hudFor(body)?.thinking?.(true); }, active: body => !!turns.get(body)?.size, async run(body, work) {
    const end = begin(body);
    try { return await work(); } finally { end(); }
  }, close() { for (const body of turns.keys()) clear(body); }};
}
