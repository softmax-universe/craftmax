# Paper provenance overlay

Encoding source: [AgentBlocks.java at b173ffee](https://github.com/softmax-universe/coworld-minecraft-api/blob/b173ffee3b444317715bbff6d31bcd2b12b3bd26/server/plugins/agent-blocks/src/softmax/agentblocks/AgentBlocks.java#L127-L171).

Paper provenance overlay: opt-in `provenance.broadcast` (missing=false); `AgentBlockBroadcast` projects the existing PDC ledger after writes, using sibling AgentBlocks big-endian Java UTF messages. Only helper body IDs leave the server, never owner suffixes or human rows. Physical acceptance: start owned `demo/server.sh` with `CRAFTMAX_PROVENANCE_BROADCAST=true`, run `node --test driver/conformance/provenance-broadcast.test.mjs`; restart with false and run `CRAFTMAX_EXPECT_BROADCAST=false` for the disabled control. Mock bytes do not prove channel delivery. This ships only idea #126 overlay, not query/evals/player-body slices.

Required invariant: snapshots read only already-sent loaded chunks, and live changes go only to same-world registered clients that were sent the chunk. Operations use the sibling `softmax:agent_blocks` protocol: 0 reset, 1 int id/Java UTF name, 2 int count/(long packed position,int tag), 3 int count/long position, 4 int chunk X/Z. Tag low bit is always zero.
