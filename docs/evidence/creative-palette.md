# CB-2 palette qualification

Required invariant: construction uses the same supported full-cube IDs in the
pure validator and reference adapter, without granting stock, expanding dig loot,
or weakening per-action permission/reach/support checks. CK still owns policy.

The canonical table has 111 entries (99 additions): all 16 colours each of wool,
concrete and terracotta, common planks/stone variants, and the original 12.
Logs/slabs/pillars are not added because they need orientation/state contracts.
RGB values are reproducible pinned-vanilla texture averages, not biome/lighting
promises; see `minds/core/build.README.md` and `scripts/build_palette.py`.

Local observations on the assembled source:

- Adapter `./gradlew --no-daemon test jar`: 615 tests, zero failures/errors/skips.
  Set JAVA_HOME to Java 21 for the existing certificate fixture.
- Guarded build/core/palette tests: 151 passed, zero failures/skips.
- Extracted kit and reviewed send-site census: 51 passed, zero failures/skips.
  Only the three changed executable census entries were refreshed.
- Pinned client texture regeneration exactly reproduced all 111 RGB entries.
- Paper CB-2: all 111/111 materials placed through the public reducer from a
  stocked chest; every batch passed owner block/chest/equipment packets, per-slot
  RCON and per-material source + hand + placements + drops conservation. Repeated
  designs consumed nothing; extra retained-source stock was correctly rejected.
  Palette test passed in 355248.113 ms, with zero skips.
- The full build run was 4/5, NOT a full-suite pass: shape 12/12 (292 cells),
  restock and mixed/repeat passed; roof finished but measured 95008.793 ms,
  exceeding the unchanged 90000 ms engineering ceiling under concurrent host
  load. A fresh roof qualification remains required; no budget was relaxed.
- Doctor: 126 checks passed, with two existing section-budget warnings in the
  unchanged project note. Full exact-head hosted CI remains a landing gate.

The source manifest also changed, so D1b was actually rerun, not rehashed.
`reply-filter/d1b-product-stories.jsonl` contains six fresh public CLI executions
(OWN05/07/20 × minor/adult), all exit 0 with empty stderr and complete 636-path
source identities. Prior records remain unchanged in Git at
`9d9a20187c81adaa85edadb2f5a7e6c706ba8cac`.

Roof story rates at 150 ms added RTT (separate product fixture/thresholds):

| Class | Required blocks/min | Optional blocks/min |
| --- | ---: | ---: |
| minor | 143.197 | 191.639 |
| adult | 144.259 | 189.850 |

An initial adult invocation lost its connection during host thread exhaustion;
it was not counted. Its fresh rerun passed. Failed local attempts and the
engineering roof failure are not represented as successful qualifications.
No live model/provider, production-host, staging, load or launch claim is made.
