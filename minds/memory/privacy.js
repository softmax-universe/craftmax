// Pure positive projections. Identities and memberships are supplied by the trusted
// host, never by model replies, world objects, or an owner's delegation claim.
export const playerId = v => typeof v === 'string' && /^p_[0-9A-Za-z_-]{1,126}$/.test(v);
const scopeId = v => typeof v === 'string' && /^[0-9A-Za-z_-]{1,128}$/.test(v);
const scopes = {plot_shared:'plotId', village_public:'villageId'};
export function privacyTags(record = {}) {
  const authorId = playerId(record?.authorId) ? record.authorId : null;
  const key = typeof record?.visibility === 'string' && Object.hasOwn(scopes, record.visibility) ? scopes[record.visibility] : null;
  // An incomplete shared scope cannot be promoted by later membership changes.
  return key && scopeId(record[key])
    ? {authorId, visibility:record.visibility, [key]:record[key]}
    : {authorId, visibility:'owner_private'};
}
export function canRead(record, reader = {}) {
  const tags = privacyTags(record);
  if (!playerId(reader?.readerId) || !tags.authorId) return false;
  if (tags.visibility === 'owner_private') return reader.readerId === tags.authorId;
  const key = scopes[tags.visibility];
  const memberships = key === 'plotId' ? reader.plotIds : key === 'villageId' ? reader.villageIds : null;
  return !!key && Array.isArray(memberships) && memberships.includes(tags[key]);
}
export const memoryPoint = p => p && ['x','y','z'].every(k => Number.isSafeInteger(p[k]))
  ? {x:p.x,y:p.y,z:p.z} : null;
const nameOK = name => /^[a-z][a-z0-9_-]{0,47}$/.test(name);
export function projectPlaces(places) {
  return Object.fromEntries(Object.entries(places ?? {}).filter(([name,row]) => nameOK(name) && memoryPoint(row))
    .map(([name,row]) => [name,{...memoryPoint(row),...privacyTags(row)}]));
}
export function projectNotes(notes) {
  return (Array.isArray(notes) ? notes : []).filter(row =>
    (row?.key === 'material' && typeof row.value === 'string' && /^minecraft:[a-z0-9_]{1,48}$/.test(row.value))
    || (row?.key === 'reply-style' && ['brief','normal'].includes(row.value)))
    .map(row => ({key:row.key,value:row.value,...privacyTags(row),
      ...(row.lowValue === true && Number.isSafeInteger(row.expiresAt) && row.expiresAt >= 0
        ? {lowValue:true,expiresAt:row.expiresAt} : {})}));
}
// Return facts only. Never expose controller state, outboxes, identities or raw text
// as an accidental prompt/status/listing API. Legacy authorless rows stay unreadable.
export function memoryForReader(snapshot, reader = {}) {
  return {places:Object.fromEntries(Object.entries(projectPlaces(snapshot.places))
    .filter(([,row]) => canRead(row,reader)).map(([name,row]) => [name,memoryPoint(row)])),
  notes:projectNotes(snapshot.notes).filter(row => canRead(row,reader)).map(({key,value}) => ({key,value}))};
}
