// Readable text for the native planner's standing-policy layer (L1). The
// native product serializes {instruction, output, finish}; render it as prose
// rather than a metadata table.
export function policyText(content) {
  if (typeof content === 'string') return content;
  if (content === null || typeof content !== 'object') return '';
  const output = content.output && typeof content.output === 'object'
    ? Object.entries(content.output).map(([key, value]) => `- ${key}: ${typeof value === 'string' ? value : JSON.stringify(value)}`).join('\n')
    : typeof content.output === 'string' ? content.output : '';
  return [content.instruction, output && 'Output contract:\n' + output, content.finish && 'Finish: ' + content.finish]
    .filter(part => typeof part === 'string' && part).join('\n\n');
}
