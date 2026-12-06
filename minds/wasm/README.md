# Haul as a fresh-instance Wasm coglet (stage 1, #84)

This is an offline experiment, not a production connector or a live helper.
It bundles the unchanged public `minds/core/step` (including haul) with MIT
QuickJS, runs it through the real `coglet run` / sibling `cogletd`, and checks
all reducer outputs, persisted memory, staged actions and independent replay.
The [evidence](../../docs/evidence/wasm-spike/README.md) includes a complete
640-item receipt tape re-executed by the real pinned AIDE backend. No model,
provider or inference credential is selected or used.

## Reproduce the committed experiment (Linux x86_64)

Use Python 3, Git with SHA-256 object-format support, Node 22+, a CMake/C
build environment for the native runtime, and explicit pinned tools. This
script never installs a compiler, downloads code or silently uses a mock.
Keep both private repositories private.

1. Clone `softmax-universe/coglet` beside craftmax and check out
   `1dca4a5ceb91f25240406f5e64691933b25edae5`. In that checkout run:

   ```sh
   cargo build --locked -p coglet-cli -p coglet-runtime --features coglet-runtime/native-engine
   ```

2. Unpack these archives into a local `toolchain/` directory (the directory is
   not a deliverable and must not be added to Git):

   | Tool | Download | SHA-256 |
   | --- | --- | --- |
   | wasi-sdk 34.0 | https://github.com/WebAssembly/wasi-sdk/releases/download/wasi-sdk-34/wasi-sdk-34.0-x86_64-linux.tar.gz | `b761e3a0721dbae9c09a0059e5fdb2bf917d1b4a8a7b430fb3b5aafb0984b2c4` |
   | QuickJS 2025-09-13-2 | https://bellard.org/quickjs/quickjs-2025-09-13-2.tar.xz | `996c6b5018fc955ad4d06426d0e9cb713685a00c825aa5c0418bd53f7df8b0b4` |
   | Wizer 11.0.3 | https://github.com/bytecodealliance/wizer/releases/download/v11.0.3/wizer-v11.0.3-x86_64-linux.tar.xz | `36016e7f846f38ad09f22eb4bafb99068f038c431eb9613ddf59e31ad8a21414` |

   Check each archive with `sha256sum` before unpacking. Install esbuild separately:
   `npm install --prefix ../toolchain/esbuild --save-exact esbuild@0.25.12`.
   `build.py` refuses a different SDK version, QuickJS source hash, esbuild
   version or Wizer executable hash. Upstream QuickJS sources are not vendored.

3. From the craftmax root, with `T` pointing to that absolute tool directory:

   ```sh
   export WASI_SDK="$T/wasi-sdk-34.0-x86_64-linux"
   export QUICKJS_DIR="$T/quickjs-2025-09-13"
   export ESBUILD="$T/esbuild/node_modules/.bin/esbuild"
   export WIZER="$T/wizer-v11.0.3-x86_64-linux/wizer"
   export COGLET="$PWD/../coglet/target/debug/coglet"
   minds/wasm/spike.sh
   ```

The script creates ignored, no-clobber package/run directories in `.build/`.
It prints `PASS T-WASM-spike: 44 steps, 43 actions per variant`, then runs two
actual native refusal controls (corrupt archive rejected; compute-exhausted
step aborts with no actions or memory write). `measurements.json` contains all
88 samples, not just aggregate numbers. The large private native traces are
local artifacts, not files to send to the host server.

## Record a new real receipt tape

Build the reference adapter and start only an owned disposable Paper server,
with isolated state and ports. The test's RCON path arranges/checks the world;
all helper mutations come from the unchanged pure reducer over the real wire.
With `demo/server.sh env` loaded:

```sh
CRAFTMAX_HAUL_TAPE="$PWD/minds/wasm/.build/new-paper.json" \
  CRAFTMAX_HAUL_ONLY=haul node --test driver/conformance/haul.test.mjs
```

The optional export is 0600 and no-clobber, and occurs only after the three-view,
640/640 and zero-refusal assertions. Stop the owned server afterward. Never
replace the tape with invented receipts or turn a failed test into evidence.

