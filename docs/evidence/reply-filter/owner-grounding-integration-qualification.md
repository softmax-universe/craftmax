# PR 182 integration qualification

Required invariants: fresh adapter-authenticated owner context for each command; owner-only gaze; final reply custody; actual world checks with recorded inference only. Green earlier heads and recorded correctness do not establish live-model accuracy.

Main integrated through e176d61e; owner receipt authority, receipt-driven progress (#239) and FSF event ingress (#237) retained together. Adapter prerequisite #176 and follow prerequisite #163 are merged.

Executed on the assembled runtime reviewed at e07572c0 (subsequent changes only notes/evidence):
- Paper owner-grounding test: pass, all eight game/Deck cases (exact block dig, arrive near owner, face-adjacent pillar, no-target clarification), actual adapter/Connector/AIDE sockets, recorded model replies.
- Six D1b current-source CLI captures: US-OWN-05/07/20, each minor/adult, all exit 0. Complete source manifests checked before and after every capture. Replaced canonical d1b-product-stories.jsonl with these actual executions; previous bytes/hashes remain in git at bc90b7f1, not relabelled.
- Roof at 150ms added RTT: minor required 137.3061 / optional 222.9781 blocks/min; adult required 142.9260 / optional 223.7194. Unchanged minimums 120/150.
- D1b evidence tests: 7 pass, including historical source custody.
- Deck tests: 159 pass, 0 fail, 1 skip (160 total).
- Network-guarded instruction eval: 300/300; instruction tests: 15 pass.
- Protocol generation/typecheck pass; AIDE scale tests: 42 pass, 4 skip; doctor: 149 checks pass.

Deployed adapter jar SHA256: 58ae32bbfb6b6d33b92b0011b4e3463dc07503dcb5c98105afb10a2e1394c870 (built/deployed equal).
Independent runtime review: owner-grounding-e07572c0-review.txt. Full driver blind command timed out; not reported as a complete pass. Final exact-head review and hosted CI required before guarded squash merge.
