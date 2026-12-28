![bloodywasm-optimizer](assets/banner.png)

[![Live Studio](https://img.shields.io/badge/Live%20Studio-ilyasakin.dev%2Fbloodywasm--optimizer-e5192e?style=for-the-badge)](https://ilyasakin.dev/bloodywasm-optimizer/)
[![Mirror](https://img.shields.io/badge/Mirror-wasmopt.bloodpkgs.org-991b1b?style=for-the-badge)](https://wasmopt.bloodpkgs.org/)
[![Pure Blood](https://img.shields.io/badge/Pure%20Blood-caps%3A%20%5B%5D-dc2626?style=for-the-badge)](#architecture)
[![Wasm Host Imports](https://img.shields.io/badge/Wasm%20Host%20Imports-0-10b981?style=for-the-badge)](#architecture)
[![Speed vs Binaryen](https://img.shields.io/badge/vs%20Binaryen%20wasm--opt-12.4x%20Faster%20(-Oz%20--converge)-dc2626?style=for-the-badge)](#head-to-head-benchmark-vs-binaryen-wasm-opt)
[![License: MIT](https://img.shields.io/badge/License-MIT-09090b?style=for-the-badge)](LICENSE)

[![npm](https://img.shields.io/npm/v/bloodywasm-optimizer?style=for-the-badge&logo=npm&color=cb3837)](https://www.npmjs.com/package/bloodywasm-optimizer)
[![PyPI](https://img.shields.io/pypi/v/bloodywasm-optimizer?style=for-the-badge&logo=pypi&logoColor=white&color=3775a9)](https://pypi.org/project/bloodywasm-optimizer/)
[![NuGet](https://img.shields.io/nuget/v/BloodyWasmOptimizer?style=for-the-badge&logo=nuget&color=004880)](https://www.nuget.org/packages/BloodyWasmOptimizer)
[![Homebrew](https://img.shields.io/badge/Homebrew-ilyasakin%2Ftap%2Fbloodywasm--optimizer-fbb040?style=for-the-badge&logo=homebrew&logoColor=white)](https://github.com/ilyasakin/homebrew-tap)

# bloodywasm-optimizer v2.0.0

> **Live Web Studio (100% Client-Side, Zero Upload):** [ilyasakin.dev/bloodywasm-optimizer](https://ilyasakin.dev/bloodywasm-optimizer/) · [wasmopt.bloodpkgs.org](https://wasmopt.bloodpkgs.org/)

A **pure-Blood (`caps: []`), zero-`unsafe`, zero-host-import WebAssembly binary optimizer** engineered as a blazing-fast, sub-500KB drop-in replacement for Binaryen `wasm-opt` — featuring post-link Wasm Mem2Reg, dominator GVN/RLE/DSE/LICM, devirtualization & IPSCCP, cross-function local-parameterized outlining, SimHash Brotli-aware wire clustering, and Wasm 2.0 tail-call lowering (`return_call` / `return_call_indirect`) — compiling from one deterministic codebase into:

- **Native CLI (`bloodywasm-optimizer`)** — `wasm-opt`-compatible CLI (`-O0`..`-Oz`, `--converge`, `--optimize-for-wire`, `--enable-tail-call`, `--strip-debug`, `--strip-producers`, `--print-passes`, `--inspect`, `--wat`, `--json`)
- **Zero-Import WebAssembly (`bloodywasm-optimizer.wasm`)** — **468.4 KiB raw / 121.1 KiB brotli-11** self-hosting Wasm optimizer with `WebAssembly.Module.imports(mod).length === 0` and 100% SHA-256 bit-identical parity with the Native CLI
- **Multi-Language SDKs** — official packages for **npm (`bloodywasm-optimizer`)**, **PyPI (`bloodywasm-optimizer`)**, **NuGet (`BloodyWasmOptimizer`)**, and **Homebrew (`ilyasakin/tap/bloodywasm-optimizer`)**
- **Obsidian-and-Crimson Web Studio (`web/`)** — 100% client-side Drop-a-Wasm optimizer with 1-click self-optimization, live Gzip/Brotli savings, `--optimize-for-wire` & `--enable-tail-call` toggles, section comparison bars, pass-by-pass waterfall, and WAT diff preview

---

## Head-to-Head Benchmark vs Binaryen `wasm-opt`

Measured across 6 real-world production `.wasm` binaries (PlayStation 1 emulator, DOOM, Quake, WebAssembly runtime, live production HTML-to-PDF engine, and POSIX shell) against **Binaryen `wasm-opt version 134 -Oz --converge`** (`node scripts/bench-vs-binaryen.mjs`):

- **6/6 Individual Raw Size Wins vs Binaryen `-Oz --converge`:** **5,469,565 B (-5.86%)** vs Binaryen's **5,565,486 B (-4.21%)** (**-95,921 B smaller total**)
- **Smaller Brotli-11 Wire Size than Binaryen `-Oz --converge`:** **1,574,251 B** vs Binaryen's **1,577,583 B** (**-3,332 B smaller**)
- **12.4× Faster Native CLI (`-Oz --converge`):** **1,927 ms** total vs Binaryen's **23,963 ms**
- **7.0× Faster Even Running Inside Wasm:** `dist/bloodywasm-optimizer.wasm` completes all 6 binaries in **3,405 ms** — **7.0× faster than native C++ Binaryen** with **100% SHA-256 bit-identical output** to the Native CLI!
- **Live `bloodpdf.wasm` Dogfood:** Shrinks an already-optimized production `bloodpdf.wasm` in BOTH raw (`-0.02%` vs Binaryen's `+0.04%` growth) and Brotli-11 (`-547 B` vs Binaryen) while passing **44/44** `bloodpdf` SDK integration tests!

<!-- BENCHMARKS_START -->
### Size & Wire Benchmark vs Binaryen (`wasm-opt version 134 -Oz --converge`)

| Binary | Original | Binaryen `-Oz --converge` | `bloodywasm-optimizer` `-Oz --converge` | Brotli-11 (Bin vs BWO) | Bin Time | BWO CLI | Speedup | Validate |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :---: |
| `bloodpsx.wasm` | 422,785 B | 376,201 B (-11.02%) | **365,153 B (-13.63%)** | 104,597 vs **104,052 B** | 2,168 ms | **167 ms** | **13.0×** | PASS |
| `blooddoom.wasm` | 569,969 B | 509,013 B (-10.69%) | **499,361 B (-12.39%)** | 137,460 vs **138,403 B** | 2,291 ms | **219 ms** | **10.5×** | PASS |
| `bloodquake.wasm` | 760,302 B | 698,519 B (-8.13%) | **682,842 B (-10.19%)** | 197,465 vs **199,331 B** | 2,793 ms | **278 ms** | **10.0×** | PASS |
| `bloodywasm.wasm` | 531,542 B | 473,900 B (-10.84%) | **468,898 B (-11.79%)** | 105,432 vs **105,790 B** | 4,267 ms | **185 ms** | **23.1×** | PASS |
| `bloodpdf.wasm` | 991,057 B | 991,444 B (+0.04%) | **990,872 B (-0.02%)** | 361,005 vs **360,458 B** | 1,481 ms | **179 ms** | **8.3×** | PASS |
| `bloodkit.wasm` | 2,534,355 B | 2,516,409 B (-0.71%) | **2,462,439 B (-2.84%)** | 671,624 vs **666,217 B** | 10,964 ms | **899 ms** | **12.2×** | PASS |
| **Total (6 binaries)** | **5,810,010 B** | **5,565,486 B (-4.21%)** | **5,469,565 B (-5.86%)** | **1,577,583 vs 1,574,251 B** | **23,963 ms** | **1,927 ms** | **12.4×** | **6/6 PASS** |

### Steady-State V8 Runtime Speed (Isolated Fresh V8 Process, Median of 5)

| Binary | Workload | Unoptimized | Binaryen `-O3` | BWO `-O3` | BWO `-Oz` | vs Unopt | vs Bin `-O3` | Bit-Exact |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | :---: |
| `bloodpsx.wasm` | 25 PSX frames (med/5) | 128.4 ms | 108.8 ms | **131.3 ms** | 137.6 ms | 0.98× | 0.83× | PASS |
| `blooddoom.wasm` | 60 DOOM ticks (med/5) | 31.4 ms | 31.8 ms | **31.1 ms** | 32.0 ms | **1.01×** | **1.02×** | PASS |
| `bloodquake.wasm` | 30 Quake frames (med/5) | 12.8 ms | 12.6 ms | **12.7 ms** | 12.8 ms | **1.01×** | 0.99× | PASS |
| `bloodywasm.wasm` | 150× `fac-rec(20)` (med/5) | 6.9 ms | 6.4 ms | **6.8 ms** | 7.0 ms | **1.02×** | 0.95× | PASS |
| `bloodpdf.wasm` | 8 PDF renders (med/5) | 20.5 ms | 20.1 ms | **20.6 ms** | 21.1 ms | 0.99× | 0.97× | PASS |
| `bloodkit.wasm` | 10 shell pipes (med/5) | 11.6 ms | 12.2 ms | **12.6 ms** | 13.0 ms | 0.92× | 0.98× | PASS |

### Wasmtime Runtime Speed (`wasmtime 52.0.0`, Cranelift)

| Binary | Unoptimized | Binaryen `-O3` | BWO `-O3` | vs Unopt | vs Bin `-O3` | Bit-Exact |
| --- | ---: | ---: | ---: | ---: | ---: | :---: |
| `bloodpsx.wasm` | 185.1 ms | 177.6 ms | **169.7 ms** | **1.09×** | **1.05×** | PASS |
| `bloodquake.wasm` | 43.1 ms | 40.2 ms | **43.9 ms** | 0.98× | 0.92× | PASS |
<!-- BENCHMARKS_END -->

---

## Release Binary Sizes

Built with `./scripts/build.sh` (`blood` v0.0.25, `--release`, LTO full):

<!-- RELEASE_SIZES_START -->
| Artifact | Raw | `gzip -9` | `brotli -11` | Notes |
| --- | ---: | ---: | ---: | --- |
| `dist/bloodywasm-optimizer` | 813,297 B (794.2 KiB) | 358,186 B (349.8 KiB) | 274,020 B (267.6 KiB) | Native CLI binary (`--opt 3 --lto full`) |
| `dist/bloodywasm-optimizer.wasm` | **479,633 B (468.4 KiB)** | **159,699 B (156.0 KiB)** | **124,025 B (121.1 KiB)** | **0 host imports**, `caps: []`, 0 `unsafe`, self-hosting |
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
| **1. Structural Validation (`wasm-tools validate`)** | 5,580 W3C spec + 10,252 fuzzed + 36 corpus + 7 self-hosted | **15,875 / 15,875 PASS** |
| **2. W3C WebAssembly 1.0 Spec Suite** | All 6 levels (`-O1`..`--converge`) in V8 exact-bit + `bloodywasm` | **102,876 / 102,876 PASS** |
| **3. `wasm-tools smith` Differential Fuzzer** | 5,126 random valid `.wasm` (`-O3` & `-Oz --converge`), V8 + Wasmtime 52 | **10,686 / 10,686 calls PASS (0 failures)** |
| **4. Real-World 6-Binary E2E & `bloodpdf` Dogfood** | 24 differential E2E workloads + live `bloodpdf.wasm` SDK suite | **24/24 E2E · 44/44 `bloodpdf` PASS** |
| **5. Head-to-Head vs Binaryen `134 -Oz --converge`** | 6 real-world binaries (raw, Brotli-11, CLI/Wasm speed, V8/Wasmtime) | **6/6 Raw (-95.9 KB) · -3.3 KB br11 · 12.4× faster** |
| **6. Determinism, Self-Hosting & Hygiene** | Native === Wasm SHA-256 (42/42), self-opt `-10.62%`, 0 imports, `caps: []`, 0 `unsafe` | **40/40 Blood · 12/12 SDK · 0 lint** |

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
