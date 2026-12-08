# Tool tiers and drops — Java 1.21.8

Scope: vanilla Java 1.21.8, Survival harvesting without enchantments unless noted.
Destroying a block is not proof that its resource item dropped or was collected.
Correct tool *type*, harvest tier, enchantments and inventory all matter.

| Pickaxe material | Representative harvest permission |
| --- | --- |
| Wooden or golden | Stone/cobblestone and coal ore; not iron ore |
| Stone | Above, plus iron, copper and lapis lazuli ores |
| Iron | Above, plus gold, redstone, diamond and emerald ores |
| Diamond | Above, plus obsidian, crying obsidian and ancient debris |
| Netherite | Same harvest eligibility as diamond; different speed/durability |

Deepslate ore variants have the same harvest tier as their corresponding ores.
Gold is fast but has the low harvest eligibility of wood, not iron/diamond.
There are **no copper tools in Java 1.21.8**; do not import later-release tables.
The rows give examples, not the complete set of mineable blocks.

Use a pickaxe for stone/ores, an axe for wood and a shovel for dirt/sand/gravel
when optimizing speed. Many wood/dirt blocks still drop with an empty hand;
stone mined by hand does not yield cobblestone. Tool speed and correct-for-drops
are separate checks. Shears and Silk Touch have specialized drop rules.
Diamond ore normally drops diamonds; stone normally drops cobblestone. Silk Touch
changes many drops to the block itself; Fortune changes eligible resource yields,
not harvest-tier permission. Never budget exact multi-item yields from a generic
tier table or assume helper-specific bare-hand behavior is vanilla.

Version-pinned data (immutable 1.21.8 extraction):
[pickaxes](https://github.com/misode/mcmeta/blob/89c7054bcae0bcb1640d7c4a1462c69995f83b34/data/minecraft/tags/item/pickaxes.json),
[needs stone](https://github.com/misode/mcmeta/blob/89c7054bcae0bcb1640d7c4a1462c69995f83b34/data/minecraft/tags/block/needs_stone_tool.json),
[needs iron](https://github.com/misode/mcmeta/blob/89c7054bcae0bcb1640d7c4a1462c69995f83b34/data/minecraft/tags/block/needs_iron_tool.json),
[needs diamond](https://github.com/misode/mcmeta/blob/89c7054bcae0bcb1640d7c4a1462c69995f83b34/data/minecraft/tags/block/needs_diamond_tool.json).
Explanatory sources: [Pickaxe](https://minecraft.wiki/w/Pickaxe),
[Breaking](https://minecraft.wiki/w/Breaking), [Silk Touch](https://minecraft.wiki/w/Silk_Touch).
