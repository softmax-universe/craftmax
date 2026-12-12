# Observer interaction physics

Required invariants

- Delayed TNT/fire paths must remain quiet for admitted observer ignition on both activation and release. Preserve native immediate dust power and ordinary world behavior outside the synchronous write.
- Release callbacks retain chunk tickets independently of helper/task lifetime and must not overwrite a replacement, including an identical replacement observed through world events.
- Do not add a pending-pulse global suppression window, custom propagation-custody subsystem, acceptance waiver, or timer-only workaround.

Current mechanism

InteractionPulses brackets the native observer output call on the server thread. TNT/ignite cancellation applies during that synchronous stack only, not the scheduled release interval. Physics filtering prevents delayed diode/piston/dispenser/redstone-torch scheduling and self-sourced state-commit shape fan-out (including dust, lamps, bulbs and trapdoors). Native state commits still occur; neighbour-to-dust power notifications are not filtered. The lamp self-source shape event can notify a second observer after the initiating write; this is not covered by blocking only dust shape updates.

Requalification

Run adapter tests and `CRAFTMAX_INTERACT_PAPER=1 node --test connector/paper/interact.test.mjs` against the freshly built disposable Paper adapter with creative-helper fixture mode. Keep lamp→observer→TNT and delayed repeater/dispenser/piston assertions plus ordinary native-world positive controls. A lamp-chain probe failed against 567b5bab and passed after adding lamp self-source shape filtering; all existing delayed TNT/dust assertions also passed.

Limit

The stack guard does not distinguish a third-party plugin that deliberately starts unrelated physics reentrantly from the admitted propagation stack. Ordinary player/server ticks cannot interleave on the server thread. Do not claim asynchronous/global world suppression or complete attribution of arbitrary third-party plugin reentrancy; adding propagation provenance requires a separate architectural decision rather than an expanding custody framework.
