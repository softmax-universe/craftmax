// A name prefix binds one command without changing the selected helper.
export function addressedHelper(text, roster) {
  const words = text.trimStart().toLocaleLowerCase();
  const matches = roster.filter(helper => {
    const name = typeof helper.name === 'string' ? helper.name.replace(/^\[AI\]\s*/i, '').trim().toLocaleLowerCase() : '';
    return name && words.startsWith(name) && /^[\s,:!?.-]/u.test(words.slice(name.length));
  });
  if (matches.length > 1) throw Error('Ambiguous helper name; select a helper explicitly');
  return matches[0]?.body;
}
