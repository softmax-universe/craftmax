// Flightdeck Memory panel: the Fast Loop's episodic `memory/timeline` as readable rows
// (time, icon, narrative line). Raw JSON is reachable only through the Copy JSON pill.
export const timelineHTML = `<div class="row"><button id="timeline-copy" type="button" class="pill">Copy JSON</button>
    <span id="timeline-status" role="status"></span></div><ol id="timeline-list" class="timeline" aria-label="Recent timeline"></ol>`;

export const timelineScript = String.raw`
  let timelinePaint;
  const timelineOf = () => {
    const timelines = object(object(overview.memory)['memory/timeline']);
    return object(timelines.owner ?? timelines[selectedId()]);
  };
  function renderTimeline() {
    const snapshot = timelineOf(), entries = list(snapshot.entries);
    const latest = entries.at(-1);
    // The shared Memory panel owns its summary; this section renders only timeline rows.
    if (!panelOpen.memory) return;
    const key = JSON.stringify([selectedId(),snapshot,streamStale]);
    if (key === timelinePaint) return;
    timelinePaint = key;
    const target = $('timeline-list');
    if (!entries.length) { target.replaceChildren(make('li','Nothing observed yet','empty')); filterMemory(); return; }
    target.replaceChildren(...entries.slice().reverse().map(entry => {
      const row = make('li',undefined,'timeline-entry'); row.dataset.memoryEntry = 'true';
      row.dataset.category = String(entry.category);
      const icon = make('span',entry.icon ?? '•','timeline-icon');
      icon.setAttribute('aria-label',String(entry.category));
      row.append(make('time',time(entry.until ?? entry.at),'timeline-time'),icon,make('span',entry.text,'timeline-text'));
      if (entry.count > 1) row.append(make('span','×' + entry.count,'badge'));
      return row;
    }));
    filterMemory();
  }
  $('timeline-copy').addEventListener('click',async () => {
    const snapshot = timelineOf(), button = $('timeline-copy');
    try {
      await navigator.clipboard.writeText(JSON.stringify(snapshot,null,2));
      $('timeline-status').textContent = 'Timeline JSON copied';
    } catch (_) { $('timeline-status').textContent = 'Clipboard unavailable'; }
    button.blur?.();
  });
`;
