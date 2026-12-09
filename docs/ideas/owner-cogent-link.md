---
status: idea
priority: high
issue: 139
source: pomme-softmax SOFTMAX.md, pomme-softmax/src/helper.rs, invite.rs, stand_in.rs; coworld-minecraft-api server/craftmax-gateway/gateway.mjs, server/RUNBOOK.md (CraftMax gateway, AuthMe); cocraft-coworld-factory plugin/coworld-paper CoworldPaperPlugin.java (/link <CODE>, dynamic whitelist); loopy environments/arc_agi/worlds/minecraft/helper.cjs (AuthMe)
created: 2026-12-09
---

# Write the owner-to-cogent link protocol into the spec

- **Subsystem:** spec, connector, driver
- **Depends on:** [docs/specs/active/2026-12-09-minecraft-consolidation.md](../specs/active/2026-12-09-minecraft-consolidation.md) (moves the gateway to `connector/gateway`), [reply-filter](reply-filter.md), [mesh-and-credentials](mesh-and-credentials.md)
- **Folds in:** cogent status and presence notices (no separate doc)

## Problem / Motivation

The only working path from a player's helper to their own cogent is the CraftMax gateway in coworld-minecraft-api plus the Pomme fork. It works end to end against softmax.com on a local copy of the server (SOFTMAX.md "What has been checked"), but the contract lives in prose and code in two other repos. `spec/v0.1/` has no `link/` folder, `connector/aide2.mjs` already emits `status: refused` on close codes 1008/4001/4003 with nothing above it that drops the credential, and no test client can link. The consolidation spec moves the code. This idea makes the protocol a spec any client (Pomme, a launcher, a web page, the test owner) can implement.

## Proposed Design

- **`spec/v0.1/link/`**: schemas and examples for the gateway's HTTP surface, as `gateway.mjs` serves it today:
  - `POST /v1/link/status {player, known?}` with no credential → `{linked, helper, cogent?, undelivered?, undelivered_code?, version}`. `cogent` ∈ `ready|starting|paused|gone|away|connecting`. If `known` equals the current `version`, the gateway holds the request until the status changes or `holdMs` passes (long-poll push over plain HTTP).
  - `PUT /v1/link {player}` with `Authorization: Bearer <token>`: the gateway resolves account and workspace (`/whoami`, `/v2/hermes`) before storing anything. `DELETE /v1/link` removes the account's links. Errors: `invalid_request` 400, `invalid_token` 401, `no_workspace` 409, `player_linked` 409 (first account to link a name keeps it), `softmax_unavailable` 502.
- **Client rules** (normative, from SOFTMAX.md): open the AIDE SDK browser sign-in at most once per join and only when `helper && !linked`; send the bearer once and keep nothing; send it only to addresses that resolve on the tailnet (or an explicit `CRAFTMAX_GATEWAY` loopback for local servers); an unreachable gateway means say nothing; on any other server, ask nothing.
- **Gateway rules:** the credential is the gateway's own, account-wide (Softmax has no per-workspace credential) with about a year's life, stored `links.json` mode 0600. When the relay refuses it (`status: refused`), drop the token, keep the name→account binding, and the next join asks again.
- **Notices:** the client shows `[Softmax]`-tagged chat lines from status transitions: waking (`starting`), paused, gone, disconnected (`away`), back (`ready` after any other state), and "didn't take that" when `undelivered` rises. The wording table lives in the spec so all clients say the same thing.
- **Player class:** replies to a player stay at reply-filter's fixed sentences (`strict-allowlist`) until an operator runs `helper class <player> adult` (persisted in `classes.yml`). Only then may the gateway pass `policy.mode: blocklist-moderation`. This is the existing reply-filter rule (spec §2), restated as a link precondition, not a second filter.
- **AuthMe:** `driver/src/owner.mjs` answers AuthMe's `/register` and `/login` prompts on offline-mode servers, as loopy's `helper.cjs` does: a random password per `(host, port, lower(name))` in a 0700 state dir, file mode 0600 created with `wx`; a login prompt with no stored password fails as "name belongs to another player".
- **Test support:** port pomme `stand_in.rs` to `connector/test-support/softmax-stand-in.mjs`: a loopback fake for the account/workspace API and one workspace's AIDE 2 relay with a scripted cogent (`refusals`, `refuse_as`, `lost_sends`, `bad_gateways`, `refuse_credential`, `replies`). It records every request in order.

## What Not to Take / Non-Goals

- No Softmax credential in the game client, the OS keychain or the adapter (the pre-2026-12-08 Pomme design).
- CoCraft's `/link <CODE>` plus dynamic whitelist needs a server plugin that admits players. Not taken: the adapter stays product-neutral. A code flow can be a second client binding of the same `PUT /v1/link` later.
- No per-workspace scopes, no in-game "unlink" UI, no `softmax-invite` cogent-as-player path.
- No change to adapter safety: class defaults to `minor`, and the host's moderation stays final.

## Acceptance Criteria

- [ ] `spec/v0.1/link/` schemas validate every example and every response `gateway.mjs` produces in `connector/gateway` tests (`npm --prefix connector test`).
- [ ] A stand-in test proves: a status call carries no `Authorization`; the link carries the token the approval made; a second join with `linked: true` opens no sign-in; a `known` long-poll returns within 100 ms of a helper spawn and after `holdMs` otherwise.
- [ ] `softmax-stand-in.mjs` with `refuse_credential: true` → gateway emits `refused`, deletes the token from `links.json` (file stays mode 0600), keeps the account binding, and the next status reports `linked: false`.
- [ ] Second account linking the same name → 409 `player_linked`; links unchanged.
- [ ] A Paper test: owner not in `classes.yml` gets only fixed-sentence replies; after `helper class <owner> adult` over RCON the next reply is free text that passed `blocklist-moderation`.
- [ ] `CRAFTMAX_OWNER_PAPER=1` test on a disposable Paper with AuthMe: first join registers, rejoin logs in, the password file is 0600, and a deleted password file fails the join with the named reason.
- [ ] Status transitions produce the spec's `[Softmax]` notice table in a pure unit test, one line per transition and none for a repeat or an unreachable gateway.
