// Display-only narration: preserve the original record inside the disclosure.
export function memoryNarration(value, section, fallback) {
  const row = value && typeof value === 'object' ? value : {};
  const clean = text => typeof text === 'string' ? text.replace(/\s+/g,' ').trim() : '';
  const category = row.coglet?.split('/').at(-1) ?? section;
  const icons = {timeline:'👁️',world:'🏠',skills:'✦',profile:'☰',updates:'↻'};
  let narrative;
  if (section === 'updates') {
    // Timeline updates carry the actual observation in diff, not in the count summary.
    narrative = category === 'timeline' ? clean(row.diff) || clean(row.summary) : [clean(row.summary),clean(row.diff).replace(/([\w ]+): ([^·]+?) → ([^·]+)/g,'$1 changed from $2 to $3')].filter(Boolean).join(' · ');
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
