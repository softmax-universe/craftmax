// The empty audit file has zero rows, not one empty pseudo-row.
export const auditRows=text=>text.split('\n').filter(Boolean).map(line=>JSON.parse(line));
