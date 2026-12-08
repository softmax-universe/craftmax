# Block support and collision — Java 1.21.8

Scope: vanilla Java 1.21.8. There is no single universal “solid neighbor” rule.
Placement validity, continued support, collision and path clearance are distinct.
A server may enforce a stricter placement/support policy.

| Block family | Planning rule |
| --- | --- |
| Ordinary dirt/stone building blocks | Remain in midair after placement; no general gravity/support requirement. Ordinary player placement still needs a valid reachable click target/face. |
| Sand, red sand, gravel, concrete powder | Gravity-affected; can fall when unsupported/updated. Do not use a temporary unsupported column as a stable floor. |
| Standing/wall torches | Need a valid supporting top/side face; cannot hang from a ceiling. Removal of their support breaks them. They have no solid collision box. |
| Ladders | Attach to suitable vertical supporting faces, not arbitrary air. Removing support breaks them. |
| Crops such as wheat | Need farmland beneath; dirt/stone is not an interchangeable planting substrate. |
| Scaffolding | Supports up to six horizontal blocks from a supported base; beyond that it falls unless another support path exists. |

- Do not equate a full-looking model with a full collision cube. Slabs/stairs,
  fences/walls and open/closed doors or trapdoors alter available passage. Check
  actual state and body width/height/headroom rather than just “air at feet”.
- A replaceable destination (e.g. some plants) differs from an occupied solid cell;
  fluids, waterlogging and attachment orientation have block-specific rules.
- Ordinary blocks can float, but the face used to place an attached block must
  satisfy that block's support predicate. Adjacent non-air alone proves neither
  valid support nor a clear placement ray. A torch is not a solid platform.
- Breaking a support can trigger falling blocks or detach a fixture. Reobserve
  after updates and protect escape/headroom; never plan to stand under falling
  sand/gravel. If an action reports `no_support`, choose a verified supported
  face or request help, not repeated blind placement.

Sources: [Torch](https://minecraft.wiki/w/Torch),
[Ladder](https://minecraft.wiki/w/Ladder), [Sand](https://minecraft.wiki/w/Sand),
[Scaffolding](https://minecraft.wiki/w/Scaffolding),
[Farmland](https://minecraft.wiki/w/Farmland),
[Collision box](https://minecraft.wiki/w/Collision_box).
