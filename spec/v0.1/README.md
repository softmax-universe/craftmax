# Helper interface v0.1: JSON Schemas

The source of truth for the wire in [docs/demo/wire.md](../../docs/demo/wire.md). The driver (`driver/src/schema.mjs`, Ajv) and the reference adapter (networknt json-schema-validator) validate with these same files. They use plain draft 2020-12 only: relative `$ref`, `$defs`, `const`, `enum`, `pattern`, `oneOf`, `anyOf`, `not`, `additionalProperties: false`, integer and length bounds. No `format`, no `$dynamicRef`, no custom keywords.

## Files

| Path | What |
| --- | --- |
| `defs.json` | Shared pieces: `pos`, `body_id` (`h_…`), `player_id` (`p_…`), `data_class`, `action_id`, `held`, `resource_id`, `changed`, `deadline_s`, `seq`, `at` |
| `jsonrpc/{request,response,error,notification}.json` | JSON-RPC 2.0 framing. `error.json` pairs each JSON-RPC `code` with its `data.code` |
| `hello/params.json`, `hello/result.json` | The handshake |
| `ops/<method>.json` | An action's `params` (`body`, `deadline_s`, `args`). `properties.args` is the arguments schema with defaults; `$defs.done` is the result when it ends `done` (code and evidence) |
| `events/<method>.json` | An event's `params` (`seq`, `at`, `body`, `data`) |
| `result.schema.json` | An action's `result` (`status`, `code`, `note`, `evidence`); `oneOf` pairs each status with its codes |
| `codes.json` | The tables as data: codes by status, the done code per op, JSON-RPC errors with `data.code` and close code, close codes |
| `link/{status,link,error}.json`, `link/codes.json` | The owner-to-cogent link HTTP surface of the gateway (not the helper wire): `POST /v1/link/status`, `PUT`/`DELETE /v1/link`. Schemas are `$defs` per request and response; `codes.json` is the error table (HTTP status per code), routes and limits as data. Examples are in `examples/link/{valid,invalid}`, each `{route, kind, why, http_status?, message}`, validated by `driver/test/link-schema.test.mjs`. Design: [owner-cogent-link](../../docs/ideas/owner-cogent-link.md) |
| `index.json` | Method → file, task or instant, done code. Also derivable from file names |

Every file has an `$id` under `https://softmax.com/craftmax/spec/v0.1/` that matches its path here, so a validator can map that prefix to this directory. Nothing is fetched from the network.

## Examples

`examples/valid/*.json` must validate; `examples/invalid/*.json` must not. Each file is a wrapper:

```json
{"direction": "to_adapter", "kind": "action", "why": "…", "expect_code": "bad_args", "message": {…}}
```

- `direction`: `to_adapter` (runtime → adapter) or `to_runtime` (adapter → runtime).
- `kind`: what the message is validated as: `hello`, `action`, `hello_result`, `result`, `error`, `event` (or `batch` for an invalid array).
- `op` (optional): for a response, the method it answers (`hello` or an action). With an action op, a `done` result is also checked against that op's `$defs.done`.
- `expect_code` (invalid, `to_adapter` only): the `data.code` the adapter answers with: `bad_message`, `unknown_op` or `bad_args`.
- `message`: the wire message, exactly as sent.

File names are `<kind>.<method or case>.json`. Run them with `npm --prefix driver test`.

## Decisions where wire.md is open

