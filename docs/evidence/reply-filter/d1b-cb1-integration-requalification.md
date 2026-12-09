# D1b current-source requalification after CB-3 integration

Required invariant: retain six actual public CLI executions with the complete current-source manifest; never relabel historical output or refresh hashes alone.

CB-1's reviewed head `522cc66068676fa6c29e11175d0c3be0b984115f` passed all six required PR checks. During the squash merge attempt, main advanced through CB-3 (#152) and Command Deck (#120). Integrating main `5fd43fa7` introduced `driver/src/creative-build-job.mjs`, so the unchanged `evals/test/d1b-product-evidence.test.mjs:66` correctly rejected the older manifest. Previous records remain unchanged in Git at `5fd43fa7:docs/evidence/reply-filter/d1b-product-stories.jsonl`.

Suggested mechanism used: at integrated source head `070b267d57cafc8466eedce8e66ad94592ecec87`, build/test the current adapter with Java 21, start fresh owned loopback Paper 1.21.8 on isolated ports 29765/29775/29780 with fill_area enabled, then serially execute `node evals/stories/run.mjs --id <ID> --data-class <class>` for US-OWN-05/07/20 under minor and adult. All six actual processes exited 0 with empty stderr. Their unmodified stdout, status, command and complete 638-source SHA-256 manifests replace the current JSONL. Every covered source hash was checked again after each execution; no executable source, assertion or threshold changed during capture. Paper was stopped after capture.

This is existing stock-backed D1b reference qualification, not creative-build end-to-end acceptance, live-model creativity, production-host qualification or launch-budget clearance. CB-1 remains the offline design/render slice; later CB slices retain their own acceptance obligations.

## AreaWork/TaskRunner integration requalification

Main `8df91b2` subsequently changed AreaWork/TaskRunner (#166), so source assertions again correctly rejected the previous records. At integrated head `ee285b35ea83fd65d355ed16ed944968ab635d29`, rebuilt/tested the Java 21 adapter and ran all six public CLI processes on a new isolated Paper instance at the same loopback ports. Each exited 0 with empty stderr; stdout was retained verbatim and all 638 covered source hashes were checked after every execution. Minor/adult OWN05, OWN07 and OWN20 all passed. The former current records remain in Git at `25e7eac3:docs/evidence/reply-filter/d1b-product-stories.jsonl`; named historical files are untouched. Main `c57670c` was integrated during capture, with a verified zero diff across every covered source path; the per-execution hash checks also confirmed unchanged sources. Paper was stopped after capture. This is real re-execution, not hash-only refresh or a creative-build world claim.

## Palette integration supersession

Main `f2a9c37` (#148, CB-2) subsequently changed the build palette and carried new actual D1b captures. Integration retains that main JSONL byte-for-byte; the unchanged current-source assertion passes all five tests against the integrated tree. See `docs/evidence/creative-palette.md` for its capture provenance. The CB-1 captures described above remain in Git at `f4a9a01:docs/evidence/reply-filter/d1b-product-stories.jsonl`; they are historical, not relabeled as current. No new capture or hash-only refresh was needed for this integration.
