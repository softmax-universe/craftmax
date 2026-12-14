# Standalone Azalea scripted owner (experimental)

This is a real Rust client, not a protocol mock or a replacement for
`driver/src/owner.mjs::joinOwner`. It does not implement the Mineflayer-backed
conformance API, helper actions, inventory assertions, or the full alternate
clients idea. Existing fixtures, MCP and client-adapter are unchanged.

## Reproducible build and tests

Azalea is MIT licensed and pinned to `0.14.0+mc1.21.8` (protocol 772).
Use Rust `nightly-2025-09-28`; its unstable generic-const APIs compile this
release. `nightly-2026-12-01` fails upstream in `azalea-core/src/bitset.rs`
with E0284, so "latest nightly" is not interchangeable. The lockfile and explicit
RustCrypto prerelease constraints prevent incompatible DER/rand_core resolutions.
No patched dependency sources are needed. From the repository root:

```sh
rustup toolchain install nightly-2025-09-28 --profile minimal
rustup override set nightly-2025-09-28
cargo test --manifest-path driver/test-clients/azalea-owner/Cargo.toml --locked
# After dependencies are provisioned, no network is needed:
cargo test --manifest-path driver/test-clients/azalea-owner/Cargo.toml --locked --offline
cargo build --manifest-path driver/test-clients/azalea-owner/Cargo.toml --locked --offline
AZALEA_OWNER_BIN="$PWD/driver/test-clients/azalea-owner/target/debug/craftmax-azalea-owner" \
  cargo test --manifest-path driver/test-clients/azalea-owner/Cargo.toml --locked --offline -- --include-ignored --skip executable_paper_cleanup
# Real session cleanup (Python 3 required; Linux for the pipe test):
AZALEA_OWNER_BIN="$PWD/driver/test-clients/azalea-owner/target/debug/craftmax-azalea-owner" \
AZALEA_PAPER_JAR=/absolute/path/to/paper-1.21.8-60.jar \
AZALEA_JAVA=/absolute/path/to/jdk21/bin/java \
  cargo test --manifest-path driver/test-clients/azalea-owner/Cargo.toml --locked --offline executable_paper_cleanup -- --ignored
```

The ignored-by-default tests launch the actual executable, not this test harness
as a fake client. They cover malformed JSON, EOF, oversized input, a silent TCP
endpoint deadline, refused TCP connection bounded by deadline, shutdown, and
stdout backpressure consuming a join deadline without opening a socket.
The separate Paper test verifies real Spawn, then kick/disconnect and EOF during
an active walk, bounded owner exit and Paper's lost-connection receipt. It checks
the jar SHA-256 before starting its own loopback-only server and stops that server.
Run these commands explicitly; plain `cargo test` alone is not executable
lifecycle qualification. No existing fixture or CI workflow is modified here.

## JSONL contract

Keep stdin open while waiting for observations; EOF means cancel and close,
not "finish all queued world actions". One process owns one offline session.
Only numeric loopback `SocketAddr`s (including explicit nonzero port) are allowed;
no credentials, external hosts, DNS or SRV resolution. Never expose an offline
Paper instance publicly. Stdout is JSONL; diagnostics belong on stderr.

Each newline-terminated object has a unique ASCII `[A-Za-z0-9_-]` `id` (1–64
bytes), `deadline_ms` (1–60000), `op`, and exactly that operation's fields:

| op | fields | bounds / meaning |
| --- | --- | --- |
| join | address, username | e.g. `127.0.0.1:25791`, username 1–16 ASCII word characters; one attempt |
| chat | text | 1–256 UTF-8 bytes, no control characters; slash commands permitted |
| walk | direction, duration_ms | forward/backward/left/right; 1–5000 ms, less than deadline |
| look | yaw, pitch | finite degrees, yaw ±180, pitch ±90 |
| point | x, y, z | finite world target, ±30M, y ±2048; looks toward it (no use/attack) |
| shutdown | none | stop input, disconnect, close process |

Example (send interactively, wait for join observation before the next command):

```json
{"id":"j","deadline_ms":30000,"op":"join","address":"127.0.0.1:25791","username":"AzaleaOwner"}
{"id":"w","deadline_ms":5000,"op":"walk","direction":"forward","duration_ms":500}
{"id":"s","deadline_ms":1000,"op":"shutdown"}
```

Input is limited to 4096 bytes including newline, eight queued commands and 1024
unique IDs per process. Invalid UTF-8/JSON, unknown operations/fields and invalid
bounds are rejected. Oversized/unterminated lines and queue overflow terminate.
Deadlines start when a full line enters the bounded input queue; actions execute
serially. Duplicate IDs are rejected. Malformed input has `id:null` because it
cannot be safely correlated. Output writes have a separate one-second bound.

`accepted` means validation/admission ONLY, never login/movement success.
`observation` for join requires Azalea's actual Spawn event. Other observations
explicitly say `effect_verified:false`: chat only submitted an input, and
walk/look/point expose local Azalea state, not server acknowledgement or proof
of arrival. Walk always stops its input at the duration boundary. Deadline,
EOF, signal and disconnect cancel the active operation, stop walking and
request disconnect; `closed` records the reason. The process exits after a
100 ms grace period, ending all Azalea/stdin threads and sockets. No reconnect
or command replay occurs. Azalea's builder swallows some pre-login TCP errors;
these end at our deadline rather than reporting a fabricated login/disconnect.

## Actual qualification evidence (2026-12-14)

On Linux x86_64, `nightly-2025-09-28`, locked build and offline tests passed.
A separate disposable, unmodified Paper `1.21.8` build 60 was downloaded from
PaperMC and SHA-256 checked:
`8de7c52c3b02403503d16fac58003f1efef7dd7a0256786843927fa92ee57f1e`.
It ran on loopback port 25791 with Temurin 21, offline mode and secure-profile
enforcement disabled. No existing demo fixture, adapter or proxy was used.

The compiled executable emitted a correlated `join` Spawn observation at
`[-2.5,-60,4.5]`; Paper logged `AzaleaQual joined the game` and the test chat.
Chat, look, point and 500 ms forward walk all emitted observations. Local walk
position changed to approximately `[-1.5762,-60,2.8401]`; this is not an assertion
of server-approved arrival. A second connection was made operator only in this
disposable server and sent `/kick AzaleaQual qualification-disconnect`: the
owner emitted `closed` with `reason:disconnected` and exited zero with stdin
still open. Shutdown was exercised separately. The disposable server was stopped.
No LLM or paid compute was used for game qualification.

This proves actual pinned API compilation, protocol login, command submission
and disconnect cleanup on Paper 1.21.8. It does NOT prove Mineflayer conformance
parity, CraftMax helper authority, semantic task success, production account
login or compatibility with the repository's newer Paper fixture.
