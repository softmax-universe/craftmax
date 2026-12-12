// Flightdeck Memory panel: browsable/searchable `memory/minecraft` Knowledge Base. Structured cards only
// (text nodes, no raw JSON). Lookups hit the sidecar's offline /api/kb routes, never the Minecraft server.
export const minecraftKbHTML = `<section id="memory-minecraft"><h2>Minecraft KB</h2>
  <small id="kb-summary">memory/minecraft · offline read-only reference</small>
  <form id="kb-form" class="row" role="search" aria-label="Search Minecraft knowledge base">
    <input id="kb-query" type="search" placeholder="Search blocks, recipes, mechanics, palettes" aria-label="Search Minecraft KB" maxlength="200">
    <select id="kb-category" aria-label="KB category"><option value="">All</option><option value="block">Blocks &amp; states</option>
      <option value="family">Families</option><option value="recipe">Recipes</option><option value="mechanic">Mechanics</option>
      <option value="palette">Palettes</option></select>
    <button id="kb-search" type="submit" class="pill">Search</button></form>
  <div id="kb-results" class="kb-results" aria-label="Minecraft KB results"></div><div id="kb-detail" class="kb-detail" aria-live="polite"></div></section>`;

export const minecraftKbScript = String.raw`
  let kbPaint, kbSeq = 0;
  const kbOf = () => object(object(overview.memory).minecraft);
  const kbScalar = value => Array.isArray(value) ? value.map(kbScalar).join(' or ') : ['string','number','boolean'].includes(typeof value) ? String(value) : '—';
  async function kbFetch(path) {
    const response = await fetch(path,{cache:'no-store'});
    if (response.ok === false) throw Error('KB unavailable');
    return JSON.parse(await response.text());
  }
  function kbRow(label,value) { const row = make('div',undefined,'kb-row'); row.append(make('dt',label),make('dd',value)); return row; }
  function kbDetailCard(entry) {
    const card = make('article',undefined,'worker'), dl = make('dl');
    card.append(make('h4',kbScalar(entry.title) + ' · ' + kbScalar(entry.category)));
    if (entry.category === 'block') {
      dl.append(kbRow('Block id',kbScalar(entry.block)),kbRow('Family',kbScalar(entry.family) + ' · ' + kbScalar(entry.kind)),
        kbRow('Light level',kbScalar(entry.light)),kbRow('State spec',kbScalar(entry.state_spec)));
      for (const state of list(entry.states)) dl.append(kbRow('State · ' + kbScalar(state.name),list(state.values).map(kbScalar).join(' | ')));
      if (!list(entry.states).length) dl.append(kbRow('States','none'));
      if (list(entry.recipes).length) dl.append(kbRow('Recipes',list(entry.recipes).map(kbScalar).join(', ')));
    } else if (entry.category === 'recipe') {
      dl.append(kbRow('Type',kbScalar(entry.type)),kbRow('Result',kbScalar(entry.count) + '× ' + kbScalar(entry.result)));
      if (list(entry.pattern).length) { const grid = make('pre',list(entry.pattern).join('\n'),'kb-grid'); grid.setAttribute('aria-label','Crafting pattern'); card.append(grid); }
      for (const [symbol,id] of Object.entries(object(entry.key))) dl.append(kbRow('Key ' + symbol,kbScalar(id)));
      if (list(entry.ingredients).length) dl.append(kbRow('Ingredients',list(entry.ingredients).map(kbScalar).join(', ')));
      if (entry.cook_ticks) dl.append(kbRow('Cook time',kbScalar(entry.cook_ticks) + ' ticks'));
      if (entry.experience !== undefined) dl.append(kbRow('Experience',kbScalar(entry.experience)));
      if (entry.notes) dl.append(kbRow('Notes',kbScalar(entry.notes)));
    } else if (entry.category === 'palette') {
      dl.append(kbRow('Summary',kbScalar(entry.summary)));
      for (const [role,ids] of Object.entries(object(entry.roles))) dl.append(kbRow(role,list(ids).map(kbScalar).join(', ')));
      dl.append(kbRow('Notes',kbScalar(entry.notes)));
    } else if (entry.category === 'family') {
      dl.append(kbRow('Blocks',list(entry.blocks).map(kbScalar).join(', ')));
    } else {
      dl.append(kbRow('Rule',kbScalar(entry.text)),kbRow('Blocks',list(entry.blocks).map(kbScalar).join(', ')));
    }
    card.append(dl); return card;
  }
  async function kbOpen(id) {
    const seq = ++kbSeq, target = $('kb-detail');
    try {
      const read = await kbFetch('/api/kb/read?id=' + encodeURIComponent(id));
      if (seq !== kbSeq) return;
      target.replaceChildren(read.found ? kbDetailCard(object(read.entry)) : make('p','No KB entry for ' + kbScalar(read.id),'empty'));
    } catch (_) { if (seq === kbSeq) target.replaceChildren(make('p','Minecraft KB unavailable','empty')); }
  }
  async function kbRun(query,category) {
    const seq = ++kbSeq, target = $('kb-results');
    $('kb-detail').replaceChildren();
    try {
      const found = await kbFetch('/api/kb/search?q=' + encodeURIComponent(query) + (category ? '&category=' + encodeURIComponent(category) : '') + '&k=10');
      if (seq !== kbSeq) return;
      if (!list(found.results).length) { target.replaceChildren(make('p','No matching KB entries','empty')); return; }
      target.replaceChildren(...list(found.results).map(item => {
        const card = make('article',undefined,'worker kb-card'), open = make('button',kbScalar(item.title),'badge');
        open.type = 'button'; open.addEventListener('click',() => kbOpen(item.id));
        card.append(open,make('small',kbScalar(item.category) + ' · ' + kbScalar(item.id)),make('p',kbScalar(item.summary)));
        return card;
      }));
    } catch (_) { if (seq === kbSeq) target.replaceChildren(make('p','Minecraft KB unavailable','empty')); }
  }
  $('kb-form').addEventListener('submit',event => { event.preventDefault?.(); return kbRun($('kb-query').value,$('kb-category').value); });
  function renderKb() {
    const kb = kbOf(), counts = object(kb.counts);
    const key = JSON.stringify([kb,panelOpen.memory]);
    if (key === kbPaint) return; kbPaint = key;
    $('kb-summary').textContent = kb.available
      ? 'memory/minecraft · ' + kbScalar(kb.version) + ' · ' + kbScalar(counts.block) + ' blocks · ' + kbScalar(counts.recipe) + ' recipes · ' +
        kbScalar(counts.mechanic) + ' mechanics · ' + kbScalar(counts.palette) + ' palettes · offline, read-only'
      : 'No Minecraft knowledge catalog loaded';
    if (kb.available && panelOpen.memory && !$('kb-results').children.length) kbRun('','palette');
  }
`;