To obtain the AIDE baseline, clone `softmax-universe/aide-harness` at
`c0e0b2830e883209122df6639c81f1424459fea2`, install its locked dependencies with
`npm ci --ignore-scripts --no-audit --no-fund`, and verify the canonical bubblewrap
sandbox works. The pinned harness requires its existing `/opt/node-compile-cache`
mount; this experiment does not modify host mounts or relax the sandbox.

```sh
node minds/wasm/record-aide.mjs ../aide-harness \
  minds/wasm/.build/new-paper.json minds/wasm/.build/new-aide.json minds/wasm/.build
minds/wasm/spike.sh minds/wasm/.build/new-aide.json
```

A published fixture policy runs once per recorded event through the unmodified
AIDE `surface.event` path. It reads/writes memory in its area, verifies backend
bootstrap/database paths are hidden, and reports actual reducer output. The
recorder compares every result with the real Paper baseline, waits for every
policy's exit-0 log, verifies durable final memory, and only then publishes the
AIDE tape. It is an AIDE replay of real Paper receipts, not a new live AIDE/Paper
job, an inference test, a production shim, or a capacity benchmark.

## Semantics and limits

- Every runtime step gets a new Wasm instance. Only `/data/memory.json` carries
  reducer state. All emitted actions use the common coglet ABI with exact
  capability, body/arguments, deterministic ID and logical deadline. Sandbox
  effects are journaled, never dispatched to a helper.
- Wizer freezes only interpreter + bundled code. It gets no WASI allowance,
  filesystem, environment or host imports during initialization. Memory is not
  warm-reused; both packages are independently R3-rewritten/admitted by `coglet
  build` and replayed by the actual runtime. This is an unsigned local experiment,
  not a production snapshot publication format or the ADR required by #373.
- The runtime's 64 MiB archive limit requires six archives per variant (8+8+8+8+
  8+4 steps). Each next segment starts from the preceding guest's actual committed
  memory, not an expected output. Within segments, state comes only from the
  transactional filesystem. Every archived step replays independently. Cross-
  variant reducer output bytes match; complete runtime state hashes intentionally
  differ because `/code` contains a different package.
- `wall_time_us` measures native admission/instantiation through transaction commit,
  as defined in `NativeEngine`, not the later journal/archive cost. Segment
  `cli_elapsed_ms` also retains whole-command cost. No 10/60/120 Hz, concurrency,
  CPU-per-helper, event-to-device, Wasmtime or production-capacity claim is made.
- The runtime reports the conservative 256-page admitted bound, not peak RSS.
  Guest instrumentation separately records actual linear pages and exact requested
  QuickJS allocation sizes after each step. Linear memory cannot shrink, so the
  end-of-step page count is also that instance's high-water count; live QuickJS
  bytes are not its transient peak or process RSS.
- The fixed envelope is the existing coglet fast-loop example: 100,000,000 compute,
  256 pages, 4 MiB host copies, 5 seconds, one event. It is not a newly approved
  interpreted-language performance target. Coglet #373 has not set that budget.
  Both variants fit the unchanged envelope; no cap was raised for the experiment.
- Missing state, unsupported input, model requests, import errors or allocation
  failure abort, never fabricate a receipt. The clean tape requires no model call.

### Audited QuickJS port changes

`build.py` makes two source changes in its ignored build directory: initialize
QuickJS's unused random seed deterministically (then remove `Math.random`), and
replace the unused default allocator's `malloc_usable_size` query with upstream's
portable zero fallback. The actual interpreter uses custom size-accounted
allocators with an 8 MiB cap. No Date, async or OS module is installed. Any retained
libc clock slow path traps rather than importing ambient time.

The dtoa library uses setjmp only for allocation failure. Its local `setjmp.h`
shim turns that failure into a Wasm trap instead of unwinding with unsupported
Wasm exception handling. This is an abort-only experimental policy, not a generic
QuickJS port. All patches, tools, generated module hashes and local SHA-256 source
snapshot tree are retained in `build.json`; these are operator assertions, not
signed source/toolchain attestations. QuickJS is MIT; no dependency enters the
reference adapter or the host server's server.

Fast checks: `node --test minds/wasm/bridge.test.js` (also included in minds tests)
and `python3 -m unittest discover -s minds/wasm -p 'test_*.py'`.
