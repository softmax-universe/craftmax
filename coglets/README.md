# CraftMax Coglets — Architecture & Nomenclature

CraftMax's coglet integration conforms to the canonical Softmax Coglet
architecture in
[`softmax-universe/coglet/docs/cogent-design/README.md`](https://github.com/softmax-universe/coglet/blob/main/docs/cogent-design/README.md)
(aligned with the Coglets & Cogents architecture primer, `coglet` PR #628).

## Canonical Classes & Boundaries

Every coglet-layer component in CraftMax maps to either the external non-coglet
**Adapter** boundary or one of the four canonical **coglet types**:

| Classification | Role | CraftMax Components |
| --- | --- | --- |
| **Adapter** *(not a coglet)* | Trusted external host boundary. Enforces owner claims, block permissions, capability grants, and kill switches; speaks native Paper 1.21.8 APIs. Never self-patches. | `adapter/` (`craftmax-adapter.jar` Paper plugin), `connector/` (authenticated Unix CBOR / WS transport & durable receipts) |
| **Interface** *(coglet)* | Patchable transcoder (`App coglet` / `Controller`) running isolated WASI guests against the Adapter. Translates Minecraft observations/events and intents into bounded actions. | `coglets/minecraft-helper` (owner helper body controller), `coglets/minecraft-villager` (independent villager persona coglets) |
| **Router** *(coglet)* | Combines **Address Routing** (resolving logical `cog://` paths and `CogletId`s across local guests and peered hubs) with **Content Routing** (`WorkRouter` dispatch, admission, and `Presence`). | `coglets/minecraft-villager/local-runtime` (`WorkRouter`, `serve-helper`, `serve-body`) |
| **Database** *(coglet)* | Stores and queries structured memories/records; replies to caller rather than forwarding. | `coglet-memory::Index` (`/data/memory-state`) and shared hub `MemoryCoglet` (with opt-in grant-scoped routing auto-logging) |
| **Factory** *(coglet)* | Compiles `Ticket`s into usable skills/code artifacts and signed `/code` `TreeHash` candidate patches (`spec/tickets.md`, `spec/promotion.md`). | Hosted `FactoryCoglet` (external to CraftMax; builds reviewed deterministic skills) |

## Relational Patterns & Design Invariants

1. **Runtime-enforced `ManagePort` (`fd 3 : stdpatch`)**: Leaf guests
   (`minecraft-helper`, `minecraft-villager`) never self-patch or execute
   freeform model prose as commands. High-level learning signals go to an
   **Optimizer**, and the runtime applies signed whole-file `/code` `TreeHash`
   patches atomically between steps with probation and rollback.
2. **Two-speed Hub Optimization (`Journalist` vs. `Code Optimizer`)**:
   - **Journalist (fast context loop)**: watches grant-scoped, auto-logged hub
     routing summaries and updates hub memory / routing context ("truths now")
     without waiting on a code build.
   - **Code Optimizer (slow code loop)**: files `Ticket`s with a `Factory` when
     new deterministic skills or policy changes are needed and applies signed
     `/code` patches via `ManagePort`.
3. **Isolated Per-Coglet Filesystems (No Ambient Shared FS)**: Each guest owns
   an isolated `/code` (read-only), `/data` (private transactional), and `/logs`
   filesystem. Cross-coglet observation (**Reporter / Mirror**) and inspection
   (**Ownership**) happen strictly through granted `ManagePort` views or routed
   messages.
4. **Centre-less Peered Hubs, `Presence`, and `cog://` Addressing**:
   - Logical addresses follow `cog://<name>/...` (for example
     `cog://<name>/apps/minecraft/helper` or `cog://<name>/apps/active`),
     resolved down to `iroh` peer routers and `CogletId` principals (`coglet:` +
     64 hex chars).
   - Minecraft helper/villager coglets continue running autonomously when the
     cogent's `Presence` is elsewhere, reporting back via batched `check-in`s.
5. **Local Runtime vs. Hosted `CAOS`**: Live play runs on local native/WAMR
   runtimes (`local-runtime` / `cogletd`) for low latency; hosted cold-path
   replays, forks, and factory gates target `CAOS` directly under the same
   coglet ABI.
