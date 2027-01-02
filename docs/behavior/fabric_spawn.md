# Fabric Helper Spawn Contracts

Kind: contract

- **helpers.fabric-spawn-needs-room** On Fabric, a new helper appears 1 block from the player in +X (an allay 1 block up) when that spot is free of collisions and allowed by claims and the world border. Otherwise it appears at a nearby spot, at most 3 blocks out, that is in loaded chunks, meets the same conditions, is not walled off from the player and, for a golem, has a floor at most one block down. With no such spot the spawn, including console `spawn-for`, is refused with a message to move to open space; nothing is created and no helper slot is used. Witness: `adapter/fabric/src/test/java/com/softmax/craftmax/adapter/fabric/FabricSpawnTest.java`.
