# Measured source snapshots

`owner.mjs` is the byte-for-byte `driver/src/owner.mjs` from commit
`9f56556693784acd9582b15cfa8486cf83294624`, preserved with the original measured
SHA-256 `4478af0bf89d08a10ee4d94ae07e882cac11a270c7084d99daf47588673c5d3d`.

The live file gained TypeScript-checking JSDoc in the protocol-types migration.
`summary.json` now points its existing source hash at this immutable snapshot,
not at the evolving live source. Raw result files, their hashes, measurements,
and the fixture-only scope are unchanged. These runs do not measure or qualify
the current driver. Do not update historical hashes to match new code.
