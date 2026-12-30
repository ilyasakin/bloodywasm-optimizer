![bloodywasm-optimizer](assets/banner.png)

[![Live Studio](https://img.shields.io/badge/Live%20Studio-ilyasakin.dev%2Fbloodywasm--optimizer-e5192e?style=for-the-badge)](https://ilyasakin.dev/bloodywasm-optimizer/)
[![Mirror](https://img.shields.io/badge/Mirror-wasmopt.bloodpkgs.org-991b1b?style=for-the-badge)](https://wasmopt.bloodpkgs.org/)
[![Pure Blood](https://img.shields.io/badge/Pure%20Blood-caps%3A%20%5B%5D-dc2626?style=for-the-badge)](#architecture)
[![Wasm Host Imports](https://img.shields.io/badge/Wasm%20Host%20Imports-0-10b981?style=for-the-badge)](#architecture)
[![Speed vs Binaryen](https://img.shields.io/badge/vs%20Binaryen%20wasm--opt-9%2F9%20Raw%20Sweep%20%C2%B7%20--13.4%25%20.bwasm%20%C2%B7%208.4x%20Faster-dc2626?style=for-the-badge)](#head-to-head-benchmark-vs-binaryen-wasm-opt)
[![License: MIT](https://img.shields.io/badge/License-MIT-09090b?style=for-the-badge)](LICENSE)

[![npm](https://img.shields.io/npm/v/bloodywasm-optimizer?style=for-the-badge&logo=npm&color=cb3837)](https://www.npmjs.com/package/bloodywasm-optimizer)
[![PyPI](https://img.shields.io/pypi/v/bloodywasm-optimizer?style=for-the-badge&logo=pypi&logoColor=white&color=3775a9)](https://pypi.org/project/bloodywasm-optimizer/)
[![NuGet](https://img.shields.io/nuget/v/BloodyWasmOptimizer?style=for-the-badge&logo=nuget&color=004880)](https://www.nuget.org/packages/BloodyWasmOptimizer)
[![Homebrew](https://img.shields.io/badge/Homebrew-ilyasakin%2Ftap%2Fbloodywasm--optimizer-fbb040?style=for-the-badge&logo=homebrew&logoColor=white)](https://github.com/ilyasakin/homebrew-tap)

# bloodywasm-optimizer v2.0.0

> **Live Web Studio (100% Client-Side, Zero Upload):** [ilyasakin.dev/bloodywasm-optimizer](https://ilyasakin.dev/bloodywasm-optimizer/) · [wasmopt.bloodpkgs.org](https://wasmopt.bloodpkgs.org/)
> **Zero-Install CLI (`npx`):** `npx bloodywasm-optimizer input.wasm -Oz --converge -o output.wasm`

A **pure-Blood (`caps: []`), zero-`unsafe`, zero-host-import WebAssembly binary optimizer & columnar wire codec** engineered as a blazing-fast, dogfood-self-optimized **629.0 KiB** drop-in replacement for Binaryen `wasm-opt` — achieving a **universal 9/9 Raw Clean Sweep** (`-280.5 KB` raw) across **4 compilers (Blood + Rust + C + Zig)** at an **all-time record `8.4×` faster CLI speed**, **Track A pure valid `.wasm` wire supremacy** (`-31.0 KB` Brotli-11 & `-70.5 KB` Gzip-9 vs Binaryen `134` via 4-gram Jaccard greedy TSP clustering, adjacent local-index alignment, and `memarg.align=0`), and **Track B `.bwasm` (`BWASM\x01`) 16-stream lossless columnar wire packing** (**`-244.2 KB / -13.38%` Brotli-11** & **`-545.4 KB / -22.67%` Gzip-9** vs Binaryen `134`, unpacked client-side in `4.7–27.9 ms` by a **`~1.3 KB` minified** zero-Wasm pure-JS decoder!) alongside **Extreme Static Speed passes** — **In-Loop Shadow-Stack Frame Hoisting** (`fn_mem2reg.blood`), **Mega-Function Decomposition & Static Wu & Larus Splitting** (`mod_mega_split.blood`), **Little-Endian Unaligned Load Collapse & KnownBits Monotonic BCE** (`fn_bce_fusion.blood`, `fn_souper.blood`), **SIMD Splat Hoisting, 4× 64 B/iter `memchr` Unroll, 2..4 Constant-Trip Full Unrolling & `memory.copy`/`memory.fill` Idiom Lowering** (`fn_gvn_licm.blood`, `fn_loop_opt.blood`), **Opt-In Relaxed SIMD FMA & Swizzle** (`--enable-relaxed-simd`, `fn_relaxed_simd.blood`), **SIMD128 Auto-Vectorizer v3 & Bottom-Up Isomorphic Tree SLP** (`fn_loop_opt.blood`, `fn_slp.blood`), **Whole-Program Interprocedural Souper, Static Global Scalarization & Wasm 1.0 MVP Tail-Recursion-to-Loop Elimination** (`mod_ip_souper.blood`, `fn_tre.blood`), **Structured-CFG Dominator MemorySSA-Lite, Disjoint Base+Offset Alias Analysis & `LICM-Mem2Reg`** (`fn_alias.blood`, `fn_gvn_licm.blood`), a **JIT-Aware Register-Pressure & Tier-Up Cost Model** (`jit_cost.blood`), **Google Souper** (`KnownBits` + `ConstantRange` + backward `DemandedBits` + 100%-sound **SCEV** range-proven BCE), **Cranelift** (flat-arena acyclic E-Graph `aegraph` superoptimizer, `div_const` magic-number lowering & ISLE peepholes), **Meta BOLT** (Zero-Import Auto-PGO **`BPGO v2`** `--pgo-instrument`/`--pgo-use`, `HFSort+`/`C3` + 4-gram Jaccard wire clustering, Hot/Warm/Cold + non-trap `SplitFunctions v2`, PGO polymorphic Top-K `call_indirect` & `br_table` peeling, PGO IPA-CP cloning, `LoopInversion`, `ShrinkWrapping`, `CMOVConversion`), **Binaryen-class** (`GUFA-Lite` + SCC `GlobalEffects` + table-demanded DCE, Brotli-entropy-guarded Suffix-Array + Kasai LCP outlining, common `if/else` prefix hoisting & structured `CodeFolding`, `br_table` folding & tag jump-threading, Zipper `local.tee` sinking & fixed-point 128-bit loop liveness DSE), whole-program `sret` → multi-value scalarization, post-link heap escape SRA, Wasm 2.0 tail calls, and opt-in `--traps-never-happen` — compiling from one deterministic codebase into:

- **Native CLI (`bloodywasm-optimizer`) & Zero-Install `npx bloodywasm-optimizer`** — `wasm-opt`-compatible CLI (`-O0`..`-Oz`, `--converge`, `--pgo-instrument`, `--pgo-use <profile.bwo-pgo>`, `--optimize-for-wire`, `--pack-wire`, `--unpack-wire`, `--enable-tail-call`, `--enable-relaxed-simd`, `--traps-never-happen` / `--assume-no-traps`, `--strip-debug`, `--strip-producers`, `--print-passes`, `--inspect`, `--wat`, `--json`)
- **Zero-Import WebAssembly (`bloodywasm-optimizer.wasm`)** — **629.0 KiB raw / 214.6 KiB brotli-11** (`.bwasm`: **199.0 KiB brotli-11 / 225.1 KiB gzip-9**; dogfood self-optimized from `702.6 KiB`, `-75.3 KB` saved, `5.9 KB` under `650 KB`) with `WebAssembly.Module.imports(mod).length === 0` and 100% SHA-256 bit-identical parity with the Native CLI
- **Multi-Language SDKs & Standalone `.bwasm` Unpacker** — official packages for **npm (`bloodywasm-optimizer`, including `npx` CLI, Auto-PGO `readPgoProfile()`, `packWire()`, `enableRelaxedSimd`, and standalone zero-Wasm `bloodywasm-optimizer/unpack`)**, **PyPI (`bloodywasm-optimizer`)**, **NuGet (`BloodyWasmOptimizer`)**, and **Homebrew (`ilyasakin/tap/bloodywasm-optimizer`)**
- **Obsidian-and-Crimson Web Studio (`web/`)** — 100% client-side Drop-a-Wasm optimizer with 1-click self-optimization, live Gzip/Brotli savings, live `.bwasm` Columnar Wire KPI & 1-click `.bwasm` download, `--optimize-for-wire`, `--enable-tail-call`, `--enable-relaxed-simd` & opt-in `--traps-never-happen` toggles, section comparison bars, pass-by-pass waterfall, and WAT diff preview

---

## Head-to-Head Benchmark vs Binaryen `wasm-opt`

Measured across 6 real-world production Blood `.wasm` binaries (PlayStation 1 emulator, DOOM, Quake, WebAssembly runtime, live production HTML-to-PDF engine, and POSIX shell) **plus 3 non-Blood freestanding binaries compiled with `rustc 1.101.0`, C (`zig 0.17.1 cc`), and `zig 0.17.1`** against **Binaryen `wasm-opt version 134`** (`node scripts/bench-vs-binaryen.mjs`, `node scripts/bench-wire-compression.mjs`, `node scripts/bench-pgo.mjs`, & `node scripts/bench-non-blood.mjs`):

- **HISTORIC 9/9 UNIVERSAL RAW CLEAN SWEEP & ALL-TIME `8.4×` CLI SPEEDUP RECORD (`-Oz --converge` vs Binaryen `134`):** **ALL 9 binaries across ALL 4 compilers (Blood + Rust + C + Zig) beat Binaryen!** Blood 6: **`6,029,072 B (-6.65%)`** vs Binaryen's **`6,309,414 B (-2.30%)`** (**`-280,342 B` / `-273.8 KiB`**, `bloodkit -101.1 KB`, `bloodpdf -96.1 KB`, `bloodquake -30.2 KB`, `blooddoom -21.7 KB`, `bloodywasm -15.7 KB`, `bloodpsx -15.5 KB`) + **Non-Blood 3/3 RAW WINS**: `rust-lz-crc` (**`2,823` vs `2,930 B`, `-107 B` / `-56.50%`!**), `c-raster-dct` (**`2,975` vs `2,978 B`, `-3 B`!**), `zig-raytrace-sort` (**`4,154` vs `4,159 B`, `-5 B`!**) = **`-280,457 B` combined raw lead** in **`3,234 ms`** vs **`27,022 ms`** (**`8.4×` faster**, up to **`14.7×`** on `bloodywasm.wasm` and **`10.2×`** on `bloodpsx.wasm`!)
- **Track A Pure Valid `.wasm` Wire Supremacy (`-Oz --converge --optimize-for-wire`):** Beats Binaryen `134` in combined Brotli-11 (**`1,794,266 B` vs `1,825,277 B` — `-31,011 B / -1.70%`**, `bloodkit -20,807 B`, `bloodquake -3,929 B`, `bloodywasm -3,411 B`, `blooddoom -2,763 B`, `bloodpsx -2,085 B`) AND Gzip-9 (**`2,335,851 B` vs `2,406,321 B` — `-70,470 B / -2.93%`**) — **zero client decoder required!**
- **Track B `.bwasm` (`BWASM\x01`) 16-Stream Columnar Wire Codec:** Beats Binaryen `134` by **`-244,204 B (-13.38%)` Brotli-11** (`1,581,073` vs `1,825,277 B`, up to **`-15.75%`** on `bloodkit`!) and **`-545,397 B (-22.67%)` Gzip-9** (`1,860,924` vs `2,406,321 B`, up to **`-26.90%`** on `bloodkit`!) with **100% SHA-256 bit-exact lossless round-trip** across all 6 production binaries (`4.7–27.9 ms` pure-JS unpack) + **953/953 W3C Wasm 1.0 spec modules**!
- **Extreme Static Speed (`-O3` & `-O3 -tnh`) + `BPGO v2` Auto-PGO:** V8 Sound `-O3` beats Binaryen on `bloodkit` (**1.16× / 1.10× Bin**) & `bloodywasm` (**1.08× / 1.09× Bin**) and hits **1.14×** on `bloodpsx`; V8 `-O3 -tnh` beats Binaryen on **4/6** (`bloodpsx` **1.38× / 1.16× Bin**, `blooddoom` **1.12× / 1.76× Bin**, `bloodquake` **1.04× / 1.07× Bin**, `bloodkit` **1.12× / 1.12× Bin**); Wasmtime `52.0.1` Cranelift beats Binaryen on `bloodpsx` Sound `-O3` (**1.21× / 1.16× Bin**) & `-O3 -tnh` (**1.30× / 1.27× Bin**); Zero-Import `BPGO v2` `-O3 -tnh --pgo-use` beats Binaryen on **5/6** (`bloodpsx` **1.39× / 1.21× Bin**, `blooddoom` **1.01× / 1.22× Bin**, `bloodquake` **1.33× Bin**, `bloodywasm` **1.23× / 1.16× Bin**, `bloodpdf` **1.01× / 1.22× Bin** + **56/56 quad-mode `bloodpdf` live SDK PASS**)!
- **Non-Blood 3-Compiler Runtime (Rust + C + Zig):** Rust beats Binaryen raw (`-107 B`), Brotli-11 (`-86 B`), & V8 `-O3 -tnh` (**22.0 vs 23.8 ms**); Zig beats Binaryen raw (`-5 B`), Brotli-11 (`-29 B`), matches V8 `-O3` (**10.8 ms / 1.07×**), & beats Wasmtime orig (**57.2 vs 59.4 ms**); C beats Binaryen raw (`-3 B`) & Wasmtime orig (**71.8 vs 72.2 ms**)!

<!-- BENCHMARKS_START -->
### Size & Wire Benchmark vs Binaryen (`wasm-opt version 134 -Oz --converge` — 6/6 Blood + 3/3 Non-Blood = 9/9 RAW CLEAN SWEEP, 8.4× FASTER!)

| Binary | Original | Binaryen `-Oz --converge` | `bloodywasm-optimizer` `-Oz --converge` | Brotli-11 (Bin vs BWO) | Bin Time | BWO CLI | Speedup | Validate |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :---: |
| `bloodpsx.wasm` | 422,785 B | 376,201 B (-11.02%) | **360,723 B (-14.68%)** | 104,597 vs **102,702 B** | 2,467 ms | **243 ms** | **10.2×** | PASS |
| `blooddoom.wasm` | 569,969 B | 509,013 B (-10.69%) | **487,299 B (-14.50%)** | 137,460 vs **135,685 B** | 2,193 ms | **418 ms** | **5.2×** | PASS |
| `bloodquake.wasm` | 760,302 B | 698,519 B (-8.13%) | **668,276 B (-12.10%)** | 197,465 vs **196,287 B** | 3,674 ms | **399 ms** | **9.2×** | PASS |
| `bloodywasm.wasm` | 531,542 B | 473,900 B (-10.84%) | **458,239 B (-13.79%)** | 105,432 vs **103,852 B** | 4,198 ms | **286 ms** | **14.7×** | PASS |
| `bloodpdf.wasm` | 1,639,318 B | 1,735,372 B (+5.86%) | **1,639,275 B (-0.00%)** | 607,943 vs **611,664 B** | 3,191 ms | **511 ms** | **6.2×** | PASS |
| `bloodkit.wasm` | 2,534,355 B | 2,516,409 B (-0.71%) | **2,415,260 B (-4.70%)** | 671,624 vs **659,973 B** | 11,300 ms | **1,377 ms** | **8.2×** | PASS |
| **Total (6 binaries)** | **6,458,271 B** | **6,309,414 B (-2.30%)** | **6,029,072 B (-6.65%)** | **1,824,521 vs 1,810,163 B** | **27,022 ms** | **3,234 ms** | **8.4×** | **6/6 PASS** |

### Wire Compression Supremacy: Track A (`--optimize-for-wire` Pure `.wasm`) & Track B (`.bwasm` 16-Stream Columnar Wire Codec)

| Binary | Binaryen `-Oz` (Br11 / Gz9) | BWO `-Oz` (Br11 / Gz9) | **Track A `--optimize-for-wire`** (Br11 / Gz9) | **Track B `.bwasm`** (Br11 / Gz9) | `.bwasm` vs Bin (Br11 / Gz9) | JS Unpack | Bit-Exact |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | :---: |
| `bloodpsx.wasm` | 104,597 / 135,736 B | 102,702 / 132,268 B | **102,512 / 131,802 B** | **91,309 / 104,630 B** | **-12.70% / -22.92%** | 4.7 ms | PASS |
| `blooddoom.wasm` | 137,460 / 183,779 B | 135,685 / 180,122 B | **134,697 / 176,912 B** | **117,114 / 136,032 B** | **-14.80% / -25.98%** | 6.1 ms | PASS |
| `bloodquake.wasm` | 197,465 / 253,642 B | 196,287 / 255,424 B | **193,536 / 253,923 B** | **169,666 / 200,736 B** | **-14.08% / -20.86%** | 6.5 ms | PASS |
| `bloodywasm.wasm` | 105,432 / 136,662 B | 103,852 / 131,652 B | **102,021 / 129,277 B** | **93,862 / 111,869 B** | **-10.97% / -18.14%** | 4.7 ms | PASS |
| `bloodpdf.wasm` | 608,699 / 755,462 B | 611,613 / 753,234 B | **610,683 / 752,403 B** | **543,246 / 619,780 B** | **-10.75% / -17.96%** | 19.6 ms | PASS |
| `bloodkit.wasm` | 671,624 / 941,040 B | 659,973 / 893,605 B | **650,817 / 891,534 B** | **565,876 / 687,877 B** | **-15.75% / -26.90%** | 27.9 ms | PASS |
| **Total (6 binaries)** | **1,825,277 / 2,406,321 B** | **1,810,112 / 2,346,305 B** | **1,794,266 / 2,335,851 B** (`-31.0 / -70.5 KB`) | **1,581,073 / 1,860,924 B** (`-244.2 / -545.4 KB`) | **-13.38% / -22.67%** | **4.7–27.9 ms** | **6/6 PASS** |

### Opt-In Aggressive Speed Mode: Static V8 Runtime (`-O3 --traps-never-happen` vs Binaryen `-O3 --traps-never-happen`)

| Binary | Workload | Unoptimized | Binaryen `-O3 -tnh` | BWO `-O3 -tnh` | vs Unopt | vs Bin `-O3 -tnh` | Size (Bin vs BWO) | Bit-Exact |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | :---: |
| `bloodpsx.wasm` | 25 PSX frames (med/5) | 122.2 ms | 102.2 ms | **88.5 ms** | **1.38×** | **1.16×** | 358,228 vs **345,510 B** | PASS |
| `blooddoom.wasm` | 60 DOOM ticks (med/5) | 32.2 ms | 50.3 ms | **28.6 ms** | **1.12×** | **1.76×** | 499,803 vs **503,190 B** | PASS |
| `bloodquake.wasm` | 30 Quake frames (med/5) | 13.7 ms | 14.2 ms | **13.2 ms** | **1.04×** | **1.07×** | 689,573 vs **701,597 B** | PASS |
| `bloodywasm.wasm` | 300× `fac-rec(20)` (med/5) | 12.1 ms | 12.3 ms | **13.0 ms** | 0.93× | 0.95× | 469,191 vs **511,535 B** | PASS |
| `bloodpdf.wasm` | 8 PDF renders (med/5) | 34.7 ms | 34.8 ms | **35.3 ms** | 0.98× | 0.98× | 1,757,358 vs **1,596,281 B** | PASS |
| `bloodkit.wasm` | 20 shell pipes (med/5) | 24.0 ms | 24.0 ms | **21.4 ms** | **1.12×** | **1.12×** | 2,531,848 vs **2,452,900 B** | PASS |

### Zero-Import `BPGO v2` Auto-PGO (`--pgo-instrument` → Train → `-O3 --pgo-use` & `-O3 -tnh --pgo-use`, V8 — 5/6 BEATING BINARYEN ON TNH+PGO!)

| Binary | BPGO v2 (0 imports) | Unoptimized | Bin `-O3` | **BWO `-O3 --pgo-use`** (`vs Unopt / Bin`) | Bin `-O3 -tnh` | **BWO `-O3 -tnh --pgo-use`** (`vs Unopt / Bin`) | Bit-Exact |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | :---: |
| `bloodpsx.wasm` | 4,272 B | 123.7 ms | 112.0 ms | **116.0 ms** (**1.07×** / 0.97×) | 108.0 ms | **89.2 ms** (**1.39× / 1.21×**) | PASS |
| `blooddoom.wasm` | 5,144 B | 33.6 ms | 31.5 ms | **33.2 ms** (**1.01×** / 0.95×) | 40.8 ms | **33.4 ms** (**1.01× / 1.22×**) | PASS |
| `bloodquake.wasm` | 5,376 B | 13.7 ms | 14.5 ms | **13.2 ms** (**1.04× / 1.10×**) | 23.3 ms | **17.5 ms** (0.78× / **1.33×**) | PASS |
| `bloodywasm.wasm` | 6,280 B | 12.7 ms | 12.1 ms | **13.2 ms** (0.96× / 0.91×) | 12.1 ms | **10.4 ms** (**1.23× / 1.16×**) | PASS |
| `bloodpdf.wasm` | 16,584 B | 39.6 ms | 39.4 ms | **37.4 ms** (**1.06× / 1.05×**) | 47.7 ms | **39.1 ms** (**1.01× / 1.22×**) | PASS |
| `bloodkit.wasm` | 12,080 B | 24.0 ms | 25.3 ms | **26.5 ms** (0.91× / 0.95×) | 23.1 ms | **24.3 ms** (0.99× / 0.95×) | PASS |

### Wasmtime Runtime Speed (`wasmtime 52.0.1`, Cranelift)

| Binary | Sound `-O3` (Orig / Bin / **BWO**) | Sound vs Unopt / Bin | `-O3 -tnh` (Orig / Bin / **BWO**) | TNH vs Unopt / Bin | **PGO `-O3 -tnh`** (`Peak vs Unopt`) | Bit-Exact |
| --- | ---: | ---: | ---: | ---: | ---: | :---: |
| `bloodpsx.wasm` | 219.8 / 210.1 / **181.0 ms** | **1.21× / 1.16×** | 225.6 / 220.6 / **173.3 ms** | **1.30× / 1.27×** | **176.7 ms** (**1.26×**) | PASS |
| `bloodquake.wasm` | 83.9 / 81.8 / **84.6 ms** | 0.99× / 0.97× | 88.9 / 82.5 / **83.5 ms** | **1.07×** / 0.99× | **89.7 ms** (`-O3 --pgo-use`, **1.13×**) | PASS |

### Steady-State V8 Runtime Speed (100% Sound `-O3`, Isolated Fresh V8 Process, Median of 5)

| Binary | Workload | Unoptimized | Binaryen `-O3` | BWO `-O3` | BWO `-Oz` | vs Unopt | vs Bin `-O3` | Bit-Exact |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | :---: |
| `bloodpsx.wasm` | 25 PSX frames (med/5) | 122.2 ms | 103.4 ms | **107.6 ms** | 120.7 ms | **1.14×** | 0.96× | PASS |
| `blooddoom.wasm` | 60 DOOM ticks (med/5) | 32.2 ms | 32.3 ms | **32.5 ms** | 32.8 ms | 0.99× | 0.99× | PASS |
| `bloodquake.wasm` | 30 Quake frames (med/5) | 13.7 ms | 14.1 ms | **14.7 ms** | 13.7 ms | 0.93× | 0.96× | PASS |
| `bloodywasm.wasm` | 300× `fac-rec(20)` (med/5) | 12.1 ms | 12.1 ms | **11.2 ms** | 12.3 ms | **1.08×** | **1.09×** | PASS |
| `bloodpdf.wasm` | 8 PDF renders (med/5) | 34.7 ms | 36.0 ms | **36.3 ms** | 34.9 ms | 0.96× | 0.99× | PASS |
| `bloodkit.wasm` | 20 shell pipes (med/5) | 24.0 ms | 22.6 ms | **20.6 ms** | 22.8 ms | **1.16×** | **1.10×** | PASS |

### Non-Blood 3-Compiler Corpus Benchmark (Rust + C + Zig vs Binaryen `wasm-opt version 134 -Oz --converge` — 3/3 RAW SWEEP!)

| Binary | Compiler | Original | Binaryen `-Oz --converge` | BWO `-Oz --converge` | Brotli-11 (Bin vs BWO) | Speedup | Validate |
| --- | --- | ---: | ---: | ---: | ---: | ---: | :---: |
| `rust-lz-crc.wasm` | `rustc 1.101.0` | 6,490 B | 2,930 B (-54.85%) | **2,823 B (-56.50%)** | 1,687 vs **1,601 B** | **4.5×** | PASS |
| `c-raster-dct.wasm` | C (`zig 0.17.1 cc`) | 3,177 B | 2,978 B (-6.26%) | **2,975 B (-6.36%)** | 1,244 vs **1,250 B** | **3.7×** | PASS |
| `zig-raytrace-sort.wasm` | `zig 0.17.1` | 4,435 B | 4,159 B (-6.22%) | **4,154 B (-6.34%)** | 1,813 vs **1,784 B** | **7.1×** | PASS |

### Non-Blood 3-Compiler Runtime Speed (V8 & `wasmtime 52.0.1`)

| Binary | V8 Orig | V8 Bin `-O3` | V8 BWO `-O3` (`vs Orig`) | V8 Bin `-O3 -tnh` | V8 BWO `-O3 -tnh` (`vs Orig`) | Wasmtime Orig → BWO `-O3` | Bit-Exact |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | :---: |
| `rust-lz-crc.wasm` | 22.7 ms | 21.3 ms | **22.0 ms (1.03×)** | 23.8 ms | **22.0 ms (1.03×)** | 63.1 → **68.9 ms** | PASS |
| `c-raster-dct.wasm` | 18.8 ms | 18.1 ms | **19.0 ms (0.99×)** | 18.0 ms | **18.6 ms (1.01×)** | 72.2 → **71.8 ms** | PASS |
| `zig-raytrace-sort.wasm` | 11.5 ms | 10.8 ms | **10.8 ms (1.07×)** | 10.7 ms | **12.7 ms (0.91×)** | 59.4 → **57.2 ms** | PASS |
<!-- BENCHMARKS_END -->

---

## Release Binary Sizes

Built with `./scripts/build.sh` (`blood` v0.0.25, `--release`, LTO full; Wasm artifact is dogfood self-optimized with `-Oz --converge` from `702.6 KiB` raw, landing at **`629.0 KiB`** — **`5.9 KB`** under the `650 KB` budget; `.bwasm`-packed Wasm compresses to **`199.0 KiB` Brotli-11 / `225.1 KiB` Gzip-9**!):

<!-- RELEASE_SIZES_START -->
| Artifact | Raw | `gzip -9` | `brotli -11` | Notes |
| --- | ---: | ---: | ---: | --- |
| `dist/bloodywasm-optimizer` | 1,308,993 B (1,278.3 KiB) | 606,143 B (591.9 KiB) | 463,208 B (452.4 KiB) | Native CLI binary (`--opt 3 --lto full`) |
| `dist/bloodywasm-optimizer.wasm` | **644,111 B (629.0 KiB)** | **266,060 B (259.8 KiB)** | **219,724 B (214.6 KiB)** | **0 host imports**, `caps: []`, 0 `unsafe`, dogfood self-optimized (`-75.3 KB`; `.bwasm`: `199.0 KiB` br11 / `225.1 KiB` gz9) |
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
| **Suffix-Array + Kasai LCP Outlining (Brotli-Guarded)** | Iterative O(N log N) Prefix-Doubling Suffix Array + Kasai LCP arbitrary-length outlining (exact & 1..2 const-wildcard, mixing straight-line + closed `Block`/`If..Else` subtrees) with Brotli-11 entropy guards on `>=128`-indexed gadgets plus parameterized trap-guard factoring (`mod_outline.blood`, `-Os`/`-Oz`) |
| **Mega-Function Decomposition & Static Wu & Larus Splitting** | Breaks through V8 Turboshaft's inlining & register-spill cliffs in `-O3` without PGO: statically outlines cold trap/setup `If(Empty)` arms (`>= 16`/`>= 40` ops) AND extracts self-contained hot inner `Block/Loop` kernels (`40..900` ops, `<= 8` live-ins, `<= 1` live-out, zero `$sp` mutation) into compact helper functions while preserving `pgo_id` (`mod_mega_split.blood`) |
| **Meta BOLT `SplitFunctions v2` Hot/Cold Splitting** | Extracts cold `If { Empty } <>=10 ops ending in Unreachable>` blocks AND (under `BPGO v2`) 0-hit non-trapping cold arms (`taken == 0`, `not_taken >= 100`) into cold tail helpers before inlining (`mod_hot_cold.blood`, `-O2`/`-O3`), keeping hot callers compact & register-light for TurboFan/Cranelift |
| **Global Constant Propagation** | Converts unwritten internal mutable globals to immutable, inlines constant globals at every `global.get`, and eliminates dead internal globals |
| **JIT-Aware Register-Pressure & Tier-Up Cost Model** | Zero-allocation O(N) `FuncJitProfile` analyzer (`jit_cost.blood`) guarding inlining, cloning, polymorphic ICP, hot/cold splitting, `br_table` peeling, and loop unrolling/vectorization against V8 TurboFan tier-up cliffs and Cranelift register-spill ceilings |
| **Function Inlining & DAE** | JIT-cost-gated speed- and size-aware inlining (unlocking hot-loop inlining in `-O3`, locality-preserving single-caller inlining in `-Os`/`-Oz` with fresh-local zero-init elision) with zero-overhead argument substitution, plus Dead Argument Elimination (DAE), unused-return stripping, and constant-argument propagation |
| **Active Data Segment Packing** | Strips leading/trailing zeros, splits long zero runs, and coalesces adjacent active data segments while strictly preserving instantiation bounds semantics |
| **Meta BOLT `HFSort+`/`C3`, 4-Gram Jaccard TSP & Adjacent Local Alignment** | Profile-guided BOLT `HFSort+` (`--pgo-use`) and static loop-depth-weighted `HFSort/C3` call-chain layout (`-O2`/`-O3`), plus frozen `[0..128)` 1-byte LEB128 hot prefix + **4-gram opcode-shingle Jaccard greedy TSP clustering** and **Adjacent Local-Index Alignment** (linear-greedy permutation aligning local slots of neighbor functions for longer LZ77/Brotli back-references) (`mod_wire_cluster.blood`, `-Os`/`-Oz`/`--optimize-for-wire`) |
| **Lossless `.bwasm` Columnar Wire Codec (`BWASM\x01`, `--pack-wire`/`--unpack-wire`)** | Splits Wasm `Code` section instructions into **16 homogeneous parallel byte/LEB128 streams** (opcodes, `local.get`/`set`/`tee` deltas, `call` indices, `br`/`br_if` depths, `i32`/`i64` varints, `memarg` flags/offsets, `f32`/`f64`/`v128`, `blocktype`, etc.) — achieving **`-13.38%` Brotli-11** & **`-22.67%` Gzip-9** smaller wire transfer than Binaryen `134` with 100% SHA-256 bit-exact lossless round-trip (`wire_pack.blood` + `~1.3 KB` minified pure-JS `bloodywasm-optimizer/unpack`) |

### Function-Body & Instruction Passes (`core/src/passes_func.blood`, `fn_*.blood`)
| Pass | Description |
|---|---|
| **Google Souper `KnownBits`, Monotonic BCE, `DemandedBits`, SCEV & BPGO v2** | Dual-mask carry-chain `KnownBits`, dominating `BrIf` guard refinement, **KnownBits-aligned monotonic bounds-check collapse** (folding consecutive `(idx|k) >= len` trap chains into one strictest check without `-tnh`), signed→unsigned `div_s`/`rem_s` lowering, backward `DemandedBits`, **100%-sound `{init, +, 1}` SCEV loop bounds-check versioning**, sparse & BPGO v2 Top-1..2 `br_table` peeling, and `If/Else` hot-fallthrough canonicalization (`fn_souper.blood`) |
| **Cranelift Acyclic E-Graph (`aegraph`) Superoptimizer** | Single-pass flat-arena hash-consed acyclic E-Graph (zero union-find, zero recursion) performing order-independent distributive factoring, associative constant reassociation, rotate synthesis, dominator-scoped GVN/CSE, and dual-cost extraction: encoded Wasm bytes (`-Os`/`-Oz`) vs `latency × loop_depth` (`-O2`/`-O3`) (`fn_aegraph.blood`) |
| **Opt-In Trap Annihilation (`--traps-never-happen`)** | Opt-in aggressive speed pass (`fn_tnh.blood`, disabled by default) performing whole-module noreturn trap-function detection, O(N) backward `always_traps` analysis, `BrIf`/`If` trap-branch annihilation, and dead `.len` load drop peeling |
| **Post-Link Wasm Mem2Reg, In-Loop Frame Hoisting & BOLT `ShrinkWrapping`** | Structurally detects LLVM/Blood `$__stack_pointer` frames (pre- AND post-inline in `-O3`), promotes non-escaping slots (`i32`/`i64`/`f32`/`f64`/`v128`) to Wasm locals, **hoists balanced in-loop `$sp -= K ... $sp += K` sub-frames once into the caller's entry frame**, elides unused prologues/epilogues, and shrink-wraps cold-branch `$sp` frames (`fn_mem2reg.blood`) |
| **Known-Bits BCE, Unaligned LE Collapse & 3/4-Byte Fusion** | Known-bits & dominating unsigned BCE, **Wasm little-endian unaligned 2B/4B load collapse** (`if (ptr & 3 == 0) load32 else 4× load8` → single `align=0` wide load), cross-local `i64`→`i32` address narrowing, 16-byte unrolled coalescing, 4-GiB-safe 4× LE load/store fusion, and 3-byte RGB+alpha fusion (`fn_bce_fusion.blood`) |
| **SIMD128 v3, 4× 64 B `memchr`, Small-Loop Unroll & `memory.copy`/`fill`** | **100%-sound SIMD128 Auto-Vectorizer v3** (`i32x4`/`f32x4`/`i8x16` maps, `v128.bitselect`, `i32x4.dot_i16x8_s`, `i8x16.swizzle`, dual-accum reductions, 16 B `memcmp`), **4× unrolled 64 B/iter page-guarded SIMD `memchr`**, **2..4 constant-trip full loop unrolling with constant IV specialization**, counted byte/halfword **`memory.copy`/`memory.fill` idiom lowering**, Meta BOLT `LoopInversion`, and versioned loop unswitching (`fn_loop_opt.blood`) |
| **Opt-In Relaxed SIMD FMA & Swizzle (`--enable-relaxed-simd`)** | Strictly opt-in pass (`fn_relaxed_simd.blood`, flag `0x2000`) fusing `f32x4`/`f64x2` `mul`+`add`/`sub` (including memory-backed `v128.load` & splat 3rd operands) into `relaxed_madd`/`relaxed_nmadd`, `relaxed_min`/`relaxed_max`, and safe 16-lane LUTs into `i8x16.relaxed_swizzle` |
| **Bottom-Up Isomorphic Tree SLP Vectorizer** | Bundles 2-lane (`i64x2`/`f64x2`, stride 8 B) & 4-lane (`i32x4`/`f32x4`, stride 4 B) contiguous scalar stores → isomorphic pure ALU trees → `v128.load`/splat/`v128.const` packs with `fn_alias.blood` non-aliasing + 64 KiB page-safe exact-trap guards & `jit_cost` pressure gating (`fn_slp.blood`) |
| **Structured-CFG MemorySSA, `LICM-Mem2Reg`, SIMD Splat Hoist & Wire `align=0`** | Sound Disjoint Base+Offset Alias Analysis (`fn_alias.blood`), `GlobalEffects`-aware dominator-tree STLF/RLE/DSE across `Block`/`If`/`Else`/`Loop` diamonds, JIT-gated **`LICM-Mem2Reg`** (loop-invariant load hoisting + RMW memory accumulator promotion), **loop-invariant SIMD `*.splat`/`v128.const` hoisting**, and wire-mode `memarg.align = 0` under `--optimize-for-wire` (`fn_gvn_licm.blood`) |
| **Cranelift `div_const`, `PickLoadSigns` & ISLE Peepholes** | Zero-local Cranelift `div_u` magic-number lowering, `PickLoadSigns` & reinterpret load/store folding, ISLE select/clz/ctz/shift rules, and spec-exact i32/i64/f32/f64 algebraic & constant folding (`fn_peephole.blood`) |
| **Dead Code & Vacuum** | Unreachable tail pruning after unconditional transfers, pure `drop` elimination, `nop` & empty block/loop/else cleanup |
| **Binaryen `CodeFolding`, Prefix Hoisting, `br_table` & `CMOV`** | Common `if/else` prefix hoisting, structured `If/Else` & named `Block` merge-tail hoisting, constant-index `br_table` folding & `local.tee` constant-tag jump-threading, zero-cost read-only zero-local hoisting (`f64`/`f32`/`v128` 0.0), BOLT `CMOVConversion` (`If`→`Select`), dead-`else` unwrapping, trampoline block forwarding, and duplicate terminating-tail code folding (`fn_cfg.blood`) |
| **Wasm 1.0 MVP Tail-Recursion-to-Loop Elimination (TRE)** | Eliminates direct self-tail-recursion AND pure associative/commutative integer accumulator recursion (`i32`/`i64` `add`/`mul`/`and`/`or`/`xor`) into Wasm 1.0 MVP `loop`s with zero stack growth (no `--enable-tail-call` required!) (`fn_tre.blood`) |
| **Wasm 2.0 Tail-Call Lowering** | Lowers tail-position `call`/`call_indirect` into `return_call`/`return_call_indirect` under `--enable-tail-call` with exact signature verification (`fn_tailcall.blood`) |
| **Local Optimization, Zipper `local.tee` & Fixed-Point Loop DSE** | Binaryen SFA speculative `CodePushing` + Zipper multi-use `local.tee` sinking, fold-on-demand `f32`/`f64`/int constant & `BrIf` copy propagation, 256-bit redundant zero-init removal, **exact iterative fixed-point 128-bit backward loop liveness DSE**, loop-aware `must_init` coalescing, and frequency-descending local packing (`fn_locals.blood`) |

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
npx bloodywasm-optimizer input.wasm -Oz --converge --optimize-for-wire -o output.wasm
npx bloodywasm-optimizer input.wasm -Oz --converge --optimize-for-wire --pack-wire -o output.bwasm
npx bloodywasm-optimizer output.bwasm --unpack-wire -o restored.wasm
npx bloodywasm-optimizer input.wasm -O3 --traps-never-happen --enable-relaxed-simd --stats -o output.wasm

# Zero-Import Auto-PGO workflow (instrument -> run workload -> optimize with profile)
npx bloodywasm-optimizer input.wasm --pgo-instrument -o app.pgo-inst.wasm
# ...run app.pgo-inst.wasm in V8/Browser/Wasmtime, dump __bwo_pgo_ptr()/__bwo_pgo_len() to app.bwo-pgo...
npx bloodywasm-optimizer input.wasm -O3 --traps-never-happen --pgo-use app.bwo-pgo -o app.pgo.wasm

# Or install the ESM + TypeScript SDK (includes standalone ~1.3 KB pure-JS .bwasm unpacker)
npm i bloodywasm-optimizer
```

```js
import { readFileSync, writeFileSync } from 'node:fs';
import { createOptimizer, optimizeWasm, packWire, readPgoProfile } from 'bloodywasm-optimizer';
import { unpackWire } from 'bloodywasm-optimizer/unpack'; // Standalone zero-Wasm (~1.3 KB minified) client unpacker!

const input = readFileSync('app.wasm');

// 1. One-shot size + wire optimization (auto-loads bundled zero-import bloodywasm-optimizer.wasm)
const result = await optimizeWasm(input, {
  level: 'Oz',
  converge: true,
  optimizeForWire: true,
  enableTailCall: false,
  enableRelaxedSimd: false,
  stripDebug: true,
  stripProducers: true,
});

console.log(
  `Optimized ${result.originalSize} -> ${result.optimizedSize} bytes ` +
    `(-${result.savedPercent.toFixed(2)}%) in ${result.elapsedMs.toFixed(1)} ms`
);
writeFileSync('app.opt.wasm', result.bytes);

// 2. Track B: Pack to lossless .bwasm for -13.4% Brotli / -22.7% Gzip CDN delivery, unpack in browser with 0 Wasm!
const packed = await packWire(result.bytes);
writeFileSync('app.opt.bwasm', packed);
// In your browser/Edge app (imports ONLY 'bloodywasm-optimizer/unpack', 0 Wasm, 0 deps):
const restoredWasm = unpackWire(packed); // SHA-256 bit-identical to result.bytes!
const { instance: appInstance } = await WebAssembly.instantiate(restoredWasm, {});

// 3. Zero-Import Auto-PGO (instrument -> train in V8 -> capture BPGO -> re-optimize)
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
# Track A: Optimize for smallest raw & Brotli/Gzip wire size (pure valid .wasm, 0 decoder needed)
bloodywasm-optimizer input.wasm -Oz --converge --optimize-for-wire -o output.wasm

# Track B: Pack to lossless .bwasm columnar wire container (-13.4% Brotli-11 / -22.7% Gzip-9 vs Binaryen)
bloodywasm-optimizer input.wasm -Oz --converge --optimize-for-wire --pack-wire -o output.bwasm
bloodywasm-optimizer output.bwasm --unpack-wire -o restored.wasm

# Optimize for maximum speed with Zero-Import Auto-PGO (--pgo-instrument / --pgo-use)
bloodywasm-optimizer input.wasm --pgo-instrument -o app.pgo-inst.wasm
bloodywasm-optimizer input.wasm -O3 --traps-never-happen --pgo-use app.bwo-pgo -o app.pgo.wasm

# Optimize for maximum speed with opt-in trap annihilation (--traps-never-happen)
bloodywasm-optimizer input.wasm -O3 --traps-never-happen -o output.wasm

# Optimize for maximum runtime speed with Wasm 2.0 tail calls & opt-in Relaxed SIMD FMA
bloodywasm-optimizer input.wasm -O3 --enable-tail-call --enable-relaxed-simd -o output.wasm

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
| **1. Structural Validation (`wasm-tools validate`)** | 5,580 W3C spec + 4,173 new-seed fuzzed + 43 E2E/self-host + 57 bench/PGO (`65,473` cumulative) | **65,473 / 65,473 PASS** |
| **2. W3C WebAssembly 1.0 Spec Suite + `.bwasm` Round-Trip** | All 6 levels (`-O1`..`--converge`) in V8 exact-bit + `bloodywasm` (`-17.04%` record) + **953/953 `.bwasm` 3× SHA-256 bit-exact** | **102,876 / 102,876 PASS** |
| **3. `wasm-tools smith` Differential Fuzzer** | **19,931** cumulative unique random valid `.wasm` (`1,391` new-seed `20261616` in v16.0, `O3`/`Oz`/`TNH`, V8 + Wasmtime 52, `-87.91%` size) | **0 failures across 19,931 modules** |
| **4. Blood E2E, Rust/C/Zig & Quad-Mode `bloodpdf` Dogfood** | 6/6 Blood E2E + `BPGO v2` + 3/3 Rust/C/Zig + live `bloodpdf.wasm` (`-Oz`, `-O3 -tnh`, `-O3 --pgo-use`, `-O3 -tnh --pgo-use`) | **56/56 PASS on ALL 4 modes** |
| **5. Head-to-Head vs Binaryen `134` (Raw + Wire + Speed)** | 6 Blood + 3 Rust/C/Zig + Track A/B Wire + `BPGO v2` (`-Oz`, `-O3`, `-O3 -tnh`, V8 & Wasmtime) | **9/9 Raw (-280.5 KB) · `.bwasm` -13.4% Br11 / -22.7% Gz9 · 8.4× CLI** |
| **6. Determinism, Self-Hosting & Hygiene** | Native === Wasm === `npx` SHA-256 (36/36), dogfood self-opt `629.0 KiB < 650 KB` (`-75.3 KB`), 0 imports, `caps: []`, 0 `unsafe` | **89/89 Blood · 17/17 SDK/CLI · 0 lint** |

```sh
# Zero-dependency JS/TS SDK, Track B .bwasm, E2E Auto-PGO & npx CLI tests (0 imports, trap recovery, SHA-256 parity)
node sdk/js/test.mjs

# Track A (--optimize-for-wire) & Track B (.bwasm) wire compression benchmark + 953/953 W3C spec round-trip
node scripts/bench-wire-compression.mjs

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
