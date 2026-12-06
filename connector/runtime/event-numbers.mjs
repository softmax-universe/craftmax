// Private selected-event carriage, NOT a change to the game wire or surface SDK.
const MARKER = '__craftmax_decimal_v1__';
const own = (v, key) => Object.hasOwn(v, key);
const keys = (v, names) => v && !Array.isArray(v) && typeof v === 'object' &&
  Object.keys(v).length === names.length && names.every(k => own(v, k));

export function unpackEvent(value, depth = 0) {
  if (depth > 48) throw Error('selected-event nesting limit');
  if (Array.isArray(value)) return value.map(v => unpackEvent(v, depth + 1));
  if (value && typeof value === 'object') {
    if (own(value, MARKER)) {
      if (!keys(value, [MARKER])) throw Error('ambiguous selected-event marker');
      const tagged = value[MARKER];
      if (keys(tagged, ['object'])) {
        if (!Array.isArray(tagged.object)) throw Error('invalid literal object');
        const names = new Set();
        const pairs = tagged.object.map(pair => {
          if (!Array.isArray(pair) || pair.length !== 2 || typeof pair[0] !== 'string' || names.has(pair[0]))
            throw Error('invalid literal entry');
          names.add(pair[0]);
          return [pair[0], unpackEvent(pair[1], depth + 1)];
        });
        if (!names.has(MARKER)) throw Error('unnecessary literal escape');
        // fromEntries preserves own __proto__ keys, without prototype assignment.
        return Object.fromEntries(pairs);
      }
      if (!keys(tagged, ['mantissa', 'exp'])) throw Error('invalid decimal marker');
      const m = tagged.mantissa, exp = tagged.exp;
      if (!Array.isArray(m) || m.length !== 3 || !m.every(Number.isSafeInteger) ||
          ![0, 1].includes(m[0]) || m[1] < 0 || m[1] > 99_999_999 || m[2] < 0 || m[2] >= 1_000_000_000 ||
          !Number.isSafeInteger(exp) || exp < -324 || exp > 308)
        throw Error('invalid decimal limbs');
      const digits = m[1] ? `${m[1]}${String(m[2]).padStart(9, '0')}` : String(m[2]);
      // One correctly-rounded decimal -> binary64 conversion. Never multiply
      // binary floats: that loses mantissa bits and underflows subnormal values.
      const number = Number(`${m[0] ? '-' : ''}${digits}e${exp}`);
      if (!Number.isFinite(number) || Number.isInteger(number)) throw Error('invalid fractional decimal');
      return number;
    }
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, unpackEvent(v, depth + 1)]));
  }
  if (typeof value === 'number' && !Number.isSafeInteger(value)) throw Error('non-profile selected-event number');
  if (value === null || ['boolean', 'string', 'number'].includes(typeof value)) return value;
  throw Error('non-JSON selected-event value');
}

// Invoke only on an authenticated enrolled runtime session, after its authority
// checks. Controls, action outcomes, args and scope never enter this codec.
export function unpackSelectedEvent(request, selectedEvents) {
  const data = request?.params?.data;
  const message = data?.message;
  if (request?.method !== 'surface.event' || data?.kind !== 'coglet.event' ||
      message?.type !== 'event' || !selectedEvents.includes(message.body?.kind)) return request;
  if (message.body.kind === 'action.outcome') throw Error('outcome is not a selected game event');
  return { ...request, params: { ...request.params, data: { ...data,
    message: { ...message, body: { ...message.body, payload: unpackEvent(message.body.payload) } } } } };
}
