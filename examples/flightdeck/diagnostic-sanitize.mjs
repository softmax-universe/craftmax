// Do not expose provider keys or bootstrap credentials through diagnostics.
export function sanitize(value, env = process.env) {
  // Read only credential values; materializing every environment value on each
  // refresh is expensive. Re-scan keys each call so rotations are not cached.
  const secrets=Object.keys(env).filter(key=>/KEY|TOKEN|PASSWORD|CREDENTIAL|SECRET/.test(key))
    .map(key=>env[key]).filter(val=>val?.length>=8);
  const redact=text=>{
    for(const secret of secrets)if(text.includes(secret))text=text.split(secret).join('[redacted]');
    // Most observation strings contain no credential marker. This deliberately
    // over-inclusive prefilter only skips the three replacements when none can match.
    if(!/sk-|ghp_|gho_|github_pat_|AIza|Bearer|api[_-]?key|token|password|credential|secret|authorization/i.test(text))return text;
    return text.replace(/\b(?:sk-|ghp_|gho_|github_pat_|AIza)[A-Za-z0-9_-]+/g,'[redacted]')
      .replace(/(Bearer\s+)[^\s"',;}]+/gi,'$1[redacted]')
      .replace(/(["']?(?:api[_-]?key|token|password|credential|secret|authorization)["']?\s*[=:]\s*)(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^\s,;}]+)/gi,'$1[redacted]');
  };
  return JSON.parse(JSON.stringify(value,(key,item)=>{
    if(!['prompt_tokens','cached_tokens','completion_tokens','reasoning_tokens'].includes(key) && /secret|token|password|credential|authorization|api.?key/i.test(key))return '[redacted]';
    if(typeof item==='string')return redact(item);
    // Native observations/receipts may carry arbitrary object keys too.
    if(item && typeof item==='object' && !Array.isArray(item))
      return Object.fromEntries(Object.entries(item).map(([name,value])=>[redact(name),
        !['prompt_tokens','cached_tokens','completion_tokens','reasoning_tokens'].includes(name) && /secret|token|password|credential|authorization|api.?key/i.test(name)?'[redacted]':value]));
    return item;
  }));
}
