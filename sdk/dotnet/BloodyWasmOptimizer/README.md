# `BloodyWasmOptimizer`

.NET SDK (`net6.0+`) embedding `bloodywasm-optimizer.wasm` — a pure-Blood (`caps: []`, zero `unsafe`, **0 host imports**) WebAssembly binary optimizer, SIMD128 auto-vectorizer, and wire codec executed via Wasmtime.

- **Zero host imports:** `HostImportCount == 0` — no filesystem, network, or host syscalls.
- **Deterministic:** Produces SHA-256 identical output across .NET, Node.js, Python, browsers, and the Native CLI.
- **Self-contained NuGet package:** Embeds `bloodywasm-optimizer.wasm` with JSON pass telemetry, WAT disassembly, `OptimizeForWire`, `EnableTailCall`, `TrapsNeverHappen`, and `EnableRelaxedSimd` options.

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
    OptimizeForWire = true,
    StripDebug = true,
    StripProducers = true,
});

File.WriteAllBytes("app.opt.wasm", result.Wasm);
Console.WriteLine(
    $"{result.OriginalBytes:N0} -> {result.OptimizedBytes:N0} B " +
    $"(-{result.SavedPercent:F2}%) in {result.ElapsedMs:F1} ms");

var inspectJson = optimizer.Inspect(result.Wasm);
```

## API Overview

- `new WasmOptimizer()` — loads the embedded `bloodywasm-optimizer.wasm` into Wasmtime and verifies 0 host imports.
- `optimizer.Optimize(byte[] wasm, OptimizeOptions? options = null) -> OptimizeResult` — returns `Wasm`, `ReportJson`, `Wat`, `OriginalBytes`, `OptimizedBytes`, `SavedBytes`, `SavedPercent`, `ElapsedMs`.
- `optimizer.Inspect(byte[] wasm, bool emitWat = false) -> string` — returns JSON module inspection telemetry.
- `optimizer.Reset()` / `optimizer.Dispose()` — re-instantiates a clean Wasm instance or releases resources.

## Links

- Live Studio: [ilyasakin.dev/bloodywasm-optimizer](https://ilyasakin.dev/bloodywasm-optimizer/)
- Source & Benchmarks: [github.com/ilyasakin/bloodywasm-optimizer](https://github.com/ilyasakin/bloodywasm-optimizer)
- Security Policy: [SECURITY.md](https://github.com/ilyasakin/bloodywasm-optimizer/blob/main/SECURITY.md)
- License: MIT © 2026 İlyas Akın
