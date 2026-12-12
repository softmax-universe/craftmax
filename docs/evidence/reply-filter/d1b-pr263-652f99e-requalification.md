# PR263 qualification after main integration

Production source: 652f99ebe05cd8df94bc649a39c887551fc8f3a9 (main integrated at 4d3c0c39297e0b07320ae73c55b92c13ce891f21).

The previous six PR263 executions are retained byte-for-byte in d1b-pr263-9dfb126-product-stories.jsonl with their original source hashes; the historical regression verifies them against 9dfb126d6623ce28b41459699e9f58d07442c3f5. Main's changed OwnerSnapshot source required new executions, not relabeling the prior evidence.

The retained d1b-pr263-capture.mjs ran six actual public CLI commands serially against an owned disposable Paper 1.21.8 build60 server, after building the adapter from this source. Node24.12.0; checksum-pinned Java21; loopback MC/RCON/adapter ports29865/29875/29880; CRAFTMAX_FILL_AREA=true. Each full728-file manifest was checked before and after execution and independently compared against working-source hashes before promotion to d1b-product-stories.jsonl. No source hashes were substituted onto old stdout.

Actual commands: node evals/stories/run.mjs --id ID --data-class CLASS.

| ID | Class | Exit | Seconds | Validation |
| --- | --- | ---: | ---: | --- |
| US-OWN-05 | minor | 0 | 164.729 | passed |
| US-OWN-05 | adult | 0 | 158.945 | passed |
| US-OWN-07 | minor | 0 | 12.289 | passed |
| US-OWN-07 | adult | 0 | 12.237 | passed |
| US-OWN-20 | minor | 0 | 2.153 | passed |
| US-OWN-20 | adult | 0 | 1.992 | passed |

All stderr empty; six checkStoryExecution validations passed. Both US-OWN-05 runs passed the unchanged required/optional throughput gates. Server stopped after capture. This is product-path scripted evidence, not live-model acceptance.

Other local verification: full adapter Gradle test/jar BUILD SUCCESSFUL; census61/61; D1b historical/current evidence plus security provenance21/21; fast regression135 metrics PASS; repopt doctor with probes/quiz161 checks PASS; image context7/7. Initial Java invocation failed because connector dependencies were absent, then passed after npm ci. No thresholds, required checks or scanner policy were weakened. CI and final independent review remain separate landing requirements.
