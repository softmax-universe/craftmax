# Vanilla recipe facts (1.21.8)

`recipes-1.21.8.json` is an offline snapshot of Mojang-generated vanilla recipe
facts, mirrored by [misode/mcmeta](https://github.com/misode/mcmeta) at immutable
commit `89c7054bcae0bcb1640d7c4a1462c69995f83b34` (`1.21.8-data`). It contains all
1,407 original recipe definitions, plus the 37 referenced item tags recursively
expanded to concrete identifiers. No textures, sounds, game code or executable
third-party code are included. Minecraft is a Mojang/Microsoft product; this is
not an official Minecraft product. Source provenance is also embedded in JSON.

Why a second fact source: `minecraft-data@3.119.0` supplies the pinned 1.21.8 item
registry, but its `recipes` table omits smelting/stonecutting and collapses some
ingredient alternatives. The vanilla data-pack definitions preserve these facts,
including shaped grids, tag choices, native special recipes and cooking metadata.
Runtime queries need no network or downloaded server jar.

Reproduce from a clean source checkout:

    git clone --depth=1 --branch 1.21.8-data https://github.com/misode/mcmeta.git /path/to/mcmeta
    python3 scripts/generate-recipes.py /path/to/mcmeta
    node --test connector/test/recipes.test.mjs

The generator rejects a different version, source commit, dirty checkout, missing
tags or recursive tag cycles. Generation is deterministic; compare the generated
file with Git before accepting a source update. Updates require reviewing native
recipe semantics, registry consistency, special/component/remainder limitations
and exact changed census identities, not merely refreshing test expectations.

Required invariant: these are vanilla reference facts, not the connected server's
active data pack, inventory, permissions or successful action receipts. Special
native serializers can omit a fixed output or compute components dynamically.
`mc_recipe` exposes their definitions by recipe ID and marks them unplannable;
it does not invent exact native outputs or claim to implement those serializers.
