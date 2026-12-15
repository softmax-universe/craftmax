# Offline Crafter achievement aggregate

Run with Node 22+ (no dependencies, models, network, or server):

    node evals/progression/crafter-score.mjs /path/to/episodes --trusted-observers world-observer
    node --test evals/progression/crafter-score.test.mjs

The CLI prints one JSON object `{score, episodes, rates}`. Rates are fractions
in [0,1], over all accepted episodes for each frozen achievement. The score is
`exp(mean(log(1 + 100 * p_i))) - 1`, in [0,100]. It is a report, not a model
ranking, ladder replacement, or physical Paper qualification. No model selection,
spend, tuning, or live execution is performed.

## Trust boundary (required invariant)

Only pass exports collected by an independent trusted world observer. The caller
must authenticate the collector and custody of the input directory before use;
`--trusted-observers` is an out-of-band allowlist, NOT authentication or a
signature check. A self-labelled JSON file cannot prove physical execution. The
scorer validates the envelope, not RCON truth or the semantics of arbitrary text.
Never allow a model to write the directory, supply the allowlist, or manufacture
observer exports. Synthetic test fixtures pass format checks only and do not
qualify real execution. There is intentionally no implicit trusted observer.

Suggested mechanism: export a complete observation window from a separately
owned RCON journal, then score a private local copy. Do not commit raw/private
world evidence or credentials. Error output does not echo input text.

## Frozen v1 contract

`crafter-achievements.json` freezes 18 IDs: the eleven ObtainDiamond rungs in the
same order/IDs as PR #507, plus eat, sleep, kill_zombie, kill_skeleton, plant,
trade, place_torch. `plant` means a sapling OR crop. `sleep` means sleeping through
a night, not merely entering a bed. Combat unlocks require the observed kill,
not an attack; trade requires completed exchange, not opening a GUI; eat requires
consumption, not possession. The observer owns these world predicates. This
slice adds no observer/runner and does not assume those predicates are shipped.
Unavailable observations are unknown and cannot be encoded as observed failure.
The ladder scorer, ladder manifest and tuning are independent and unchanged.
Any change to the achievement set or meanings requires a new schema version;
missing IDs must never silently shrink the denominator.

Each `.json` file contains exactly one envelope (not a ladder scorer result):

    {
      "schema": "craftmax.crafter-episode.v1",
      "runId": "unique-collector-run-id",
      "seed": "123",
      "sourceRevision": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "body": "Pip",
      "maxTicks": 1000,
      "provenance": {
        "kind": "observed", "source": "rcon",
        "observerId": "world-observer", "complete": true
      },
      "achievements": {
        "log": {"tick": 12, "source": "rcon", "evidence": "private journal observation reference"},
        "planks": null
      }
    }

The abbreviated `achievements` above is NOT a valid full episode: all 18 manifest
IDs must be present, each with either explicit `null` (observed no unlock during
the complete window), or `{tick, source: "rcon", evidence}`. Evidence is a nonblank
string up to 4096 characters, an observation/reference from the trusted collector,
not a mind's report. Tick is the first observed unlock tick, a safe integer in
[0,maxTicks]; maxTicks must be positive. The scorer counts each ID at most once.
`sourceRevision` is a lowercase 40-hex Git SHA; seed is a decimal string. Body,
run and observer IDs use 1..80 ASCII letters/digits/underscore/hyphen. Repeated
seeds/bodies are allowed, repeated run IDs are rejected, not silently deduped.

At least 10 unique complete observed episodes are required. Unknown IDs, missing
fields, extra claims/fields, invalid ticks/provenance, model-only claims and
partial windows reject the entire aggregate rather than counting as failures or
dropping episodes. Keep failed complete episodes in the cohort; filtering them
would bias rates. Use one fixed cohort/revision/policy when comparing reports;
the tool does not select cohorts or assert comparability across revisions.

The pure API is `scoreCrafter(episodes, {trustedObservers: ['world-observer']})`.
It validates without mutation and returns the same three output fields. Its
input objects are already in memory; the caller controls allocation. The CLI
bounds JSON reads to 128 KiB/file and 10..1000 files, rejects non-regular JSON
entries/symlinks and malformed UTF-8/JSON, ignores non-`.json` entries, and never
recurses. The directory is an exclusive episode collection, not a mixed results
folder. No legacy envelope is automatically promoted to observed provenance.
