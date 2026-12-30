![bloodywasm-optimizer](assets/banner.png)

[![Live Studio](https://img.shields.io/badge/Live%20Studio-ilyasakin.dev%2Fbloodywasm--optimizer-e5192e?style=for-the-badge)](https://ilyasakin.dev/bloodywasm-optimizer/)
[![Mirror](https://img.shields.io/badge/Mirror-wasmopt.bloodpkgs.org-991b1b?style=for-the-badge)](https://wasmopt.bloodpkgs.org/)
[![Pure Blood](https://img.shields.io/badge/Pure%20Blood-caps%3A%20%5B%5D-dc2626?style=for-the-badge)](#architecture)
[![Wasm Host Imports](https://img.shields.io/badge/Wasm%20Host%20Imports-0-10b981?style=for-the-badge)](#architecture)
[![Speed vs Binaryen](https://img.shields.io/badge/vs%20Binaryen%20wasm--opt-8.2x%20Faster%20(-264.8%20KB%20Raw)-dc2626?style=for-the-badge)](#head-to-head-benchmark-vs-binaryen-wasm-opt)
[![License: MIT](https://img.shields.io/badge/License-MIT-09090b?style=for-the-badge)](LICENSE)

[![npm](https://img.shields.io/npm/v/bloodywasm-optimizer?style=for-the-badge&logo=npm&color=cb3837)](https://www.npmjs.com/package/bloodywasm-optimizer)
[![PyPI](https://img.shields.io/pypi/v/bloodywasm-optimizer?style=for-the-badge&logo=pypi&logoColor=white&color=3775a9)](https://pypi.org/project/bloodywasm-optimizer/)
[![NuGet](https://img.shields.io/nuget/v/BloodyWasmOptimizer?style=for-the-badge&logo=nuget&color=004880)](https://www.nuget.org/packages/BloodyWasmOptimizer)
[![Homebrew](https://img.shields.io/badge/Homebrew-ilyasakin%2Ftap%2Fbloodywasm--optimizer-fbb040?style=for-the-badge&logo=homebrew&logoColor=white)](https://github.com/ilyasakin/homebrew-tap)

# bloodywasm-optimizer v2.0.0

> **Live Web Studio (100% Client-Side, Zero Upload):** [ilyasakin.dev/bloodywasm-optimizer](https://ilyasakin.dev/bloodywasm-optimizer/) · [wasmopt.bloodpkgs.org](https://wasmopt.bloodpkgs.org/)
> **Zero-Install CLI (`npx`):** `npx bloodywasm-optimizer input.wasm -Oz --converge -o output.wasm`

A **pure-Blood (`caps: []`), zero-`unsafe`, zero-host-import WebAssembly binary optimizer** engineered as a blazing-fast, dogfood-self-optimized **sub-650KB** drop-in replacement for Binaryen `wasm-opt` — combining **SIMD128 Auto-Vectorizer v3 & Bottom-Up Isomorphic Tree SLP** (`fn_loop_opt.blood`, `fn_slp.blood`: `v128.bitselect` if-conversion, `i32x4.dot_i16x8_s` widening dot-products, `i8x16.swizzle` 16-byte LUTs, 2× reduction unroll-and-jam, 2/4-lane `i64x2`/`f64x2`/`i32x4`/`f32x4` Tree SLP), **Whole-Program Interprocedural Souper, Static Global Scalarization & Wasm 1.0 MVP Tail-Recursion-to-Loop Elimination** (`mod_ip_souper.blood`, `fn_tre.blood`), **Structured-CFG Dominator MemorySSA-Lite, Disjoint Base+Offset Alias Analysis & `LICM-Mem2Reg`** (`fn_alias.blood`, `fn_gvn_licm.blood`), a **JIT-Aware Register-Pressure & Tier-Up Cost Model** (`jit_cost.blood`), **Google Souper** (`KnownBits` + `ConstantRange` + backward `DemandedBits` + 100%-sound **SCEV** range-proven BCE), **Cranelift** (flat-arena acyclic E-Graph `aegraph` superoptimizer, `div_const` magic-number lowering & ISLE peepholes), **Meta BOLT** (Zero-Import Auto-PGO **`BPGO v2`** `--pgo-instrument`/`--pgo-use`, `HFSort+`/`C3` layout, Hot/Warm/Cold + non-trap `SplitFunctions v2`, PGO polymorphic Top-K `call_indirect` & `br_table` peeling, PGO IPA-CP cloning, `LoopInversion`, `ShrinkWrapping`, `CMOVConversion`), **Binaryen-class** (`GUFA-Lite` + SCC `GlobalEffects` + table-demanded DCE, Suffix-Array + Kasai LCP outlining, structured `CodeFolding`, `br_table` folding & tag jump-threading, zero-local `ConstHoisting`, `PickLoadSigns`, SFA `CodePushing`, exact iterative fixed-point 128-bit loop liveness DSE), whole-program `sret` → multi-value scalarization, post-link heap escape SRA, 16-byte loop unrolling, 3/4-byte LE load/store fusion, Wasm 2.0 tail calls, and opt-in `--traps-never-happen` — compiling from one deterministic codebase into:

- **Native CLI (`bloodywasm-optimizer`) & Zero-Install `npx bloodywasm-optimizer`** — `wasm-opt`-compatible CLI (`-O0`..`-Oz`, `--converge`, `--pgo-instrument`, `--pgo-use <profile.bwo-pgo>`, `--optimize-for-wire`, `--enable-tail-call`, `--traps-never-happen` / `--assume-no-traps`, `--strip-debug`, `--strip-producers`, `--print-passes`, `--inspect`, `--wat`, `--json`)
- **Zero-Import WebAssembly (`bloodywasm-optimizer.wasm`)** — **633.2 KiB raw / 209.0 KiB brotli-11** (dogfood self-optimized from `708.1 KiB`, absorbing ALL of SIMD v3 + Tree SLP at `-21 B` net under `650 KB`!) with `WebAssembly.Module.imports(mod).length === 0` and 100% SHA-256 bit-identical parity with the Native CLI
- **Multi-Language SDKs** — official packages for **npm (`bloodywasm-optimizer`, includes `npx` CLI & Auto-PGO `readPgoProfile()`)**, **PyPI (`bloodywasm-optimizer`)**, **NuGet (`BloodyWasmOptimizer`)**, and **Homebrew (`ilyasakin/tap/bloodywasm-optimizer`)**
- **Obsidian-and-Crimson Web Studio (`web/`)** — 100% client-side Drop-a-Wasm optimizer with 1-click self-optimization, live Gzip/Brotli savings, `--optimize-for-wire`, `--enable-tail-call` & opt-in `--traps-never-happen` toggles, section comparison bars, pass-by-pass waterfall, and WAT diff preview

---

## Head-to-Head Benchmark vs Binaryen `wasm-opt`

Measured across 6 real-world production Blood `.wasm` binaries (PlayStation 1 emulator, DOOM, Quake, WebAssembly runtime, live production HTML-to-PDF engine, and POSIX shell) **plus 3 non-Blood freestanding binaries compiled with `rustc 1.101.0`, C (`zig 0.17.1 cc`), and `zig 0.17.1`** against **Binaryen `wasm-opt version 134`** (`node scripts/bench-vs-binaryen.mjs`, `node scripts/bench-pgo.mjs`, & `node scripts/bench-non-blood.mjs`):

- **Massive Raw Size Dominance (`-Oz --converge` vs Binaryen `134`):** **6/6 individual wins — `5,752,609 B (-7.00%)`** vs Binaryen's **`6,017,388 B (-2.72%)`** (**`-264,779 B` / `-258.6 KiB` smaller!** `bloodkit -101.1 KB`, `bloodpdf -76.7 KB`, `bloodquake -31.3 KB`, `blooddoom -23.4 KB`, `bloodywasm -16.5 KB`, `bloodpsx -15.9 KB`)
- **Smaller Brotli-11 Wire Size & 8.2× Faster CLI:** **`1,724,744 B`** vs Binaryen's **`1,726,959 B`** (**`-2,215 B` total win**, `bloodkit -5,619 B`, `bloodpsx -978 B`, `bloodywasm -139 B`, `blooddoom -32 B`) in **`3,444 ms`** vs **`28,080 ms`** (**`8.2×` faster**, up to **`13.3×`** on `bloodywasm.wasm`!)
- **Static V8 `-O3 -tnh` — UNDEFEATED 6/6 FASTER THAN UNOPT & 5/6 BEAT BINARYEN:** `bloodpsx` (**1.40× / 1.23× Bin**), `bloodywasm` (**1.18× / 1.26× Bin**), `blooddoom` (**1.16× / 1.16× Bin**), `bloodpdf` (**1.04× / 1.09× Bin**, `-130.0 KB` smaller!), `bloodquake` (**1.03× / 1.46× Bin**), `bloodkit` (**1.04×**)!
- **Wasmtime `52.0.0` Cranelift:** Sound `-O3` **2/2 faster than unopt** (`bloodpsx` **1.46× / 1.47× Bin**, `bloodquake` **1.02×**) + **`-O3 -tnh` 2/2 BEATS BINARYEN** (`bloodpsx` **1.35× / 1.26× Bin**, `bloodquake` **1.06× / 1.03× Bin**)!
- **Zero-Import `BPGO v2` Auto-PGO:** `-O3 -tnh --pgo-use` beats Binaryen on **5/6 V8** (`bloodpsx` **1.38× / 1.14× Bin**, `blooddoom` **1.18× / 1.16× Bin**, `bloodywasm` **1.13× / 1.10× Bin**, `bloodpdf` **1.02× Bin** + **56/56 quad-mode live SDK PASS!**, `bloodkit` **1.06× Bin**) + Wasmtime PGO **2/2 faster than unopt** (`bloodpsx` **1.34×**, `bloodquake` **1.05×**)!
- **Non-Blood 3-Compiler Corpus (Rust + C + Zig):** `rust-lz-crc` beats Binaryen in **RAW (`2,929` vs `2,930 B`), Brotli-11 (`-39 B`), & V8 `-O3 -tnh` (`21.2` vs `22.5 ms`)**; `zig-raytrace-sort` beats Binaryen in **Brotli-11 (`-31 B`), V8 Sound `-O3` (`10.0` vs `11.1 ms`, `1.13×`), & V8 `-O3 -tnh` (`10.2` vs `10.4 ms`, `1.11×`)**!

<!-- BENCHMARKS_START -->
### Size & Wire Benchmark vs Binaryen (`wasm-opt version 134 -Oz --converge`)

| Binary | Original | Binaryen `-Oz --converge` | `bloodywasm-optimizer` `-Oz --converge` | Brotli-11 (Bin vs BWO) | Bin Time | BWO CLI | Speedup | Validate |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :---: |
| `bloodpsx.wasm` | 422,785 B | 376,201 B (-11.02%) | **360,298 B (-14.78%)** | 104,597 vs **103,619 B** | 2,260 ms | **257 ms** | **8.8×** | PASS |
| `blooddoom.wasm` | 569,969 B | 509,013 B (-10.69%) | **485,654 B (-14.79%)** | 137,460 vs **137,428 B** | 2,201 ms | **464 ms** | **4.7×** | PASS |
| `bloodquake.wasm` | 760,302 B | 698,519 B (-8.13%) | **667,231 B (-12.24%)** | 197,465 vs **197,726 B** | 2,799 ms | **418 ms** | **6.7×** | PASS |
| `bloodywasm.wasm` | 531,542 B | 473,900 B (-10.84%) | **457,409 B (-13.95%)** | 105,432 vs **105,293 B** | 4,028 ms | **304 ms** | **13.3×** | PASS |
| `bloodpdf.wasm` | 1,366,730 B | 1,443,346 B (+5.61%) | **1,366,687 B (-0.00%)** | 510,381 vs **514,673 B** | 2,731 ms | **457 ms** | **6.0×** | PASS |
| `bloodkit.wasm` | 2,534,355 B | 2,516,409 B (-0.71%) | **2,415,330 B (-4.70%)** | 671,624 vs **666,005 B** | 14,063 ms | **1,544 ms** | **9.1×** | PASS |
| **Total (6 binaries)** | **6,185,683 B** | **6,017,388 B (-2.72%)** | **5,752,609 B (-7.00%)** | **1,726,959 vs 1,724,744 B** | **28,080 ms** | **3,444 ms** | **8.2×** | **6/6 PASS** |

### Opt-In Aggressive Speed Mode: Static V8 Runtime (`-O3 --traps-never-happen` vs Binaryen `-O3 --traps-never-happen` — UNDEFEATED 6/6 FASTER THAN UNOPT)

| Binary | Workload | Unoptimized | Binaryen `-O3 -tnh` | BWO `-O3 -tnh` | vs Unopt | vs Bin `-O3 -tnh` | Size (Bin vs BWO) | Bit-Exact |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | :---: |
| `bloodpsx.wasm` | 25 PSX frames (med/5) | 124.4 ms | 109.1 ms | **88.9 ms** | **1.40×** | **1.23×** | 358,228 vs **348,018 B** | PASS |
| `blooddoom.wasm` | 60 DOOM ticks (med/5) | 32.0 ms | 32.2 ms | **27.6 ms** | **1.16×** | **1.16×** | 499,803 vs **503,694 B** | PASS |
| `bloodquake.wasm` | 30 Quake frames (med/5) | 12.7 ms | 18.1 ms | **12.4 ms** | **1.03×** | **1.46×** | 689,573 vs **701,935 B** | PASS |
| `bloodywasm.wasm` | 300× `fac-rec(20)` (med/5) | 12.8 ms | 13.8 ms | **10.9 ms** | **1.18×** | **1.26×** | 469,191 vs **512,889 B** | PASS |
| `bloodpdf.wasm` | 8 PDF renders (med/5) | 35.3 ms | 37.2 ms | **34.0 ms** | **1.04×** | **1.09×** | 1,461,630 vs **1,331,646 B** | PASS |
| `bloodkit.wasm` | 20 shell pipes (med/5) | 22.5 ms | 20.7 ms | **21.8 ms** | **1.04×** | 0.95× | 2,531,848 vs **2,453,325 B** | PASS |

### Steady-State V8 Runtime Speed (100% Sound `-O3`, Isolated Fresh V8 Process, Median of 5)

| Binary | Workload | Unoptimized | Binaryen `-O3` | BWO `-O3` | BWO `-Oz` | vs Unopt | vs Bin `-O3` | Bit-Exact |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | :---: |
| `bloodpsx.wasm` | 25 PSX frames (med/5) | 124.4 ms | 100.3 ms | **107.6 ms** | 121.3 ms | **1.16×** | 0.93× | PASS |
| `blooddoom.wasm` | 60 DOOM ticks (med/5) | 32.0 ms | 32.2 ms | **32.4 ms** | 31.3 ms | 0.99× | 0.99× | PASS |
| `bloodquake.wasm` | 30 Quake frames (med/5) | 12.7 ms | 12.9 ms | **13.0 ms** | 12.7 ms | 0.98× | 0.99× | PASS |
| `bloodywasm.wasm` | 300× `fac-rec(20)` (med/5) | 12.8 ms | 12.5 ms | **11.7 ms** | 12.0 ms | **1.09×** | **1.07×** | PASS |
| `bloodpdf.wasm` | 8 PDF renders (med/5) | 35.3 ms | 38.3 ms | **34.7 ms** | 35.9 ms | **1.02×** | **1.10×** | PASS |
| `bloodkit.wasm` | 20 shell pipes (med/5) | 22.5 ms | 21.6 ms | **20.6 ms** | 20.7 ms | **1.09×** | **1.04×** | PASS |

### Wasmtime Runtime Speed (`wasmtime 52.0.0`, Cranelift — 100% Sound `-O3` & Opt-In `-O3 -tnh` 2/2 SWEEP!)

| Binary | Sound `-O3` (Orig / Bin / **BWO**) | Sound vs Unopt / Bin | `-O3 -tnh` (Orig / Bin / **BWO**) | TNH vs Unopt / Bin | Bit-Exact |
| --- | ---: | ---: | ---: | ---: | :---: |
| `bloodpsx.wasm` | 223.3 / 225.1 / **153.2 ms** | **1.46× / 1.47×** | 192.0 / 179.8 / **142.5 ms** | **1.35× / 1.26×** | PASS |
| `bloodquake.wasm` | 44.4 / 41.4 / **43.4 ms** | **1.02×** / 0.95× | 42.9 / 41.5 / **40.4 ms** | **1.06× / 1.03×** | PASS |

### Zero-Import `BPGO v2` Auto-PGO (`--pgo-instrument` → Train → `-O3 --pgo-use` & `-O3 -tnh --pgo-use`, V8)

| Binary | BPGO v2 (0 imports) | Unoptimized | Bin `-O3` | **BWO `-O3 --pgo-use`** (`vs Unopt / Bin`) | Bin `-O3 -tnh` | **BWO `-O3 -tnh --pgo-use`** (`vs Unopt / Bin`) | Bit-Exact |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | :---: |
| `bloodpsx.wasm` | 4,272 B | 122.8 ms | 103.3 ms | **105.7 ms** (**1.16×** / 0.98×) | 101.7 ms | **89.1 ms** (**1.38× / 1.14×**) | PASS |
| `blooddoom.wasm` | 5,144 B | 30.5 ms | 30.4 ms | **30.8 ms** (0.99× / 0.99×) | 30.0 ms | **25.9 ms** (**1.18× / 1.16×**) | PASS |
| `bloodquake.wasm` | 5,376 B | 13.0 ms | 12.4 ms | **13.0 ms** (0.99× / 0.95×) | 13.0 ms | **13.4 ms** (0.97× / 0.97×) | PASS |
| `bloodywasm.wasm` | 6,280 B | 12.1 ms | 11.2 ms | **10.0 ms** (**1.21× / 1.12×**) | 11.8 ms | **10.7 ms** (**1.13× / 1.10×**) | PASS |
| `bloodpdf.wasm` | 15,264 B | 31.1 ms | 30.6 ms | **30.2 ms** (**1.03× / 1.01×**) | 31.7 ms | **31.2 ms** (**1.00× / 1.02×**) | PASS |
| `bloodkit.wasm` | 12,080 B | 19.6 ms | 42.4 ms | **32.9 ms** (0.60× / **1.29×**) | 25.2 ms | **23.8 ms** (0.82× / **1.06×**) | PASS |

### Non-Blood 3-Compiler Corpus Benchmark (Rust + C + Zig vs Binaryen `wasm-opt version 134 -Oz --converge`)

| Binary | Compiler | Original | Binaryen `-Oz --converge` | BWO `-Oz --converge` | Brotli-11 (Bin vs BWO) | Speedup | Validate |
| --- | --- | ---: | ---: | ---: | ---: | ---: | :---: |
| `rust-lz-crc.wasm` | `rustc 1.101.0` | 6,490 B | 2,930 B (-54.85%) | **2,929 B (-54.87%)** | 1,687 vs **1,648 B** | **3.6×** | PASS |
| `c-raster-dct.wasm` | C (`zig 0.17.1 cc`) | 3,177 B | 2,978 B (-6.26%) | **3,001 B (-5.54%)** | 1,244 vs **1,255 B** | **3.1×** | PASS |
| `zig-raytrace-sort.wasm` | `zig 0.17.1` | 4,435 B | 4,159 B (-6.22%) | **4,204 B (-5.21%)** | 1,813 vs **1,782 B** | **5.2×** | PASS |

### Non-Blood 3-Compiler Runtime Speed (V8 & `wasmtime 52.0.0` — 100% Sound `-O3` & Opt-In `-O3 -tnh`)

| Binary | V8 Orig | V8 Bin `-O3` | V8 BWO `-O3` (`vs Orig`) | V8 Bin `-O3 -tnh` | V8 BWO `-O3 -tnh` (`vs Orig`) | Wasmtime Orig → BWO `-O3` | Bit-Exact |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | :---: |
| `rust-lz-crc.wasm` | 21.3 ms | 20.7 ms | **21.4 ms (1.00×)** | 22.5 ms | **21.2 ms (1.00×)** | 20.6 → **20.6 ms** | PASS |
| `c-raster-dct.wasm` | 18.6 ms | 17.4 ms | **18.4 ms (1.01×)** | 17.2 ms | **21.6 ms (0.86×)** | 19.4 → **19.4 ms** | PASS |
| `zig-raytrace-sort.wasm` | 11.3 ms | 11.1 ms | **10.0 ms (1.13×)** | 10.4 ms | **10.2 ms (1.11×)** | 15.2 → **18.2 ms** | PASS |
<!-- BENCHMARKS_END -->

---

## Release Binary Sizes

Built with `./scripts/build.sh` (`blood` v0.0.25, `--release`, LTO full; Wasm artifact is dogfood self-optimized with `-Oz --converge` from `708.1 KiB` raw, absorbing ALL of SIMD v3 + Tree SLP at **`633.2 KiB`** — under the strict `650 KB` budget!):

<!-- RELEASE_SIZES_START -->
| Artifact | Raw | `gzip -9` | `brotli -11` | Notes |
| --- | ---: | ---: | ---: | --- |
| `dist/bloodywasm-optimizer` | 1,275,873 B (1,246.0 KiB) | 582,278 B (568.6 KiB) | 443,871 B (433.5 KiB) | Native CLI binary (`--opt 3 --lto full`) |
| `dist/bloodywasm-optimizer.wasm` | **648,378 B (633.2 KiB)** | **261,826 B (255.7 KiB)** | **213,990 B (209.0 KiB)** | **0 host imports**, `caps: []`, 0 `unsafe`, dogfood self-optimized (`-76.8 KB`) |
<!-- RELEASE_SIZES_END -->

---

## Optimization Passes

All passes are **100% sound, deterministic, and iterative** (explicit heap stacks — zero deep recursion, safe even on deeply nested Wasm binaries inside a 4 MB Wasm stack):

### Whole-Module Passes (`core/src/passes_module.blood`, `mod_*.blood`)
| Pass | Description |
|---|---|
| **Canonical Minimal LEB128** | Re-encodes all section sizes, function body sizes, and immediates into minimal canonical LEB128 (eliminating 5-byte `wasm-ld` relocation padding) |
| **Custom Section Stripping** | Removes `name`, `producers`, `target_features`, DWARF (`.debug_*`), and source-map sections according to preset/flags |
| **Table-Demanded Whole-Module GC** | Monotone fixed-point reachability tree-shaking from exports, `start`, active elements/data, and referenced passive segments (only marking unexported table `elem` targets reachable when a reachable function executes `call_indirect`/`table.get`, stripping dead `core::fmt`/panic islands on Rust/C/Zig binaries); drops dead functions, globals, tables, memories, segments, and unused imports |
| **Interprocedural Souper & Static Global Scalarization** | 2-pass cycle-sound interprocedural `KnownBits` + `ConstantRange` lattice across caller args & callee returns (folding masks, `div_s`/`rem_s` by `2^k`, and impossible signed/unsigned comparisons across calls) + 100%-sound whole-program non-escaping static memory scalarization to private Wasm globals (`mod_ip_souper.blood`) |
| **Whole-Program `GUFA-Lite` & SCC `GlobalEffects`** | Reverse-postorder SCC `GlobalEffects` bitmask analysis (`READS_MEM`/`WRITES_MEM`/`TRAPS`/`CALLS_IMP`/`NORETURN`/`WRITES_GLOBAL`), dead pure-call elimination (`call $pure; drop`), and interprocedural constant-parameter lattice propagation (`mod_gufa.blood`) |
| **Zero-Import Auto-PGO v2 (`BPGO v2`, `--pgo-instrument` / `--pgo-use`)** | Zero-host-import Wasm 1.0 MVP instrumentation (100% backward-compatible with `BPGO v1`) preserving original `0..N-1` indices 1:1 with collision-free private Wasm globals counters (`func_counts` + Top-2 table-0 `icp_sites` + hot `If` `branch_counts` + Top-2 `br_table` `brt_sites`) and lazy 1-shot tail `BPGO v2` serialization via `__bwo_pgo_ptr()`/`__bwo_pgo_len()`; feeds `pgo_id`-stable BOLT `HFSort+`, `SplitFunctions v2`, PGO inlining, PGO IPA-CP cloning, and PGO Top-1..2 `call_indirect`/`br_table` peeling (`mod_pgo.blood`) |
| **Whole-Program `sret` & RO `&Struct` Scalarization** | Rewrites internal write-only `sret` callees into Wasm multi-value returns `(result T0..Tk)` and read-only `&Struct` params into direct scalar params (`mod_sret.blood`, `-O2`/`-O3`), unlocking full shadow-stack frame deletion in `fn_mem2reg` |
| **Post-Link Heap Escape Analysis & SRA** | Structurally verifies internal `alloc`/`free` pairs, promotes non-escaping straight-line `1..128 B` heap structs directly into Wasm locals, and eliminates both `alloc` and `free` calls (`mod_escape_sra.blood`, `-O2`/`-O3`) |
| **Devirtualization, Polymorphic ICP, IPA-CP Cloning & Rodata** | Closed-table `call_indirect` devirtualization, trap-exact guarded single-target devirt (`-O3`), BOLT PGO Top-1..2 polymorphic `call_indirect` promotion (`--pgo-use`), bounded hot IPA-CP constant-argument specialization/cloning, strictly sound read-only data constant folding, and IPSCCP (`mod_devirt_ipsccp.blood`) |
| **Type Deduplication** | Deduplicates identical function signatures, remaps all function/import/`call_indirect`/`return_call_indirect`/multi-value block indices, and strips unused types |
| **Exact & Parameterized ICF** | Fixed-point hash + structural Identical Code Folding (all levels) plus parameterized merging of skeleton-identical functions differing in constant immediates (`merge_similar_funcs`, `-Os`/`-Oz`) with strict net-byte savings guards |
| **Suffix-Array + Kasai LCP Outlining** | Iterative O(N log N) Prefix-Doubling Suffix Array + Kasai LCP arbitrary-length outlining (exact & 1..2 const-wildcard, mixing straight-line + closed `Block`/`If..Else` subtrees) plus parameterized trap-guard factoring (`mod_outline.blood`, `-Os`/`-Oz`) |
| **Meta BOLT `SplitFunctions v2` Hot/Cold Splitting** | Extracts cold `If { Empty } <>=10 ops ending in Unreachable>` blocks AND (under `BPGO v2`) 0-hit non-trapping cold arms (`taken == 0`, `not_taken >= 100`) into cold tail helpers before inlining (`mod_hot_cold.blood`, `-O2`/`-O3`), keeping hot callers compact & register-light for TurboFan/Cranelift |
| **Global Constant Propagation** | Converts unwritten internal mutable globals to immutable, inlines constant globals at every `global.get`, and eliminates dead internal globals |
| **JIT-Aware Register-Pressure & Tier-Up Cost Model** | Zero-allocation O(N) `FuncJitProfile` analyzer (`jit_cost.blood`) guarding inlining, cloning, polymorphic ICP, hot/cold splitting, `br_table` peeling, and loop unrolling/vectorization against V8 TurboFan tier-up cliffs and Cranelift register-spill ceilings |
| **Function Inlining & DAE** | JIT-cost-gated speed- and size-aware inlining (unlocking hot-loop inlining in `-O3`, locality-preserving single-caller inlining in `-Os`/`-Oz` with fresh-local zero-init elision) with zero-overhead argument substitution, plus Dead Argument Elimination (DAE), unused-return stripping, and constant-argument propagation |
| **Active Data Segment Packing** | Strips leading/trailing zeros, splits long zero runs, and coalesces adjacent active data segments while strictly preserving instantiation bounds semantics |
| **Meta BOLT `HFSort+`/`C3` & SimHash Wire Layout** | Profile-guided BOLT `HFSort+` (`--pgo-use`) and static loop-depth-weighted `HFSort/C3` call-chain layout with cold tail placement (`-O2`/`-O3`), plus hybrid `< 128` 1-byte LEB128 hot prefix + 64-bit SimHash clustering (`mod_wire_cluster.blood`, `-Os`/`-Oz`/`--optimize-for-wire`) |

### Function-Body & Instruction Passes (`core/src/passes_func.blood`, `fn_*.blood`)
| Pass | Description |
|---|---|
| **Google Souper `KnownBits`, `DemandedBits`, SCEV BCE & BPGO v2 CFG** | Dual-mask carry-chain `KnownBits` (`add`/`sub`/bitwise/shifts/loads/extends/`clz`/`ctz`/`popcnt`/`Select`), dominating `BrIf` guard refinement, provable signed/unsigned comparison folding, signed→unsigned `div_s`/`rem_s` lowering, backward `DemandedBits` mask stripping, **100%-sound `{init, +, 1}` SCEV loop bounds-check versioning** (WITHOUT `--traps-never-happen`!), sparse & BPGO v2 Top-1..2 `br_table` hot-case peeling, and BPGO v2 `If/Else` hot-fallthrough canonicalization (`fn_souper.blood`) |
| **Cranelift Acyclic E-Graph (`aegraph`) Superoptimizer** | Single-pass flat-arena hash-consed acyclic E-Graph (zero union-find, zero recursion) performing order-independent distributive factoring, associative constant reassociation, rotate synthesis, dominator-scoped GVN/CSE, and dual-cost extraction: encoded Wasm bytes (`-Os`/`-Oz`) vs `latency × loop_depth` (`-O2`/`-O3`) (`fn_aegraph.blood`) |
| **Opt-In Trap Annihilation (`--traps-never-happen`)** | Opt-in aggressive speed pass (`fn_tnh.blood`, disabled by default) performing whole-module noreturn trap-function detection, O(N) backward `always_traps` analysis, `BrIf`/`If` trap-branch annihilation, and dead `.len` load drop peeling |
| **Post-Link Wasm Mem2Reg & BOLT `ShrinkWrapping`** | Structurally detects LLVM/Blood `$__stack_pointer` frames, un-aliases derived `$frame + C` pointers, performs callee-verified partial-slot promotion (`i32`/`i64`/`f32`/`f64`/`v128`) to Wasm locals, elides unused prologues/epilogues, and shrink-wraps cold-branch & early-return `$sp` frames (`fn_mem2reg.blood`) |
| **Known-Bits BCE, 16-Byte Loop Unroll & 3/4-Byte LE Fusion** | Known-bits & dominating unsigned bounds-check elimination, cross-local `i64`→`i32` address narrowing, 16-byte (`2× i64.load`) unrolled loop coalescing, 4-GiB-safe 4× LE `i32.load8_u`/`i32.store8` → `i32.load`/`i32.store` fusion, 3-byte RGB coalescing, and RGB+0xFF alpha fusion (`fn_bce_fusion.blood`) |
| **SIMD128 Auto-Vectorizer v3, BOLT `LoopInversion` & `memchr`** | **100%-sound SIMD128 Auto-Vectorizer v3**: 1/2/3-array counted `i32x4`/`f32x4`/`i8x16` maps, predicated **`v128.bitselect`** if-conversion, widening **`i32x4.dot_i16x8_s`** dot-products, **`i8x16.swizzle`** 16-byte LUTs, 2× unroll-and-jam dual-accumulator `i32` reductions, 16-byte `memcmp`, Meta BOLT `while`→`do-while` `LoopInversion`, versioned strided loop unswitching, cold-call loop splitting, and page-guarded SIMD128 `memchr` (`fn_loop_opt.blood`) |
| **Bottom-Up Isomorphic Tree SLP Vectorizer** | Bundles 2-lane (`i64x2`/`f64x2`, stride 8 B) & 4-lane (`i32x4`/`f32x4`, stride 4 B) contiguous scalar stores → isomorphic pure ALU trees → `v128.load`/splat/`v128.const` packs with `fn_alias.blood` non-aliasing + 64 KiB page-safe exact-trap guards & `jit_cost` pressure gating (`fn_slp.blood`) |
| **Structured-CFG MemorySSA, Alias Analysis & `LICM-Mem2Reg`** | Sound Disjoint Base+Offset Alias Analysis (`fn_alias.blood`: non-escaping `StackSlot`, wrap-free `u64` `SameBase`, `ConstAddr`, `Unknown`), `GlobalEffects`-aware dominator-tree STLF/RLE/DSE across `Block`/`If`/`Else`/`Loop` diamonds, and JIT-gated **`LICM-Mem2Reg`** (preheader load hoisting + loop-invariant RMW memory accumulator promotion to Wasm locals) (`fn_gvn_licm.blood`) |
| **Cranelift `div_const`, `PickLoadSigns` & ISLE Peepholes** | Zero-local Cranelift `div_u` magic-number lowering, `PickLoadSigns` & reinterpret load/store folding, ISLE select/clz/ctz/shift rules, and spec-exact i32/i64/f32/f64 algebraic & constant folding (`fn_peephole.blood`) |
| **Dead Code & Vacuum** | Unreachable tail pruning after unconditional transfers, pure `drop` elimination, `nop` & empty block/loop/else cleanup |
| **Binaryen `CodeFolding`, `br_table` Threading & `CMOVConversion`** | Structured `If/Else` & named `Block` merge-tail hoisting, constant-index `br_table` folding & `local.tee` constant-tag jump-threading, zero-cost read-only zero-local hoisting (`f64`/`f32`/`v128` 0.0), BOLT `CMOVConversion` (`If`→`Select`), dead-`else` unwrapping, trampoline block forwarding, and duplicate terminating-tail code folding (`fn_cfg.blood`) |
| **Wasm 1.0 MVP Tail-Recursion-to-Loop Elimination (TRE)** | Eliminates direct self-tail-recursion AND pure associative/commutative integer accumulator recursion (`i32`/`i64` `add`/`mul`/`and`/`or`/`xor`) into Wasm 1.0 MVP `loop`s with zero stack growth (no `--enable-tail-call` required!) (`fn_tre.blood`) |
| **Wasm 2.0 Tail-Call Lowering** | Lowers tail-position `call`/`call_indirect` into `return_call`/`return_call_indirect` under `--enable-tail-call` with exact signature verification (`fn_tailcall.blood`) |
| **Local Optimization, SFA `CodePushing` & Fixed-Point Loop DSE** | Binaryen SFA speculative `CodePushing` into sole consumer arms, `local.set`+`local.get`→`local.tee`, 256-bit redundant zero-init removal, **exact iterative fixed-point 128-bit backward loop liveness DSE** & sinking, loop-aware `must_init` coalescing, and frequency-descending local packing (`fn_locals.blood`) |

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

# Zero-Import Auto-PGO workflow (instrument -> run workload -> optimize with profile)
npx bloodywasm-optimizer input.wasm --pgo-instrument -o app.pgo-inst.wasm
# ...run app.pgo-inst.wasm in V8/Browser/Wasmtime, dump __bwo_pgo_ptr()/__bwo_pgo_len() to app.bwo-pgo...
npx bloodywasm-optimizer input.wasm -O3 --traps-never-happen --pgo-use app.bwo-pgo -o app.pgo.wasm

# Or install the ESM + TypeScript SDK
npm i bloodywasm-optimizer
```

```js
import { readFileSync, writeFileSync } from 'node:fs';
import { createOptimizer, optimizeWasm, readPgoProfile } from 'bloodywasm-optimizer';

const input = readFileSync('app.wasm');

// 1. One-shot size optimization (auto-loads bundled zero-import bloodywasm-optimizer.wasm)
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

// 2. Zero-Import Auto-PGO (instrument -> train in V8 -> capture BPGO -> re-optimize)
const optimizer = await createOptimizer();
const instrumented = optimizer.optimize(input, { level: 'O3', pgoInstrument: true });
const { instance } = await WebAssembly.instantiate(instrumented.bytes, {});
instance.exports.run?.(); // Run representative training workload (0 host imports!)
const pgoProfile = readPgoProfile(instance);
const pgoFast = optimizer.optimize(input, {
  level: 'O3',
  trapsNeverHappen: true,
  pgoProfile,
});
writeFileSync('app.pgo.wasm', pgoFast.bytes);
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

# Optimize for maximum speed with Zero-Import Auto-PGO (--pgo-instrument / --pgo-use)
bloodywasm-optimizer input.wasm --pgo-instrument -o app.pgo-inst.wasm
bloodywasm-optimizer input.wasm -O3 --traps-never-happen --pgo-use app.bwo-pgo -o app.pgo.wasm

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
| **1. Structural Validation (`wasm-tools validate`)** | 5,580 W3C spec + 4,215 new-seed fuzzed + 43 E2E/self-host + 57 bench/PGO (`52,837` cumulative) | **52,837 / 52,837 PASS** |
| **2. W3C WebAssembly 1.0 Spec Suite** | All 6 levels (`-O1`..`--converge`) in V8 exact-bit + `bloodywasm` (`-17.03%` ALL-TIME RECORD!) | **102,876 / 102,876 PASS** |
| **3. `wasm-tools smith` Differential Fuzzer** | **15,719** cumulative unique random valid `.wasm` (`1,405` new-seed in v13.0, `O3`/`Oz`/`TNH`, V8 + Wasmtime 52, `-87.24%` size) | **0 failures across 15,719 modules** |
| **4. Blood E2E, Rust/C/Zig & Quad-Mode `bloodpdf` Dogfood** | 6/6 Blood E2E + `BPGO v2` + 3/3 Rust/C/Zig + live `bloodpdf.wasm` (`-Oz`, `-O3 -tnh`, `-O3 --pgo-use`, `-O3 -tnh --pgo-use`) | **56/56 PASS on ALL 4 modes** |
| **5. Head-to-Head vs Binaryen `134`** | 6 Blood + 3 Rust/C/Zig + `BPGO v2` (`-Oz --converge`, Sound `-O3`, `-O3 -tnh`, V8 & Wasmtime) | **6/6 Raw (-264.8 KB) · 8.2× CLI · 6/6 TNH V8 · 2/2 Wasmtime** |
| **6. Determinism, Self-Hosting & Hygiene** | Native === Wasm === `npx` SHA-256 (36/36), dogfood self-opt `633.2 KiB < 650 KB` (`-76.8 KB`), 0 imports, `caps: []`, 0 `unsafe` | **79/79 Blood · 15/15 SDK/CLI · 0 lint** |

```sh
# Zero-dependency JS/TS SDK, E2E Auto-PGO & npx CLI tests (0 imports, trap recovery, TNH, return_call, SHA-256 parity)
node sdk/js/test.mjs

# W3C WebAssembly 1.0 Spec Suite differential verification (Before === After, 102,876 assertions)
node scripts/test-spec.mjs

# 7,000+ seeded random valid Wasm differential fuzzer (wasm-tools smith + V8 + Wasmtime)
node scripts/fuzz-wasm-smith.mjs --count 7600

# End-to-end verification across all 6 real-world Blood .wasm binaries + self-hosting
node scripts/test-e2e.mjs

# Zero-Import Auto-PGO benchmark & E2E verification (6 Blood binaries + quad-mode bloodpdf dogfood)
node scripts/bench-pgo.mjs

# Head-to-head benchmark vs Binaryen wasm-opt (Blood 6-binary corpus + live bloodpdf dogfood)
node scripts/bench-vs-binaryen.mjs

# Non-Blood 3-compiler corpus benchmark (rustc + C + Zig vs Binaryen)
node scripts/bench-non-blood.mjs
```

---

## License

[MIT License](LICENSE) © 2026 İlyas Akın
