# Scripted helper UI

`PlayerOwner` accepts `{helperUI: {helper, entityUuid, menu, timeoutMs}}` as its
second constructor argument, or an injected `HelperUI` instance. `helper` is the
exact adapter body ID, `entityUuid` is its observed Minecraft entity UUID, and
`menu` is the trusted runtime/fixture's exact `menu.open` descriptor (title and
items with slot, icon, label and job). Names and nearest-entity search are not
identity. Do not bind an arbitrary foreign entity to an owned body.

Call `clickHelper({helper})` while no window is open, then have the runtime open
the configured menu in response to the matching `mc.clicked`. The input waits
for a new, fully populated server window, checks its title, all top slots and
Stop, and retains that exact window and entity object for at most `timeoutMs`
(default 5000, maximum 30000). `chooseMenu({job})` requires exactly one matching
job in that descriptor and issues one normal Mineflayer left click. Close,
replacement, entity loss, disconnect and timeout invalidate the binding. Each
choice attempt consumes it; uncertain clicks are never retried. Abort bounds
pending input waits and releases listeners; it cannot undo an already-sent input.

Minecraft exposes labels/icons, not server job IDs. This is therefore a
scripted-owner fixture seam, not discovery of arbitrary jobs by parsing labels.
The server retains job/params and owner authority. Identically rendered windows
cannot attest server job IDs; a runtime must supply the descriptor it actually
opened. No helper action or synthetic packet is sent by this module.

Tests:

    node --test evals/test/owner-helper-ui.test.mjs
    CRAFTMAX_REAL_OWNER=1 node --test evals/test/owner-helper-ui-paper.test.mjs

The real test requires an owned disposable `demo/server.sh` Paper instance and
its exported environment. Enabled missing prerequisites fail, never skip. It
uses actual entity activation/container clicks, correlates adapter player/body
receipts, checks exactly one menu choice, and exercises foreign helper IDs,
missing/consumed/closed/replaced menus. RCON is fixture setup only.
