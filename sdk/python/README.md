# `bloodywasm-optimizer` — Pure-Blood Zero-Import WebAssembly Binary Optimizer for Python

Python SDK bundling `bloodywasm-optimizer.wasm` — a pure-Blood (`caps: []`, zero `unsafe`), **0-host-import** WebAssembly binary optimizer powered by Wasmtime.

- **4.33× Auto-SIMD128 geomean vs scalar (`3.97×` vs Binaryen `134 -O3`, up to `11.48×`)** + **9/9 Universal Raw Sweep (`-281.8 KB` raw)** across Blood, Rust, C & Zig at **`8.7×` faster CLI speed**
- **Track A (`optimize_for_wire=True`)** & opt-in `enable_tail_call`, `traps_never_happen`, `enable_relaxed_simd` flags built in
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
  - `opt.optimize(wasm_bytes, level="Oz", *, converge=False, strip_debug=None, strip_producers=None, strip_target_features=False, emit_wat=False, optimize_for_wire=False, enable_tail_call=False, traps_never_happen=False, enable_relaxed_simd=False) -> OptimizeResult`
  - `opt.inspect(wasm_bytes, *, emit_wat=False) -> dict[str, Any]`
  - `opt.reset()` / `opt.close()`
- `optimize(wasm_bytes, level="Oz", ...)` / `inspect(wasm_bytes, ...)` — top-level helpers backed by a cached default `Optimizer`.
- `OptimizeResult` — dataclass with `wasm`, `report_json`, `report`, `wat`, `original_bytes`, `optimized_bytes`, `saved_bytes`, `saved_percent`, `elapsed_ms`.
- `OptimizerError` — exception with `.code`.

## Links

- Live Studio: [ilyasakin.dev/bloodywasm-optimizer](https://ilyasakin.dev/bloodywasm-optimizer/) · [wasmopt.bloodpkgs.org](https://wasmopt.bloodpkgs.org/)
- Source & Benchmarks: [github.com/ilyasakin/bloodywasm-optimizer](https://github.com/ilyasakin/bloodywasm-optimizer)
- License: MIT © 2026 İlyas Akın
