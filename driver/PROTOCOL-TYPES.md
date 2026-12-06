# Protocol types (no runtime build)

Node 22 continues to execute `.mjs` directly. TypeScript is a development-only
checker; declarations are generated with Node built-ins, not a codegen package.

After editing `spec/v0.1/` or `minds/reply-filter/rules.json`:

```sh
npm --prefix driver run gen:types
npm --prefix driver run typecheck
npm --prefix driver test
```

Commit `driver/src/protocol.d.ts` with its inputs. `protocol-types.test.mjs` checks
byte-for-byte freshness, runs `tsc --noEmit`, and compiles both accepted examples
and rejected wire-contract mistakes. CI's `driver-unit` includes these checks;
changes to spec or the approved menu vocabulary also select that job. Generation
supports `--stdout` for comparison and `--check` for a read-only freshness check.

`Connector.act` returns a typed JSON-RPC response (check `error` first).
`AgentSession.act` returns its result and throws protocol errors. Narrow
`status === 'done'` before using operation-specific evidence, then narrow
`evidence.what` for `mc.query`. `AgentSession.events({op: 'mc.heard'})` preserves
the selected event payload; without a filter, narrow `event.method` instead.
`Connector.connect` accepts hello options and returns typed hello limits.
Typed action callers supply an argument object, including `{}` for `mc.stop`.

The generator preserves required/optional fields, literals, references, arrays,
scalar dictionaries and the spec's `oneOf` variants, including forbidden fields
in mutually exclusive branches. Approved menu items bind each job to its own
approved label(s), not merely to the union of all labels. When rules are absent,
menu wire types remain unrestricted strings; the standalone kit uses its bundled
identical rules. Runtime validation and moderation still enforce numeric bounds,
patterns, array limits, unique slots, authorization and semantic constraints:
declarations do not replace those gates.

All `driver/src/*.mjs` files opt into `// @ts-check`; a test prevents new files
from silently omitting it. `checkJs: false` in the project config keeps imported
code in other subsystems (minds, kit and third-party packages) outside this
migration, without suppressing any driver source. Legacy unannotated internals
remain inferred/dynamic; the public protocol APIs and compile fixtures carry
explicit types. `skipLibCheck` avoids pre-existing invalid third-party
Mineflayer/Prismarine declarations. There are no `@ts-ignore` or `@ts-nocheck`
exceptions in driver sources.
