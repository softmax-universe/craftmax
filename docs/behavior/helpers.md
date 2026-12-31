# Helper Behavior Contracts

Kind: contract

- **helpers.no-loot-carried-drop-once** A helper that dies leaves no mob loot and no experience; the stacks it carries drop once. On Paper and Fabric, `/helper dismiss` drops them where the helper stands; Fabric drains the hand and all golem reserve slots before spawning items, only after dismissal persists. Unloaded Fabric helpers drop their cargo once during later orphan cleanup. A mesh crossing keeps them on the helper. Witness: `adapter/src/test/java/com/softmax/craftmax/adapter/paper/HelperBelongingsTest.java`, `adapter/fabric/src/test/java/com/softmax/craftmax/adapter/fabric/FabricDismissCargoTest.java`.
- **helpers.dismiss-explains-nothing** `/helper dismiss` with no loaded helper replies why: the owner has none, or names the unloaded one and where it was last seen. Witness: `adapter/src/test/java/com/softmax/craftmax/adapter/paper/HelperBelongingsTest.java`.
