# `bloodywasm-optimizer` — Pure-Blood Zero-Import WebAssembly Binary Optimizer for Python

Python SDK bundling `bloodywasm-optimizer.wasm` — a pure-Blood (`caps: []`, zero `unsafe`), **0-host-import** WebAssembly binary optimizer powered by Wasmtime.

- **30.8× faster than Binaryen `wasm-opt 134`** natively (**15.5× faster** running inside WebAssembly) with smaller raw (`-9.41%` vs `-9.28%`) and Brotli-11 output across 6 real-world production `.wasm` binaries
- **Zero host imports by construction**: `bloodywasm-optimizer.wasm` declares **0 WebAssembly host imports** — zero network, zero filesystem, safe for untrusted `.wasm` binaries
- **100% SHA-256 bit-identical determinism** across Python, Node.js, .NET, Browser Wasm, and Native CLI
- **Bundled wheel** with `bloodywasm-optimizer.wasm` included, structured pass telemetry, and WAT disassembly

## Installation

```sh
pip install bloodywasm-optimizer
```

## Quick Start

### One-Shot Optimization

```python
from pathlib import Path
import bloodywasm_optimizer as bwo

raw = Path("app.wasm").read_bytes()
result = bwo.optimize(raw, level="Oz", converge=True)

Path("app.opt.wasm").write_bytes(result.wasm)
print(
    f"Optimized {result.original_bytes:,} -> {result.optimized_bytes:,} B "
    f"(-{result.saved_percent:.2f}%) in {result.elapsed_ms:.1f} ms"
)
```

### Reusable Context-Managed Optimizer

```python
from pathlib import Path
import bloodywasm_optimizer as bwo

with bwo.Optimizer() as opt:
    raw = Path("app.wasm").read_bytes()
    info = opt.inspect(raw)
    print(f"Loaded {info['func_count']} functions, {info['export_count']} exports")

    res = opt.optimize(raw, level="O3", emit_wat=True)
    Path("app.opt.wasm").write_bytes(res.wasm)
```

## API Reference

- `Optimizer(wasm_path=None, *, wasm_bytes=None)` — context-managed optimizer verifying 0 Wasm host imports.
  - `opt.optimize(wasm_bytes, level="Oz", *, converge=False, strip_debug=None, strip_producers=None, strip_target_features=False, emit_wat=False) -> OptimizeResult`
  - `opt.inspect(wasm_bytes, *, emit_wat=False) -> dict[str, Any]`
  - `opt.reset()` / `opt.close()`
- `optimize(wasm_bytes, level="Oz", ...)` / `inspect(wasm_bytes, ...)` — top-level helpers backed by a cached default `Optimizer`.
- `OptimizeResult` — dataclass with `wasm`, `report_json`, `report`, `wat`, `original_bytes`, `optimized_bytes`, `saved_bytes`, `saved_percent`, `elapsed_ms`.
- `OptimizerError` — exception with `.code`.

## Links

- Live Studio: [ilyasakin.dev/bloodywasm-optimizer](https://ilyasakin.dev/bloodywasm-optimizer/) · [wasmopt.bloodpkgs.org](https://wasmopt.bloodpkgs.org/)
- Source & Benchmarks: [github.com/ilyasakin/bloodywasm-optimizer](https://github.com/ilyasakin/bloodywasm-optimizer)
- License: MIT © 2026 İlyas Akın
