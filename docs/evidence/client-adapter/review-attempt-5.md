# Independent offline review: REQUEST_CHANGES

Reviewed exact implementation head 5b9cd2b9d22918642da35af9d8677135f0b39c26.
Acceptance and partner-boundary documents were read before implementation;
no PR-body guidance, GitHub posting, provider invocation or repository edits.
Reviewer independently ran94 focused tests (all pass), verified createBot was
exactly the pinned upstream dependency's function, and checked the completed
77-test client run:61 pass16fail0cancel/skip/todo, exit1.

Findings (not merge approval):

1. P1: after32 follow completions, composite results truncated away current base
   receipts, provoking cleanup_failed/quarantine despite a real base receipt.
   Fixed subsequently with independently bounded16+16 producer histories and
   a40-follow→goto→fresh-session-port regression; earlier physical evidence does
   not silently cover that later fix.
2. P1: native callback item conservation remains unproved: mutate/slow reopen
   views are empty instead of stone7/dirt32; click replacements fail. A continuation
   fence cannot retroactively restore a cursor item already lifted by first click.
   Trace authoritative player, block-container, cursor and ground-drop custody
   through the callback and close; never fabricate repair or blindly retry.
3. P1: fixture's native kill case still runs helper kill Pip, which does not revoke
   ClientProof. Real native test returns done/taken, not cancelled/killed. Implement
   actual actor-specific revocation/cancellation; do not relabel ClientProof Owner.
4. Required locked-open, partial-capacity pickup, components, open/pickup denial
   profiles remain incomplete. All six suites must pass together before acceptance.

Correct boundary shapes observed: upstream source pin is genuine; double halves
are checked before disclosure and transfer; native callback identity is preserved.
Any final fix requires fresh exact-head review and required CI. No merge authority
is granted by this review or its passing focused tests.
