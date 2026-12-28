![bloodywasm-optimizer](assets/banner.png)

[![Live Studio](https://img.shields.io/badge/Live%20Studio-ilyasakin.dev%2Fbloodywasm--optimizer-e5192e?style=for-the-badge)](https://ilyasakin.dev/bloodywasm-optimizer/)
[![Mirror](https://img.shields.io/badge/Mirror-wasmopt.bloodpkgs.org-991b1b?style=for-the-badge)](https://wasmopt.bloodpkgs.org/)
[![Pure Blood](https://img.shields.io/badge/Pure%20Blood-caps%3A%20%5B%5D-dc2626?style=for-the-badge)](#architecture)
[![Wasm Host Imports](https://img.shields.io/badge/Wasm%20Host%20Imports-0-10b981?style=for-the-badge)](#architecture)
[![Speed vs Binaryen](https://img.shields.io/badge/vs%20Binaryen%20wasm--opt-10.0x%20Faster%20(-149.3%20KB%20Raw)-dc2626?style=for-the-badge)](#head-to-head-benchmark-vs-binaryen-wasm-opt)
[![License: MIT](https://img.shields.io/badge/License-MIT-09090b?style=for-the-badge)](LICENSE)

[![npm](https://img.shields.io/npm/v/bloodywasm-optimizer?style=for-the-badge&logo=npm&color=cb3837)](https://www.npmjs.com/package/bloodywasm-optimizer)
[![PyPI](https://img.shields.io/pypi/v/bloodywasm-optimizer?style=for-the-badge&logo=pypi&logoColor=white&color=3775a9)](https://pypi.org/project/bloodywasm-optimizer/)
[![NuGet](https://img.shields.io/nuget/v/BloodyWasmOptimizer?style=for-the-badge&logo=nuget&color=004880)](https://www.nuget.org/packages/BloodyWasmOptimizer)
[![Homebrew](https://img.shields.io/badge/Homebrew-ilyasakin%2Ftap%2Fbloodywasm--optimizer-fbb040?style=for-the-badge&logo=homebrew&logoColor=white)](https://github.com/ilyasakin/homebrew-tap)

# bloodywasm-optimizer v2.0.0

> **Live Web Studio (100% Client-Side, Zero Upload):** [ilyasakin.dev/bloodywasm-optimizer](https://ilyasakin.dev/bloodywasm-optimizer/) · [wasmopt.bloodpkgs.org](https://wasmopt.bloodpkgs.org/)

A **pure-Blood (`caps: []`), zero-`unsafe`, zero-host-import WebAssembly binary optimizer** engineered as a blazing-fast, sub-650KB drop-in replacement for Binaryen `wasm-opt` — featuring whole-program `sret` → Wasm multi-value scalarization, cold-branch `$__stack_pointer` shrink-wrapping & partial-slot Mem2Reg, known-bits dominating BCE & 3/4-byte LE load/store fusion, `f32x4` SIMD128 Z-buffer vectorization & `memchr`/`memory.fill`/`memory.copy` loop lowering, structured/parameterized outlining, SimHash Brotli-aware wire clustering, Wasm 2.0 tail-call lowering (`return_call` / `return_call_indirect`), and opt-in `--traps-never-happen` trap annihilation — compiling from one deterministic codebase into:

- **Native CLI (`bloodywasm-optimizer`)** — `wasm-opt`-compatible CLI (`-O0`..`-Oz`, `--converge`, `--optimize-for-wire`, `--enable-tail-call`, `--traps-never-happen` / `--assume-no-traps`, `--strip-debug`, `--strip-producers`, `--print-passes`, `--inspect`, `--wat`, `--json`)
- **Zero-Import WebAssembly (`bloodywasm-optimizer.wasm`)** — **620.2 KiB raw / 168.1 KiB brotli-11** self-hosting Wasm optimizer with `WebAssembly.Module.imports(mod).length === 0` and 100% SHA-256 bit-identical parity with the Native CLI
- **Multi-Language SDKs** — official packages for **npm (`bloodywasm-optimizer`)**, **PyPI (`bloodywasm-optimizer`)**, **NuGet (`BloodyWasmOptimizer`)**, and **Homebrew (`ilyasakin/tap/bloodywasm-optimizer`)**
- **Obsidian-and-Crimson Web Studio (`web/`)** — 100% client-side Drop-a-Wasm optimizer with 1-click self-optimization, live Gzip/Brotli savings, `--optimize-for-wire`, `--enable-tail-call` & opt-in `--traps-never-happen` toggles, section comparison bars, pass-by-pass waterfall, and WAT diff preview

---

## Head-to-Head Benchmark vs Binaryen `wasm-opt`

Measured across 6 real-world production `.wasm` binaries (PlayStation 1 emulator, DOOM, Quake, WebAssembly runtime, live production HTML-to-PDF engine, and POSIX shell) against **Binaryen `wasm-opt version 134`** (`node scripts/bench-vs-binaryen.mjs --runs 3`):

- **6/6 Individual Raw Size Wins vs Binaryen `-Oz --converge`:** **5,422,919 B (-6.76%)** vs Binaryen's **5,572,223 B (-4.20%)** (**-149,304 B smaller total**)
- **5/6 Brotli-11 Wire Size Wins vs Binaryen `-Oz --converge`:** **1,578,611 B** vs Binaryen's **1,586,379 B** (**-7,768 B smaller total**)
- **10.0× Faster Native CLI (`-Oz --converge`):** **2,845 ms** total vs Binaryen's **28,423 ms** (`bloodywasm` 20.4×, `bloodpsx` 11.1×, `bloodquake` 11.1×, `blooddoom` 11.0×)
- **5.8× Faster Even Running Inside Wasm:** `dist/bloodywasm-optimizer.wasm` completes all 6 binaries in **4,892 ms** — **5.8× faster than native C++ Binaryen** with **100% SHA-256 bit-identical output** to the Native CLI!
- **2.00×–2.16× Faster Runtime (Dual-Mode `-O3` & Opt-In `--traps-never-happen`):**
  - **100% Sound `-O3`:** `bloodpsx` hits **2.00× faster** in V8 (`102.7 ms` vs `204.9 ms`, **1.10× vs Binaryen `-O3`**) and **1.48× faster** in Wasmtime Cranelift (`131.2 ms`, **1.44× vs Binaryen `-O3`**); `bloodywasm` **1.66×** V8 (**1.36× vs Binaryen**); `bloodpdf` **1.14×** V8 (**1.10× vs Binaryen**); `blooddoom` **1.13× vs Binaryen**.
  - **Opt-In `-O3 --traps-never-happen` (6/6 bit-exact PASS):** `bloodpsx` hits **2.16× faster** in V8 (`95.1 ms` vs `204.9 ms`, **1.18× vs Binaryen `-O3 -tnh`**, `-6.2 KB` smaller!); `bloodywasm` **1.81×** V8 (**1.17× vs Binaryen**); `blooddoom` **1.79× vs Binaryen `-O3 -tnh`**; live `bloodpdf.wasm` **1.20×** V8 (**1.07× vs Binaryen**) and passes **48/48** live SDK tests on **both** `-Oz --converge` and `-O3 --traps-never-happen`!

<!-- BENCHMARKS_START -->
### Size & Wire Benchmark vs Binaryen (`wasm-opt version 134 -Oz --converge`)

| Binary | Original | Binaryen `-Oz --converge` | `bloodywasm-optimizer` `-Oz --converge` | Brotli-11 (Bin vs BWO) | Bin Time | BWO CLI | Speedup | Validate |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :---: |
| `bloodpsx.wasm` | 422,785 B | 376,201 B (-11.02%) | **357,834 B (-15.36%)** | 104,597 vs **103,737 B** | 3,128 ms | **281 ms** | **11.1×** | PASS |
| `blooddoom.wasm` | 569,969 B | 509,013 B (-10.69%) | **490,497 B (-13.94%)** | 137,460 vs **136,843 B** | 3,119 ms | **284 ms** | **11.0×** | PASS |
| `bloodquake.wasm` | 760,302 B | 698,519 B (-8.13%) | **674,719 B (-11.26%)** | 197,465 vs **197,815 B** | 4,310 ms | **387 ms** | **11.1×** | PASS |
| `bloodywasm.wasm` | 531,542 B | 473,900 B (-10.84%) | **459,655 B (-13.52%)** | 105,432 vs **105,336 B** | 5,265 ms | **258 ms** | **20.4×** | PASS |
| `bloodpdf.wasm` | 997,412 B | 998,181 B (+0.08%) | **996,306 B (-0.11%)** | 369,801 vs **368,742 B** | 1,309 ms | **453 ms** | **2.9×** | PASS |
| `bloodkit.wasm` | 2,534,355 B | 2,516,409 B (-0.71%) | **2,443,908 B (-3.57%)** | 671,624 vs **666,138 B** | 11,293 ms | **1,182 ms** | **9.6×** | PASS |
| **Total (6 binaries)** | **5,816,365 B** | **5,572,223 B (-4.20%)** | **5,422,919 B (-6.76%)** | **1,586,379 vs 1,578,611 B** | **28,423 ms** | **2,845 ms** | **10.0×** | **6/6 PASS** |

### Steady-State V8 Runtime Speed (100% Sound `-O3`, Isolated Fresh V8 Process, Median of 5)

| Binary | Workload | Unoptimized | Binaryen `-O3` | BWO `-O3` | BWO `-Oz` | vs Unopt | vs Bin `-O3` | Bit-Exact |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | :---: |
| `bloodpsx.wasm` | 25 PSX frames (med/5) | 204.9 ms | 112.9 ms | **102.7 ms** | 137.2 ms | **2.00×** | **1.10×** | PASS |
| `blooddoom.wasm` | 60 DOOM ticks (med/5) | 33.2 ms | 38.1 ms | **33.8 ms** | 38.2 ms | 0.98× | **1.13×** | PASS |
| `bloodquake.wasm` | 30 Quake frames (med/5) | 14.3 ms | 12.8 ms | **13.6 ms** | 14.4 ms | **1.05×** | 0.94× | PASS |
| `bloodywasm.wasm` | 300× `fac-rec(20)` (med/5) | 18.6 ms | 15.3 ms | **11.2 ms** | 12.1 ms | **1.66×** | **1.36×** | PASS |
| `bloodpdf.wasm` | 8 PDF renders (med/5) | 24.9 ms | 24.1 ms | **21.9 ms** | 22.5 ms | **1.14×** | **1.10×** | PASS |
| `bloodkit.wasm` | 20 shell pipes (med/5) | 21.6 ms | 20.7 ms | **25.0 ms** | 21.2 ms | 0.86× | 0.83× | PASS |

### Wasmtime Runtime Speed (`wasmtime 52.0.0`, Cranelift — 100% Sound `-O3`)

| Binary | Unoptimized | Binaryen `-O3` | BWO `-O3` | vs Unopt | vs Bin `-O3` | Bit-Exact |
| --- | ---: | ---: | ---: | ---: | ---: | :---: |
| `bloodpsx.wasm` | 194.3 ms | 188.5 ms | **131.2 ms** | **1.48×** | **1.44×** | PASS |
| `bloodquake.wasm` | 53.2 ms | 53.3 ms | **54.8 ms** | 0.97× | 0.97× | PASS |

### Opt-In Aggressive Speed Mode: V8 Runtime (`-O3 --traps-never-happen` vs Binaryen `-O3 --traps-never-happen`)

| Binary | Workload | Unoptimized | Binaryen `-O3 -tnh` | BWO `-O3 -tnh` | vs Unopt | vs Bin `-O3 -tnh` | Size (Bin vs BWO) | Bit-Exact |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | :---: |
| `bloodpsx.wasm` | 25 PSX frames (med/5) | 204.9 ms | 112.0 ms | **95.1 ms** | **2.16×** | **1.18×** | 358,228 vs **352,073 B** | PASS |
| `blooddoom.wasm` | 60 DOOM ticks (med/5) | 33.2 ms | 57.0 ms | **31.8 ms** | **1.04×** | **1.79×** | 499,803 vs **506,480 B** | PASS |
| `bloodquake.wasm` | 30 Quake frames (med/5) | 14.3 ms | 14.6 ms | **16.8 ms** | 0.86× | 0.87× | 689,573 vs **736,647 B** | PASS |
| `bloodywasm.wasm` | 300× `fac-rec(20)` (med/5) | 18.6 ms | 12.0 ms | **10.3 ms** | **1.81×** | **1.17×** | 469,191 vs **527,775 B** | PASS |
| `bloodpdf.wasm` | 8 PDF renders (med/5) | 24.9 ms | 22.3 ms | **20.8 ms** | **1.20×** | **1.07×** | 1,013,226 vs **1,073,261 B** | PASS |
| `bloodkit.wasm` | 20 shell pipes (med/5) | 21.6 ms | 22.4 ms | **21.2 ms** | **1.02×** | **1.05×** | 2,531,848 vs **2,516,956 B** | PASS |

### Opt-In Aggressive Speed Mode: Wasmtime Runtime (`wasmtime 52.0.0`, Cranelift — `-O3 --traps-never-happen`)

| Binary | Unoptimized | Binaryen `-O3 -tnh` | BWO `-O3 -tnh` | vs Unopt | vs Bin `-O3 -tnh` | Bit-Exact |
| --- | ---: | ---: | ---: | ---: | ---: | :---: |
| `bloodpsx.wasm` | 200.0 ms | 184.9 ms | **228.8 ms** | 0.87× | 0.81× | PASS |
| `bloodquake.wasm` | 43.8 ms | 41.2 ms | **46.4 ms** | 0.95× | 0.89× | PASS |
<!-- BENCHMARKS_END -->

---

## Release Binary Sizes

Built with `./scripts/build.sh` (`blood` v0.0.25, `--release`, LTO full):

<!-- RELEASE_SIZES_START -->
| Artifact | Raw | `gzip -9` | `brotli -11` | Notes |
| --- | ---: | ---: | ---: | --- |
| `dist/bloodywasm-optimizer` | 1,028,065 B (1,004.0 KiB) | 456,372 B (445.7 KiB) | 348,948 B (340.8 KiB) | Native CLI binary (`--opt 3 --lto full`) |
| `dist/bloodywasm-optimizer.wasm` | **635,054 B (620.2 KiB)** | **219,167 B (214.0 KiB)** | **172,170 B (168.1 KiB)** | **0 host imports**, `caps: []`, 0 `unsafe`, self-hosting |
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
| **Whole-Program `sret` & RO `&Struct` Scalarization** | Rewrites internal write-only `sret` callees into Wasm multi-value returns `(result T0..Tk)` and read-only `&Struct` params into direct scalar params (`mod_sret.blood`, `-O2`/`-O3`), unlocking full shadow-stack frame deletion in `fn_mem2reg` |
| **Devirtualization, Rodata & IPSCCP** | Closed-table `call_indirect` devirtualization (direct calls + trap-exact guarded single-target devirt in `-O3`), strictly sound read-only data constant folding, and interprocedural constant-return/argument propagation (`mod_devirt_ipsccp.blood`) |
| **Type Deduplication** | Deduplicates identical function signatures, remaps all function/import/`call_indirect`/`return_call_indirect`/multi-value block indices, and strips unused types |
| **Exact & Parameterized ICF** | Fixed-point hash + structural Identical Code Folding (all levels) plus parameterized merging of skeleton-identical functions differing in constant immediates (`merge_similar_funcs`, `-Os`/`-Oz`) with strict net-byte savings guards |
| **Structured, Trap-Guard & Straight-Line Outlining** | Local-parameterized straight-line outlining, parameterized trap-guard/trap-tail factoring, and structured balanced `Block`/`If..Else` subtree outlining (`mod_outline.blood`, `-Os`/`-Oz`) with exact `ValType` verification and Brotli-friendly savings guards |
| **Global Constant Propagation** | Converts unwritten internal mutable globals to immutable, inlines constant globals at every `global.get`, and eliminates dead internal globals |
| **Function Inlining & DAE** | Speed- and size-aware inlining (unlocking hot-loop inlining in `-O3`, locality-preserving single-caller inlining in `-Os`/`-Oz`) with zero-overhead argument substitution, plus Dead Argument Elimination (DAE), unused-return stripping, and constant-argument propagation |
| **Active Data Segment Packing** | Strips leading/trailing zeros, splits long zero runs, and coalesces adjacent active data segments while strictly preserving instantiation bounds semantics |
| **Hot Reordering & SimHash Wire Clustering** | Promotes hot internal functions and globals into 1-byte LEB128 indices (`< 128`) and clusters remaining functions via 64-bit opcode-bigram SimHash + call-graph locality (`mod_wire_cluster.blood`, `--optimize-for-wire`) to shrink Brotli/Gzip wire size |

### Function-Body & Instruction Passes (`core/src/passes_func.blood`, `fn_*.blood`)
| Pass | Description |
|---|---|
| **Opt-In Trap Annihilation (`--traps-never-happen`)** | Opt-in aggressive speed pass (`fn_tnh.blood`, disabled by default) performing whole-module noreturn trap-function detection, O(N) backward `always_traps` analysis, `BrIf`/`If` trap-branch annihilation, and dead `.len` load drop peeling |
| **Post-Link Wasm Mem2Reg & Cold-Branch `$sp` Shrink-Wrapping** | Structurally detects LLVM/Blood `$__stack_pointer` frames, un-aliases derived `$frame + C` pointers, performs callee-verified partial-slot promotion (`i32`/`i64`/`f32`/`f64`/`v128`) to Wasm locals, elides unused prologues/epilogues, and shrink-wraps cold-branch `$sp` frames (`fn_mem2reg.blood`) |
| **Known-Bits BCE & 3/4-Byte LE Load/Store Fusion** | Known-bits & dominating unsigned bounds-check elimination, cross-local `i64`→`i32` address narrowing, 4-GiB-safe 4× LE `i32.load8_u`/`i32.store8` → `i32.load`/`i32.store` fusion, 3-byte RGB & 4-byte `i64.load8_u` → `i64.load32_u` coalescing, and RGB+0xFF alpha fusion (`fn_bce_fusion.blood`) |
| **SIMD128 Z-Buffer, `memchr`, Loop Splitting & Bulk-Memory** | 4-pixel `f32x4` SIMD128 Z-buffer SLP & loop vectorization, zero-alias cold-call loop splitting, scalar/`v128` fill/copy lowering to `memory.fill`/`memory.copy`, and page-guarded 16-byte SIMD128 `i8x16.eq`+`bitmask` `memchr` vectorization (`fn_loop_opt.blood`) |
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

# Optimize for maximum speed with opt-in trap annihilation (--traps-never-happen)
bloodywasm-optimizer input.wasm -O3 --traps-never-happen -o output.wasm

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
| **1. Structural Validation (`wasm-tools validate`)** | 5,580 W3C spec + 12,116 fuzzed + 36 corpus + 6 self-hosted | **17,738 / 17,738 PASS** |
| **2. W3C WebAssembly 1.0 Spec Suite** | All 6 levels (`-O1`..`--converge`) in V8 exact-bit + `bloodywasm` | **102,876 / 102,876 PASS** |
| **3. `wasm-tools smith` Differential Fuzzer** | 6,058 random valid `.wasm` (`-O3` & `-Oz --converge`), V8 + Wasmtime 52 | **12,696 / 12,696 calls PASS (0 failures)** |
| **4. Real-World 6-Binary E2E & Dual `bloodpdf` Dogfood** | 24 differential E2E + live `bloodpdf.wasm` (`-Oz` & `-O3 -tnh`) | **24/24 E2E · 48/48 `bloodpdf` PASS (both)** |
| **5. Head-to-Head vs Binaryen `134`** | 6 real binaries (`-Oz --converge`, Sound `-O3`, `-O3 -tnh`, V8 & Wasmtime) | **6/6 Raw (-149.3 KB) · 2.00×–2.16× V8 · 10.0× CLI** |
| **6. Determinism, Self-Hosting & Hygiene** | Native === Wasm SHA-256 (36/36), self-opt `-10.75%`, 0 imports, `caps: []`, 0 `unsafe` | **50/50 Blood · 13/13 SDK · 0 lint** |

```sh
# Zero-dependency JS/TS SDK tests (0 imports, trap recovery, v2.0/TNH flags, return_call, determinism)
node sdk/js/test.mjs

# W3C WebAssembly 1.0 Spec Suite differential verification (Before === After, 102,876 assertions)
node scripts/test-spec.mjs

# 6,000+ seeded random valid Wasm differential fuzzer (wasm-tools smith + V8 + Wasmtime)
node scripts/fuzz-wasm-smith.mjs --count 6500

# End-to-end verification across all 6 real-world Blood .wasm binaries + self-hosting
node scripts/test-e2e.mjs

# Head-to-head benchmark vs Binaryen wasm-opt (raw, Brotli-11, V8 & Wasmtime runtime, bloodpdf dogfood)
node scripts/bench-vs-binaryen.mjs
```

---

## License

[MIT License](LICENSE) © 2026 İlyas Akın
