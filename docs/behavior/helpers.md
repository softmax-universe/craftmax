# Helper Behavior Contracts

Kind: contract

<<<<<<< 87106466260c179b72e78fe713bc975322809445
- **helpers.no-loot-carried-drop-once** A helper that dies leaves no mob loot and no experience; the stacks it carries drop once. `/helper dismiss` drops them where the helper stands. A mesh crossing keeps them on the helper. Witness: `adapter/src/test/java/com/softmax/craftmax/adapter/paper/HelperBelongingsTest.java`.
- **helpers.dismiss-explains-nothing** `/helper dismiss` with no owned helper says so; with one owned but unloaded helper it names that helper and where it was last seen. Witness: `adapter/src/test/java/com/softmax/craftmax/adapter/paper/HelperBelongingsTest.java`.
- **helpers.dismiss-selects-owned-name** Paper `/helper dismiss [name]` matches names case-insensitively only among the owner's helpers, including unloaded records. A unique loaded match is removed; unknown or ambiguous names remove nothing and explain why. Bare dismiss requires a name with several helpers and still works with one. A named unloaded helper gets the existing not-loaded reply, never a sibling's removal. Tab completes only owned names, including unloaded helpers. Witness: `adapter/src/test/java/com/softmax/craftmax/adapter/paper/HelperBodiesCommandTest.java`, `adapter/src/test/java/com/softmax/craftmax/adapter/paper/HelperDismissTest.java`.
=======
- **helpers.no-loot-carried-drop-once** A helper that dies leaves no mob loot and no experience; the stacks it carries drop once. On Paper and Fabric, `/helper dismiss` drops them where the helper stands; Fabric drains the hand and all golem reserve slots before spawning items, only after dismissal persists. Unloaded Fabric helpers drop their cargo once during later orphan cleanup. A mesh crossing keeps them on the helper. Witness: `adapter/src/test/java/com/softmax/craftmax/adapter/paper/HelperBelongingsTest.java`, `adapter/fabric/src/test/java/com/softmax/craftmax/adapter/fabric/GolemCargoTest.java`.
- **helpers.dismiss-explains-nothing** `/helper dismiss` with no loaded helper replies why: the owner has none, or names the unloaded one and where it was last seen. Witness: `adapter/src/test/java/com/softmax/craftmax/adapter/paper/HelperBelongingsTest.java`.
>>>>>>> 96109affca61739213d6f4599df4b1a5a655d66f
