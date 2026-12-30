# Helper Behavior Contracts

Kind: contract

- **helpers.no-loot-carried-drop-once** A helper that dies leaves no mob loot and no experience; the stacks it carries drop once. `/helper dismiss` drops them where the helper stands. A mesh crossing keeps them on the helper. Witness: `adapter/src/test/java/com/softmax/craftmax/adapter/paper/HelperBelongingsTest.java`.
- **helpers.dismiss-explains-nothing** `/helper dismiss` with no loaded helper replies why: the owner has none, or names the unloaded one and where it was last seen. Witness: `adapter/src/test/java/com/softmax/craftmax/adapter/paper/HelperBelongingsTest.java`.
