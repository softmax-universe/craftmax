# Minecraft implementation map

Use the [Minecraft anatomy](../docs/design.md#coworld-minecraft-api) for design
and the [Coglet contracts](https://github.com/softmax-universe/coglet/tree/main/spec)
for the host boundary. These examples exercise different paths.

| Path | What it demonstrates | Limit |
|---|---|---|
| [Body adapter](../connector/runtime/minecraft-body-surface/README.md) | One Surface 0.2 session binds a coglet and body to the game wire. The guest receives `mc.result` before `action.outcome`. The kill latch persists across restarts. | No command selection or session replay. |
| [Native command binding](../connector/runtime/minecraft-native/src/lib.rs) and [village host](minecraft-villager/local-runtime/src/router.rs) | WorkRouter handles `intent.work`. Face needs authority to command the helper. The helper separately needs authority to act. The [village demo](../demo/coglet-village.sh) combines a [helper](minecraft-helper/) with five [villagers](minecraft-villager/). | This host router is native code. The demo cannot establish a patchable router guest or remote delivery. |
| [Local companion](../examples/coglet-companion/src/guests.rs) | The Fabric example packages fast, slow, Face, memory, skills, coworld and [Minecraft product](minecraft-product/) guests. | Packaging does not establish cross-guest routing, a Paper deployment or authorized promotion. |

Check the [dependency pins](../Cargo.toml) and the manifests in each guest
directory before relying on a feature from Coglet main.
