# Current grounded-wording native capture

`owner-shown-paper.log.gz` is the raw output from executing the eight-case Paper
owner-grounding test with connector/Deck source `bd8c85a2` and native adapter source
`16140abd`. It contains actual adapter snapshots, physical action receipts and
`shown` wording. Both game and Deck ingress passed: exact oak-log dig, come-here
arrival, face-adjacent pillar and no-target question without block mutation.
The test asserted the independently received owner chat and receipt-backed
Sidecar projection, not just an authored model reply string.

The four actual shown forms, each observed on both paths, were:

    Target oak log at 0 79 3.
    Owner position: 0 78 0.
    Target cell: 3 78 0.
    Which target do you mean? Look at it and try again.

This does not prove live-model accuracy, native Speaker behavior or a visibly
labelled receipt distinction in the browser renderer. Independent review still
requires originating receipt custody, transactional command admission and a
reserved/visible receipt marker; these findings are not waived by this capture.
