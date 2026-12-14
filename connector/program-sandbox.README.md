# Program sandbox (offline, opt-in slice of #140)

`createProgramSandbox({ enabled: true })` runs one model-written JavaScript program as a single act.
Disabled by default: with `enabled: false` (the default) `start()`/`run()` return `{ok:false, error:{code:'disabled'}}`
and never touch the session or spawn anything. Design: `docs/ideas/program-act-sandbox.md`.

```js
const sandbox = createProgramSandbox({ enabled: true });
const handle = sandbox.start({ session, body, source, signal, custody, deadline_ms });
const result = await handle.done;   // {ok, returned, log≤20, steps, actions:[wire ids], error:{code,message,line}, stop_sent}
handle.cancel();                    // or abort `signal`; both SIGKILL the child
```

## Layers

1. The parent never evaluates program text. It spawns `node --permission --disallow-code-generation-from-strings
   --max-old-space-size=64` with an **empty env**, `cwd=tmpdir`, and no `--allow-*` flag: no fs read/write, child
   process, worker, addon or WASI. The child reports `env_keys`; non-zero kills it (`env_leak`).
2. In the child the program runs in a `vm` context with code generation off and only `mc.*`/`console` closures that
   cross a **synchronous JSON-string bridge**. No host object, `process`, `require`, `import()`, `fetch`, Promise or
   timer exists in the context; async programs are rejected.
3. Every facade call is one JSON line. The parent checks order, size, op allow-list and call cap, then runs it
   through `AgentSession.request` (the same authenticated path, schema validation, deadlines, claim/reach and
   custody as any act). The body is fixed by the host; the program cannot choose it. `mc.state()` reads the last
   observation locally (no wire frame). Speech ops, `mc.stop` and non-`ns.op` names cannot be allow-listed.
4. Caps (`PROGRAM_LIMITS`): 16 KB source, 30 s default deadline (300 s max), 1 s idle watchdog, 64 MB heap,
   192 MB RSS (Linux `/proc`), 1000 facade calls, 4 KB args, 32 KB per result, 512 KB total child output,
   16 KB returned JSON, 20 log lines. Over any cap the child is SIGKILLed.
5. Stop, abort signal, deadline, session failure or custody change SIGKILL the child and drop every later
   child message. Cleanup sends one `mc.stop` only if a wire frame left and original custody still holds;
   it never stops a replacement body. `AgentSession` carries a host-only `admit` predicate to the
   Connector's existing final-write guard, fencing both queued facade calls and queued cleanup.
   Threat failures before any frame send nothing. The host should
   supply `custody()` returning a stable authenticated generation token (changed on every revocation,
   including owner A→B→A). Legacy boolean callbacks detect observed false only, not unseen ABA; helper
   object replacement and session closure are also fenced. This offline helper does not expose the
   driver's private physical authority or install a product host.

## Residual risk / not delivered

Node 22's permission model does not deny sockets (`net.connect` reaches ECONNREFUSED). Raw-socket denial rests on
the vm boundary (program code has no `process`/`require`), plus the child dropping `require`, `getBuiltinModule`
and `binding` before any program text exists; the parent refuses a child that did not report `hardened`.

Effects already sent when Stop lands may still complete. `dispatched` records local call/op/body identity
before dispatch with status `pending`, then `received` (wire `id`) or `failed`. `actions` lists received wire
IDs, including late receipts. Both arrays remain live after `done` resolves; cancellation never waits for
a pending facade reply and late receipts never resume the child. UTF-8 byte caps apply to serialized JSON. This is not an OS-level
sandbox (a Node permission-model or V8 bug could escape; the wire still bounds game power). RSS limit needs
`/proc`; elsewhere only the heap cap and OOM detection apply. Not wired into any mind or owner chat; no Paper
9-block-dig run, no `not_in_claim` live check, no tier 2/3 eval, no program library. Offline evidence only: this is
not Paper or full #140 delivery.
