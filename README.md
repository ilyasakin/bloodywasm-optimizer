![bloodywasm-optimizer](assets/banner.png)

[![Live Studio](https://img.shields.io/badge/Live%20Studio-ilyasakin.dev%2Fbloodywasm--optimizer-e5192e?style=for-the-badge)](https://ilyasakin.dev/bloodywasm-optimizer/)
[![Mirror](https://img.shields.io/badge/Mirror-wasmopt.bloodpkgs.org-991b1b?style=for-the-badge)](https://wasmopt.bloodpkgs.org/)
[![Pure Blood](https://img.shields.io/badge/Pure%20Blood-caps%3A%20%5B%5D-dc2626?style=for-the-badge)](#architecture)
[![Wasm Host Imports](https://img.shields.io/badge/Wasm%20Host%20Imports-0-10b981?style=for-the-badge)](#architecture)
[![Speed vs Binaryen](https://img.shields.io/badge/vs%20Binaryen%20wasm--opt-10.0x%20Faster%20(-127.6%20KB%20Raw)-dc2626?style=for-the-badge)](#head-to-head-benchmark-vs-binaryen-wasm-opt)
[![License: MIT](https://img.shields.io/badge/License-MIT-09090b?style=for-the-badge)](LICENSE)

[![npm](https://img.shields.io/npm/v/bloodywasm-optimizer?style=for-the-badge&logo=npm&color=cb3837)](https://www.npmjs.com/package/bloodywasm-optimizer)
[![PyPI](https://img.shields.io/pypi/v/bloodywasm-optimizer?style=for-the-badge&logo=pypi&logoColor=white&color=3775a9)](https://pypi.org/project/bloodywasm-optimizer/)
[![NuGet](https://img.shields.io/nuget/v/BloodyWasmOptimizer?style=for-the-badge&logo=nuget&color=004880)](https://www.nuget.org/packages/BloodyWasmOptimizer)
[![Homebrew](https://img.shields.io/badge/Homebrew-ilyasakin%2Ftap%2Fbloodywasm--optimizer-fbb040?style=for-the-badge&logo=homebrew&logoColor=white)](https://github.com/ilyasakin/homebrew-tap)

# bloodywasm-optimizer v2.0.0

> **Live Web Studio (100% Client-Side, Zero Upload):** [ilyasakin.dev/bloodywasm-optimizer](https://ilyasakin.dev/bloodywasm-optimizer/) · [wasmopt.bloodpkgs.org](https://wasmopt.bloodpkgs.org/)

A **pure-Blood (`caps: []`), zero-`unsafe`, zero-host-import WebAssembly binary optimizer** engineered as a blazing-fast, sub-550KB drop-in replacement for Binaryen `wasm-opt` — featuring post-link Wasm Mem2Reg, dominator GVN/RLE/DSE/LICM, devirtualization & IPSCCP, cross-function local-parameterized outlining, SimHash Brotli-aware wire clustering, and Wasm 2.0 tail-call lowering (`return_call` / `return_call_indirect`) — compiling from one deterministic codebase into:

- **Native CLI (`bloodywasm-optimizer`)** — `wasm-opt`-compatible CLI (`-O0`..`-Oz`, `--converge`, `--optimize-for-wire`, `--enable-tail-call`, `--strip-debug`, `--strip-producers`, `--print-passes`, `--inspect`, `--wat`, `--json`)
- **Zero-Import WebAssembly (`bloodywasm-optimizer.wasm`)** — **509.3 KiB raw / 130.7 KiB brotli-11** self-hosting Wasm optimizer with `WebAssembly.Module.imports(mod).length === 0` and 100% SHA-256 bit-identical parity with the Native CLI
- **Multi-Language SDKs** — official packages for **npm (`bloodywasm-optimizer`)**, **PyPI (`bloodywasm-optimizer`)**, **NuGet (`BloodyWasmOptimizer`)**, and **Homebrew (`ilyasakin/tap/bloodywasm-optimizer`)**
- **Obsidian-and-Crimson Web Studio (`web/`)** — 100% client-side Drop-a-Wasm optimizer with 1-click self-optimization, live Gzip/Brotli savings, `--optimize-for-wire` & `--enable-tail-call` toggles, section comparison bars, pass-by-pass waterfall, and WAT diff preview

---

## Head-to-Head Benchmark vs Binaryen `wasm-opt`

Measured across 6 real-world production `.wasm` binaries (PlayStation 1 emulator, DOOM, Quake, WebAssembly runtime, live production HTML-to-PDF engine, and POSIX shell) against **Binaryen `wasm-opt version 134 -Oz --converge`** (`node scripts/bench-vs-binaryen.mjs --runs 3`):

- **6/6 Individual Raw Size Wins vs Binaryen `-Oz --converge`:** **5,445,229 B (-6.39%)** vs Binaryen's **5,572,869 B (-4.20%)** (**-127,640 B smaller total**)
- **Smaller Brotli-11 Wire Size than Binaryen `-Oz --converge`:** **1,574,283 B** vs Binaryen's **1,581,999 B** (**-7,716 B smaller**, **5/6 individual wins**, `bloodquake` within +264 B / 0.13%)
- **10.0× Faster Native CLI (`-Oz --converge`):** **2,243 ms** total vs Binaryen's **22,337 ms**
- **5.5× Faster Even Running Inside Wasm:** `dist/bloodywasm-optimizer.wasm` completes all 6 binaries in **4,042 ms** — **5.5× faster than native C++ Binaryen** with **100% SHA-256 bit-identical output** to the Native CLI!
- **Live `bloodpdf.wasm` Dogfood:** Beats Binaryen `-Oz --converge` on BOTH raw (`-750 B` vs Binaryen) and Brotli-11 (`-662 B` vs Binaryen), runs **1.08× faster** in V8 (`-O3` vs unoptimized, **1.05× faster** than Binaryen `-O3`), and passes **44/44** `bloodpdf` SDK integration tests!

<!-- BENCHMARKS_START -->
### Size & Wire Benchmark vs Binaryen (`wasm-opt version 134 -Oz --converge`)

| Binary | Original | Binaryen `-Oz --converge` | `bloodywasm-optimizer` `-Oz --converge` | Brotli-11 (Bin vs BWO) | Bin Time | BWO CLI | Speedup | Validate |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :---: |
| `bloodpsx.wasm` | 422,785 B | 376,201 B (-11.02%) | **365,124 B (-13.64%)** | 104,597 vs **103,465 B** | 2,321 ms | **186 ms** | **12.5×** | PASS |
| `blooddoom.wasm` | 569,969 B | 509,013 B (-10.69%) | **492,537 B (-13.59%)** | 137,460 vs **137,154 B** | 2,079 ms | **248 ms** | **8.4×** | PASS |
| `bloodquake.wasm` | 760,302 B | 698,519 B (-8.13%) | **678,433 B (-10.77%)** | 197,465 vs **197,729 B** | 2,774 ms | **295 ms** | **9.4×** | PASS |
| `bloodywasm.wasm` | 531,542 B | 473,900 B (-10.84%) | **461,745 B (-13.13%)** | 105,432 vs **105,427 B** | 3,934 ms | **216 ms** | **18.2×** | PASS |
| `bloodpdf.wasm` | 998,085 B | 998,827 B (+0.07%) | **998,077 B (-0.00%)** | 365,421 vs **364,759 B** | 1,345 ms | **213 ms** | **6.3×** | PASS |
| `bloodkit.wasm` | 2,534,355 B | 2,516,409 B (-0.71%) | **2,449,313 B (-3.36%)** | 671,624 vs **665,749 B** | 9,882 ms | **1,085 ms** | **9.1×** | PASS |
| **Total (6 binaries)** | **5,817,038 B** | **5,572,869 B (-4.20%)** | **5,445,229 B (-6.39%)** | **1,581,999 vs 1,574,283 B** | **22,337 ms** | **2,243 ms** | **10.0×** | **6/6 PASS** |

### Steady-State V8 Runtime Speed (Isolated Fresh V8 Process, Median of 5)

| Binary | Workload | Unoptimized | Binaryen `-O3` | BWO `-O3` | BWO `-Oz` | vs Unopt | vs Bin `-O3` | Bit-Exact |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | :---: |
| `bloodpsx.wasm` | 25 PSX frames (med/5) | 128.2 ms | 105.3 ms | **123.7 ms** | 131.3 ms | **1.04×** | 0.85× | PASS |
| `blooddoom.wasm` | 60 DOOM ticks (med/5) | 30.5 ms | 30.7 ms | **29.7 ms** | 29.4 ms | **1.03×** | **1.04×** | PASS |
| `bloodquake.wasm` | 30 Quake frames (med/5) | 13.3 ms | 13.9 ms | **12.9 ms** | 12.9 ms | **1.03×** | **1.07×** | PASS |
| `bloodywasm.wasm` | 150× `fac-rec(20)` (med/5) | 7.1 ms | 6.1 ms | **6.8 ms** | 8.2 ms | **1.04×** | 0.90× | PASS |
| `bloodpdf.wasm` | 8 PDF renders (med/5) | 21.8 ms | 21.3 ms | **20.3 ms** | 21.0 ms | **1.08×** | **1.05×** | PASS |
| `bloodkit.wasm` | 20 shell pipes (med/5) | 19.5 ms | 19.6 ms | **20.0 ms** | 18.1 ms | 0.98× | 0.98× | PASS |

### Wasmtime Runtime Speed (`wasmtime 52.0.0`, Cranelift)

| Binary | Unoptimized | Binaryen `-O3` | BWO `-O3` | vs Unopt | vs Bin `-O3` | Bit-Exact |
| --- | ---: | ---: | ---: | ---: | ---: | :---: |
| `bloodpsx.wasm` | 187.5 ms | 189.5 ms | **178.5 ms** | **1.05×** | **1.06×** | PASS |
| `bloodquake.wasm` | 42.1 ms | 40.2 ms | **40.8 ms** | **1.03×** | 0.99× | PASS |
<!-- BENCHMARKS_END -->

---

## Release Binary Sizes

Built with `./scripts/build.sh` (`blood` v0.0.25, `--release`, LTO full):

<!-- RELEASE_SIZES_START -->
| Artifact | Raw | `gzip -9` | `brotli -11` | Notes |
| --- | ---: | ---: | ---: | --- |
| `dist/bloodywasm-optimizer` | 879,361 B (858.8 KiB) | 381,220 B (372.3 KiB) | 291,781 B (284.9 KiB) | Native CLI binary (`--opt 3 --lto full`) |
| `dist/bloodywasm-optimizer.wasm` | **521,498 B (509.3 KiB)** | **173,245 B (169.2 KiB)** | **133,818 B (130.7 KiB)** | **0 host imports**, `caps: []`, 0 `unsafe`, self-hosting |
<!-- RELEASE_SIZES_END -->

---

## Optimization Passes

All passes are **100% sound, deterministic, and iterative** (explicit heap stacks — zero deep recursion, safe even on deeply nested Wasm binaries inside a 4 MB Wasm stack):

### Whole-Module Passes (`core/src/passes_module.blood`, `mod_*.blood`)
| Pass | Description |
|---|---|
| **Canonical Minimal LEB128** | Re-encodes all section sizes, function body sizes, and immediates into minimal canonical LEB128 (eliminating 5-byte `wasm-ld` relocation padding) |
| **Custom Section Stripping** | Removes `name`, `producers`, `target_features`, DWARF (`.debug_*`), and source-map sections according to preset/flags |
| **Whole-Module Reachability GC** | Exact reachability tree-shaking from exports, `start`, active elements/data, and referenced passive segments (including Wasm 2.0 `return_call` / `return_call_indirect`); drops dead functions, globals, tables, memories, segments, and unused imports |
| **Devirtualization, Rodata & IPSCCP** | Closed-table `call_indirect` devirtualization (direct calls + trap-exact guarded single-target devirt in `-O3`), strictly sound read-only data constant folding, and interprocedural constant-return/argument propagation (`mod_devirt_ipsccp.blood`) |
| **Type Deduplication** | Deduplicates identical function signatures, remaps all function/import/`call_indirect`/`return_call_indirect`/multi-value block indices, and strips unused types |
| **Exact & Parameterized ICF** | Fixed-point hash + structural Identical Code Folding (all levels) plus parameterized merging of skeleton-identical functions differing in constant immediates (`merge_similar_funcs`, `-Os`/`-Oz`) with strict net-byte savings guards |
| **Cross-Function Outlining** | Local-parameterized straight-line sequence outlining (`mod_outline.blood`, `-Os`/`-Oz`) extracting repeated multi-instruction patterns with exact operand `ValType` stack verification and Brotli-friendly savings guards |
| **Global Constant Propagation** | Converts unwritten internal mutable globals to immutable, inlines constant globals at every `global.get`, and eliminates dead internal globals |
| **Function Inlining & DAE** | Speed- and size-aware inlining (unlocking hot-loop inlining in `-O3`, locality-preserving single-caller inlining in `-Os`/`-Oz`) with zero-overhead argument substitution, plus Dead Argument Elimination (DAE), unused-return stripping, and constant-argument propagation |
| **Active Data Segment Packing** | Strips leading/trailing zeros, splits long zero runs, and coalesces adjacent active data segments while strictly preserving instantiation bounds semantics |
| **Hot Reordering & SimHash Wire Clustering** | Promotes hot internal functions and globals into 1-byte LEB128 indices (`< 128`) and clusters remaining functions via 64-bit opcode-bigram SimHash + call-graph locality (`mod_wire_cluster.blood`, `--optimize-for-wire`) to shrink Brotli/Gzip wire size |

### Function-Body & Instruction Passes (`core/src/passes_func.blood`, `fn_*.blood`)
| Pass | Description |
|---|---|
| **Post-Link Wasm Mem2Reg** | Structurally detects LLVM/Blood `$__stack_pointer` frames, un-aliases derived `$frame + C` pointers, promotes non-escaping dominated stack slots (`i32`/`i64`/`f32`/`f64`/`v128`) directly to Wasm locals, and elides entire unused prologues/epilogues (`fn_mem2reg.blood`) |
| **Dominator GVN, RLE, DSE & LICM** | Zero-register-pressure dominator CSE/GVN, sound store-to-load forwarding & load-after-load reuse (RLE), trap-aware Dead Store Elimination (DSE), register-budgeted LICM, and exact signed/unsigned range-check folding (`fn_gvn_licm.blood`) |
| **Constant Folding & Algebraic Peephole** | Spec-exact i32/i64/f32/f64 folding (preserving IEEE-754 NaN/`-0.0`, division traps, shift masking, and 64-bit `memarg.offset` semantics), identity/boolean simplifications, constant `select`/`br_if`/`if` folding |
| **Dead Code & Vacuum** | Unreachable tail pruning after unconditional transfers, pure `drop` elimination, `nop` & empty block/loop/else cleanup |
| **CFG Simplification & Tail Code Folding** | Stack-height-verified branch pruning, `block { cond; if { A; br 1 }; B }` -> `if..else`, block/if `local.set` hoisting to value-returning blocks, trampoline block forwarding, and O(N) duplicate terminating-tail code folding (`return`/`unreachable` epilogue deduplication) |
| **Wasm 2.0 Tail-Call Lowering** | Lowers tail-position `call`/`call_indirect` into `return_call`/`return_call_indirect` under `--enable-tail-call` with exact signature verification (`fn_tailcall.blood`) |
| **Local Optimization & Coalescing** | `local.set` + `local.get` -> `local.tee`, dominating single-def constant/param copy propagation, pure expression & commutative stack sinking, dead store elimination before exits, loop-aware live-range local coalescing, and frequency-descending local packing |

---

## Architecture

```
  Input .wasm bytes
        │
        ▼
  ┌────────────────┐     ┌────────────────────────────────────────┐     ┌────────────────┐
  │  decode.blood  │────▶│  Compact Flat-Arena IR (ir.blood)      │────▶│  encode.blood  │
  │ MVP+SIMD+Ref   │     │  Iterative Passes (module + func)      │     │ Canonical LEB  │
  └────────────────┘     │  Fixed-point pipeline (--converge)     │     └───────┬────────┘
                         └───────────────────┬────────────────────┘             │
                                             ▼                                  ▼
                                   report.blood + wat.blood            Optimized .wasm
                                 (Pass JSON + WAT Disassembly)     (Native === Wasm SHA-256)
```

| Component | Path | Capabilities | Role |
|---|---|---|---|
| Core Optimizer | `core/` | `caps: []` | Flat-arena Wasm IR, binary decoder/encoder, WAT disassembler, JSON telemetry, module & function passes (0 `unsafe`) |
| Wasm Library | `wasm/` | `caps: []` | Zero-import WebAssembly library (`dist/bloodywasm-optimizer.wasm`, 0 `unsafe`, 0 host imports) |
| Native CLI | `cli/` | `caps: [.Stdio, .Env, .Fs]` | `wasm-opt`-compatible native binary (`dist/bloodywasm-optimizer`) |
| JS / TS SDK | `sdk/js/` | Zero deps | Cross-runtime ESM SDK (`npm i bloodywasm-optimizer`) for Node.js, Browsers & Workers with module caching & automatic trap recovery |
| Python SDK | `sdk/python/` | Wasmtime | Typed Python 3.10+ SDK (`pip install bloodywasm-optimizer`) bundling zero-import Wasm |
| .NET SDK | `sdk/dotnet/` | Wasmtime | Self-contained `net6.0+` NuGet SDK (`dotnet add package BloodyWasmOptimizer`) embedding zero-import Wasm |
| Web Studio | `web/` | Browser Wasm | 100% client-side Obsidian-and-Crimson Drop-a-Wasm optimizer studio ([ilyasakin.dev/bloodywasm-optimizer](https://ilyasakin.dev/bloodywasm-optimizer/) · [wasmopt.bloodpkgs.org](https://wasmopt.bloodpkgs.org/)) |
| Verification | `scripts/` | Node 24 | W3C Wasm 1.0 spec differential suite, 6-binary E2E suite, and Binaryen benchmark harness |

---

## Install & Usage

### JavaScript / TypeScript (npm)

```sh
npm i bloodywasm-optimizer
```

```js
import { readFileSync, writeFileSync } from 'node:fs';
import { createOptimizer, optimizeWasm } from 'bloodywasm-optimizer';

const input = readFileSync('app.wasm');

// One-shot optimization (auto-loads bundled zero-import bloodywasm-optimizer.wasm)
const result = await optimizeWasm(input, {
  level: 'Oz',
  converge: true,
  optimizeForWire: true,
  enableTailCall: false,
  stripDebug: true,
  stripProducers: true,
});

console.log(
  `Optimized ${result.originalSize} -> ${result.optimizedSize} bytes ` +
    `(-${result.savedPercent.toFixed(2)}%) in ${result.elapsedMs.toFixed(1)} ms`
);
writeFileSync('app.opt.wasm', result.bytes);

// Or manage a reusable optimizer instance (0 host imports verified + automatic trap recovery)
const optimizer = await createOptimizer();
const info = optimizer.inspect(result.bytes, { emitWat: true });
console.log(info.functionCount, 'functions,', info.exports.length, 'exports');
optimizer.dispose();
```

### Python (PyPI)

```sh
pip install bloodywasm-optimizer
```

```python
from pathlib import Path
import bloodywasm_optimizer as bwo

raw = Path("app.wasm").read_bytes()
result = bwo.optimize(raw, level="Oz", converge=True)

Path("app.opt.wasm").write_bytes(result.wasm)
print(f"Saved {result.saved_bytes:,} B (-{result.saved_percent:.2f}%) in {result.elapsed_ms:.1f} ms")
```

### .NET / C# (NuGet)

```sh
dotnet add package BloodyWasmOptimizer
```

```csharp
using BloodyWasmOptimizer;

using var optimizer = new WasmOptimizer();
var result = optimizer.Optimize(File.ReadAllBytes("app.wasm"), new OptimizeOptions
{
    Level = OptimizationLevel.Oz,
    Converge = true,
});

File.WriteAllBytes("app.opt.wasm", result.Wasm);
Console.WriteLine($"Saved {result.SavedBytes:N0} B (-{result.SavedPercent:F2}%)");
```

### Native CLI (Homebrew)

```sh
brew install ilyasakin/tap/bloodywasm-optimizer
```

```sh
# Optimize for smallest raw & Brotli wire size (-Oz --converge --optimize-for-wire)
bloodywasm-optimizer input.wasm -Oz --converge --optimize-for-wire -o output.wasm

# Optimize for maximum runtime speed with Wasm 2.0 tail-call lowering
bloodywasm-optimizer input.wasm -O3 --enable-tail-call -o output.wasm

# Strip debug & producers metadata, print pass-by-pass telemetry
bloodywasm-optimizer input.wasm -Os --strip-debug --strip-producers --print-passes -o output.wasm

# Inspect a binary and emit WAT preview as JSON
bloodywasm-optimizer input.wasm --inspect --wat --json
```

---

## Build from Source

Requires [Blood](https://blood-lang.org) `v0.0.25+`, Node.js 20+, and `wasm-ld`.

```sh
export PATH="$HOME/.blood/bin:$PATH"

# Typecheck, unit tests, and lint (0 findings)
blood check && blood test && blood lint

# Build release Native CLI + zero-import sub-1MB Wasm
./scripts/build.sh

# Run the Obsidian-and-Crimson Web Studio locally
python3 -m http.server 8080 --directory web
# Open http://localhost:8080/
```

---

## Verification & 6-Layer Certification

`bloodywasm-optimizer` v2.0.0 passes all 6 zero-tolerance verification gates with **0 failures**:

| Verification Layer | Coverage | Result |
| --- | --- | :---: |
| **1. Structural Validation (`wasm-tools validate`)** | 5,580 W3C spec + 11,186 fuzzed + 36 corpus + 6 self-hosted | **16,808 / 16,808 PASS** |
| **2. W3C WebAssembly 1.0 Spec Suite** | All 6 levels (`-O1`..`--converge`) in V8 exact-bit + `bloodywasm` | **102,876 / 102,876 PASS** |
| **3. `wasm-tools smith` Differential Fuzzer** | 5,593 random valid `.wasm` (`-O3` & `-Oz --converge`), V8 + Wasmtime 52 | **11,666 / 11,666 calls PASS (0 failures)** |
| **4. Real-World 6-Binary E2E & `bloodpdf` Dogfood** | 24 differential E2E workloads + live `bloodpdf.wasm` SDK suite | **24/24 E2E · 44/44 `bloodpdf` PASS** |
| **5. Head-to-Head vs Binaryen `134 -Oz --converge`** | 6 real-world binaries (raw, Brotli-11, CLI/Wasm speed, V8/Wasmtime) | **6/6 Raw (-127.6 KB) · -7.7 KB br11 · 10.0× faster** |
| **6. Determinism, Self-Hosting & Hygiene** | Native === Wasm SHA-256 (36/36), self-opt `-10.68%`, 0 imports, `caps: []`, 0 `unsafe` | **43/43 Blood · 12/12 SDK · 0 lint** |

```sh
# Zero-dependency JS/TS SDK tests (0 imports, trap recovery, v2.0 flags, return_call, determinism)
node sdk/js/test.mjs

# W3C WebAssembly 1.0 Spec Suite differential verification (Before === After, 102,876 assertions)
node scripts/test-spec.mjs

# 5,000+ seeded random valid Wasm differential fuzzer (wasm-tools smith + V8 + Wasmtime)
node scripts/fuzz-wasm-smith.mjs --count 5000

# End-to-end verification across all 6 real-world Blood .wasm binaries + self-hosting
node scripts/test-e2e.mjs

# Head-to-head benchmark vs Binaryen wasm-opt (raw, Brotli-11, V8 & Wasmtime runtime, bloodpdf dogfood)
node scripts/bench-vs-binaryen.mjs
```

---

## License

[MIT License](LICENSE) © 2026 İlyas Akın
