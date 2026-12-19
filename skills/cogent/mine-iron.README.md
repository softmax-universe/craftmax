# Mine iron: bounded surface search

`mine-iron` gains `count` iron (default 3), or targets an explicit held `total`,
up to 32. Raw iron plus ingots count unless `smelt:true` requires ingots.
Already-carried stock can satisfy a total; otherwise a stone-or-better pickaxe
is prepared and freshly observed iron/deepslate iron ore is collected.

When no ore is visible, the strategy requests at most four task-wide surface
exploration legs: east, south, west, north, each `seconds:10`, `distance:16`,
with a 15-second act deadline. These are canonical `mc.explore` requests, not
cave descent, digging, a target Y, or a guarantee of discovery. The adapter
retains authority over navigation and protection. Exhaustion reports
`none_found`, never success. Ore discovery or inventory changes do not reset
the attempt count, including across JSON memory restore.

Pending terminal receipts are consumed before stock completion or danger checks.
A successful explore receipt does not prove ore or stock: the next fresh
observation decides collection/completion. Known rejected/failed acts stop the
runner; uncertain/malformed/lost effects retain the runner's durable unknown
fence and are never automatically replayed. Low health, nearby hostiles and
liquid/fire danger stop new work, including smelting.

Offline regressions (synthetic observations, not physical Minecraft evidence):

    node --test skills/cogent/tests/mine-iron-search.test.mjs
    npm --prefix skills/cogent test

No schema, toolbox or runner behavior is changed. Other strategies' unsupported
legacy descent requests remain unsupported.
