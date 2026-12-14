// Ingress rejection only, not ASR prompt construction or transcript cleaning.
// Preserve the prompt-echo rejection introduced by the host before cutover.
// Validate an already constructed hint at the HTTP boundary; never build one here.
export function properNamePrompt(value) {
  if(typeof value!=='string' || value.length>64)return '';
  return /^(?:\p{Lu}[\p{L}\p{M}'’-]{0,23})(?:, \p{Lu}[\p{L}\p{M}'’-]{0,23})*\.$/u.test(value)?value:'';
}
export function isASRPromptEcho(raw, prompt = '') {
  if (typeof raw !== 'string' || !/^\s*ChatGPT\b[\s,:.!-]*/i.test(raw)) return false;
  const rest = raw.replace(/^\s*ChatGPT\b[\s,:.!-]*/i, '').trim();
  const normalize = text => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  return !normalize(rest) || /^Minecraft voice command to a helper\b/i.test(rest)
    || (!!normalize(prompt) && normalize(rest) === normalize(prompt));
}
