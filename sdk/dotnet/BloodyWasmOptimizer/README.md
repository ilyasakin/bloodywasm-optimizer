# `BloodyWasmOptimizer` — Pure-Blood Zero-Import WebAssembly Binary Optimizer for .NET

Idiomatic .NET SDK (`net6.0+`, compatible with .NET 6/7/8/9/10) embedding `bloodywasm-optimizer.wasm` — a pure-Blood (`caps: []`, zero `unsafe`), **0-host-import** WebAssembly binary optimizer powered by Wasmtime.

- **4.33× Auto-SIMD128 geomean vs scalar (`3.97×` vs Binaryen `134 -O3`, up to `11.48×`)** + **9/9 Universal Raw Sweep (`-281.8 KB` raw)** across Blood, Rust, C & Zig at **`8.7×` faster CLI speed**
- **Full v2.0.0 options**: `OptimizeForWire`, `EnableTailCall`, `TrapsNeverHappen`, `EnableRelaxedSimd`
- **Zero host imports by construction**: `HostImportCount == 0` — zero network, zero filesystem, safe for untrusted `.wasm` binaries
- **100% SHA-256 bit-identical determinism** across .NET, Node.js, Python, Browser Wasm, and Native CLI
- **Self-contained NuGet package** with embedded `bloodywasm-optimizer.wasm`, pass-by-pass JSON telemetry, and WAT disassembly

## Installation

```sh
dotnet add package BloodyWasmOptimizer
```

## Quick Start

```csharp
using BloodyWasmOptimizer;

using var optimizer = new WasmOptimizer();

var input = File.ReadAllBytes("app.wasm");
var result = optimizer.Optimize(input, new OptimizeOptions
{
    Level = OptimizationLevel.Oz,
    Converge = true,
    StripDebug = true,
    StripProducers = true,
    EmitWat = false,
});

File.WriteAllBytes("app.opt.wasm", result.Wasm);
Console.WriteLine(
    $"Optimized {result.OriginalBytes:N0} -> {result.OptimizedBytes:N0} B " +
    $"(-{result.SavedPercent:F2}%) in {result.ElapsedMs:F1} ms");

// Inspect module structure as JSON
var inspectJson = optimizer.Inspect(result.Wasm);
```

## API Overview

- `new WasmOptimizer()` — loads the embedded zero-import `bloodywasm-optimizer.wasm` into Wasmtime (asserts 0 host imports).
- `optimizer.Optimize(byte[] wasm, OptimizeOptions? options = null) -> OptimizeResult` — returns `Wasm`, `ReportJson`, `Wat`, `OriginalBytes`, `OptimizedBytes`, `SavedBytes`, `SavedPercent`, `ElapsedMs`.
- `optimizer.Inspect(byte[] wasm, bool emitWat = false) -> string` — returns structured JSON inspection telemetry.
- `optimizer.Reset()` / `optimizer.Dispose()` — re-instantiates a clean Wasm instance or releases Wasmtime resources.

## Links

- Live Studio: [ilyasakin.dev/bloodywasm-optimizer](https://ilyasakin.dev/bloodywasm-optimizer/) · [wasmopt.bloodpkgs.org](https://wasmopt.bloodpkgs.org/)
- Source & Benchmarks: [github.com/ilyasakin/bloodywasm-optimizer](https://github.com/ilyasakin/bloodywasm-optimizer)
- License: MIT © 2026 İlyas Akın
