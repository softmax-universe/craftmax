// Display-only narration: preserve the original record inside the disclosure.
export function memoryNarration(value, section, fallback) {
  const row = value && typeof value === 'object' ? value : {};
  const clean = text => typeof text === 'string' ? text.replace(/\s+/g,' ').trim() : '';
  const category = row.coglet?.split('/').at(-1) ?? section;
  const icons = {timeline:'👁️',world:'🏠',skills:'✦',profile:'☰',updates:'↻'};
  let narrative;
  if (section === 'updates') {
    // Timeline updates carry the actual observation in diff, not in the count summary.
    narrative = category === 'timeline' ? clean(row.diff) || clean(row.summary) : clean(row.summary);
  } else {
    narrative = clean(row.text) || (section === 'skills' && row.description ? clean(row.description).split(/args_json|Args:|Parameters:/)[0].trim() : '') || clean(row.title) || clean(row.name) || clean(fallback);
    if (section === 'skills' && row.verification) narrative += ' · ' + row.verification;
    if (section === 'profile' && row.value != null && typeof row.value !== 'object') narrative += ' · ' + row.value;
    if (section === 'world' && row.fact) narrative += ' · ' + clean(row.fact);
  }
  const rawTime = row.at ?? row.updated_at ?? row.built_at;
  // A spatial `at` object is not a timestamp; absent times must not become Jan 1970.
  const date = typeof rawTime === 'number' || typeof rawTime === 'string' && rawTime.trim() ? new Date(rawTime) : null;
  const time = date && Number.isFinite(date.getTime()) ? date.toLocaleTimeString([], {hour:'numeric',minute:'2-digit'}) : '';
  const icon = row.icon || icons[category] || icons[section];
  if (narrative?.startsWith(icon)) narrative = narrative.slice(icon.length).trim();
  return {time,icon,category,narrative:narrative || 'Memory updated'};
}

// Zoomable visual spine for the L0 -> L1 -> L2 hierarchy. Stringified into the page by
// ui-inspector.mjs, so it must stay self-contained (no module-level helpers).
// `state` ({filter}) survives SSE rerenders like `openIds`.
export function renderTimeline(container, timeline, document, openIds = new Set(), loadChildren, state = {}) {
  const make = (tag, text, cls) => { const n=document.createElement(tag); if(text!==undefined)n.textContent=text; if(cls)n.className=cls; return n; };
  const rows = value => Array.isArray(value) ? value : [];
  const tiers=timeline?.tiers ?? {l0:rows(timeline?.entries ?? timeline),l1:[],l2:[]};
  const filters=[['all','All'],['now','Now'],['actions','Builds & Actions'],['chat','Chat']];
  const actionCategories=['dig','place','action'];
  const filter=filters.some(([key])=>key===state.filter)?state.filter:'all';
  const clock = ms => { const d=new Date(ms); return Number.isFinite(ms) && Number.isFinite(d.getTime()) ? d.toLocaleTimeString([], {hour:'numeric',minute:'2-digit'}) : ''; };
  const range = (from,to) => {
    let a=clock(from), b=clock(to ?? from);
    if(!a||!b)return a||b;
    const suffix=/\s?[AP]M$/i, same=suffix.exec(a)?.[0]===suffix.exec(b)?.[0];
    if(a===b)return a;
    return (same?a.replace(suffix,''):a)+'–'+b;
  };
  const plural = (n,word) => n+' '+word+(n===1?'':'s');
  const render = (row, tier) => {
    if (!Array.isArray(row.children) && !row.expandable) {
      const node=make('div',undefined,'memory-entry timeline-leaf'); node.dataset.memoryEntry='true'; node.dataset.timelineText=row.text ?? '';
      node.dataset.category=row.category ?? '';
      if(clock(row.at))node.append(make('time',clock(row.at),'tl-time'));
      if(row.icon)node.append(make('span',row.icon,'tl-icon'));
      node.append(make('span',row.text ?? '','tl-text'));
      if(row.count>1)node.append(make('span','×'+row.count,'tl-badge'));
      return node;
    }
    const node=make('details',undefined,'timeline-summary tl-'+tier), summary=make('summary');
    node.dataset.timelineId=row.id;
    const episodes=Array.isArray(row.children)?row.children.length:row.child_count;
    summary.append(make('span','▸','tl-chevron'));
    const span=range(row.first_at_ms,row.last_at_ms);
    const label=tier==='l2'&&episodes!==undefined?plural(episodes,'episode'):plural(row.event_count ?? 0,'event');
    if(span)summary.append(make('time',span,'tl-range'));
    summary.append(make('span',label,'tl-pill'));
    summary.append(make('span',row.text ?? '','tl-text'));
    node.open=openIds.has(row.id);
    node.addEventListener('toggle',()=>{if(node.open)openIds.add(row.id);else openIds.delete(row.id);});
    node.append(summary);
    const children=make('div',undefined,'timeline-children');
    // Build children only on expansion; large archives never become initial DOM.
    let rendered=false;
    const expand=async()=>{
      if(!node.open||rendered)return;rendered=true;
      try {
        const values=Array.isArray(row.children)?row.children:await loadChildren?.(row.id);
        for(const child of rows(values))children.append(render(child,child.level===2?'l2':child.level===1||child.expandable||Array.isArray(child.children)?'l1':'l0'));
      } catch {rendered=false;children.replaceChildren(make('p','Archive unavailable; close and retry.'));}
    };
    node.addEventListener('toggle',expand); expand(); node.append(children); return node;
  };
  const archived=[...rows(tiers.l1),...rows(tiers.l2)].reduce((sum,row)=>sum+(Number(row.event_count)||0),0);
  const readout=rows(tiers.l0).length+' hot'+' · '+plural(rows(tiers.l1).length,'episode')+' · '+plural(rows(tiers.l2).length,'session')+(archived?' · '+archived+' events compressed':'');
  container.replaceChildren();
  const bar=make('div',undefined,'timeline-bar'), pills=make('div',undefined,'timeline-pills');
  for(const [key,title] of filters) {
    const pill=make('button',title,'timeline-pill'+(key===filter?' active':''));
    pill.setAttribute('type','button'); pill.setAttribute('aria-pressed',String(key===filter)); pill.dataset.filter=key;
    pill.addEventListener('click',()=>{state.filter=key;renderTimeline(container,timeline,document,openIds,loadChildren,state);});
    pills.append(pill);
  }
  const live=make('span',readout,'timeline-readout'); live.dataset.timelineReadout='true';
  bar.append(pills,live); container.append(bar);
  const show={all:['l0','l1','l2'],now:['l0'],actions:['l0'],chat:['l0']}[filter];
  const keep=row=>filter==='actions'?actionCategories.includes(row.category):filter==='chat'?row.category==='chat':true;
  for(const [key,title] of [['l0','Now (L0)'],['l1','Earlier (L1 episodes)'],['l2','Sessions (L2 digests)']]) {
    if(!show.includes(key))continue;
    const section=make('section',undefined,'timeline-tier tl-tier-'+key);section.dataset.tier=key;section.append(make('h3',title));
    const spine=make('div',undefined,'timeline-spine');
    const visible=rows(tiers[key]).filter(keep);
    for(const row of visible)spine.append(render(row,key));
    if(visible.length)section.append(spine);
    else section.append(make('p',filter==='all'||!rows(tiers[key]).length?'No entries yet.':'No matching entries.'));
    container.append(section);
  }
}
