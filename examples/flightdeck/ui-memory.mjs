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

// Basic recursive hierarchy; the dedicated visual renderer can enhance this contract.
export function renderTimeline(container, timeline, document, openIds = new Set(), loadChildren) {
  const make = (tag, text) => { const n=document.createElement(tag); if(text!==undefined)n.textContent=text; return n; };
  const rows = value => Array.isArray(value) ? value : [];
  const tiers=timeline?.tiers ?? {l0:rows(timeline?.entries ?? timeline),l1:[],l2:[]};
  const render = row => {
    if (!Array.isArray(row.children) && !row.expandable) {
      const node=make('div', [row.icon,row.text,row.count>1?'×'+row.count:''].filter(Boolean).join(' '));
      node.className='memory-entry timeline-leaf'; node.dataset.memoryEntry='true'; node.dataset.timelineText=row.text ?? ''; return node;
    }
    const node=make('details'), summary=make('summary',row.text);
    node.className='timeline-summary'; node.dataset.timelineId=row.id;
    node.open=openIds.has(row.id);
    node.addEventListener('toggle',()=>{if(node.open)openIds.add(row.id);else openIds.delete(row.id);});
    node.append(summary);
    const children=make('div');children.className='timeline-children';
    // Build children only on expansion; large archives never become initial DOM.
    let rendered=false;
    const expand=async()=>{
      if(!node.open||rendered)return;rendered=true;
      try {
        const values=Array.isArray(row.children)?row.children:await loadChildren?.(row.id);
        for(const child of rows(values))children.append(render(child));
      } catch {rendered=false;children.replaceChildren(make('p','Archive unavailable; close and retry.'));}
    };
    node.addEventListener('toggle',expand); expand(); node.append(children); return node;
  };
  container.replaceChildren();
  for(const [key,title] of [['l0','Now (L0)'],['l1','Earlier (L1 episodes)'],['l2','Sessions (L2 digests)']]) {
    const section=make('details');section.dataset.tier=key;
    const tierId='tier:'+key;section.open=openIds.has(tierId)||(key==='l0'&&!openIds.has(tierId+':closed'));
    section.addEventListener('toggle',()=>{if(section.open){openIds.add(tierId);openIds.delete(tierId+':closed');}
      else{openIds.delete(tierId);openIds.add(tierId+':closed');}});
    section.append(make('summary',title));
    for(const row of rows(tiers[key]))section.append(render(row));
    if(!rows(tiers[key]).length)section.append(make('p','No entries yet.'));
    container.append(section);
  }
}
