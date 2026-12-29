# D1b historical source archive

`d1b-source-a7d7202.json.gz` contains original Git blob bytes, not regenerated
source, current checkout files, or expected hashes copied from the evidence.
It makes the provenance test independent of unreachable branch history and
works even in a shallow checkout or source archive. The test never fetches or
regenerates this fixture.

Source repository: https://github.com/softmax-universe/craftmax

- Source revision: `a7d720257b4759c7bb10529699207420b565278f`.
- Evidence revision: `3094a3530c3cc382a721e4d8d2e8b6d80fb09f87`.
- Original evidence blob: `f813dd4758e3a0b6d8a012a02f9978c9d14412f4` (74,424 bytes).
- Evidence SHA-256: `3c0d719f7538d1aaea6b2390952d693b22869576329ef19d44d78f0c5e588c36`.
- Compressed archive SHA-256: `06d55a14cd5a5c1eb194e9e3a8599a403125ce84411be560e25ea3c7ed873532`.

The two revisions are not available in a fresh single-branch clone of main.
They were explicitly fetched **only while authoring** this archive:

```sh
git fetch --no-tags origin a7d720257b4759c7bb10529699207420b565278f 3094a3530c3cc382a721e4d8d2e8b6d80fb09f87
```

Inventory was exported with `git ls-tree -r --name-only` at the source revision,
selecting exactly these paths (621 files):

```text
adapter/src/main
spec/v0.1
driver/src
minds/core
minds/reply-filter
evals/stories
stories/US-OWN-05.yaml
stories/US-OWN-07.yaml
stories/US-OWN-20.yaml
evals/replies/story-map.json
```

For every lexically sorted path, `git show <source-revision>:<path>` was read
as bytes and base64 encoded. The archive is UTF-8 JSON with keys `revision`
and `files` (path to base64 bytes), serialized using Python `json.dumps` with
`separators=(',', ':')`, followed by a newline and `gzip.compress(..., mtime=0)`.
The authoring verification compared all 621 paths and every SHA-256 against
the original evidence, and checked that the checked-in evidence was byte-for-byte
identical to `git show <evidence-revision>:docs/evidence/reply-filter/d1b-d0c3b8c-before-trace-fix.jsonl`.

The test pins both complete inputs, compares the exact inventory, recomputes
all 621 SHA-256 values from decoded historical bytes, and asserts all failure
metadata. Changing the archive or evidence must fail, not silently refresh a pin.
This is historical nonsecret provenance, not a new story execution, security
incident closure, or live Paper/model verification.
