# Helper Chat Behavior Contracts

Kind: contract

- **helper-chat.owner-told-why-no-answer** On Paper, when an owner addresses their own loaded helper by name or whisper, or right-clicks it, and the helper cannot respond, the owner alone gets one private line with the reason: switched off by staff (kill switch or staged opening), unavailable (audit log unhealthy), or in another world, with that world's name and the helper's block position. No `mc.heard` or `mc.clicked` is sent. Delegates, other players and unaddressed chat get nothing. A disconnected runtime keeps the resting line. Witness: `adapter/src/test/java/com/softmax/craftmax/adapter/paper/HelperBodiesSilenceTest.java`.
