# Qualification adapter Jackson maintenance repair

Required invariant: this source repair does not qualify or release the image.
The existing image owner retains the draft/hold and full reference-mutant gates.
No scanner, ignore, OS budget, production image or upstream archive is changed.

## Source pins

`adapter/build.gradle` retains json-schema-validator 1.5.9 and aligns its
Jackson family using jackson-bom 2.18.13 (previously resolved 2.18.3).
Core, databind, annotations and dataformat-yaml resolve to 2.18.13; the schema
regression test checks core/databind/annotations version alignment in addition
to existing bundled schema and codec behavior.

Velocity remains checksum-pinned at 4.4.1 build 1, SHA-256
`b42e65870c967e066c4ec464fcebfa115658facb676e0cce6077116b094e0b78`.
The upstream stable latest endpoint returned the same archive on 2026-12-17.
No archive repacking or unverified dependency replacement is attempted.

## Measured comparison

Actual baseline: run61 inventory from source
`ddd1985478d885920954374ce177e7dfa3922028`, image artifact
`sha256:57f3131d3fcf5d3ad21ae0f5089663b7009112215a976c464b82b126580320fa`.
A local rescan of the saved image reproduced 483 Debian, 58 Java, zero Node
associations (541 total). Counts are package/path/advisory associations, not
unique CVEs.

Rebuilt the reference adapter and exact unsupported-version-check-disabled
mutant from this source with the BOM change. A measurement-only local overlay
replaced the two `/fixture/jars/` files in the actual saved run61 image.
It is not a full clean image build or functional qualification. Overlay scan
artifact ID:
`sha256:d334b553f6b5f5f3d41da5731ec88351198bd73cdde2d2dd7ff8a01a3fb78374`.
Measured after: 483 Debian, 24 Java, zero Node (507 total); 34 Jackson associations
removed, no newly introduced associations. Neither jar retains Jackson 2.18.3.

Both scans used Trivy 0.77.0 with copied baseline DBs and
`--skip-db-update --skip-java-db-update --scanners vuln`. DB UpdatedAt:
2026-12-17T07:10:57.883525801Z; Java DB UpdatedAt:
2026-12-15T01:02:55.759074556Z. No filtering or blanket ignores were added.
Raw inventories and DB hashes are retained as card evidence, not source files.

## Remaining upstream associations (24)

- Velocity archive `root/.cache/craftmax/cache/velocity-4.4.1-1.jar`:
  SnakeYAML 1.26 (7), Guava 27.1-jre (3), Gson 2.8.0 (1).
- Paper archive `root/.cache/craftmax/cache/paper-26.4-53.jar`:
  commons-compress 1.5 (5).
- commons-lang 2.6 (2): extracted Paper library and nested Paper archive library.
- log4j-api 2.26.0 (2): extracted Paper library and nested Mojang archive library.
- plexus-utils 3.5.1 (2): extracted Paper library and nested Paper archive library.
- jline-reader 3.20.0 (2): extracted Paper library and nested Paper archive library.

These are inventory classifications, not exploitability claims or waivers.
Upstream fixes and the image owner's OS work/full scan remain necessary.

## Regression verification

Targeted schema/codec tests and full adapter tests passed locally after installing
locked driver, connector and minds dependencies. Both qualification jar variants
built. Initial missing-Node-dependency failures and interrupted run are retained
in local evidence; they are not counted as passes.

Suggested reproduction mechanism: rebuild both jar variants, overlay only those
artifacts on the saved baseline for a controlled same-DB comparison, then let the
image owner perform a clean full image build and all qualification gates.
