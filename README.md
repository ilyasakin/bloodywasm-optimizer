<p align="center">
  <img src="assets/banner.png" alt="bloodywasm-optimizer — Zero-Import WebAssembly Binary Optimizer" width="100%" />
</p>

<p align="center">
  <a href="https://ilyasakin.dev/bloodywasm-optimizer/"><img src="https://img.shields.io/badge/Live%20Studio-ilyasakin.dev%2Fbloodywasm--optimizer-e5192e?style=for-the-badge" alt="Live Studio" /></a>
  <a href="https://www.npmjs.com/package/bloodywasm-optimizer"><img src="https://img.shields.io/npm/v/bloodywasm-optimizer?style=for-the-badge&logo=npm&color=cb3837" alt="npm" /></a>
  <a href="https://pypi.org/project/bloodywasm-optimizer/"><img src="https://img.shields.io/pypi/v/bloodywasm-optimizer?style=for-the-badge&logo=pypi&logoColor=white&color=3775a9" alt="PyPI" /></a>
  <a href="https://www.nuget.org/packages/BloodyWasmOptimizer"><img src="https://img.shields.io/nuget/v/BloodyWasmOptimizer?style=for-the-badge&logo=nuget&color=004880" alt="NuGet" /></a>
  <a href="https://github.com/ilyasakin/homebrew-tap"><img src="https://img.shields.io/badge/Homebrew-bloodywasm--optimizer-fbb040?style=for-the-badge&logo=homebrew&logoColor=white" alt="Homebrew" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-0f172a?style=for-the-badge" alt="MIT License" /></a>
</p>

# bloodywasm-optimizer

