# `bloodywasm-optimizer` — Pure-Blood Zero-Import WebAssembly Binary Optimizer for JS & TS

Zero-dependency ESM + TypeScript SDK bundling `bloodywasm-optimizer.wasm` — a pure-Blood (`caps: []`, zero `unsafe`), **0-host-import** WebAssembly binary optimizer engineered as a blazing-fast, sub-1MB drop-in replacement for Binaryen `wasm-opt`.

- **30.8× faster than Binaryen `wasm-opt 134`** natively (**15.5× faster** even running inside WebAssembly!) with smaller raw (`-9.41%` vs `-9.28%`) and Brotli-11 output across 6 real-world production `.wasm` binaries
- **Zero host imports by construction**: `WebAssembly.Module.imports(mod).length === 0` — zero network, zero filesystem, safe for untrusted `.wasm` binaries
- **100% SHA-256 bit-identical determinism** across Node.js, Browsers, Cloudflare Workers, Python, .NET, and Native CLI
- **Automatic trap recovery & module caching** — compiles once, re-instantiates cleanly if a malformed binary triggers a Wasm trap

## Installation

```sh
npm install bloodywasm-optimizer
```

## Quick Start

### Node.js

```js
import { readFileSync, writeFileSync } from 'node:fs';
import { createOptimizer, optimizeWasm, inspectWasm } from 'bloodywasm-optimizer';

const input = readFileSync('app.wasm');

// One-shot optimization (auto-loads bundled bloodywasm-optimizer.wasm)
const result = await optimizeWasm(input, {
  level: 'Oz',
  converge: true,
  stripDebug: true,
  stripProducers: true,
});

console.log(
  `Optimized ${result.originalSize} -> ${result.optimizedSize} B ` +
    `(-${result.savedPercent.toFixed(2)}%) in ${result.elapsedMs.toFixed(1)} ms`
);
writeFileSync('app.opt.wasm', result.bytes);

// Reusable optimizer instance (verifies 0 host imports + automatic trap recovery)
const optimizer = await createOptimizer();
const info = optimizer.inspect(result.bytes, { emitWat: true });
console.log(info.functionCount, 'functions,', info.exports.length, 'exports');
optimizer.dispose();
```

### Cloudflare Workers / Edge

```js
import wasmModule from 'bloodywasm-optimizer/bloodywasm-optimizer.wasm';
import { createOptimizer } from 'bloodywasm-optimizer';

let optimizerPromise;

export default {
  async fetch(request) {
    optimizerPromise ??= createOptimizer(wasmModule);
    const optimizer = await optimizerPromise;
    const input = new Uint8Array(await request.arrayBuffer());
    const { bytes, savedPercent } = optimizer.optimize(input, { level: 'Oz', converge: true });
    return new Response(bytes, {
      headers: {
        'content-type': 'application/wasm',
        'x-bwo-saved-percent': savedPercent.toFixed(2),
      },
    });
  },
};
```

### Browser

```js
import { createOptimizer } from 'bloodywasm-optimizer';

const optimizer = await createOptimizer(
  new URL('bloodywasm-optimizer/bloodywasm-optimizer.wasm', import.meta.url)
);

const res = await fetch('/app.wasm');
const input = new Uint8Array(await res.arrayBuffer());
const { bytes, report, wat } = optimizer.optimize(input, {
  level: 'Oz',
  converge: true,
  emitWat: true,
});
console.log(`Saved ${report.savedBytes} B across ${report.passes.length} passes`, wat?.slice(0, 120));
```

## API Reference

- **`createOptimizer(wasmSource?)`**: Loads `bloodywasm-optimizer.wasm` (`Uint8Array | ArrayBuffer | WebAssembly.Module | URL | Response | string`), verifies `WebAssembly.Module.imports(mod).length === 0`, and returns a `BloodyWasmOptimizer`.
- **`optimizer.optimize(bytes, options?) -> OptimizeResult`**: Optimizes a WebAssembly binary (`level`: `'O0' | 'O1' | 'O2' | 'O3' | 'Os' | 'Oz'`, `converge`, `stripDebug`, `stripProducers`, `stripTargetFeatures`, `emitWat`).
- **`optimizer.inspect(bytes, options?) -> InspectResult`**: Inspects structural counts, imports, exports, section sizes, and optional WAT disassembly.
- **`optimizer.reset()` / `optimizer.dispose()`**: Re-instantiates a clean Wasm instance or releases resources.
- **`optimizeWasm(bytes, options?)` / `inspectWasm(bytes, options?)`**: One-shot async helpers backed by a cached default optimizer.

## Links

- Live Studio: [ilyasakin.dev/bloodywasm-optimizer](https://ilyasakin.dev/bloodywasm-optimizer/) · [wasmopt.bloodpkgs.org](https://wasmopt.bloodpkgs.org/)
- Source & Benchmarks: [github.com/ilyasakin/bloodywasm-optimizer](https://github.com/ilyasakin/bloodywasm-optimizer)
- License: MIT © 2026 İlyas Akın
