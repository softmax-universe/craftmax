// Persistent follow is a host-owned sequence of bounded adapter tasks. Renew only
// a confirmed duration expiry, never an uncertain receipt or owner/transport loss.
// Every slice uses the existing live body lease; Stop/steering revokes that lease.
export const FOLLOW_SLICE_S = 30;

const sliceExpired = outcome => outcome?.source === 'adapter' &&
  outcome.result?.status === 'done' && outcome.result?.code === 'deadline_reached';

/** Omitted seconds persists until revoked; explicit seconds is one exact task. */
export async function actFollow({ act, args, shouldContinue = () => true }) {
  if (Object.hasOwn(args, 'seconds')) return act('mc.follow', args, Math.max(10, args.seconds));
  let outcome = { source: 'local', disposition: 'not_dispatched' };
  while (shouldContinue()) {
    outcome = await act('mc.follow', { ...args, seconds: FOLLOW_SLICE_S }, FOLLOW_SLICE_S);
    if (!sliceExpired(outcome)) break;
  }
  return outcome;
}
