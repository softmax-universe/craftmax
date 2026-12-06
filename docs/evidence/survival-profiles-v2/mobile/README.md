# Mobile combat and assembled farming qualification

Owned disposable loopback Paper 1.21.8; clean pinned coworld-minecraft
5effc0c6668f554775ab3b50255d4ef414305e9a with its installed postinstall patches.
All nine independent survival operation fences were installed for every physical
run here. Production remains opt-in and trusted-profile gated.

`raw-logs.tar.gz` retains six original raw logs, byte-verified before archiving:

- `physical-v3.log`: final mobile qualification, exit0. Actual ~5-block actor
  approach to a hostile initially seven blocks away; native damage and RCON
  health/actor position; immutable replay; repeated hits against a 2HP hostile,
  explicit native own-attributed death and RCON absence. Named/player/passive/pet
  request refusals, real wall occlusion, policy/Stop/deadline/name change during
  sent movement, native entity-map replacement fault, final-hit revocation and
  fresh reuse. Named change is a real RCON metadata update; replacement is an
  adversarial native-cache identity fault, not a server respawn claim.
- `farm-assembled.log`: final farming after uncertain-placement retirement and
  pre-navigation loadout checks, exit0. All four crop approaches and replants,
  raised-soil till/sow, combined reach/replant, RCON material/crop/position,
  immutable replay, post-harvest planting-look policy/Stop/deadline and
  policy/Stop during actual sent movement.
- `attack-default.log`: original reached/stationary default profile, all nine
  fences installed, exit0. Own damage/death, exclusions, LOS, equipment refusal,
  final-send policy/Stop/deadline and reuse.
- `harvest-default.log`: original reached-only harvest, all nine fences, exit0.
  Four crops, custody/immaturity/inventory restrictions, native final-send
  policy/Stop/deadline and replacement refusals.
- `physical-v1.log`: retained failure: restarting the next hit immediately after
  damage hit vanilla invulnerability. Final implementation retains the native
  750ms damage/cooldown observation interval before another bounded approach.
- `physical-v2.log`: retained fixture assertion failure: renaming the target also
  changes RCON's display-name prefix, though health stayed20. Final fixture
  compares parsed numeric health, not the display-name-bearing response string.

Offline tests separately exercise sent-but-unwitnessed replant timeout/partial
crop-or-seed evidence with permanent retirement, including the installed
Mineflayer placement plugin's real five-second timeout. Physical successes do
not qualify an arbitrary armed/flying combat profile, hidden crop discovery,
server respawn identity replacement, or production protection integration.

Independent cold whole-feature review at `88b8769` requested changes for two
inherited stationary-helper gaps exposed by the widenings: support/corner claim
coverage inside the .05-block tolerance, and uncertain sent till/sow actor reuse.
The follow-up fix in `3ec073d` adds swept actor/support checks on stationary
physics and final packets, owned-unsent prediction rollback, effect-footprint
checks, and permanent retirement for unconfirmed sent till/sow. Boundary tests
cover support-only, diagonal corner and policy loss between apply/send; sow tests
cover absent/partial/wrong seed evidence and late updates. Original independent
probes now deny movement/planting and retire uncertain sow. A fresh independent
exact-final-head approval is still required; this is not self-approval.

Post-fix actual Paper runs of mobile, farm and default till/sow all exited0;
their raw logs and the original independent REQUEST_CHANGES report are retained
in `review-followup.tar.gz`. Intermediate test logs inside that archive are
explicitly named: tests that overlapped main integration are not final-head
qualification. The merged-head gates/CI must be checked separately before merge.

Reproduce with the explicit owned server environment and
`CRAFTMAX_CLIENT_SURVIVAL=yes COWORLD_DIR=<clean-pin>`:

    node driver/spike/client-mobile-attack.mjs
    node driver/spike/client-farm-v2.mjs
    node driver/spike/client-attack.mjs --all-supported
    node driver/spike/client-harvest.mjs --all-supported

Earlier table/tool and expanded-smelt proof remains in the parent directory;
earlier farm fixture failures and final physical-v16 remain in `../farm/`.
