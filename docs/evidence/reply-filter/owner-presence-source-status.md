# Owner presence source status — unfinished qualification

Required invariant: commands use adapter-origin owner snapshots; stale command text cannot cross owner loss/return, including the interval before a coalesced state publication. Owner presence custody is distinct from Stop and must not cancel authorized away work.

Adapter source `0352bc7e0c74231a1bb372d1aadbe429e380cdb6` adds an opaque presence epoch to native snapshots and negotiated state. Paper and Fabric rotate it on owner loss, omit the state extension for legacy sessions, and accept an optional restrictive `mc.reply.args.owner_presence_epoch`. The native reply writers recheck the supplied epoch after moderation and before display. The native regression sends a stale reply after quit/return but before updated state publication, expects refusal, then requires a fresh-epoch reply to be shown. This is source qualification, not a new physical product capture or live-model accuracy result.

Retained actual execution logs:

- `owner-presence-guard-paper.log.gz`: targeted HelperBodiesCommandTest, CodecTest and StateCapTest Gradle test/jar invocation, BUILD SUCCESSFUL. Includes coalesced quit/join, native stale/fresh reply admission, queued-chat session replacement, menu replacement and negotiated/minimum-cap controls.
- `owner-presence-guard-fabric.log.gz`: full Fabric check/jar invocation, BUILD SUCCESSFUL. Includes immediate-return epoch and stale/fresh native reply controls.
- `owner-presence-aborted-capture.log.gz`: actual capture-begin metadata for the earlier native source/plugin. The capture was deliberately interrupted after another review identified the pre-state delivery window. It produced no completed story row. It is not final evidence.
- `owner-presence-grounding-wip-failure.log.gz`: actual assembled host run, 71 tests, 33 pass and 38 fail. These failures are NOT waived. Many fail snapshot/result validation before command delivery. A stale installed local SDK/spec copy is a hypothesis to investigate, not an established cause. Refresh the locked local SDK dependencies before diagnosing or altering protocol expectations.

The connector follow-up is WIP at PR182 source `11256585734200d2f1c364b404a65d2b92d5ae26`. It transports the captured native epoch through the bounded host grounding effect and reattaches the restrictive field after text filtering. Its send-site census has not yet been refreshed for this latest source. No final independent approval exists for this assembled source.

Canonical D1b rows remain historical/stale against current measured source. Do not refresh their hashes. After resolving source readiness, freeze source, verify built/deployed plugin hashes, and run six new actual public story CLI invocations (US-OWN-05/07/20, minor/adult) for EACH slice. Rerun the eight actual game/Deck grounding cases and current outline proof. Then obtain exact-head independent review and required hosted CI before landing either draft PR.
