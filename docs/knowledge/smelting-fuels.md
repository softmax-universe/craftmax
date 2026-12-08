# Smelting and fuels — Java 1.21.8

Scope: vanilla Java 1.21.8 furnace recipes, default game tick rate. A normal
furnace recipe takes **200 game ticks** (10 seconds at 20 TPS). Blast furnaces
and smokers process their eligible recipes in 100 ticks, consuming fuel twice as
fast: the number of items per fuel is unchanged. Blast furnaces accept eligible
ore/metal recipes; smokers cook eligible foods, not arbitrary furnace inputs.

| Fuel item | Furnace burn ticks | Maximum furnace items per fuel |
| --- | ---: | ---: |
| Lava bucket | 20000 | 100 |
| Block of coal | 16000 | 80 |
| Dried kelp block | 4000 | 20 |
| Blaze rod | 2400 | 12 |
| Coal or charcoal | 1600 | 8 |
| Oak log or oak planks | 300 | 1.5 |
| Stick or oak sapling | 100 | 0.5 |
| Bamboo (single item) | 50 | 0.25 |

Values are per item, not per stack. Fractional capacities require combining fuel:
one stick is not enough for one ordinary recipe. Logs can be crafted into planks
for more total fuel; crimson/warped stems and planks are not furnace fuel.
Not every item whose name sounds wooden is fuel. The table is deliberately not
an exhaustive registry.

A lava bucket leaves an empty bucket in the fuel slot. A 100-item theoretical
burn requires refilling input and clearing output: an ordinary slot holds at most
one stack. Once ignited, burn time continues even if input runs out or output is
blocked. Fuel capacity is an upper bound, not a guarantee of output. A dried kelp
block's 20-operation value is gross; producing its nine dried kelp from raw kelp
also takes cooking. Server lag changes wall-clock time, not these tick budgets.
Reconcile actual input/fuel/output and valid recipes before reporting completion.

Sources: [Smelting and fuel table](https://minecraft.wiki/w/Smelting#Fuel),
[fuel table](https://minecraft.wiki/w/Template:Smelting_table),
[Blast Furnace](https://minecraft.wiki/w/Blast_Furnace),
[Smoker](https://minecraft.wiki/w/Smoker).
