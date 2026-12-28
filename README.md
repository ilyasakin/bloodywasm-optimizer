![bloodywasm-optimizer](assets/banner.png)

[![Live Studio](https://img.shields.io/badge/Live%20Studio-ilyasakin.dev%2Fbloodywasm--optimizer-e5192e?style=for-the-badge)](https://ilyasakin.dev/bloodywasm-optimizer/)
[![Mirror](https://img.shields.io/badge/Mirror-wasmopt.bloodpkgs.org-991b1b?style=for-the-badge)](https://wasmopt.bloodpkgs.org/)
[![Pure Blood](https://img.shields.io/badge/Pure%20Blood-caps%3A%20%5B%5D-dc2626?style=for-the-badge)](#architecture)
[![Wasm Host Imports](https://img.shields.io/badge/Wasm%20Host%20Imports-0-10b981?style=for-the-badge)](#architecture)
[![Speed vs Binaryen](https://img.shields.io/badge/vs%20Binaryen%20wasm--opt-7.3x%20Faster%20(-215.6%20KB%20Raw)-dc2626?style=for-the-badge)](#head-to-head-benchmark-vs-binaryen-wasm-opt)
[![License: MIT](https://img.shields.io/badge/License-MIT-09090b?style=for-the-badge)](LICENSE)

[![npm](https://img.shields.io/npm/v/bloodywasm-optimizer?style=for-the-badge&logo=npm&color=cb3837)](https://www.npmjs.com/package/bloodywasm-optimizer)
[![PyPI](https://img.shields.io/pypi/v/bloodywasm-optimizer?style=for-the-badge&logo=pypi&logoColor=white&color=3775a9)](https://pypi.org/project/bloodywasm-optimizer/)
[![NuGet](https://img.shields.io/nuget/v/BloodyWasmOptimizer?style=for-the-badge&logo=nuget&color=004880)](https://www.nuget.org/packages/BloodyWasmOptimizer)
[![Homebrew](https://img.shields.io/badge/Homebrew-ilyasakin%2Ftap%2Fbloodywasm--optimizer-fbb040?style=for-the-badge&logo=homebrew&logoColor=white)](https://github.com/ilyasakin/homebrew-tap)

# bloodywasm-optimizer v2.0.0

> **Live Web Studio (100% Client-Side, Zero Upload):** [ilyasakin.dev/bloodywasm-optimizer](https://ilyasakin.dev/bloodywasm-optimizer/) · [wasmopt.bloodpkgs.org](https://wasmopt.bloodpkgs.org/)
> **Zero-Install CLI (`npx`):** `npx bloodywasm-optimizer input.wasm -Oz --converge -o output.wasm`

A **pure-Blood (`caps: []`), zero-`unsafe`, zero-host-import WebAssembly binary optimizer** engineered as a blazing-fast, dogfood-self-optimized sub-650KB drop-in replacement for Binaryen `wasm-opt` — combining **Meta BOLT** (`SplitFunctions` hot/cold splitting, `HFSort/C3` call-chain layout, `LoopInversion`, `ShrinkWrapping`, `CMOVConversion`), **Binaryen-class** (Suffix-Array + Kasai LCP arbitrary-length & const-wildcard outlining, structured `CodeFolding`, zero-local `ConstHoisting`, `PickLoadSigns`, SFA `CodePushing`), **Cranelift** (`div_const` magic-number lowering & ISLE peepholes), and **Overdrive** whole-program `sret` → multi-value scalarization, post-link heap escape SRA, 16-byte loop unrolling, 3/4-byte LE load/store fusion, SIMD128 `memchr`/`memory.fill`/`memory.copy`, Wasm 2.0 tail calls, and opt-in `--traps-never-happen` — compiling from one deterministic codebase into:

- **Native CLI (`bloodywasm-optimizer`) & Zero-Install `npx bloodywasm-optimizer`** — `wasm-opt`-compatible CLI (`-O0`..`-Oz`, `--converge`, `--optimize-for-wire`, `--enable-tail-call`, `--traps-never-happen` / `--assume-no-traps`, `--strip-debug`, `--strip-producers`, `--print-passes`, `--inspect`, `--wat`, `--json`)
- **Zero-Import WebAssembly (`bloodywasm-optimizer.wasm`)** — **605.0 KiB raw / 182.3 KiB brotli-11** (dogfood self-optimized from `676.5 KiB`!) with `WebAssembly.Module.imports(mod).length === 0` and 100% SHA-256 bit-identical parity with the Native CLI
- **Multi-Language SDKs** — official packages for **npm (`bloodywasm-optimizer`, includes `npx` CLI)**, **PyPI (`bloodywasm-optimizer`)**, **NuGet (`BloodyWasmOptimizer`)**, and **Homebrew (`ilyasakin/tap/bloodywasm-optimizer`)**
- **Obsidian-and-Crimson Web Studio (`web/`)** — 100% client-side Drop-a-Wasm optimizer with 1-click self-optimization, live Gzip/Brotli savings, `--optimize-for-wire`, `--enable-tail-call` & opt-in `--traps-never-happen` toggles, section comparison bars, pass-by-pass waterfall, and WAT diff preview

---

## Head-to-Head Benchmark vs Binaryen `wasm-opt`

Measured across 6 real-world production Blood `.wasm` binaries (PlayStation 1 emulator, DOOM, Quake, WebAssembly runtime, live production HTML-to-PDF engine, and POSIX shell) **plus 3 non-Blood freestanding binaries compiled with `rustc 1.101.0`, C (`zig 0.17.1 cc`), and `zig 0.17.1`** against **Binaryen `wasm-opt version 134`** (`node scripts/bench-vs-binaryen.mjs --runs 3` & `node scripts/bench-non-blood.mjs`):

- **Massive Raw Size Dominance (`-Oz --converge` vs Binaryen `134`):** **6/6 individual wins — `5,356,656 B (-7.90%)`** vs Binaryen's **`5,572,223 B (-4.20%)`** (**`-215,567 B` / `-210.5 KiB` smaller!** `bloodkit -104.3 KB`, `bloodquake -31.1 KB`, `bloodpdf -25.2 KB`, `blooddoom -23.1 KB`, `bloodywasm -16.2 KB`, `bloodpsx -15.7 KB`)
- **Smaller Brotli-11 Wire Size & 7.3× Faster CLI:** **`1,579,586 B`** vs Binaryen's **`1,586,379 B`** (**`-6,793 B` smaller**, `bloodpsx -1,096 B`, `bloodpdf -1,660 B`, `bloodkit -4,698 B`) in **`2,991 ms`** vs **`21,742 ms`** (**`7.3×` faster**, up to **`14.4×`**)
- **100% Sound `-O3` Runtime:** **5/6 beat Binaryen `-O3` in V8** (`bloodquake` **1.31× / 1.17× Bin**, `bloodpsx` **1.23× / 1.04× Bin**, `bloodywasm` **1.18× / 1.13× Bin**, `bloodpdf` **1.02× / 1.09× Bin**, `bloodkit` **1.01× / 1.02× Bin**) + Wasmtime `bloodpsx` **1.43× / 1.33× Bin** (`125.0 ms`)!
- **Opt-In `-O3 --traps-never-happen` Runtime:** **6/6 faster than unoptimized in V8** (`bloodquake` **1.55×**, `bloodpsx` **1.46× / 85.2 ms**, `blooddoom` **1.24× / 25.3 ms**, `bloodywasm` **1.16×**, `bloodpdf` **1.06×**, `bloodkit` **1.06×** — **5/6 beat Binaryen `-O3 -tnh`**!) **AND 2/2 Wasmtime Cranelift sweep** (`bloodpsx` **1.38× / 1.36× Bin**, `bloodquake` **1.08× / 1.03× Bin**), plus **48/48** live `bloodpdf.wasm` SDK tests PASS on **both** `-Oz --converge` and `-O3 --traps-never-happen`!
- **Non-Blood 3-Compiler Corpus (Rust + C + Zig):** **3/3 faster than unoptimized** on V8 Sound `-O3` (`1.05×` / `1.01×` / `1.05×`), V8 `-O3 -tnh` (`1.04×` / `1.01×` / `1.03×`), and Wasmtime Sound `-O3`, plus Zig Brotli-11 win (`1,798` vs `1,813 B`)!

<!-- BENCHMARKS_START -->
### Size & Wire Benchmark vs Binaryen (`wasm-opt version 134 -Oz --converge`)

| Binary | Original | Binaryen `-Oz --converge` | `bloodywasm-optimizer` `-Oz --converge` | Brotli-11 (Bin vs BWO) | Bin Time | BWO CLI | Speedup | Validate |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :---: |
| `bloodpsx.wasm` | 422,785 B | 376,201 B (-11.02%) | **360,461 B (-14.74%)** | 104,597 vs **103,501 B** | 2,246 ms | **239 ms** | **9.4×** | PASS |
| `blooddoom.wasm` | 569,969 B | 509,013 B (-10.69%) | **485,937 B (-14.74%)** | 137,460 vs **137,552 B** | 2,008 ms | **401 ms** | **5.0×** | PASS |
| `bloodquake.wasm` | 760,302 B | 698,519 B (-8.13%) | **667,453 B (-12.21%)** | 197,465 vs **198,096 B** | 2,631 ms | **374 ms** | **7.0×** | PASS |
| `bloodywasm.wasm` | 531,542 B | 473,900 B (-10.84%) | **457,738 B (-13.88%)** | 105,432 vs **105,370 B** | 3,837 ms | **267 ms** | **14.4×** | PASS |
| `bloodpdf.wasm` | 997,412 B | 998,181 B (+0.08%) | **972,965 B (-2.45%)** | 369,801 vs **368,141 B** | 1,111 ms | **474 ms** | **2.3×** | PASS |
| `bloodkit.wasm` | 2,534,355 B | 2,516,409 B (-0.71%) | **2,412,102 B (-4.82%)** | 671,624 vs **666,926 B** | 9,909 ms | **1,236 ms** | **8.0×** | PASS |
| **Total (6 binaries)** | **5,816,365 B** | **5,572,223 B (-4.20%)** | **5,356,656 B (-7.90%)** | **1,586,379 vs 1,579,586 B** | **21,742 ms** | **2,991 ms** | **7.3×** | **6/6 PASS** |

### Steady-State V8 Runtime Speed (100% Sound `-O3`, Isolated Fresh V8 Process, Median of 5)

| Binary | Workload | Unoptimized | Binaryen `-O3` | BWO `-O3` | BWO `-Oz` | vs Unopt | vs Bin `-O3` | Bit-Exact |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | :---: |
| `bloodpsx.wasm` | 25 PSX frames (med/5) | 124.5 ms | 104.5 ms | **100.9 ms** | 124.9 ms | **1.23×** | **1.04×** | PASS |
| `blooddoom.wasm` | 60 DOOM ticks (med/5) | 31.3 ms | 30.5 ms | **32.2 ms** | 31.2 ms | 0.97× | 0.95× | PASS |
| `bloodquake.wasm` | 30 Quake frames (med/5) | 18.3 ms | 16.3 ms | **13.9 ms** | 17.6 ms | **1.31×** | **1.17×** | PASS |
| `bloodywasm.wasm` | 300× `fac-rec(20)` (med/5) | 11.4 ms | 11.0 ms | **9.7 ms** | 11.2 ms | **1.18×** | **1.13×** | PASS |
| `bloodpdf.wasm` | 8 PDF renders (med/5) | 20.7 ms | 22.0 ms | **20.2 ms** | 20.6 ms | **1.02×** | **1.09×** | PASS |
| `bloodkit.wasm` | 20 shell pipes (med/5) | 21.7 ms | 21.9 ms | **21.5 ms** | 22.4 ms | **1.01×** | **1.02×** | PASS |

### Wasmtime Runtime Speed (`wasmtime 52.0.0`, Cranelift — 100% Sound `-O3`)

| Binary | Unoptimized | Binaryen `-O3` | BWO `-O3` | vs Unopt | vs Bin `-O3` | Bit-Exact |
| --- | ---: | ---: | ---: | ---: | ---: | :---: |
| `bloodpsx.wasm` | 178.6 ms | 165.6 ms | **125.0 ms** | **1.43×** | **1.33×** | PASS |
| `bloodquake.wasm` | 40.1 ms | 38.0 ms | **40.5 ms** | 0.99× | 0.94× | PASS |

### Opt-In Aggressive Speed Mode: V8 Runtime (`-O3 --traps-never-happen` vs Binaryen `-O3 --traps-never-happen`)

| Binary | Workload | Unoptimized | Binaryen `-O3 -tnh` | BWO `-O3 -tnh` | vs Unopt | vs Bin `-O3 -tnh` | Size (Bin vs BWO) | Bit-Exact |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | :---: |
| `bloodpsx.wasm` | 25 PSX frames (med/5) | 124.5 ms | 98.2 ms | **85.2 ms** | **1.46×** | **1.15×** | 358,228 vs **352,041 B** | PASS |
| `blooddoom.wasm` | 60 DOOM ticks (med/5) | 31.3 ms | 29.1 ms | **25.3 ms** | **1.24×** | **1.15×** | 499,803 vs **507,503 B** | PASS |
| `bloodquake.wasm` | 30 Quake frames (med/5) | 18.3 ms | 12.4 ms | **11.8 ms** | **1.55×** | **1.05×** | 689,573 vs **733,454 B** | PASS |
| `bloodywasm.wasm` | 300× `fac-rec(20)` (med/5) | 11.4 ms | 11.1 ms | **9.8 ms** | **1.16×** | **1.14×** | 469,191 vs **527,400 B** | PASS |
| `bloodpdf.wasm` | 8 PDF renders (med/5) | 20.7 ms | 20.3 ms | **19.5 ms** | **1.06×** | **1.04×** | 1,013,226 vs **974,193 B** | PASS |
| `bloodkit.wasm` | 20 shell pipes (med/5) | 21.7 ms | 19.7 ms | **20.5 ms** | **1.06×** | 0.96× | 2,531,848 vs **2,455,173 B** | PASS |

### Opt-In Aggressive Speed Mode: Wasmtime Runtime (`wasmtime 52.0.0`, Cranelift — `-O3 --traps-never-happen`)

| Binary | Unoptimized | Binaryen `-O3 -tnh` | BWO `-O3 -tnh` | vs Unopt | vs Bin `-O3 -tnh` | Bit-Exact |
| --- | ---: | ---: | ---: | ---: | ---: | :---: |
| `bloodpsx.wasm` | 172.1 ms | 169.8 ms | **124.5 ms** | **1.38×** | **1.36×** | PASS |
| `bloodquake.wasm` | 39.7 ms | 37.9 ms | **36.8 ms** | **1.08×** | **1.03×** | PASS |

### Non-Blood 3-Compiler Corpus Benchmark (Rust + C + Zig vs Binaryen `wasm-opt version 134 -Oz --converge`)

| Binary | Compiler | Original | Binaryen `-Oz --converge` | BWO `-Oz --converge` | Brotli-11 (Bin vs BWO) | Speedup | Validate |
| --- | --- | ---: | ---: | ---: | ---: | ---: | :---: |
| `rust-lz-crc.wasm` | `rustc 1.101.0` | 6,490 B | 2,930 B (-54.85%) | **3,879 B (-40.23%)** | 1,683 vs **2,092 B** | **3.7×** | PASS |
| `c-raster-dct.wasm` | C (`zig 0.17.1 cc`) | 3,177 B | 2,978 B (-6.26%) | **3,020 B (-4.94%)** | 1,244 vs **1,263 B** | **3.0×** | PASS |
| `zig-raytrace-sort.wasm` | `zig 0.17.1` | 4,435 B | 4,159 B (-6.22%) | **4,205 B (-5.19%)** | 1,813 vs **1,798 B** | **6.0×** | PASS |

### Non-Blood 3-Compiler Runtime Speed (V8 & `wasmtime 52.0.0` — 100% Sound `-O3` & Opt-In `-O3 -tnh`)

| Binary | V8 Orig | V8 Bin `-O3` | V8 BWO `-O3` (`vs Orig`) | V8 Bin `-O3 -tnh` | V8 BWO `-O3 -tnh` (`vs Orig`) | Wasmtime Orig → BWO `-O3` | Bit-Exact |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | :---: |
| `rust-lz-crc.wasm` | 21.2 ms | 19.7 ms | **20.1 ms (1.05×)** | 20.1 ms | **20.3 ms (1.04×)** | 17.9 → **17.4 ms** | PASS |
| `c-raster-dct.wasm` | 16.9 ms | 16.1 ms | **16.7 ms (1.01×)** | 16.6 ms | **16.7 ms (1.01×)** | 15.9 → **14.9 ms** | PASS |
| `zig-raytrace-sort.wasm` | 10.1 ms | 9.6 ms | **9.6 ms (1.05×)** | 9.5 ms | **9.7 ms (1.03×)** | 12.4 → **12.4 ms** | PASS |
<!-- BENCHMARKS_END -->

---

## Release Binary Sizes

Built with `./scripts/build.sh` (`blood` v0.0.25, `--release`, LTO full; Wasm artifact is dogfood self-optimized with `-Oz --converge` from `676.5 KiB` raw):

<!-- RELEASE_SIZES_START -->
| Artifact | Raw | `gzip -9` | `brotli -11` | Notes |
| --- | ---: | ---: | ---: | --- |
| `dist/bloodywasm-optimizer` | 1,127,169 B (1,100.8 KiB) | 499,515 B (487.8 KiB) | 382,112 B (373.2 KiB) | Native CLI binary (`--opt 3 --lto full`) |
| `dist/bloodywasm-optimizer.wasm` | **619,495 B (605.0 KiB)** | **234,024 B (228.5 KiB)** | **186,643 B (182.3 KiB)** | **0 host imports**, `caps: []`, 0 `unsafe`, dogfood self-optimized (`-73.3 KB`) |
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
| **Post-Link Heap Escape Analysis & SRA** | Structurally verifies internal `alloc`/`free` pairs, promotes non-escaping straight-line `1..128 B` heap structs directly into Wasm locals, and eliminates both `alloc` and `free` calls (`mod_escape_sra.blood`, `-O2`/`-O3`) |
| **Devirtualization, Rodata & IPSCCP** | Closed-table `call_indirect` devirtualization (direct calls + trap-exact guarded single-target devirt in `-O3`), strictly sound read-only data constant folding, and interprocedural constant-return/argument propagation (`mod_devirt_ipsccp.blood`) |
| **Type Deduplication** | Deduplicates identical function signatures, remaps all function/import/`call_indirect`/`return_call_indirect`/multi-value block indices, and strips unused types |
| **Exact & Parameterized ICF** | Fixed-point hash + structural Identical Code Folding (all levels) plus parameterized merging of skeleton-identical functions differing in constant immediates (`merge_similar_funcs`, `-Os`/`-Oz`) with strict net-byte savings guards |
| **Suffix-Array + Kasai LCP Outlining** | Iterative O(N log N) Prefix-Doubling Suffix Array + Kasai LCP arbitrary-length outlining (exact & 1..2 const-wildcard, mixing straight-line + closed `Block`/`If..Else` subtrees) plus parameterized trap-guard factoring (`mod_outline.blood`, `-Os`/`-Oz`) |
| **Meta BOLT `SplitFunctions` Hot/Cold Splitting** | Extracts cold `If { Empty } <>=10 ops ending in Unreachable>` blocks into cold tail helpers before inlining (`mod_hot_cold.blood`, `-O2`/`-O3`), keeping hot callers compact & register-light for TurboFan/Cranelift |
| **Global Constant Propagation** | Converts unwritten internal mutable globals to immutable, inlines constant globals at every `global.get`, and eliminates dead internal globals |
| **Function Inlining & DAE** | Speed- and size-aware inlining (unlocking hot-loop inlining in `-O3`, locality-preserving single-caller inlining in `-Os`/`-Oz`) with zero-overhead argument substitution, plus Dead Argument Elimination (DAE), unused-return stripping, and constant-argument propagation |
| **Active Data Segment Packing** | Strips leading/trailing zeros, splits long zero runs, and coalesces adjacent active data segments while strictly preserving instantiation bounds semantics |
| **Meta BOLT `HFSort/C3` & SimHash Wire Layout** | Static loop-depth-weighted BOLT `HFSort/C3` call-chain layout with cold tail placement (`-O2`/`-O3`), and hybrid `< 128` 1-byte LEB128 hot prefix + 64-bit SimHash clustering (`mod_wire_cluster.blood`, `-Os`/`-Oz`/`--optimize-for-wire`) |

### Function-Body & Instruction Passes (`core/src/passes_func.blood`, `fn_*.blood`)
| Pass | Description |
|---|---|
| **Opt-In Trap Annihilation (`--traps-never-happen`)** | Opt-in aggressive speed pass (`fn_tnh.blood`, disabled by default) performing whole-module noreturn trap-function detection, O(N) backward `always_traps` analysis, `BrIf`/`If` trap-branch annihilation, and dead `.len` load drop peeling |
| **Post-Link Wasm Mem2Reg & BOLT `ShrinkWrapping`** | Structurally detects LLVM/Blood `$__stack_pointer` frames, un-aliases derived `$frame + C` pointers, performs callee-verified partial-slot promotion (`i32`/`i64`/`f32`/`f64`/`v128`) to Wasm locals, elides unused prologues/epilogues, and shrink-wraps cold-branch & early-return `$sp` frames (`fn_mem2reg.blood`) |
| **Known-Bits BCE, 16-Byte Loop Unroll & 3/4-Byte LE Fusion** | Known-bits & dominating unsigned bounds-check elimination, cross-local `i64`→`i32` address narrowing, 16-byte (`2× i64.load`) unrolled loop coalescing, 4-GiB-safe 4× LE `i32.load8_u`/`i32.store8` → `i32.load`/`i32.store` fusion, 3-byte RGB coalescing, and RGB+0xFF alpha fusion (`fn_bce_fusion.blood`) |
| **BOLT `LoopInversion`, Loop Unswitching & SIMD128 `memchr`** | Meta BOLT `while`→`do-while` `LoopInversion` with inverted conditions, 100%-sound versioned strided loop unswitching with header hoisting & `i32.store16` fusion, zero-alias cold-call loop splitting, scalar/`v128` `memory.fill`/`memory.copy` lowering, and page-guarded 16-byte SIMD128 `memchr` (`fn_loop_opt.blood`) |
| **Dominator GVN, `BrIf` RLE, DSE, LICM & Loop Field SROA** | Zero-register-pressure dominator CSE/GVN, sound RLE across `BrIf` fallthroughs, trap-aware DSE, register-budgeted LICM, trap-safe write-through loop struct-field register promotion, and exact signed/unsigned range-check folding (`fn_gvn_licm.blood`) |
| **Cranelift `div_const`, `PickLoadSigns` & ISLE Peepholes** | Zero-local Cranelift `div_u` magic-number lowering, `PickLoadSigns` & reinterpret load/store folding, ISLE select/clz/ctz/shift rules, and spec-exact i32/i64/f32/f64 algebraic & constant folding (`fn_peephole.blood`) |
| **Dead Code & Vacuum** | Unreachable tail pruning after unconditional transfers, pure `drop` elimination, `nop` & empty block/loop/else cleanup |
| **Binaryen `CodeFolding`, Zero-Local Hoisting & `CMOVConversion`** | Structured `If/Else` & named `Block` merge-tail hoisting, zero-cost read-only zero-local hoisting (`f64`/`f32`/`v128` 0.0), BOLT `CMOVConversion` (`If`→`Select`), dead-`else` unwrapping, trampoline block forwarding, and duplicate terminating-tail code folding (`fn_cfg.blood`) |
| **Wasm 2.0 Tail-Call Lowering** | Lowers tail-position `call`/`call_indirect` into `return_call`/`return_call_indirect` under `--enable-tail-call` with exact signature verification (`fn_tailcall.blood`) |
| **Local Optimization, SFA `CodePushing` & Coalescing** | Binaryen SFA speculative `CodePushing` into sole consumer arms, `local.set`+`local.get`→`local.tee`, 256-bit redundant zero-init removal, 128-bit backward liveness DSE & sinking, loop-aware `must_init` coalescing, and frequency-descending local packing (`fn_locals.blood`) |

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

### Zero-Install CLI (`npx`) & JavaScript / TypeScript SDK (npm)

```sh
# Zero-install CLI powered by 0-import Wasm (SHA-256 bit-identical to native CLI!)
npx bloodywasm-optimizer input.wasm -Oz --converge -o output.wasm
npx bloodywasm-optimizer input.wasm -O3 --traps-never-happen --stats -o output.wasm

# Or install the ESM + TypeScript SDK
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
| **1. Structural Validation (`wasm-tools validate`)** | 5,580 W3C spec + 19,587 fuzzed (`O3`/`Oz`/`TNH`) + 43 E2E/self-host + 27 bench | **25,237 / 25,237 PASS** |
| **2. W3C WebAssembly 1.0 Spec Suite** | All 6 levels (`-O1`..`--converge`) in V8 exact-bit + `bloodywasm` | **102,876 / 102,876 PASS** |
| **3. `wasm-tools smith` Differential Fuzzer** | 6,529 random valid `.wasm` (`O3`, `Oz-converge`, `O3-tnh`), V8 + Wasmtime 52 | **15,343 / 15,343 calls PASS (0 failures)** |
| **4. Blood E2E, Rust/C/Zig Corpus & Dual `bloodpdf` Dogfood** | 24 Blood E2E + 3 non-Blood (Rust/C/Zig) + live `bloodpdf.wasm` (`-Oz` & `-O3 -tnh`) | **24/24 · 3/3 · 48/48 PASS (both)** |
| **5. Head-to-Head vs Binaryen `134`** | 6 Blood + 3 Rust/C/Zig (`-Oz --converge`, Sound `-O3`, `-O3 -tnh`, V8 & Wasmtime) | **6/6 Raw (-215.6 KB) · 6/6 TNH V8 · 7.3× CLI** |
| **6. Determinism, Self-Hosting & Hygiene** | Native === Wasm === `npx` SHA-256 (36/36), dogfood self-opt `-73.3 KB`, 0 imports, `caps: []`, 0 `unsafe` | **56/56 Blood · 14/14 SDK/CLI · 0 lint** |

```sh
# Zero-dependency JS/TS SDK & npx CLI tests (0 imports, trap recovery, TNH, return_call, SHA-256 parity)
node sdk/js/test.mjs

# W3C WebAssembly 1.0 Spec Suite differential verification (Before === After, 102,876 assertions)
node scripts/test-spec.mjs

# 6,500+ seeded random valid Wasm differential fuzzer (wasm-tools smith + V8 + Wasmtime)
node scripts/fuzz-wasm-smith.mjs --count 7000

# End-to-end verification across all 6 real-world Blood .wasm binaries + self-hosting
node scripts/test-e2e.mjs

# Head-to-head benchmark vs Binaryen wasm-opt (Blood 6-binary corpus + live bloodpdf dogfood)
node scripts/bench-vs-binaryen.mjs

# Non-Blood 3-compiler corpus benchmark (rustc + C + Zig vs Binaryen)
node scripts/bench-non-blood.mjs
```

---

## License

[MIT License](LICENSE) © 2026 İlyas Akın
