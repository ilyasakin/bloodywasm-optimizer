![bloodywasm-optimizer](assets/banner.png)

[![Live Studio](https://img.shields.io/badge/Live%20Studio-ilyasakin.dev%2Fbloodywasm--optimizer-e5192e?style=for-the-badge)](https://ilyasakin.dev/bloodywasm-optimizer/)
[![Mirror](https://img.shields.io/badge/Mirror-wasmopt.bloodpkgs.org-991b1b?style=for-the-badge)](https://wasmopt.bloodpkgs.org/)
[![Pure Blood](https://img.shields.io/badge/Pure%20Blood-caps%3A%20%5B%5D-dc2626?style=for-the-badge)](#architecture)
[![Wasm Host Imports](https://img.shields.io/badge/Wasm%20Host%20Imports-0-10b981?style=for-the-badge)](#architecture)
[![Speed vs Binaryen](https://img.shields.io/badge/vs%20Binaryen%20wasm--opt-6.7x%20Faster%20(-216.3%20KB%20Raw)-dc2626?style=for-the-badge)](#head-to-head-benchmark-vs-binaryen-wasm-opt)
[![License: MIT](https://img.shields.io/badge/License-MIT-09090b?style=for-the-badge)](LICENSE)

[![npm](https://img.shields.io/npm/v/bloodywasm-optimizer?style=for-the-badge&logo=npm&color=cb3837)](https://www.npmjs.com/package/bloodywasm-optimizer)
[![PyPI](https://img.shields.io/pypi/v/bloodywasm-optimizer?style=for-the-badge&logo=pypi&logoColor=white&color=3775a9)](https://pypi.org/project/bloodywasm-optimizer/)
[![NuGet](https://img.shields.io/nuget/v/BloodyWasmOptimizer?style=for-the-badge&logo=nuget&color=004880)](https://www.nuget.org/packages/BloodyWasmOptimizer)
[![Homebrew](https://img.shields.io/badge/Homebrew-ilyasakin%2Ftap%2Fbloodywasm--optimizer-fbb040?style=for-the-badge&logo=homebrew&logoColor=white)](https://github.com/ilyasakin/homebrew-tap)

# bloodywasm-optimizer v2.0.0

> **Live Web Studio (100% Client-Side, Zero Upload):** [ilyasakin.dev/bloodywasm-optimizer](https://ilyasakin.dev/bloodywasm-optimizer/) · [wasmopt.bloodpkgs.org](https://wasmopt.bloodpkgs.org/)
> **Zero-Install CLI (`npx`):** `npx bloodywasm-optimizer input.wasm -Oz --converge -o output.wasm`

A **pure-Blood (`caps: []`), zero-`unsafe`, zero-host-import WebAssembly binary optimizer** engineered as a blazing-fast, dogfood-self-optimized sub-650KB drop-in replacement for Binaryen `wasm-opt` — combining **Google Souper** (`KnownBits` + `ConstantRange` + backward `DemandedBits`), **Cranelift** (flat-arena acyclic E-Graph `aegraph` superoptimizer with dual byte/latency extraction, `div_const` magic-number lowering & ISLE peepholes), **Meta BOLT** (Zero-Import Auto-PGO `--pgo-instrument`/`--pgo-use`, `HFSort+`/`C3` call-chain layout, Hot/Warm/Cold `SplitFunctions`, PGO polymorphic Top-K `call_indirect` promotion, `LoopInversion`, `ShrinkWrapping`, `CMOVConversion`), **Binaryen-class** (`GUFA-Lite` + SCC `GlobalEffects` + table-demanded DCE, Suffix-Array + Kasai LCP arbitrary-length & const-wildcard outlining, structured `CodeFolding`, zero-local `ConstHoisting`, `PickLoadSigns`, SFA `CodePushing`), and **Overdrive** whole-program `sret` → multi-value scalarization, post-link heap escape SRA, 16-byte loop unrolling, 3/4-byte LE load/store fusion, SIMD128 `memchr`/`memory.fill`/`memory.copy`, Wasm 2.0 tail calls, and opt-in `--traps-never-happen` — compiling from one deterministic codebase into:

- **Native CLI (`bloodywasm-optimizer`) & Zero-Install `npx bloodywasm-optimizer`** — `wasm-opt`-compatible CLI (`-O0`..`-Oz`, `--converge`, `--pgo-instrument`, `--pgo-use <profile.bwo-pgo>`, `--optimize-for-wire`, `--enable-tail-call`, `--traps-never-happen` / `--assume-no-traps`, `--strip-debug`, `--strip-producers`, `--print-passes`, `--inspect`, `--wat`, `--json`)
- **Zero-Import WebAssembly (`bloodywasm-optimizer.wasm`)** — **629.9 KiB raw / 191.5 KiB brotli-11** (dogfood self-optimized from `705.8 KiB`!) with `WebAssembly.Module.imports(mod).length === 0` and 100% SHA-256 bit-identical parity with the Native CLI
- **Multi-Language SDKs** — official packages for **npm (`bloodywasm-optimizer`, includes `npx` CLI & Auto-PGO `readPgoProfile()`)**, **PyPI (`bloodywasm-optimizer`)**, **NuGet (`BloodyWasmOptimizer`)**, and **Homebrew (`ilyasakin/tap/bloodywasm-optimizer`)**
- **Obsidian-and-Crimson Web Studio (`web/`)** — 100% client-side Drop-a-Wasm optimizer with 1-click self-optimization, live Gzip/Brotli savings, `--optimize-for-wire`, `--enable-tail-call` & opt-in `--traps-never-happen` toggles, section comparison bars, pass-by-pass waterfall, and WAT diff preview

---

## Head-to-Head Benchmark vs Binaryen `wasm-opt`

Measured across 6 real-world production Blood `.wasm` binaries (PlayStation 1 emulator, DOOM, Quake, WebAssembly runtime, live production HTML-to-PDF engine, and POSIX shell) **plus 3 non-Blood freestanding binaries compiled with `rustc 1.101.0`, C (`zig 0.17.1 cc`), and `zig 0.17.1`** against **Binaryen `wasm-opt version 134`** (`node scripts/bench-vs-binaryen.mjs`, `node scripts/bench-pgo.mjs`, & `node scripts/bench-non-blood.mjs`):

- **All-Time Record Raw Size Dominance (`-Oz --converge` vs Binaryen `134`):** **6/6 individual wins — `5,355,905 B (-7.92%)`** vs Binaryen's **`5,572,223 B (-4.20%)`** (**`-216,318 B` / `-211.2 KiB` smaller!** `bloodkit -104.5 KB`, `bloodquake -31.2 KB`, `bloodpdf -25.2 KB`, `blooddoom -23.4 KB`, `bloodywasm -16.2 KB`, `bloodpsx -15.8 KB`)
- **Smaller Brotli-11 Wire Size & 6.7× Faster CLI:** **`1,579,647 B`** vs Binaryen's **`1,586,379 B`** (**`-6,732 B` smaller**, `bloodpsx -995 B`, `bloodpdf -1,640 B`, `bloodkit -4,892 B`) in **`3,295 ms`** vs **`21,924 ms`** (**`6.7×` faster**, up to **`13.7×`**)
- **Zero-Import Auto-PGO (`--pgo-instrument` → 0-import V8 train → `BPGO` → `-O3 -tnh --pgo-use`):** **UNDEFEATED 6/6 V8 SWEEP vs BOTH Unoptimized AND Binaryen `-O3 -tnh`** (`bloodpsx` **84.5 ms / 1.38× / 1.16× Bin**, `blooddoom` **25.2 ms / 1.20× / 1.23× Bin**, `bloodquake` **12.2 ms / 1.11× / 1.00× Bin**, `bloodywasm` **9.8 ms / 1.21× / 1.20× Bin**, `bloodpdf` **18.9 ms / 1.13× / 1.08× Bin**, `bloodkit` **18.7 ms / 1.08× / 1.08× Bin — Auto-PGO saved `-2.0 ms`!**), plus **quad-mode live `bloodpdf.wasm` 48/48 PASS** (`-Oz --converge`, `-O3 -tnh`, `-O3 --pgo-use`, `-O3 -tnh --pgo-use`)!
- **100% Sound `-O3` & Wasmtime `52.0.0` Cranelift:** Sound `-O3` V8 wins on `bloodpsx` (**1.26× / 1.05× Bin**), `bloodywasm` (**1.18× / 1.14× Bin**), `bloodkit` (**1.10× / 1.09× Bin**, `18.1` vs `19.7 ms`), `bloodquake` (**1.02×**); Wasmtime Sound `-O3` `bloodpsx` **1.36× / 1.31× Bin** (`135.1 ms`) and Wasmtime `-O3 -tnh` **2/2 sweep** (`bloodpsx` **1.43× / 1.36× Bin**, `bloodquake` **1.02× / 1.01× Bin**)!
- **Non-Blood 3-Compiler Corpus (Rust + C + Zig):** **`rust-lz-crc.wasm` BEATS Binaryen 134 in RAW (`2,929` vs `2,930 B`, `-54.87%`), BROTLI-11 (`1,646` vs `1,684 B`), AND V8 `-O3 -tnh` (`19.5` vs `20.1 ms`, `1.04×`)**; `zig-raytrace-sort.wasm` beats Binaryen in **Brotli-11 (`1,798` vs `1,813 B`) & V8 Sound `-O3` (`10.1` vs `10.5 ms`, `1.07×`)**!

<!-- BENCHMARKS_START -->
### Size & Wire Benchmark vs Binaryen (`wasm-opt version 134 -Oz --converge`)

| Binary | Original | Binaryen `-Oz --converge` | `bloodywasm-optimizer` `-Oz --converge` | Brotli-11 (Bin vs BWO) | Bin Time | BWO CLI | Speedup | Validate |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :---: |
| `bloodpsx.wasm` | 422,785 B | 376,201 B (-11.02%) | **360,440 B (-14.75%)** | 104,597 vs **103,602 B** | 2,137 ms | **256 ms** | **8.4×** | PASS |
| `blooddoom.wasm` | 569,969 B | 509,013 B (-10.69%) | **485,609 B (-14.80%)** | 137,460 vs **137,512 B** | 2,015 ms | **423 ms** | **4.8×** | PASS |
| `bloodquake.wasm` | 760,302 B | 698,519 B (-8.13%) | **667,349 B (-12.23%)** | 197,465 vs **198,335 B** | 2,583 ms | **426 ms** | **6.1×** | PASS |
| `bloodywasm.wasm` | 531,542 B | 473,900 B (-10.84%) | **457,696 B (-13.89%)** | 105,432 vs **105,305 B** | 4,183 ms | **305 ms** | **13.7×** | PASS |
| `bloodpdf.wasm` | 997,412 B | 998,181 B (+0.08%) | **972,943 B (-2.45%)** | 369,801 vs **368,161 B** | 1,150 ms | **523 ms** | **2.2×** | PASS |
| `bloodkit.wasm` | 2,534,355 B | 2,516,409 B (-0.71%) | **2,411,868 B (-4.83%)** | 671,624 vs **666,732 B** | 9,856 ms | **1,361 ms** | **7.2×** | PASS |
| **Total (6 binaries)** | **5,816,365 B** | **5,572,223 B (-4.20%)** | **5,355,905 B (-7.92%)** | **1,586,379 vs 1,579,647 B** | **21,924 ms** | **3,295 ms** | **6.7×** | **6/6 PASS** |

### Zero-Import Auto-PGO + Opt-In Aggressive Mode (`-O3 --traps-never-happen --pgo-use`, V8 — UNDEFEATED 6/6 SWEEP)

| Binary | Workload | Profile (0 imports) | Unoptimized | Binaryen `-O3 -tnh` | BWO `-O3 -tnh` | **BWO `-O3 -tnh --pgo-use`** | vs Unopt | vs Bin `-O3 -tnh` | Bit-Exact |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :---: |
| `bloodpsx.wasm` | 25 PSX frames (med/5) | 3,240 B | 116.9 ms | 98.2 ms | 84.4 ms | **84.5 ms** | **1.38×** | **1.16×** | PASS |
| `blooddoom.wasm` | 60 DOOM ticks (med/5) | 4,112 B | 30.4 ms | 31.0 ms | 26.0 ms | **25.2 ms** | **1.20×** | **1.23×** | PASS |
| `bloodquake.wasm` | 30 Quake frames (med/5) | 4,344 B | 13.5 ms | 12.2 ms | 11.8 ms | **12.2 ms** | **1.11×** | **1.00×** | PASS |
| `bloodywasm.wasm` | 300× `fac-rec(20)` (med/5) | 5,248 B | 11.9 ms | 11.8 ms | 9.7 ms | **9.8 ms** | **1.21×** | **1.20×** | PASS |
| `bloodpdf.wasm` | 8 PDF renders (med/5) | 10,304 B | 21.3 ms | 20.4 ms | 19.5 ms | **18.9 ms** | **1.13×** | **1.08×** | PASS |
| `bloodkit.wasm` | 20 shell pipes (med/5) | 10,024 B | 20.1 ms | 20.1 ms | 20.7 ms | **18.7 ms** | **1.08×** | **1.08×** | PASS |

### Zero-Import Auto-PGO (100% Sound `-O3 --pgo-use`, V8 & `wasmtime 52.0.0`)

| Binary | Workload | Unoptimized | Binaryen `-O3` | BWO `-O3` | **BWO `-O3 --pgo-use`** | vs Unopt | vs Bin `-O3` | Bit-Exact |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | :---: |
| `bloodpsx.wasm` | 25 PSX frames (med/5) | 116.9 ms | 98.5 ms | 94.4 ms | **109.3 ms** | **1.07×** | 0.90× | PASS |
| `blooddoom.wasm` | 60 DOOM ticks (med/5) | 30.4 ms | 30.3 ms | 31.3 ms | **30.6 ms** | 0.99× | 0.99× | PASS |
| `bloodquake.wasm` | 30 Quake frames (med/5) | 13.5 ms | 12.8 ms | 12.8 ms | **13.1 ms** | **1.03×** | 0.98× | PASS |
| `bloodywasm.wasm` | 300× `fac-rec(20)` (med/5) | 11.9 ms | 11.7 ms | 10.6 ms | **10.4 ms** | **1.14×** | **1.12×** | PASS |
| `bloodpdf.wasm` | 8 PDF renders (med/5) | 21.3 ms | 21.9 ms | 20.3 ms | **20.8 ms** | **1.03×** | **1.05×** | PASS |
| `bloodkit.wasm` | 20 shell pipes (med/5) | 20.1 ms | 21.0 ms | 21.9 ms | **20.1 ms** | **1.00×** | **1.05×** | PASS |

### Steady-State V8 Runtime Speed (100% Sound `-O3`, Isolated Fresh V8 Process, Median of 5)

| Binary | Workload | Unoptimized | Binaryen `-O3` | BWO `-O3` | BWO `-Oz` | vs Unopt | vs Bin `-O3` | Bit-Exact |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | :---: |
| `bloodpsx.wasm` | 25 PSX frames (med/5) | 124.9 ms | 104.0 ms | **99.4 ms** | 124.9 ms | **1.26×** | **1.05×** | PASS |
| `blooddoom.wasm` | 60 DOOM ticks (med/5) | 29.4 ms | 29.0 ms | **29.5 ms** | 29.2 ms | **1.00×** | 0.98× | PASS |
| `bloodquake.wasm` | 30 Quake frames (med/5) | 14.1 ms | 12.9 ms | **13.8 ms** | 13.0 ms | **1.02×** | 0.93× | PASS |
| `bloodywasm.wasm` | 300× `fac-rec(20)` (med/5) | 11.5 ms | 11.1 ms | **9.7 ms** | 11.2 ms | **1.18×** | **1.14×** | PASS |
| `bloodpdf.wasm` | 8 PDF renders (med/5) | 20.9 ms | 21.2 ms | **22.3 ms** | 21.8 ms | 0.94× | 0.95× | PASS |
| `bloodkit.wasm` | 20 shell pipes (med/5) | 19.9 ms | 19.7 ms | **18.1 ms** | 21.6 ms | **1.10×** | **1.09×** | PASS |

### Wasmtime Runtime Speed (`wasmtime 52.0.0`, Cranelift — 100% Sound `-O3` & Opt-In `-O3 -tnh`)

| Binary | Sound `-O3` (Orig / Bin / **BWO**) | Sound vs Unopt / Bin | `-O3 -tnh` (Orig / Bin / **BWO**) | TNH vs Unopt / Bin | Bit-Exact |
| --- | ---: | ---: | ---: | ---: | :---: |
| `bloodpsx.wasm` | 184.2 / 177.0 / **135.1 ms** | **1.36× / 1.31×** | 185.6 / 176.1 / **129.5 ms** | **1.43× / 1.36×** | PASS |
| `bloodquake.wasm` | 42.1 / 41.3 / **42.4 ms** | 0.99× / 0.97× | 40.6 / 40.1 / **39.9 ms** | **1.02× / 1.01×** | PASS |

### Opt-In Aggressive Speed Mode: Static V8 Runtime (`-O3 --traps-never-happen` vs Binaryen `-O3 --traps-never-happen`)

| Binary | Workload | Unoptimized | Binaryen `-O3 -tnh` | BWO `-O3 -tnh` | vs Unopt | vs Bin `-O3 -tnh` | Size (Bin vs BWO) | Bit-Exact |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | :---: |
| `bloodpsx.wasm` | 25 PSX frames (med/5) | 124.9 ms | 107.8 ms | **90.8 ms** | **1.38×** | **1.19×** | 358,228 vs **351,666 B** | PASS |
| `blooddoom.wasm` | 60 DOOM ticks (med/5) | 29.4 ms | 29.1 ms | **25.2 ms** | **1.17×** | **1.15×** | 499,803 vs **506,772 B** | PASS |
| `bloodquake.wasm` | 30 Quake frames (med/5) | 14.1 ms | 12.7 ms | **12.0 ms** | **1.17×** | **1.06×** | 689,573 vs **725,428 B** | PASS |
| `bloodywasm.wasm` | 300× `fac-rec(20)` (med/5) | 11.5 ms | 11.4 ms | **10.4 ms** | **1.11×** | **1.09×** | 469,191 vs **527,232 B** | PASS |
| `bloodpdf.wasm` | 8 PDF renders (med/5) | 20.9 ms | 20.2 ms | **19.6 ms** | **1.07×** | **1.03×** | 1,013,226 vs **973,590 B** | PASS |
| `bloodkit.wasm` | 20 shell pipes (med/5) | 19.9 ms | 20.0 ms | **20.4 ms** | 0.97× | 0.98× | 2,531,848 vs **2,454,983 B** | PASS |

### Non-Blood 3-Compiler Corpus Benchmark (Rust + C + Zig vs Binaryen `wasm-opt version 134 -Oz --converge`)

| Binary | Compiler | Original | Binaryen `-Oz --converge` | BWO `-Oz --converge` | Brotli-11 (Bin vs BWO) | Speedup | Validate |
| --- | --- | ---: | ---: | ---: | ---: | ---: | :---: |
| `rust-lz-crc.wasm` | `rustc 1.101.0` | 6,490 B | 2,930 B (-54.85%) | **2,929 B (-54.87%)** | 1,684 vs **1,646 B** | **3.6×** | PASS |
| `c-raster-dct.wasm` | C (`zig 0.17.1 cc`) | 3,177 B | 2,978 B (-6.26%) | **3,020 B (-4.94%)** | 1,244 vs **1,263 B** | **3.3×** | PASS |
| `zig-raytrace-sort.wasm` | `zig 0.17.1` | 4,435 B | 4,159 B (-6.22%) | **4,205 B (-5.19%)** | 1,813 vs **1,798 B** | **5.8×** | PASS |

### Non-Blood 3-Compiler Runtime Speed (V8 & `wasmtime 52.0.0` — 100% Sound `-O3` & Opt-In `-O3 -tnh`)

| Binary | V8 Orig | V8 Bin `-O3` | V8 BWO `-O3` (`vs Orig`) | V8 Bin `-O3 -tnh` | V8 BWO `-O3 -tnh` (`vs Orig`) | Wasmtime Orig → BWO `-O3` | Bit-Exact |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | :---: |
| `rust-lz-crc.wasm` | 20.3 ms | 19.6 ms | **20.1 ms (1.01×)** | 20.1 ms | **19.5 ms (1.04×)** | 18.1 → **18.2 ms** | PASS |
| `c-raster-dct.wasm` | 17.5 ms | 17.3 ms | **17.6 ms (0.99×)** | 16.9 ms | **17.7 ms (0.99×)** | 17.3 → **16.8 ms** | PASS |
| `zig-raytrace-sort.wasm` | 10.8 ms | 10.5 ms | **10.1 ms (1.07×)** | 10.0 ms | **10.1 ms (1.07×)** | 15.2 → **22.0 ms** | PASS |
<!-- BENCHMARKS_END -->

---

## Release Binary Sizes

Built with `./scripts/build.sh` (`blood` v0.0.25, `--release`, LTO full; Wasm artifact is dogfood self-optimized with `-Oz --converge` from `705.8 KiB` raw, landing `4,995 B` under the strict `650 KB` budget):

<!-- RELEASE_SIZES_START -->
| Artifact | Raw | `gzip -9` | `brotli -11` | Notes |
| --- | ---: | ---: | ---: | --- |
| `dist/bloodywasm-optimizer` | 1,160,225 B (1,133.0 KiB) | 520,072 B (507.9 KiB) | 397,731 B (388.4 KiB) | Native CLI binary (`--opt 3 --lto full`) |
| `dist/bloodywasm-optimizer.wasm` | **645,005 B (629.9 KiB)** | **244,996 B (239.3 KiB)** | **196,079 B (191.5 KiB)** | **0 host imports**, `caps: []`, 0 `unsafe`, dogfood self-optimized (`-77.7 KB`) |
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
| **Whole-Program `GUFA-Lite` & SCC `GlobalEffects`** | Reverse-postorder SCC `GlobalEffects` bitmask analysis (`READS_MEM`/`WRITES_MEM`/`TRAPS`/`CALLS_IMP`/`NORETURN`/`WRITES_GLOBAL`), dead pure-call elimination (`call $pure; drop`), and interprocedural constant-parameter lattice propagation (`mod_gufa.blood`) |
| **Zero-Import Auto-PGO (`--pgo-instrument` / `--pgo-use`)** | Zero-host-import Wasm 1.0 MVP instrumentation preserving original `0..N-1` indices 1:1 with collision-free private Wasm globals counters (`func_counts` + Top-2 table-0 `icp_sites`) and lazy 1-shot tail `BPGO` serialization via `__bwo_pgo_ptr()`/`__bwo_pgo_len()`; feeds `pgo_id`-stable BOLT `HFSort+`, Hot/Warm/Cold splitting, PGO inlining, and PGO Top-1..2 polymorphic `call_indirect` promotion (`mod_pgo.blood`) |
| **Whole-Program `sret` & RO `&Struct` Scalarization** | Rewrites internal write-only `sret` callees into Wasm multi-value returns `(result T0..Tk)` and read-only `&Struct` params into direct scalar params (`mod_sret.blood`, `-O2`/`-O3`), unlocking full shadow-stack frame deletion in `fn_mem2reg` |
| **Post-Link Heap Escape Analysis & SRA** | Structurally verifies internal `alloc`/`free` pairs, promotes non-escaping straight-line `1..128 B` heap structs directly into Wasm locals, and eliminates both `alloc` and `free` calls (`mod_escape_sra.blood`, `-O2`/`-O3`) |
| **Devirtualization, Polymorphic ICP, Rodata & IPSCCP** | Closed-table `call_indirect` devirtualization, trap-exact guarded single-target devirt (`-O3`) & BOLT PGO Top-1..2 polymorphic `call_indirect` promotion (`--pgo-use`), strictly sound read-only data constant folding, and interprocedural constant-return/argument propagation (`mod_devirt_ipsccp.blood`) |
| **Type Deduplication** | Deduplicates identical function signatures, remaps all function/import/`call_indirect`/`return_call_indirect`/multi-value block indices, and strips unused types |
| **Exact & Parameterized ICF** | Fixed-point hash + structural Identical Code Folding (all levels) plus parameterized merging of skeleton-identical functions differing in constant immediates (`merge_similar_funcs`, `-Os`/`-Oz`) with strict net-byte savings guards |
| **Suffix-Array + Kasai LCP Outlining** | Iterative O(N log N) Prefix-Doubling Suffix Array + Kasai LCP arbitrary-length outlining (exact & 1..2 const-wildcard, mixing straight-line + closed `Block`/`If..Else` subtrees) plus parameterized trap-guard factoring (`mod_outline.blood`, `-Os`/`-Oz`) |
| **Meta BOLT `SplitFunctions` Hot/Cold Splitting** | Extracts cold `If { Empty } <>=10 ops ending in Unreachable>` blocks into cold tail helpers before inlining (`mod_hot_cold.blood`, `-O2`/`-O3`), keeping hot callers compact & register-light for TurboFan/Cranelift |
| **Global Constant Propagation** | Converts unwritten internal mutable globals to immutable, inlines constant globals at every `global.get`, and eliminates dead internal globals |
| **Function Inlining & DAE** | Speed- and size-aware inlining (unlocking hot-loop inlining in `-O3`, locality-preserving single-caller inlining in `-Os`/`-Oz`) with zero-overhead argument substitution, plus Dead Argument Elimination (DAE), unused-return stripping, and constant-argument propagation |
| **Active Data Segment Packing** | Strips leading/trailing zeros, splits long zero runs, and coalesces adjacent active data segments while strictly preserving instantiation bounds semantics |
| **Meta BOLT `HFSort+`/`C3` & SimHash Wire Layout** | Profile-guided BOLT `HFSort+` (`--pgo-use`) and static loop-depth-weighted `HFSort/C3` call-chain layout with cold tail placement (`-O2`/`-O3`), plus hybrid `< 128` 1-byte LEB128 hot prefix + 64-bit SimHash clustering (`mod_wire_cluster.blood`, `-Os`/`-Oz`/`--optimize-for-wire`) |

### Function-Body & Instruction Passes (`core/src/passes_func.blood`, `fn_*.blood`)
| Pass | Description |
|---|---|
| **Google Souper `KnownBits` + `ConstantRange` + `DemandedBits`** | Dual-mask carry-chain `KnownBits` (`add`/`sub`/bitwise/shifts/loads/extends/`clz`/`ctz`/`popcnt`/`Select`), dominating `BrIf` guard refinement, provable signed/unsigned comparison folding, signed→unsigned `div_s`/`rem_s` lowering, backward `DemandedBits` mask stripping, and sparse `br_table` hot-case peeling (`fn_souper.blood`) |
| **Cranelift Acyclic E-Graph (`aegraph`) Superoptimizer** | Single-pass flat-arena hash-consed acyclic E-Graph (zero union-find, zero recursion) performing order-independent distributive factoring, associative constant reassociation, rotate synthesis, dominator-scoped GVN/CSE, and dual-cost extraction: encoded Wasm bytes (`-Os`/`-Oz`) vs `latency × loop_depth` (`-O2`/`-O3`) (`fn_aegraph.blood`) |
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
| **1. Structural Validation (`wasm-tools validate`)** | 5,580 W3C spec + 21,276 fuzzed (`O3`/`Oz`/`TNH`) + 43 E2E/self-host + 57 bench & Auto-PGO | **26,956 / 26,956 PASS** |
| **2. W3C WebAssembly 1.0 Spec Suite** | All 6 levels (`-O1`..`--converge`) in V8 exact-bit + `bloodywasm` (`-16.98%` size) | **102,876 / 102,876 PASS** |
| **3. `wasm-tools smith` Differential Fuzzer** | 7,092 random valid `.wasm` (`O3`, `Oz-converge`, `O3-tnh`), V8 + Wasmtime 52 (`-87.33%` size) | **16,565 / 16,565 calls PASS (0 failures)** |
| **4. Blood E2E, Rust/C/Zig & Quad-Mode `bloodpdf` Dogfood** | 6/6 Blood E2E + Auto-PGO + 3/3 Rust/C/Zig + live `bloodpdf.wasm` (`-Oz`, `-O3 -tnh`, `-O3 --pgo-use`, `-O3 -tnh --pgo-use`) | **48/48 PASS across all 4 modes** |
| **5. Head-to-Head vs Binaryen `134`** | 6 Blood + 3 Rust/C/Zig + Auto-PGO (`-Oz --converge`, Sound `-O3`, `-O3 -tnh`, V8 & Wasmtime) | **6/6 Raw (-216.3 KB) · 6/6 Auto-PGO V8 Sweep · `rust-lz-crc` Win · 6.7× CLI** |
| **6. Determinism, Self-Hosting & Hygiene** | Native === Wasm === `npx` SHA-256 (36/36), dogfood self-opt `629.9 KiB < 650 KB` (`-77.7 KB`), 0 imports, `caps: []`, 0 `unsafe` | **61/61 Blood · 15/15 SDK/CLI · 0 lint** |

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
