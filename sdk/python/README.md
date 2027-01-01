# `bloodywasm-optimizer`

Python 3.10+ SDK bundling `bloodywasm-optimizer.wasm` — a pure-Blood (`caps: []`, zero `unsafe`, **0 host imports**) WebAssembly binary optimizer, SIMD128 auto-vectorizer, and wire codec executed via Wasmtime.

- **Zero host imports:** `bloodywasm-optimizer.wasm` declares 0 WebAssembly host imports — no filesystem, network, or host syscalls.
- **Deterministic:** Produces SHA-256 identical output across Python, Node.js, browsers, .NET, and the Native CLI.
- **Self-contained wheel:** Includes `bloodywasm-optimizer.wasm`, structured pass telemetry, WAT disassembly, wire optimization, tail-call, and opt-in trap/relaxed-SIMD flags.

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
    f"{result.original_bytes:,} -> {result.optimized_bytes:,} B "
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
    print(f"{info['func_count']} functions, {info['export_count']} exports")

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

- Live Studio: [ilyasakin.dev/bloodywasm-optimizer](https://ilyasakin.dev/bloodywasm-optimizer/)
- Source & Benchmarks: [github.com/ilyasakin/bloodywasm-optimizer](https://github.com/ilyasakin/bloodywasm-optimizer)
- Security Policy: [SECURITY.md](https://github.com/ilyasakin/bloodywasm-optimizer/blob/main/SECURITY.md)
- License: MIT © 2026 İlyas Akın
