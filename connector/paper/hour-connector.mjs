// Disposable recorded-hour host configuration, not a general runtime host.
import { Connector } from '../index.mjs';

export function recordedHourConnector({ servers, ledgerRoot, body, owner, ownerOnline, log }) {
  let announcement;
  const c = new Connector({ servers, minIntervalMs: 1, log,
    textSafety: {
      // Shared by every helper/connection for this isolated world's owner.
      root: ledgerRoot,
      context: (requestedBody, route) => {
        const a = announcement;
        const available = requestedBody === body && a?.owner.player === owner &&
          a.server === route.server && a.generation === route.generation;
        return { owner, available: Boolean(available), policy: {
          data_class: a?.owner.data_class,
          owner_online: a?.owner.online === true && ownerOnline(),
          // Explicit fixture permission; never inferred from reply args or prose.
          reply_allowed: true,
        } };
      },
    },
  });
  c.on('notification', ({ server, message }) => {
    if (message.params.body !== body) return;
    if (message.method === 'body.gone') announcement = undefined;
    if (message.method === 'body.appeared') announcement = {
      server, generation: c.routes.get(body)?.generation,
      owner: structuredClone(message.params.data.owner),
    };
  });
  return c;
}