- **IDs are strings only**, 1 to 128 chars. JSON-RPC allows numbers; wire.md says "a string". An error response's `id` may be `null` (for `parse_error` and `bad_message`, when the id couldn't be read).
- **`args` is always required**, `{}` when an action has none or all have defaults. `deadline_s` is required for instant actions too.
- **`hello` `version` is any `MAJOR.MINOR` string** in the schema, so an unserved version is answered `unsupported_version` (-32002, close 4002) and not `bad_args`. The hello result's `version` is `"0.1"`.
- **Owner pose events are opt-in.** The first successful `hello` can request `extensions: ["owner_snapshot_v1"]`. The result echoes enabled extensions and omits the field for a legacy session. Without this extension, `mc.heard`, `mc.clicked`, and `menu.chosen` omit `data.owner_snapshot`, and `mc.state` omits `data.owner.snapshot`. Legacy interaction fields and the explicit `mc.query` owner operation keep their existing behavior. Repeated hellos report the original negotiation without replacing the connection or resetting its limits. If an older adapter refuses the extended hello with `bad_args`, retry once on the same socket with no `extensions` field.
- **A failed `hello` params check is `bad_args`**, like any other request. A request whose framing fails (unknown top-level field, wrong `jsonrpc`, bad `id`) is `bad_message`.
- **Block, item and entity names are namespaced resource IDs** (`minecraft:dirt`), lowercase, without block states.
- **`held` is `null` for an empty hand**, never `count: 0`; `count` is 1 to 64.
- **Evidence when not `done`** may hold any of the known evidence fields (`pos`, `changed`, `held`, `what`, `blocks`, `inventory`, `entities`, `clear`, `cancelled`, `shown`, `moderation`, `retry_after_ms`); only `rate_limited` requires positive `retry_after_ms`; unknown fields are still refused. On `done`, the op's `$defs.done` says which are required.
- **Status/code pairing** is enforced per status (`result.schema.json`). Which non-done codes an op can produce (for example `target_changed` only for `mc.dig`) is not enforced.
- **`error.data` holds only `code`.** No extra detail field yet.
- **Bounds wire.md doesn't give:** `note` and `mc.reply` `text` at most 1,000 chars; `mc.heard` `text` at most 256 (the vanilla chat limit); `server` name 1 to 64; IDs after `h_`/`p_` use `[0-9A-Za-z_-]`, at most 72 chars total; `y` within −2048..2047 and `x`/`z` within ±30,000,000.
- **`body.appeared` `kind` is `allay`, `golem` or `player`**; `name` must start with `[AI] `; `capabilities.moves` is `fly` or `walk`; `inventory_stacks` declares capacity; `capabilities.ops` lists method names. Optional `bare_hand_drops` is `block` (reference fixture) or `vanilla` (tool-dependent). The conformance rig preserves legacy allays omitting it as `block`, but requires a player to declare it explicitly. Optional `max_helpers_per_owner` reports the host cap when it enables local staff spawning. Unloaded persistent bodies may consume slots.
- **Inventory observations are multi-stack arrays**, in both `mc.state` and `mc.query` results. Capacity is a per-body runtime invariant, not a global one-stack schema limit. The reference allay carries one stack; the walking iron-golem reference body carries nine. Both expose the same ordinary operations. Inventory entries describe occupied stacks, not stable slot IDs.
- **Villager clicks require correlation:** `villager.clicked` carries an opaque `click` (1–128 chars), `player`, `data_class`, `villager` and opaque `quest_state` (object, at most 32 top-level properties, arbitrary JSON children within the frame cap), without owner position or ray. `villager.say` is instant and requires the same `villager`, `player`, `click` plus 1–1000 chars of `text`. Body/villager equality and single-use, session-bound eligibility are handler checks, not schema constraints. Unknown/expired/consumed/session-invalid tokens are `rejected` / `too_late`; omitted required wire fields are `bad_args`. Done evidence is identical to `mc.reply` (`shown`, `moderation`). See wire.md for the configurable 3 s monotonic response window and local fallback semantics.
- **Addressed village chat (reference opt-in):** Staff `/cmvillager chat on` enables nearby exact-name-prefixed chat as `villager.clicked` with optional `text` (1–256 code points). Same six-block proximity, single-use token, session, response deadline and private fallback apply. Ordinary fixtures default off. Consumers may ignore `text`; it is untrusted player input, not prompt authority.
- **`seq` starts at 1.**
- **Living village reference operations:** `villager.move` is a ground-only task with required integer `x,y,z` (no player-follow or configurable radius). `arrived` includes actual floored `pos` within one block of the goal. Staff `villagers.yml` bounds fence both destination and every swept body footprint; no dig/place is available. Legacy spawns remain stationary; an optional profession on `/cmvillager spawn NAME X Y Z PROFESSION` enables movement. `villager.look` instantly faces a nearby same-world `target` (`h_` villager/helper or opaque online `p_`), returning `looked` with empty evidence. `villager.say_local` takes only bounded `text`, not a click or player, returning standard moderated `shown` evidence. It broadcasts within configured speech radius (default 16, maximum 32), applying the minor policy to every listener. The adapter admits at most one ambient attempt/body and four globally per rolling second, in addition to connection limits; session replacement cannot reset this budget. No nearby listener returns `no_owner_online`. Click-bound `villager.say` is unchanged. Product text transports fail closed for ambient speech pending separately trusted ambient provenance; conformance probes use the existing fixture transport.