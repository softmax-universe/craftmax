// Pure HTML rendering for recorded arena scorecards. No I/O, no scoring: every
// number is shown exactly as persisted; null/absent stay visibly "unknown"/"absent".
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = value => String(value).replace(/[&<>"']/g, c => ESC[c]);

const unknown = '<span class="unk">unknown</span>';
const absent = '<span class="unk">absent</span>';
const num = value => value === null ? unknown : esc(JSON.stringify(value));

function table(head, rows) {
  const th = head.map(h => `<th>${esc(h)}</th>`).join('');
  return `<table><thead><tr>${th}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}

function section(title, body) { return `<h3>${esc(title)}</h3>${body}`; }

function renderSplits(splits) {
  if (splits === undefined) return section('Split times', `<p>${absent}</p>`);
  if (!splits.length) return section('Split times', '<p>No splits recorded.</p>');
  return section('Split times (first tick milestone held)', table(['Milestone', 'Tick'],
    splits.map(s => [esc(s.milestone), s.tick === null ? '<span class="unk">not reached / unknown</span>' : num(s.tick)])));
}

function renderChat(chat) {
  if (chat === undefined) return section('Chat metrics', `<p>${absent}</p>`);
  const metrics = table(['Metric', 'Count'], [
    ['Coordinate leaks', num(chat.coordinateLeaks)], ['Internal ID leaks', num(chat.internalIdLeaks)],
  ]);
  const msgs = chat.messages === undefined ? `<p>Messages: ${absent}</p>`
    : chat.messages.length ? table(['Speaker', 'Text'], chat.messages.map(m => [esc(m.speaker), esc(m.text)]))
      : '<p>No chat messages recorded.</p>';
  return section('Chat metrics', metrics + msgs);
}

function renderSub(subRewards) {
  const entries = Object.entries(subRewards);
  if (!entries.length) return section('Sub-rewards', '<p>No sub-rewards recorded.</p>');
  return section('Sub-rewards', table(['Name', 'Value'], entries.map(([k, v]) => [esc(k), num(v)])));
}

export function renderCard({ file, result }) {
  const owner = result.owner === undefined ? absent : esc(result.owner);
  return `<section><h2>${esc(result.task)}</h2>
<p class="meta">Source file: ${esc(file)} &middot; Owner: ${owner}</p>
<p class="reward">Recorded reward: <strong>${num(result.reward)}</strong> <small>(as persisted; not recomputed)</small></p>
${renderSub(result.subRewards)}${renderSplits(result.splits)}${renderChat(result.chat)}</section>`;
}

const CSS = 'body{font:14px system-ui,sans-serif;margin:2em;color:#111}table{border-collapse:collapse;margin:.5em 0}'
  + 'td,th{border:1px solid #999;padding:.25em .6em;text-align:left}.unk{color:#a40;font-style:italic}'
  + 'section{border-top:2px solid #333;margin-top:1.5em}.meta,small{color:#555}';

/** Self-contained document: inline CSS only, CSP forbids every network fetch and script. */
export function renderReport(cards) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>CraftMax arena scorecards</title><style>${CSS}</style></head><body>
<h1>CraftMax arena scorecards</h1>
<p class="meta">Recorded results rendered as persisted. Scores are not recomputed; unknown and absent values are shown as such. Reporting only, not physical success.</p>
${cards.map(renderCard).join('\n')}
</body></html>
`;
}
