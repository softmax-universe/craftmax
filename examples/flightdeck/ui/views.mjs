export function mountViews({ window = {}, document, scheduleFlush, onInspectBuild } = {}) {
  const node = id => document?.getElementById?.(id);
  const canBuildDom = typeof document?.createElement === 'function';
  const TABS = ['transcript', 'intentions', 'memory', 'coglets', 'errors'];
  const turns = [];
  const turnsByCorr = new Map();
  const memoryEntries = [];
  const clientErrors = [];
  const fencedHudTurns = new Set();
  let memoryCogletDetail = null;
  let deckState = { paused: false, pip_state: null, intentions: [], errors: [] };
  let livePtt = null;
  let currentVoxels = [];
  let activeTab = 'transcript';
  let memCat = 'all';
  let memQuery = '';
  let stickToBottom = true;
  let unackCounter = 0;

  const cleanText = raw => String(raw ?? '')
    .replace(/\bunknown\b/gi, 'unverified')
    .replace(/\bnot observed\b/gi, 'unobserved')
    .replace(/\bavailable\s*:\s*false\b/gi, 'unavailable')
    .replace(/\b(\d+)\.\d+\s*ms\b/gi, '$1 ms');

  const readPref = key => {
    try { return window?.localStorage?.getItem?.(key); } catch { return null; }
  };
  const savePref = (key, val) => {
    try { window?.localStorage?.setItem?.(key, val); } catch {}
  };

  const savedTab = readPref('craftmax.deck.view');
  if (TABS.includes(savedTab)) activeTab = savedTab;

  function selectTab(name, { focus = false } = {}) {
    if (!TABS.includes(name)) return;
    activeTab = name;
    savePref('craftmax.deck.view', name);
    for (const t of TABS) {
      const sel = t === name;
      const tab = node(`tab-${t}`);
      const panel = node(`panel-${t}`);
      tab?.setAttribute?.('aria-selected', String(sel));
      if (tab) tab.tabIndex = sel ? 0 : -1;
      if (panel) panel.hidden = !sel;
      if (sel && focus) tab?.focus?.();
    }
    if (name === 'transcript') {
      const feed = node('chat-feed');
      if (stickToBottom && Number.isFinite(feed?.scrollHeight)) feed.scrollTop = feed.scrollHeight;
    }
  }

  for (let i = 0; i < TABS.length; i++) {
    const t = TABS[i];
    const tab = node(`tab-${t}`);
    tab?.addEventListener?.('click', () => selectTab(t));
    tab?.addEventListener?.('keydown', e => {
      let next = null;
      if (e.key === 'ArrowRight') next = TABS[(i + 1) % TABS.length];
      else if (e.key === 'ArrowLeft') next = TABS[(i - 1 + TABS.length) % TABS.length];
      else if (e.key === 'Home') next = TABS[0];
      else if (e.key === 'End') next = TABS[TABS.length - 1];
      if (next) { e.preventDefault?.(); selectTab(next, { focus: true }); }
    });
  }
  selectTab(activeTab);

  node('open-intentions')?.addEventListener?.('click', () => selectTab('intentions'));

  const feedEl = node('chat-feed');
  feedEl?.addEventListener?.('scroll', () => {
    if (!Number.isFinite(feedEl?.scrollHeight)) return;
    const dist = feedEl.scrollHeight - feedEl.scrollTop - (feedEl.clientHeight || 0);
    stickToBottom = dist <= 56;
    const jump = node('jump-live');
    if (jump && stickToBottom) jump.hidden = true;
  });
  node('jump-live')?.addEventListener?.('click', () => {
    stickToBottom = true;
    const f = node('chat-feed');
    if (Number.isFinite(f?.scrollHeight)) f.scrollTop = f.scrollHeight;
    if (node('jump-live')) node('jump-live').hidden = true;
  });

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = String(text);
    return n;
  }

  function appendInline(parent, text) {
    const parts = String(text ?? '').split(/(`[^`]+`|\*\*[^*]+\*\*|\bmc\.[a-z0-9_]+\b)/g);
    for (const part of parts) {
      if (!part) continue;
      if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
        parent.append(el('code', '', part.slice(1, -1)));
      } else if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
        parent.append(el('strong', '', part.slice(2, -2)));
      } else if (part.startsWith('mc.')) {
        parent.append(el('code', 'mc-chip', part));
      } else {
        parent.append(document.createTextNode(part));
      }
    }
  }

  function renderMarkdown(container, text) {
    container.className = 'markdown';
    const lines = String(text ?? '').split(/\r?\n/);
    let list = null;
    for (const raw of lines) {
      const line = raw.trimEnd();
      const bullet = line.match(/^\s*[-*]\s+(.*)$/);
      if (bullet) {
        if (!list) { list = document.createElement('ul'); container.append(list); }
        const li = document.createElement('li');
        appendInline(li, bullet[1]);
        list.append(li);
      } else {
        list = null;
        if (!line.trim()) continue;
        const p = document.createElement('p');
        appendInline(p, line);
        container.append(p);
      }
    }
  }

  function parseArgs(raw) {
    if (!raw) return {};
    if (typeof raw === 'object') return raw;
    if (typeof raw === 'string') {
      try { return JSON.parse(raw) ?? {}; } catch { return {}; }
    }
    return {};
  }

  function humanizeAction(opRaw, argsObj) {
    const op = String(opRaw ?? 'action');
    const a = argsObj && typeof argsObj === 'object' ? argsObj : {};
    const hasXYZ = Number.isFinite(a.x) && Number.isFinite(a.y) && Number.isFinite(a.z);
    const coord = hasXYZ ? `(${Math.round(a.x)}, ${Math.round(a.y)}, ${Math.round(a.z)})` : '';
    const block = typeof a.block === 'string' ? a.block.replace(/^minecraft:/, '') : '';

    if (op === 'mc.goto' || op === 'goto') {
      return { kind: 'move', summary: coord ? `Fly to ${coord}` : 'Move to target', hasVoxels: false };
    }
    if (op === 'mc.follow' || op === 'follow' || op === 'follow_owner') {
      return { kind: 'move', summary: 'Follow you', hasVoxels: false };
    }
    if (op === 'mc.stop' || op === 'stop') {
      return { kind: 'move', summary: 'Stop movement', hasVoxels: false };
    }
    if (op === 'mc.place' || op === 'place') {
      return { kind: 'build', block: block || 'block', summary: `Place ${block || 'block'}${coord ? ` at ${coord}` : ''}`, hasVoxels: true };
    }
    if (op === 'mc.fill_area' || op === 'fill_area') {
      return { kind: 'build', block: block || 'blocks', summary: `Fill volume with ${block || 'blocks'}`, hasVoxels: true };
    }
    if (op === 'mc.dig' || op === 'dig' || op === 'mc.clear_area' || op === 'clear_area') {
      return { kind: 'dig', summary: coord ? `Clear blocks near ${coord}` : 'Clear target area', hasVoxels: false };
    }
    if (op === 'mc.query' || op === 'query') {
      return { kind: 'sense', summary: 'Scan surrounding terrain', hasVoxels: false };
    }
    if (op === 'mc.collect' || op === 'collect') {
      return { kind: 'sense', summary: 'Gather nearby drops', hasVoxels: false };
    }
    if (op === 'mc.spawn_entity' || op === 'spawn_entity') {
      const ent = String(a.entity ?? a.type ?? 'creature').replace(/^minecraft:/, '');
      return { kind: 'world', summary: `Spawn ${cleanText(ent)}`, hasVoxels: false };
    }
    if (op === 'actor.assign_program') {
      const prog = a.program;
      if (prog === 'follow_owner') return { kind: 'move', summary: 'Follow you continuously', hasVoxels: false };
      if (prog === 'build_plan') {
        const steps = Array.isArray(a.params?.steps) ? a.params.steps.length : 0;
        return { kind: 'build', summary: steps ? `Run ${steps}-step construction batch` : 'Run construction batch', hasVoxels: true };
      }
      if (prog === 'clear_area' || prog === 'level_area') {
        return { kind: 'dig', summary: prog === 'level_area' ? 'Level build site' : 'Clear build volume', hasVoxels: false };
      }
      return { kind: 'world', summary: `Run ${cleanText(prog || 'program')}`, hasVoxels: false };
    }
    return { kind: 'world', summary: cleanText(op.replace(/^mc\./, '')), hasVoxels: false };
  }

  function ensureTurn(corr, { createFresh = false } = {}) {
    if (corr && turnsByCorr.has(corr)) return turnsByCorr.get(corr);
    if (!createFresh && !corr && turns.length) return turns[turns.length - 1];
    const id = corr || `turn-${++unackCounter}`;
    const entry = {
      id,
      userText: '',
      steers: [],
      thoughts: [],
      actions: [],
      acks: [],
      replies: [],
      errors: [],
      status: 'working',
      phase: '',
      done: 0,
      total: 0,
      hasVoxels: false,
    };
    turns.push(entry);
    if (turns.length > 80) {
      const evicted = turns.shift();
      if (evicted?.id) turnsByCorr.delete(evicted.id);
    }
    if (corr) turnsByCorr.set(corr, entry);
    return entry;
  }

  function ingestTurnEvent(type, data) {
    const cap = data?.capability;
    const args = data?.args ?? {};
    const corr = typeof data?.correlation_id === 'string' && data.correlation_id
      ? data.correlation_id
      : (typeof args?.mission === 'string' && args.mission ? args.mission : '');

    if (type === 'voice.hud' && data?.scope === 'daemon_ui') {
      const norm = String(data.turn ?? '').replaceAll('-', '').toLowerCase();
      const st = data.state;
      if (st === 'clear' || st === 'final' || st === 'sent') {
        if (norm) {
          fencedHudTurns.add(norm);
          if (fencedHudTurns.size > 160) fencedHudTurns.delete(fencedHudTurns.values().next().value);
        }
        livePtt = null;
      } else if (['listening', 'partial', 'sending'].includes(st)) {
        if (!norm || !fencedHudTurns.has(norm)) {
          livePtt = { turn: norm, state: st, text: typeof data.text === 'string' && data.text.trim() ? data.text : 'Listening…' };
        }
      }
      return;
    }

    if (type === 'chat') {
      const txt = typeof data === 'string' ? data : data?.text;
      if (typeof txt !== 'string' || !txt.trim()) return;
      const isUser = typeof data === 'object' && data?.role === 'user';
      if (isUser) {
        if (data?.source === 'voice' || livePtt) livePtt = null;
        if (data?.kind === 'user.steer') {
          const t = ensureTurn(corr);
          t.steers.push(txt);
        } else {
          const t = ensureTurn(corr, { createFresh: true });
          t.userText = txt;
        }
      } else {
        const t = ensureTurn(corr);
        if (txt === "I'm checking that now.") {
          if (!t.acks.includes(txt)) t.acks.push(txt);
        } else if (t.replies[t.replies.length - 1] !== txt) {
          t.replies.push(txt);
        }
      }
      return;
    }

    if (type === 'action' && ['face.say', 'speech.speak_chunk'].includes(cap)) {
      const txt = args?.text;
      if (typeof txt !== 'string' || !txt.trim()) return;
      const t = ensureTurn(corr);
      if (txt === "I'm checking that now.") {
        if (!t.acks.includes(txt)) t.acks.push(txt);
      } else if (t.replies[t.replies.length - 1] !== txt) {
        t.replies.push(txt);
      }
      return;
    }

    if ((type === 'build-plan' || type === 'action') && cap === 'product.thought') {
      const goalTitle = typeof args.goal_title === 'string' ? args.goal_title.trim() : '';
      const text = typeof args.text === 'string' ? args.text.trim() : '';
      if (!goalTitle && !text) return;
      const t = ensureTurn(corr);
      const prev = t.thoughts[t.thoughts.length - 1];
      if (!prev || prev.text !== text || prev.goalTitle !== goalTitle) {
        t.thoughts.push({ goalTitle, text });
      }
      if (deckState.pip_state && typeof deckState.pip_state === 'object') {
        if (goalTitle) deckState.pip_state.goal = goalTitle;
        if (text) deckState.pip_state.intention = text;
      }
      return;
    }

    if ((type === 'build-plan' || type === 'action') && cap === 'product.report') {
      const t = ensureTurn(corr || (typeof args.intent === 'string' ? `intent:${args.intent}` : ''));
      if (!t.userText && typeof args.intent === 'string') {
        t.userText = args.intent.split('\nOwner adjustment')[0].split('\nAlso do this')[0].trim();
      }
      t.status = String(args.status ?? 'working');
      t.phase = String(args.progress?.phase ?? args.phase ?? t.status);
      if (Number.isFinite(args.progress?.done)) t.done = args.progress.done;
      if (Number.isFinite(args.progress?.total)) t.total = args.progress.total;
      if (['needs_help', 'refused', 'bounded', 'uncertain', 'failed'].includes(t.status)) {
        const msg = t.status === 'needs_help'
          ? 'Planner unavailable or needs owner clarification.'
          : t.status === 'refused'
            ? 'Plan rejected by native safety/skill validator.'
            : `Turn stopped (${cleanText(t.status)}).`;
        if (!t.errors.includes(msg)) t.errors.push(msg);
      }
      if (deckState.pip_state && typeof deckState.pip_state === 'object') {
        const ps = deckState.pip_state;
        const busy = ['planning', 'working', 'steering'].includes(t.status);
        ps.busy = busy;
        ps.status = t.status;
        ps.active_correlation = busy ? (corr || ps.active_correlation || '') : '';
        if (!busy) ps.doing_now = '';
        ps.progress = {
          ...(ps.progress ?? {}),
          phase: t.phase,
          done: t.done,
          total: Math.max(1, t.total),
        };
      }
      return;
    }

    if ((type === 'build-plan' || type === 'action') && (cap === 'minecraft.act' || cap === 'actor.assign_program' || args.op || args.skill)) {
      const op = args.op ?? args.skill ?? cap;
      const parsed = args.parsed_args ?? parseArgs(args.args_json ?? args.args ?? args);
      const human = humanizeAction(op, parsed);
      const t = ensureTurn(corr);
      t.actions.push(human);
      if (human.hasVoxels) t.hasVoxels = true;
    }
  }

  function effectivePipState() {
    if (deckState.pip_state && typeof deckState.pip_state === 'object') return deckState.pip_state;
    const last = turns[turns.length - 1];
    if (!last) {
      return {
        busy: false, paused: deckState.paused, status: deckState.paused ? 'paused' : 'idle',
        goal: '', intention: 'Awaiting your instruction', why: 'Standing by in world',
        doing_now: '', progress: { done: 0, total: 1, unit: 'steps', phase: 'idle', rounds: 0, receipts_count: 0 },
        trouble: { level: 'none', count: 0, summary: '' }, next_steps: [], queue_total: 0, also_doing: [],
      };
    }
    const busy = ['planning', 'working', 'steering'].includes(last.status);
    const latestThought = last.thoughts[last.thoughts.length - 1];
    const latestAct = last.actions[last.actions.length - 1];
    return {
      busy,
      paused: deckState.paused,
      status: deckState.paused ? 'paused' : last.status,
      goal: latestThought?.goalTitle || last.userText || 'Active request',
      intention: latestThought?.text || latestAct?.summary || last.userText,
      why: last.steers.length ? `Steered: “${last.steers[last.steers.length - 1]}”` : 'Requested by you',
      doing_now: busy ? (latestAct?.summary || 'Planning steps') : '',
      progress: { done: last.done, total: Math.max(1, last.total), unit: 'steps', phase: last.phase || last.status, rounds: 0, receipts_count: last.actions.length },
      trouble: last.errors.length ? { level: 'blocked', count: last.errors.length, summary: last.errors[0] } : { level: 'none', count: 0, summary: '' },
      next_steps: [],
      queue_total: 0,
      also_doing: [],
    };
  }

  function renderPipHud() {
    const ps = effectivePipState();
    const hud = node('pip-state-hud');
    const paused = deckState.paused === true || ps.paused === true;
    node('resume')?.setAttribute?.('data-paused', String(paused));
    hud?.setAttribute?.('data-busy', String(ps.busy === true && !paused));
    hud?.setAttribute?.('data-trouble', cleanText(ps.trouble?.level || 'none'));

    if (node('hud-phase')) node('hud-phase').textContent = paused ? 'paused' : cleanText(ps.progress?.phase || ps.status || 'idle');
    if (node('hud-goal')) {
      node('hud-goal').textContent = cleanText(ps.goal || (paused ? 'Paused · click Resume to continue' : 'Ready — hold Option in Minecraft or type below'));
    }
    const done = Number(ps.progress?.done ?? 0), total = Math.max(1, Number(ps.progress?.total ?? 1));
    const bv = ps.progress?.blocks_verified, bt = ps.progress?.blocks_total;
    const progStr = ps.busy || done > 0
      ? `${done}/${total} ${cleanText(ps.progress?.unit || 'steps')}${Number.isFinite(bv) && Number.isFinite(bt) ? ` · ${bv}/${bt} blocks` : ''}`
      : 'Idle';
    if (node('hud-progress-label')) node('hud-progress-label').textContent = progStr;
    const bar = node('hud-bar');
    if (bar?.style) {
      const pct = ps.busy || done > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
      bar.style.width = `${pct}%`;
    }
    if (node('hud-doing')) node('hud-doing').textContent = ps.doing_now ? `Now: ${cleanText(ps.doing_now)}` : '';
    if (node('hud-why')) node('hud-why').textContent = ps.goal && ps.why ? `Why: ${cleanText(ps.why)}` : '';
    if (node('hud-next')) {
      const next = Array.isArray(ps.next_steps) && ps.next_steps.length
        ? `Next: ${cleanText(ps.next_steps[0])}${ps.queue_total > 1 ? ` (+${ps.queue_total - 1} queued)` : ''}`
        : '';
      node('hud-next').textContent = next;
    }
    if (node('hud-trouble')) {
      node('hud-trouble').textContent = ps.trouble?.level && ps.trouble.level !== 'none' && ps.trouble.summary
        ? `⚠ ${cleanText(ps.trouble.summary)}`
        : '';
    }
  }

  function summarizeActionBatch(actions) {
    if (actions.length === 1) return `✦ ${actions[0].summary}`;
    const allMove = actions.every(a => a.kind === 'move');
    if (allMove) return `✦ Moved across ${actions.length} waypoints`;
    const builds = actions.filter(a => a.kind === 'build');
    if (builds.length === actions.length) {
      const blocks = [...new Set(builds.map(b => b.block).filter(Boolean))].slice(0, 3);
      return `✦ Construction · ${actions.length} placement step(s)${blocks.length ? ` (${blocks.join(', ')})` : ''}`;
    }
    return `✦ Performed ${actions.length} world actions`;
  }

  function renderChatFeed() {
    const feed = node('chat-feed');
    if (!canBuildDom || typeof feed?.replaceChildren !== 'function') return;
    const nodes = [];

    for (const t of turns.slice(-50)) {
      const group = el('div', 'turn-group');
      if (t.userText) {
        group.append(el('div', 'turn-user', cleanText(t.userText)));
      }
      for (const st of t.steers) {
        group.append(el('div', 'turn-steer', `↳ Steered: “${cleanText(st)}”`));
      }

      const hasPipContent = t.thoughts.length || t.actions.length || t.replies.length || t.acks.length || t.errors.length;
      if (hasPipContent) {
        const pip = el('div', 'turn-pip');
        if (!t.replies.length && t.acks.length) {
          pip.append(el('div', 'pip-ack', 'Pip is working on this…'));
        }
        for (const th of t.thoughts.slice(-3)) {
          const box = el('div', 'pip-thought');
          if (th.goalTitle && th.goalTitle !== t.userText) {
            box.append(el('strong', '', `Goal: ${cleanText(th.goalTitle)}`));
          }
          if (th.text) box.append(document.createTextNode(cleanText(th.text)));
          pip.append(box);
        }
        if (t.actions.length) {
          const det = el('details', 'pip-actions');
          const sum = document.createElement('summary');
          sum.append(el('span', '', summarizeActionBatch(t.actions)));
          sum.append(el('span', 'muted mono', `${t.actions.length} step${t.actions.length === 1 ? '' : 's'} ▾`));
          const list = el('div', 'action-steps');
          t.actions.slice(-24).forEach((a, idx) => {
            list.append(el('div', '', `${idx + 1}. ${a.summary}`));
          });
          det.append(sum, list);
          pip.append(det);

          if (t.hasVoxels && currentVoxels.length > 0) {
            const btn = el('button', 'link-chip', `🧱 Inspect 3D Blueprint (${currentVoxels.length} voxels) →`);
            btn.type = 'button';
            btn.addEventListener('click', () => {
              selectTab('coglets');
              onInspectBuild?.();
            });
            pip.append(btn);
          }
        }
        for (const rep of t.replies) {
          const card = el('article', 'pip-reply');
          card.append(el('div', 'reply-head', 'Pip'));
          const body = document.createElement('div');
          renderMarkdown(body, cleanText(rep));
          card.append(body);
          pip.append(card);
        }
        for (const err of t.errors) {
          pip.append(el('div', 'pip-error', `⚠ ${cleanText(err)}`));
        }
        group.append(pip);
      }
      nodes.push(group);
    }

    if (livePtt) {
      const ptt = el('div', 'turn-ptt');
      ptt.append(el('span', 'ptt-wave'), el('span', '', `You · ${livePtt.text}`));
      nodes.push(ptt);
    }

    if (!nodes.length) {
      nodes.push(el('div', 'empty-state', 'Hold Option in Minecraft to talk to Pip, or send a message below. Your live conversation, Pip’s thoughts, and actions will stream here automatically.'));
    }

    feed.replaceChildren(...nodes);
    if (stickToBottom && Number.isFinite(feed.scrollHeight)) {
      feed.scrollTop = feed.scrollHeight;
      if (node('jump-live')) node('jump-live').hidden = true;
    } else if (!stickToBottom && nodes.length > 1 && node('jump-live')) {
      node('jump-live').hidden = false;
    }
  }

  function renderIntentions() {
    const list = Array.isArray(deckState.intentions) && deckState.intentions.length
      ? deckState.intentions
      : [...turns].reverse().map(t => ({
          correlation_id: t.id,
          status: t.status,
          goal: t.thoughts[t.thoughts.length - 1]?.goalTitle || t.userText || 'Request',
          intention: t.thoughts[t.thoughts.length - 1]?.text || t.actions[t.actions.length - 1]?.summary || t.userText,
          why: t.steers.length ? `Steered: “${t.steers[t.steers.length - 1]}”` : 'Requested by you',
          transitions: t.steers.map(s => ({ label: 'Steered', detail: s })),
          progress: { done: t.done, total: Math.max(1, t.total), unit: 'steps', phase: t.phase || t.status, rounds: 0, receipts_count: t.actions.length },
          trouble: t.errors.length ? { level: 'blocked', count: t.errors.length, summary: t.errors[0] } : { level: 'none', count: 0, summary: '' },
          outcome: t.replies[t.replies.length - 1] || '',
        }));

    if (node('badge-intentions')) node('badge-intentions').textContent = list.length ? String(list.length) : '';
    const mindBox = node('mind-summary');
    const logBox = node('intentions-log');
    if (!canBuildDom || typeof mindBox?.replaceChildren !== 'function' || typeof logBox?.replaceChildren !== 'function') return;

    const ps = effectivePipState();
    const grid = el('div', 'mind-grid');
    const tile = (title, main, sub) => {
      const t = el('div', 'stat-tile');
      t.append(el('h3', '', title), el('div', 'stat-val', cleanText(main)), el('span', 'muted', cleanText(sub)));
      return t;
    };

    grid.append(
      tile('1 · Trying To Do & Goal', ps.goal || 'Standing by', ps.doing_now ? `Doing now: ${ps.doing_now}` : (ps.intention || 'Idle')),
      tile('2 · Why & Goal Reasoning', ps.why || 'Awaiting owner request', ps.previous_goal ? `Previous goal: ${ps.previous_goal}` : 'No prior goal superseded'),
      tile('3 · Progress Against Goal',
        `${ps.progress?.done ?? 0} / ${Math.max(1, ps.progress?.total ?? 1)} ${ps.progress?.unit || 'steps'} (${ps.progress?.phase || ps.status || 'idle'})`,
        Number.isFinite(ps.progress?.blocks_verified)
          ? `${ps.progress.blocks_verified}/${ps.progress.blocks_total} blueprint blocks verified · ${ps.progress?.receipts_count ?? 0} receipts`
          : `Round ${ps.progress?.rounds ?? 0} · ${ps.progress?.receipts_count ?? 0} confirmed receipts`),
      tile('4 · Is Pip Having Trouble?',
        ps.trouble?.level === 'blocked' ? `Blocked (${ps.trouble.count})` : ps.trouble?.level === 'retrying' ? `Adjusting (${ps.trouble.count})` : 'Clear — no friction',
        ps.trouble?.summary || 'All recent checks and movements clean'),
      tile('5 · Next Up & Concurrent Work',
        Array.isArray(ps.next_steps) && ps.next_steps.length
          ? `${ps.next_steps[0]}${ps.queue_total > 1 ? ` (+${ps.queue_total - 1} more)` : ''}`
          : (ps.finishing_summary || 'No queued follow-up steps'),
        Array.isArray(ps.also_doing) && ps.also_doing.length ? ps.also_doing.join(' · ') : 'No background Factory trials active'),
    );
    mindBox.replaceChildren(grid);

    if (!list.length) {
      logBox.replaceChildren(el('div', 'empty-state', 'No intentions recorded yet. Ask Pip to do something and every goal, pivot reason, and progress milestone will log here.'));
      return;
    }

    const cards = list.map(item => {
      const card = el('article', 'intent-card');
      card.setAttribute('data-status', cleanText(item.status || 'done'));
      const top = el('div', 'between');
      top.append(el('h2', '', cleanText(item.goal || 'Mission')), el('span', 'phase-pill', cleanText(item.status || 'working')));
      card.append(top);

      if (item.intention && item.intention !== item.goal) {
        card.append(el('div', '', `Intention: ${cleanText(item.intention)}`));
      }
      card.append(el('div', 'muted', `Why: ${cleanText(item.why || 'Requested by you')}`));

      const p = item.progress ?? {};
      const done = Number(p.done ?? 0), total = Math.max(1, Number(p.total ?? 1));
      const bar = el('div', 'gauge-bar');
      const fill = el('div', 'gauge-fill');
      fill.style.width = `${Math.min(100, Math.round((done / total) * 100))}%`;
      bar.append(fill);
      card.append(bar, el('div', 'muted mono',
        `Progress: ${done}/${total} ${cleanText(p.unit || 'steps')} · Round ${p.rounds ?? 0} · ${p.receipts_count ?? 0} receipts${Number.isFinite(p.blocks_verified) ? ` · ${p.blocks_verified}/${p.blocks_total} blocks` : ''}`));

      if (item.trouble?.level && item.trouble.level !== 'none' && item.trouble.summary) {
        card.append(el('div', 'pip-error', `Trouble (${cleanText(item.trouble.level)}): ${cleanText(item.trouble.summary)}`));
      }
      if (Array.isArray(item.transitions) && item.transitions.length > 0) {
        const trail = el('div', 'trail-list');
        for (const tr of item.transitions) {
          trail.append(el('span', 'trail-chip', `${cleanText(tr.label)}: ${cleanText(tr.detail)}`));
        }
        card.append(trail);
      }
      if (item.outcome) {
        card.append(el('div', 'muted', `Outcome: “${cleanText(item.outcome)}”`));
      }
      return card;
    });
    logBox.replaceChildren(...cards);
  }

  function renderMemories() {
    const d = memoryCogletDetail ?? {};
    const items = [];
    if (d.goal) items.push({ cat: 'goals', tag: 'Standing Goal', text: cleanText(d.goal) });
    for (const r of (d.recent_requests ?? []).slice().reverse()) {
      items.push({ cat: 'goals', tag: 'Owner Request', text: cleanText(r) });
    }
    for (const sk of d.learned_recipes ?? []) {
      items.push({ cat: 'skills', tag: 'Learned Skill', text: `${cleanText(sk.title)} (${sk.steps_count ?? 0} steps)` });
    }
    if (Array.isArray(d.world_builds)) {
      for (const b of d.world_builds) {
        items.push({ cat: 'world', tag: 'World Build', text: cleanText(b?.name || b?.title || JSON.stringify(b)) });
      }
    }
    for (const rec of (d.goal_receipts ?? []).slice().reverse()) {
      items.push({
        cat: 'world',
        tag: `Receipt · ${cleanText(rec.status)}`,
        text: `${cleanText(rec.args_summary)}${rec.changed_count ? ` (${rec.changed_count} blocks)` : ''}`,
      });
    }
    for (const s of d.surprises ?? []) {
      items.push({ cat: 'stream', tag: 'World Surprise', text: cleanText(s) });
    }
    for (const m of memoryEntries.slice(-40).reverse()) {
      const args = m?.args ?? m?.data?.args ?? m?.data ?? m ?? {};
      const txt = args?.fact ?? args?.summary ?? args?.command?.text ?? args?.query ?? (typeof m === 'string' ? m : JSON.stringify(args));
      items.push({ cat: 'stream', tag: cleanText(args?.category || 'Memory Event'), text: cleanText(txt) });
    }

    if (node('badge-memory')) node('badge-memory').textContent = items.length ? String(items.length) : '';
    const feed = node('memory-feed');
    if (!canBuildDom || typeof feed?.replaceChildren !== 'function') return;

    const q = memQuery.trim().toLowerCase();
    const filtered = items.filter(it =>
      (memCat === 'all' || it.cat === memCat) &&
      (!q || it.tag.toLowerCase().includes(q) || it.text.toLowerCase().includes(q))
    );

    if (!filtered.length) {
      feed.replaceChildren(el('div', 'empty-state', items.length ? 'No memories match this filter.' : 'No memories stored yet in this session.'));
      return;
    }
    const cards = filtered.slice(0, 60).map(it => {
      const c = el('div', 'mem-card');
      c.append(el('h3', '', it.tag), el('div', '', it.text));
      return c;
    });
    feed.replaceChildren(...cards);
  }

  for (const cat of ['all', 'goals', 'world', 'skills', 'stream']) {
    const btn = node(`mem-cat-${cat}`);
    btn?.addEventListener?.('click', () => {
      memCat = cat;
      for (const other of ['all', 'goals', 'world', 'skills', 'stream']) {
        node(`mem-cat-${other}`)?.setAttribute?.('aria-pressed', String(other === cat));
      }
      scheduleFlush(renderMemories);
    });
  }
  node('memories-filter')?.addEventListener?.('input', e => {
    memQuery = String(e?.target?.value ?? node('memories-filter')?.value ?? '');
    scheduleFlush(renderMemories);
  });

  function renderErrors() {
    const all = [
      ...clientErrors.slice().reverse(),
      ...(Array.isArray(deckState.errors) ? deckState.errors : []),
    ].slice(0, 50);

    if (node('badge-errors')) node('badge-errors').textContent = all.length ? String(all.length) : '';
    const feed = node('errors-feed');
    if (!canBuildDom || typeof feed?.replaceChildren !== 'function') return;

    if (!all.length) {
      feed.replaceChildren(el('div', 'empty-state', 'No errors, exceptions, or stream gaps recorded.'));
      return;
    }
    const cards = all.map(err => {
      const c = el('div', 'err-card');
      const sev = cleanText(err.severity || 'error');
      c.setAttribute('data-sev', sev);
      const head = el('div', 'between');
      head.append(el('strong', '', cleanText(err.title || 'Exception')), el('span', 'phase-pill', cleanText(err.source || 'daemon')));
      c.append(head, el('div', 'muted', cleanText(err.detail || '')));
      return c;
    });
    feed.replaceChildren(...cards);
  }

  function recordClientError(source, title, detail, severity = 'warning') {
    const cleanDetail = cleanText(detail);
    const prev = clientErrors[clientErrors.length - 1];
    if (prev && prev.title === title && prev.detail === cleanDetail) return;
    clientErrors.push({ source, severity, title: cleanText(title), detail: cleanDetail });
    if (clientErrors.length > 24) clientErrors.shift();
  }

  return {
    selectTab,
    recordClientError,
    reset() {
      turns.length = 0;
      turnsByCorr.clear();
      memoryEntries.length = 0;
      clientErrors.length = 0;
      fencedHudTurns.clear();
      memoryCogletDetail = null;
      deckState = { paused: false, pip_state: null, intentions: [], errors: [] };
      livePtt = null;
      currentVoxels = [];
      stickToBottom = true;
      renderPipHud();
      renderChatFeed();
      renderIntentions();
      renderMemories();
      renderErrors();
    },
    ingestCoglets(coglets, deck) {
      if (Array.isArray(coglets)) {
        const mem = coglets.find(c => c?.name === 'memory');
        if (mem?.detail) memoryCogletDetail = mem.detail;
      }
      if (deck && typeof deck === 'object') {
        deckState = {
          paused: deck.paused === true,
          pip_state: deck.pip_state ?? deckState.pip_state,
          intentions: Array.isArray(deck.intentions) ? deck.intentions : deckState.intentions,
          errors: Array.isArray(deck.errors) ? deck.errors : deckState.errors,
        };
      }
    },
    ingestSnapshot(panels, coglets, deck) {
      turns.length = 0;
      turnsByCorr.clear();
      memoryEntries.length = 0;
      livePtt = null;
      stickToBottom = true;
      for (const entry of panels?.memory ?? []) memoryEntries.push(entry?.data ?? entry);
      const merged = [];
      for (const entry of panels?.chat ?? []) {
        merged.push({ seq: entry?.sequence ?? 0, type: entry?.type ?? 'chat', data: entry?.data ?? entry });
      }
      for (const entry of panels?.['build-plan'] ?? []) {
        merged.push({ seq: entry?.sequence ?? 0, type: entry?.type ?? 'build-plan', data: entry?.data ?? entry });
      }
      merged.sort((a, b) => a.seq - b.seq);
      for (const item of merged) ingestTurnEvent(item.type, item.data);
      this.ingestCoglets(coglets, deck);
    },
    ingestEvent(type, data) {
      if (type === 'memory') {
        memoryEntries.push(data);
        if (memoryEntries.length > 128) memoryEntries.shift();
      }
      if (type === 'coglet.state') {
        this.ingestCoglets(data?.coglets, data?.deck);
      } else if (type === 'stream.gap') {
        recordClientError('stream', 'SSE coverage gap', 'Live stream missed frames; waiting for retained snapshot.');
      } else if (type === 'fabric.disconnected') {
        recordClientError('coworld', 'Minecraft adapter disconnected', 'Helper body link dropped; effects uncertain.', 'error');
      } else if (type === 'event' && data?.error) {
        recordClientError('daemon', 'Daemon event error', String(data.error), 'error');
      } else {
        ingestTurnEvent(type, data);
      }
    },
    setVoxels(cells) { currentVoxels = Array.isArray(cells) ? cells : []; },
    flushAll() {
      renderPipHud();
      renderChatFeed();
      renderIntentions();
      renderMemories();
      renderErrors();
    },
  };
}
