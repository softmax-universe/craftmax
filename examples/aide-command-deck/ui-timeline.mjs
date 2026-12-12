// Flightdeck Memory panel: the Fast Loop's episodic `memory/timeline` as readable rows
// (time, icon, narrative line). Raw JSON is reachable only through the Copy JSON pill.
import {copyButtonHTML} from './ui-icons.mjs';
export const timelineHTML = `<div class="row">${copyButtonHTML('timeline-copy')}
    <span id="timeline-status" class="sr-only" role="status"></span></div><ol id="timeline-list" class="timeline" aria-label="Recent timeline"></ol>`;

export const timelineScript = String.raw`
  let timelinePaint;
  const timelineOf = () => object(object(object(overview.memory)['memory/timeline'])[selectedId()]);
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
  bindCopyJSON($('timeline-copy'),timelineOf,$('timeline-status'));
`;
