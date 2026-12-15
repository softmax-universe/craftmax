# Current-source D1b requalification after provenance and owner authentication

The retained `d1b-pr263-capture.mjs` ran the six public story commands against a fresh owned loopback Paper 26.4 fixture, with the adapter rebuilt from current source, fill_area enabled and a two-helper cap. Node 22.23.5; Java 25; MC/RCON/adapter ports 25665/25675/25680. No assertion, source scope, operation deadline or product policy changed.

All six exited zero, stderr empty, and passed `checkStoryExecution`. The complete 793-file source manifest was checked before and after every invocation. Actual elapsed seconds:

| Story | minor | adult |
| --- | ---: | ---: |
| US-OWN-05 | 166.970 | 163.784 |
| US-OWN-07 | 13.817 | 13.838 |
| US-OWN-20 | 3.496 | 4.510 |

The real rows replace `d1b-product-stories.jsonl`; no old output was rehashed. The previous canonical artifact is preserved byte-for-byte as `d1b-main-cd72173b-product-stories.jsonl`, verified against cd72173b3's complete original source tree. The historical test retains that exact identity rather than labeling it current main.