A deterministic WebAssembly binary optimizer, SIMD128 auto-vectorizer, and columnar wire packer written in pure [Blood](https://blood-lang.org) (`caps: []`, zero `unsafe`, **0 WebAssembly host imports**).

It compiles from a single codebase into a native `wasm-opt`-compatible CLI (`1.33 MiB`) and a self-hosted `634.2 KiB` (`223.3 KiB` Brotli) `.wasm` library that produces byte-for-byte identical SHA-256 output across macOS CLI, Node.js, browsers, Cloudflare Workers, Python, and .NET.

> **Try it in your browser (client-side, no uploads):** **[ilyasakin.dev/bloodywasm-optimizer](https://ilyasakin.dev/bloodywasm-optimizer/)**

---

## Summary vs Binaryen `wasm-opt`

| Metric | `bloodywasm-optimizer` v2.0.0 | Binaryen `wasm-opt` 134 |
| --- | --- | --- |
| **Artifact Footprint** | `634.2 KiB` Wasm (`223.3 KiB` Br11) / `1.33 MiB` Native CLI | Multi-MB C++ binary / Emscripten Wasm build |
| **Host Attack Surface** | `caps: []`, 0 `unsafe`, **0 Wasm host imports** | C++ codebase with Emscripten/host runtime |
| **Optimize Speed (`-Oz --converge`, 6 binaries)** | **3,288 ms** (`8.7×` faster) | 28,527 ms |
| **Raw Output Size (`-Oz --converge`, 9 binaries)** | **6,055,410 B** (`-281.8 KB` smaller across 9/9 binaries) | 6,337,242 B |
| **Wire Size (`--optimize-for-wire`, 6 binaries)** | **1,916,086 B** Br11 / **2,475,627 B** Gz9 (`-30.6` / `-68.7 KB`) | 1,946,689 B Br11 / 2,544,354 B Gz9 |
| **Columnar Wire (`.bwasm`, 6 binaries)** | **1,698,456 B** Br11 / **1,996,493 B** Gz9 (`-12.75%` / `-21.53%`) | — (standard `.wasm` only) |
| **Auto-SIMD128 (8 scalar C kernels, V8)** | **4.33×** geomean vs scalar (`+59` SIMD ops) | 1.09× geomean (`+0` SIMD ops) |
| **Determinism** | Byte-for-byte identical SHA-256 across CLI, Wasm, and SDKs | Deterministic per platform |

---

## Install & Quick Start

```sh
npx bloodywasm-optimizer input.wasm -Oz --converge -o output.wasm   # Zero-install CLI (bundled Wasm)
npm i bloodywasm-optimizer                                           # JavaScript / TypeScript SDK
pip install bloodywasm-optimizer                                     # Python 3.10+ SDK
dotnet add package BloodyWasmOptimizer                               # .NET 6+ SDK (NuGet)
brew install ilyasakin/tap/bloodywasm-optimizer                      # Native CLI (macOS arm64)
```

### JavaScript / TypeScript

```js
import { readFileSync, writeFileSync } from 'node:fs';
import { optimizeWasm } from 'bloodywasm-optimizer';

const input = readFileSync('app.wasm');
const result = await optimizeWasm(input, {
  level: 'Oz',
  converge: true,
  optimizeForWire: true,
  stripDebug: true,
  stripProducers: true,
});

writeFileSync('app.opt.wasm', result.bytes);
console.log(
  `${result.originalSize} -> ${result.optimizedSize} B (-${result.savedPercent.toFixed(2)}%) in ${result.elapsedMs.toFixed(1)} ms`
);
```

### Native CLI

```sh
# Size and wire optimization (standard .wasm)
bloodywasm-optimizer input.wasm -Oz --converge --optimize-for-wire -o output.wasm

# Runtime speed optimization (default sound -O3, or opt-in --traps-never-happen)
bloodywasm-optimizer input.wasm -O3 -o output.wasm
bloodywasm-optimizer input.wasm -O3 --traps-never-happen --enable-relaxed-simd -o output.wasm

# Inspect sections and emit WAT summary as JSON
bloodywasm-optimizer input.wasm --inspect --wat --json
```

<details>
<summary><strong>Python, .NET / C#, .bwasm wire codec, Zero-Import Auto-PGO &amp; Edge/Browser examples</strong></summary>

#### Python

```python
from pathlib import Path
import bloodywasm_optimizer as bwo

raw = Path("app.wasm").read_bytes()
result = bwo.optimize(raw, level="Oz", converge=True)
Path("app.opt.wasm").write_bytes(result.wasm)
```

#### .NET / C#

```csharp
using BloodyWasmOptimizer;

using var optimizer = new WasmOptimizer();
var result = optimizer.Optimize(File.ReadAllBytes("app.wasm"), new OptimizeOptions
{
    Level = OptimizationLevel.Oz,
    Converge = true,
});
File.WriteAllBytes("app.opt.wasm", result.Wasm);
```

#### Columnar `.bwasm` Wire Packing & Pure-JS Browser Unpacker

`.bwasm` (`BWASM\x01`) splits the WebAssembly `Code` section into 16 parallel byte/LEB128 streams so HTTP Brotli/Gzip achieves higher compression. `bloodywasm-optimizer/unpack` is a standalone ~1.3 KiB minified JS module with zero dependencies and zero Wasm runtime requirement.

```sh
bloodywasm-optimizer input.wasm -Oz --converge --optimize-for-wire --pack-wire -o app.bwasm
bloodywasm-optimizer app.bwasm --unpack-wire -o restored.wasm
```

```js
import { unpackWire } from 'bloodywasm-optimizer/unpack';

const packed = new Uint8Array(await (await fetch('/app.bwasm')).arrayBuffer());
const wasmBytes = unpackWire(packed); // SHA-256 identical to the original .wasm
const { instance } = await WebAssembly.instantiate(wasmBytes, {});
```

#### Zero-Import Auto-PGO (`BPGO v2`)

Instrumentation stores counters in private Wasm globals and exports `__bwo_pgo_ptr()` / `__bwo_pgo_len()` with zero host imports:

```js
import { createOptimizer, readPgoProfile } from 'bloodywasm-optimizer';

const opt = await createOptimizer();
const instrumented = opt.optimize(input, { level: 'O3', pgoInstrument: true });
const { instance } = await WebAssembly.instantiate(instrumented.bytes, {});
instance.exports.run?.();

const pgoProfile = readPgoProfile(instance);
const optimized = opt.optimize(input, { level: 'O3', pgoProfile });
opt.dispose();
```

</details>

---

## Benchmarks

All benchmarks compare `bloodywasm-optimizer` v2.0.0 against Binaryen `wasm-opt` version 134 on darwin arm64 (Apple Silicon), Node v24 (V8), and `wasmtime` 52.0.1 (Cranelift). Every optimized output is validated with `wasm-tools validate` and checked for bit-exact output against the unoptimized module.

### Methodology & Notes

- **Corpus:** 6 Blood production binaries (`bloodpsx`, `blooddoom`, `bloodquake`, `bloodywasm`, `bloodpdf`, `bloodkit`), 3 non-Blood binaries compiled with `rustc 1.101.0`, C (`zig 0.17.1 cc`), and `zig 0.17.1`, and 8 pure-scalar C compute kernels (`zig cc -O2 -mno-simd128`).
- **`bloodpdf.wasm` baseline:** The input `bloodpdf.wasm` is already pre-optimized in its own build pipeline, so Binaryen `-Oz` expands it slightly (+5.88%) while `bloodywasm-optimizer` keeps it flat (-0.00%).
- **Soundness:** Default `-O3` and `-Oz` preserve exact WebAssembly trap and IEEE-754 semantics. `--traps-never-happen` (`-tnh`) and `--enable-relaxed-simd` are opt-in flags shown in separate columns/tables.
- **Known trade-offs:** In V8 steady-state sound `-O3`, Binaryen remains faster on `bloodpsx`, `bloodpdf`, `bloodkit`, and `rust-lz-crc`. In Wasmtime on the 3 small non-Blood kernels and in V8 `-O3 -tnh --pgo-use` on `bloodkit`, unoptimized or Binaryen builds currently run faster.

<!-- BENCHMARKS_START -->
### Size & Optimize Time (`-Oz --converge`, 6 Blood Binaries)

| Binary | Original | Binaryen `-Oz --converge` | `bloodywasm-optimizer` `-Oz --converge` | Brotli-11 (Bin / BWO) | Bin Time | BWO CLI | Speedup |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `bloodpsx.wasm` | 422,785 B | 376,201 B (-11.02%) | 360,723 B (-14.68%) | 104,597 / 102,702 B | 2,327 ms | 244 ms | 9.5× |
| `blooddoom.wasm` | 569,969 B | 509,013 B (-10.69%) | 487,299 B (-14.50%) | 137,460 / 135,685 B | 3,328 ms | 498 ms | 6.7× |
| `bloodquake.wasm` | 760,302 B | 698,519 B (-8.13%) | 668,276 B (-12.10%) | 197,465 / 196,287 B | 3,490 ms | 459 ms | 7.6× |
| `bloodywasm.wasm` | 531,542 B | 473,900 B (-10.84%) | 458,239 B (-13.79%) | 105,432 / 103,852 B | 5,022 ms | 313 ms | 16.0× |
| `bloodpdf.wasm` | 1,655,714 B | 1,753,133 B (+5.88%) | 1,655,661 B (-0.00%) | 614,336 / 618,254 B | 3,032 ms | 499 ms | 6.1× |
| `bloodkit.wasm` | 2,534,355 B | 2,516,409 B (-0.71%) | 2,415,260 B (-4.70%) | 671,624 / 659,973 B | 11,329 ms | 1,275 ms | 8.9× |
| **Total** | **6,474,667 B** | **6,327,175 B (-2.28%)** | **6,045,458 B (-6.63%)** | **1,830,914 / 1,816,753 B** | **28,527 ms** | **3,288 ms** | **8.7×** |

### Wire Compression (`--optimize-for-wire` and `.bwasm`)

Track A (`--optimize-for-wire`) outputs standard `.wasm` requiring no client decoder. Track B (`--pack-wire`) outputs `.bwasm` unpacked client-side by `bloodywasm-optimizer/unpack`. Measured via `node scripts/bench-wire-compression.mjs` against current corpus binaries:

| Binary | Binaryen `-Oz` (Br11 / Gz9) | BWO `-Oz` (Br11 / Gz9) | Track A `--optimize-for-wire` (Br11 / Gz9) | Track B `.bwasm` (Br11 / Gz9) | `.bwasm` vs Bin (Br11 / Gz9) | JS Unpack |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `bloodpsx.wasm` | 104,597 / 135,736 B | 102,702 / 132,268 B | 102,512 / 131,802 B | 91,309 / 104,630 B | -12.70% / -22.92% | 4.0 ms |
| `blooddoom.wasm` | 137,460 / 183,779 B | 135,685 / 180,122 B | 134,697 / 176,912 B | 117,114 / 136,032 B | -14.80% / -25.98% | 5.0 ms |
| `bloodquake.wasm` | 197,465 / 253,642 B | 196,287 / 255,424 B | 193,536 / 253,923 B | 169,666 / 200,736 B | -14.08% / -20.86% | 6.8 ms |
| `bloodywasm.wasm` | 105,432 / 136,662 B | 103,852 / 131,652 B | 102,021 / 129,277 B | 93,862 / 111,869 B | -10.97% / -18.14% | 4.9 ms |
| `bloodpdf.wasm` | 730,111 / 893,495 B | 733,122 / 891,528 B | 732,503 / 892,179 B | 660,629 / 755,349 B | -9.52% / -15.46% | 19.2 ms |
| `bloodkit.wasm` | 671,624 / 941,040 B | 659,973 / 893,605 B | 650,817 / 891,534 B | 565,876 / 687,877 B | -15.75% / -26.90% | 24.2 ms |
| **Total** | **1,946,689 / 2,544,354 B** | **1,931,621 / 2,484,599 B** | **1,916,086 / 2,475,627 B** | **1,698,456 / 1,996,493 B** | **-12.75% / -21.53%** | **4.0–24.2 ms** |

### Automatic SIMD128 & SLP (`zig 0.17.1 cc -O2 -mno-simd128`)

8 scalar C compute kernels compiled with zero pre-existing SIMD instructions (`node scripts/bench-autosimd.mjs`):

| Kernel | Pattern | Added SIMD Ops (Bin / BWO) | V8 Scalar | V8 Bin `-O3` | V8 BWO `-O3` | V8 BWO `-O3` + Relaxed | Wasmtime (Scalar / BWO `-O3`) |
| --- | --- | :---: | ---: | ---: | ---: | ---: | ---: |
| `saxpy_f32` | `dst[i] = a*x[i] + y[i]` (`f32x4`) | +0 / +6 | 18.4 ms | 16.1 ms | 5.6 ms (3.29×) | 5.2 ms (3.56×) | 91.3 / 69.3 ms (1.32×) |
| `xor_add_u8` | `dst[i] = (a[i]^m) + b[i]` (`i8x16`) | +0 / +6 | 25.8 ms | 23.8 ms | 2.2 ms (11.48×) | 2.6 ms (9.87×) | 87.3 / 54.7 ms (1.60×) |
| `clamp_f32` | `clamp(x[i], lo, hi)` (`f32x4`) | +0 / +8 | 13.3 ms | 12.4 ms | 3.9 ms (3.42×) | 4.0 ms (3.33×) | 66.6 / 56.7 ms (1.18×) |
| `dot_i32` | `sum += a[i] * b[i]` (`i32x4`) | +0 / +9 | 19.6 ms | 14.6 ms | 8.9 ms (2.19×) | 8.8 ms (2.22×) | 67.8 / 59.8 ms (1.13×) |
| `dist_f32` | `sqrt(dx*dx + dy*dy)` (`f32x4`) | +0 / +11 | 17.8 ms | 17.0 ms | 5.5 ms (3.26×) | 5.6 ms (3.16×) | 75.7 / 62.5 ms (1.21×) |
| `memcmp_u8` | byte compare loop | +0 / +4 | 36.5 ms | 35.6 ms | 4.3 ms (8.49×) | 4.3 ms (8.49×) | 99.6 / 82.8 ms (1.20×) |
| `strlen_u8` | null-byte scan | +0 / +4 | 45.6 ms | 43.1 ms | 5.5 ms (8.28×) | 8.3 ms (5.50×) | 129.7 / 70.0 ms (1.85×) |
| `dot4_slp_f32` | 4-lane vec4 SLP + dot4 | +0 / +11 | 16.4 ms | 16.6 ms | 8.7 ms (1.89×) | 8.9 ms (1.84×) | 82.1 / 69.1 ms (1.19×) |
| **Geomean / Total** | — | **+0 / +59** | — | — | **4.33× vs scalar** (`3.97×` vs Bin) | — | **1.32× vs scalar** |

### Runtime Speed (V8 Steady-State, Median of 5, Fresh Process)

#### Default Sound `-O3`

| Binary | Workload | Unoptimized | Binaryen `-O3` | BWO `-O3` | BWO `-Oz` | vs Unopt | vs Bin `-O3` |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `bloodpsx.wasm` | 25 PSX frames | 278.4 ms | 136.4 ms | 175.3 ms | 200.7 ms | 1.59× | 0.78× |
| `blooddoom.wasm` | 60 DOOM ticks | 46.6 ms | 45.2 ms | 41.4 ms | 48.2 ms | 1.12× | 1.09× |
| `bloodquake.wasm` | 30 Quake frames | 13.3 ms | 12.9 ms | 12.7 ms | 13.3 ms | 1.05× | 1.02× |
| `bloodywasm.wasm` | 300× `fac-rec(20)` | 15.8 ms | 13.1 ms | 10.5 ms | 13.5 ms | 1.51× | 1.25× |
| `bloodpdf.wasm` | 8 PDF renders | 33.8 ms | 34.2 ms | 36.9 ms | 48.5 ms | 0.91× | 0.93× |
| `bloodkit.wasm` | 20 shell pipes | 31.9 ms | 21.9 ms | 29.9 ms | 26.3 ms | 1.07× | 0.73× |

#### Opt-In `-O3 --traps-never-happen`

| Binary | Workload | Unoptimized | Binaryen `-O3 -tnh` | BWO `-O3 -tnh` | vs Unopt | vs Bin `-O3 -tnh` |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| `bloodpsx.wasm` | 25 PSX frames | 278.4 ms | 189.2 ms | 159.6 ms | 1.74× | 1.19× |
| `blooddoom.wasm` | 60 DOOM ticks | 46.6 ms | 31.7 ms | 27.8 ms | 1.68× | 1.14× |
| `bloodquake.wasm` | 30 Quake frames | 13.3 ms | 13.5 ms | 12.8 ms | 1.04× | 1.06× |
| `bloodywasm.wasm` | 300× `fac-rec(20)` | 15.8 ms | 11.8 ms | 9.8 ms | 1.61× | 1.21× |
| `bloodpdf.wasm` | 8 PDF renders | 33.8 ms | 37.6 ms | 33.4 ms | 1.01× | 1.13× |
| `bloodkit.wasm` | 20 shell pipes | 31.9 ms | 25.1 ms | 25.6 ms | 1.25× | 0.98× |

#### Zero-Import Auto-PGO (`BPGO v2`, V8)

| Binary | Profile Size | Unoptimized | Bin `-O3` | BWO `-O3 --pgo-use` | Bin `-O3 -tnh` | BWO `-O3 -tnh --pgo-use` |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `bloodpsx.wasm` | 4,272 B | 132.9 ms | 122.8 ms | 111.4 ms (1.19×) | 113.2 ms | 86.7 ms (1.53×) |
| `blooddoom.wasm` | 5,144 B | 31.1 ms | 30.7 ms | 31.2 ms (1.00×) | 32.2 ms | 28.1 ms (1.11×) |
| `bloodquake.wasm` | 5,376 B | 13.9 ms | 13.4 ms | 13.1 ms (1.06×) | 15.1 ms | 12.0 ms (1.16×) |
| `bloodywasm.wasm` | 6,280 B | 15.9 ms | 12.6 ms | 10.2 ms (1.55×) | 16.4 ms | 10.2 ms (1.56×) |
| `bloodpdf.wasm` | 16,648 B | 41.7 ms | 40.4 ms | 41.3 ms (1.01×) | 33.0 ms | 32.9 ms (1.27×) |
| `bloodkit.wasm` | 12,080 B | 26.4 ms | 21.6 ms | 21.2 ms (1.24×) | 24.2 ms | 38.9 ms (0.68×) |

#### Wasmtime (`wasmtime 52.0.1`, Cranelift)

| Binary | Sound `-O3` (Orig / Bin / BWO) | `-O3 -tnh` (Orig / Bin / BWO) | PGO `-O3 -tnh` |
| --- | ---: | ---: | ---: |
| `bloodpsx.wasm` | 720.2 / 425.6 / 313.0 ms (2.30×) | 482.6 / 612.7 / 388.3 ms (1.24×) | 172.9 ms (1.27×) |
| `bloodquake.wasm` | 118.6 / 113.3 / 93.2 ms (1.27×) | 81.3 / 85.6 / 104.9 ms (0.78×) | 78.7 ms (1.03×) |

### Non-Blood Corpus (Rust, C, Zig)

| Binary | Compiler | Original | Bin `-Oz --converge` | BWO `-Oz --converge` | Brotli-11 (Bin / BWO) | V8 Orig / Bin / BWO `-O3` | Wasmtime Orig / BWO `-O3` |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `rust-lz-crc.wasm` | `rustc 1.101.0` | 6,490 B | 2,930 B (-54.85%) | 2,823 B (-56.50%) | 1,682 / 1,599 B | 24.4 / 22.5 / 29.6 ms | 64.8 / 84.7 ms |
| `c-raster-dct.wasm` | C (`zig 0.17.1 cc`) | 3,177 B | 2,978 B (-6.26%) | 2,975 B (-6.36%) | 1,244 / 1,250 B | 19.1 / 19.6 / 18.6 ms | 75.7 / 89.9 ms |
| `zig-raytrace-sort.wasm` | `zig 0.17.1` | 4,435 B | 4,159 B (-6.22%) | 4,154 B (-6.34%) | 1,813 / 1,784 B | 12.8 / 10.9 / 11.1 ms | 68.3 / 94.7 ms |
<!-- BENCHMARKS_END -->

---

## Release Artifact Sizes

Built with `./scripts/build.sh` (`blood` v0.0.25, `--release`, full LTO; the Wasm binary is self-optimized with `-Oz --converge` from `709.4 KiB` raw):

<!-- RELEASE_SIZES_START -->
| Artifact | Raw | `gzip -9` | `brotli -11` | Notes |
| --- | ---: | ---: | ---: | --- |
| `dist/bloodywasm-optimizer` | 1,358,593 B (1,326.8 KiB) | 630,278 B (615.5 KiB) | 481,970 B (470.7 KiB) | Native CLI binary (`arm64`, `--opt 3 --lto full`) |
| `dist/bloodywasm-optimizer.wasm` | 649,422 B (634.2 KiB) | 275,913 B (269.4 KiB) | 228,666 B (223.3 KiB) | 0 host imports, `caps: []`, 0 `unsafe` (`.bwasm`: 206.5 KiB Br11 / 233.7 KiB Gz9) |
<!-- RELEASE_SIZES_END -->

---

## Optimization Passes

All passes are iterative (explicit heap stacks, no unbounded recursion) and deterministic.

| Category | Passes |
| --- | --- |
| **Module Size & Structure** | Canonical minimal LEB128 encoding, custom/debug/producers section stripping, table-demanded reachability GC, type deduplication, exact and parameterized ICF, Brotli-guarded Suffix-Array + Kasai LCP outlining, active data segment packing, 4-gram Jaccard TSP function clustering, adjacent local-index alignment |
| **Interprocedural & Whole-Program** | `GUFA-Lite` + SCC `GlobalEffects`, interprocedural `KnownBits`/`ConstantRange` propagation, non-escaping static global scalarization, global constant propagation, closed-table and PGO polymorphic `call_indirect` devirtualization, read-only data constant folding, `sret` multi-value scalarization, post-link heap escape SRA, JIT-cost-gated inlining, partial inlining / fast-path splitting, hot/cold splitting, mega-function decomposition, dead argument elimination |
| **Scalar & Control-Flow** | Flat-arena acyclic E-Graph (`aegraph`) with dual byte/latency cost models, `KnownBits` / `ConstantRange` / backward `DemandedBits`, SCEV range-proven bounds-check elimination, `$__stack_pointer` Mem2Reg / in-loop frame hoisting / shrink-wrapping, disjoint base+offset alias analysis, dominator MemorySSA (STLF/RLE/DSE), `LICM-Mem2Reg` & reload-on-cold-call LICM, constant `div`/`rem` magic-number lowering, `PickLoadSigns`, `CodeFolding` & common prefix hoisting, `If`→`Select` lowering, `br_table` folding & peeling, Wasm 1.0 MVP tail-recursion-to-loop elimination (TRE), Wasm 2.0 tail-call lowering (`--enable-tail-call`), 128-bit fixed-point loop liveness DSE, local coalescing & frequency packing |
| **Vectorization & Loop Kernels** | General VPlan expression-DAG SIMD128 auto-vectorizer (`i8x16`/`i16x8`/`i32x4`/`i64x2`/`f32x4`/`f64x2`), bottom-up tree SLP + horizontal dot4/AXPY SLP, SIMD `memcmp`/`strlen`/`memchr`, counted `memory.copy`/`memory.fill` lowering, versioned invariant-range 4× loop unrolling, 2..4 constant-trip full unrolling, loop inversion, opt-in Relaxed SIMD FMA/swizzle (`--enable-relaxed-simd`) |
| **Wire Codec & Auto-PGO** | Lossless 16-stream `.bwasm` (`BWASM\x01`) columnar codec (`--pack-wire`/`--unpack-wire`), zero-import `BPGO v2` function/branch/`call_indirect`/`br_table` profiling (`--pgo-instrument`/`--pgo-use`) |

---

## Architecture

```mermaid
flowchart LR
  IN[".wasm bytes"] --> DEC["decode.blood\nMVP + SIMD + Ref"]
  DEC --> IR["ir.blood\nFlat-Arena IR"]
  IR --> PASS["Module & Function Passes\n(iterative, fixed-point)"]
  PASS --> ENC["encode.blood / wire_pack.blood\nCanonical LEB128 or .bwasm"]
  PASS --> TEL["report.blood + wat.blood\nPass JSON & WAT"]
  ENC --> OUT["Optimized .wasm / .bwasm\n(CLI === Wasm SHA-256)"]
```

| Package | Path | Capabilities | Role |
| --- | --- | --- | --- |
| Core Optimizer | `core/` | `caps: []` | Binary codec, flat-arena IR, passes, `.bwasm` wire codec, WAT & JSON telemetry (0 `unsafe`) |
| Wasm Library | `wasm/` | `caps: []` | Zero-import WebAssembly ABI (`dist/bloodywasm-optimizer.wasm`, 0 `unsafe`, 0 host imports) |
| Native CLI | `cli/` | `[.Stdio, .Env, .Fs]` | `wasm-opt`-compatible native binary (`dist/bloodywasm-optimizer`) |
| Official SDKs | `sdk/{js,python,dotnet}/` | Zero-import Wasm | [npm](sdk/js/README.md) · [PyPI](sdk/python/README.md) · [NuGet](sdk/dotnet/BloodyWasmOptimizer/README.md) |
| Web Studio | `web/` | Browser Wasm | Client-side optimizer studio ([ilyasakin.dev/bloodywasm-optimizer](https://ilyasakin.dev/bloodywasm-optimizer/)) |
| Security Policy | [`SECURITY.md`](SECURITY.md) | — | Capability guarantees, opt-in flag boundaries, vulnerability reporting |

---

## Verification

| Check | Coverage | Result |
| --- | --- | --- |
| Unit tests & lint | `blood check && blood test && blood lint` | 95/95 pass, 0 lint findings |
| Structural validation | `wasm-tools validate` across spec, fuzz, E2E, PGO, and benchmarks | 73,885 / 73,885 pass |
| W3C Wasm 1.0 Spec Suite | `-O1`..`--converge` in V8 & `bloodywasm` + `.bwasm` 3-way round-trip (953 modules) | 102,876 / 102,876 pass |
| Differential fuzzing | `wasm-tools smith` random valid modules across V8 & Wasmtime 52 (`-O3`, `-Oz`, `-tnh`) | 22,735 modules, 0 failures |
| SDK & E2E suites | JS/TS (17/17), .NET (16/16), Python (7/7), 6 Blood + 3 Rust/C/Zig binaries, `bloodpdf` (58/58 across 4 modes) | 100% pass, CLI === Wasm SHA-256 |

```sh
node sdk/js/test.mjs                    # JS/TS SDK, .bwasm unpacker, Auto-PGO & npx CLI
node scripts/test-spec.mjs              # W3C WebAssembly 1.0 Spec differential suite
node scripts/test-e2e.mjs               # 6-binary E2E, self-hosting & repo hygiene
node scripts/fuzz-wasm-smith.mjs        # wasm-tools smith differential fuzzer
node scripts/bench-autosimd.mjs         # Auto-SIMD128 benchmark vs Binaryen
node scripts/bench-vs-binaryen.mjs      # Size & runtime benchmark vs Binaryen
node scripts/bench-wire-compression.mjs # Track A & Track B (.bwasm) wire benchmark
node scripts/bench-pgo.mjs              # Zero-import BPGO v2 benchmark
node scripts/bench-non-blood.mjs        # Rust, C & Zig corpus benchmark
```

---

## Build from Source

Requires [Blood](https://blood-lang.org) `v0.0.25`, Node.js 20+, and `wasm-ld`.

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood check && blood test && blood lint
./scripts/build.sh
python3 -m http.server 8080 --directory web   # Run Web Studio locally
```

---

## License

[MIT License](LICENSE) © 2026 İlyas Akın
