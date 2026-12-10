# Actual Speaker owner-context regression (opt-in)

`owner-grounding-speaker.test.mjs` runs the pinned, unmodified upstream Controller,
AIDE interface, message router, Speaker and sandboxed Pi against an authored,
loopback-only OpenAI-compatible SSE provider using upstream `modelConfig` support.
No inference lease or paid provider is used. The CraftMax adapter is the existing
WebSocket endpoint fixture, **not Paper**; the AIDE backend is real, not a fixture.

Six sequential turns cover game and Command Deck ingress, each with original ray,
changed ray, and no target. Assertions compare the entire command-time snapshot
and command ID at the actual provider HTTP boundary, require real Speaker
`send_message` posts and completed request outcomes, and reject all adapter world
actions. Provider input captures and actual Pi transcripts remain in the printed
workspace. The no-target recorded reply is a clarification question.

**Scope:** this closes the prompt/context transport gap only. Recorded replies do
not measure model accuracy. This test does not prove Speaker/Builder world-action
execution or adapter-shown grounding wording. Keep the separate Paper action and
text-gate proofs; do not describe this test as a replacement for them.

## Run in an upstream-compatible Linux environment

Install upstream controller dependencies and upstream speaker package/lockfile
into `/opt/aide/pi`, with Node 24 at `/usr/local/bin/node`, bubblewrap and git.
Set `TMPDIR` to a directory inside the owning workspace, then:

```sh
AIDE2_HARNESS_V4=/absolute/path/to/aide-harness \
CRAFTMAX_TEST_SPEAKER=1 node --test connector/test/owner-grounding-speaker.test.mjs
```

For workspace-only provisioning (no system filesystem writes), copy the upstream
speaker `package.json`/`package-lock.json` into sibling `speaker-runtime`, run
`npm ci --omit=dev --ignore-scripts` there, and create `tools.mjs`. With sibling
`node24`, `speaker-tmp` and `aide-harness`, run from the CraftMax repository:

```sh
bwrap --bind / / --dev /dev --tmpfs /opt --dir /opt/aide \
  --ro-bind "$PWD/../speaker-runtime" /opt/aide/pi \
  --tmpfs /usr/local/bin \
  --ro-bind "$PWD/../node24/node_modules/node/bin/node" /usr/local/bin/node \
  --setenv PATH /usr/local/bin:/usr/bin:/bin \
  --setenv TMPDIR "$PWD/../speaker-tmp" \
  --setenv AIDE2_HARNESS_V4 "$PWD/../aide-harness" \
  --setenv CRAFTMAX_TEST_SPEAKER 1 \
  -- /usr/local/bin/node --test connector/test/owner-grounding-speaker.test.mjs
```

The outer namespace provisions fixed image paths only; upstream Pi still launches
its own unchanged bubblewrap sandbox. Requires working unprivileged namespaces.
