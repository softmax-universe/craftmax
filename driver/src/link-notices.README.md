# Owner link status notices (pure projection)

`projectLinkNotices(previous, snapshot)` is a synchronous reducer. It returns
`{state, notices}` and never talks to a gateway, world, owner client, or
sign-in flow. This slice does not deliver link status, close issue 139, or
define wire/HTTP schemas.

Callers supply an already-local snapshot. The reducer does not parse gateway
bodies, echo `error`/`undelivered_code`/helper text, or keep extra fields.

## Snapshot

```
{
  binding: {player, server, session},   // non-empty strings, length <= 256
  gateway: 'reachable',                 // any other value is unknown/unreachable
  status: {
    version: 0+,                        // safe integer, local status generation
    linked: boolean,
    helper: boolean,
    cogent: 'ready'|'starting'|'paused'|'gone'|'away'|'connecting',
    undelivered: 0+                     // safe integer
  }
}
```

Pass only the previous returned `state` (or `null`). Never pass a gateway
payload as `previous`. Returned `state` is frozen and contains only
`binding`, `version`, `cogent`, and `undelivered`.

## Notices

At most two fixed `[Softmax]` lines, and only on a real change after a prior
active observation in the same binding:

| Transition | Text |
| --- | --- |
| `starting` | `[Softmax] Your helper is waking up.` |
| `paused` | `[Softmax] Your helper is paused.` |
| `gone` | `[Softmax] Your helper is no longer available.` |
| `away` | `[Softmax] Your helper is disconnected.` |
| `ready` after any other active `cogent` | `[Softmax] Your helper is back.` |
| `undelivered` increase | `[Softmax] Your helper didn't take that.` |

`connecting` is a valid cogent with no chat line. Repeats of the same cogent
emit nothing. A lower or equal `undelivered` is not a delivery-success notice.

## First snapshot and interruptions

The first accepted observation in a binding is silent, including first
`ready` and a non-zero `undelivered`. That is an initial baseline, not a
reconnection. The same silence applies after:

- a player, server, or session change (all retained state is dropped)
- `linked === false` or `helper === false`
- `gateway !== 'reachable'`, missing status, or a malformed status field
- a later `ready` following any of those gaps

Unknown/unreachable observations keep the last accepted `version` in the same
binding so a stale later snapshot cannot rewrite it, but they clear `cogent`
so a subsequent `ready` cannot claim the helper is "back". Invalid bindings
return `state: null`.

A status `version` less than or equal to the last accepted version is ignored
entirely, including a higher `undelivered` on that stale snapshot.
