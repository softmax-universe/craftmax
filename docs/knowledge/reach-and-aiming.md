# Reach and aiming — Java 1.21.8

Scope: vanilla Java 1.21.8 players, default attributes. Helpers/custom bodies may
have different advertised reach and collision rules; these player values are not
an adapter promise.

| Interaction | Survival default | Creative default |
| --- | ---: | ---: |
| Block interaction (break/use/place) | 4.5 blocks | 5 blocks |
| Entity interaction (including attack) | 3 blocks | 5 blocks |

`minecraft:block_interaction_range` and `minecraft:entity_interaction_range`
control these player ranges. Creative adds range modifiers; do not use its reach
for a Survival plan.

- Aim from the eye position at the visible target/attachment face, not from the
  feet or only the horizontal X/Z distance. Height and diagonal separation matter.
- A nearby coordinate alone does not establish a valid interaction: the target's
  relevant hit/interaction shape must be reachable and the line of sight clear.
  A wall can occlude a block within the nominal distance.
- Block coordinates describe cells; the center is `(x+0.5,y+0.5,z+0.5)`. Aiming at
  a center is only a heuristic: slabs, stairs, fences and plants have different
  shapes. A placement click targets a face on an existing block; the destination
  is generally the adjacent cell, unless replacing a replaceable block.
- A pathfinding arrival radius is not interaction reach. After arrival, reobserve
  and recheck the target, eye ray and body-specific range before dig/place/use.
  Do not invent a larger range when an action returns `out_of_reach`.

Sources: [Interaction range](https://minecraft.wiki/w/Interaction_range),
[attributes and Creative range modifiers](https://minecraft.wiki/w/Attribute),
[interaction shapes](https://minecraft.wiki/w/Interaction_box).
