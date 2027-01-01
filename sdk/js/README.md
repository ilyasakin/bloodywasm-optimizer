# `bloodywasm-optimizer` — Pure-Blood Zero-Import WebAssembly Binary Optimizer for JS & TS

Zero-dependency ESM + TypeScript SDK, zero-install `npx` CLI, and standalone `~1.3 KB` pure-JS `.bwasm` unpacker bundling `bloodywasm-optimizer.wasm` — a pure-Blood (`caps: []`, zero `unsafe`), **0-host-import** WebAssembly binary optimizer, automatic VPlan SIMD128 vectorizer & columnar wire codec engineered as a drop-in replacement for Binaryen `wasm-opt`.

- **4.33× Auto-SIMD128 geomean vs scalar (`3.97×` vs Binaryen `134 -O3`, up to `11.48×`)**: auto-vectorizes 8/8 pure-scalar compute kernels (`+59` SIMD ops vs Binaryen's `+0`)
- **9/9 Universal Raw Sweep (`-281.8 KB` raw) at `8.7×` faster CLI speed** across 6 production Blood binaries + Rust, C & Zig
- **Track A (`--optimize-for-wire`) & Track B (`.bwasm` `BWASM\x01`)**: up to **`-13.4%` Brotli-11 / `-22.7%` Gzip-9** smaller than Binaryen `134` with a **`~1.3 KB` minified** zero-Wasm pure-JS `bloodywasm-optimizer/unpack` decoder
- **Zero host imports by construction**: `WebAssembly.Module.imports(mod).length === 0` — zero network, zero filesystem, safe for untrusted `.wasm` binaries
- **100% SHA-256 bit-identical determinism** across Node.js, Browsers, Cloudflare Workers, Python, .NET, and Native CLI
- **Automatic trap recovery & module caching** — compiles once, re-instantiates cleanly if a malformed binary triggers a Wasm trap

## Installation

```sh
# Zero-install CLI
npx bloodywasm-optimizer input.wasm -Oz --converge -o output.wasm
npx bloodywasm-optimizer input.wasm -Oz --converge --optimize-for-wire --pack-wire -o output.bwasm

# Or install the ESM + TypeScript SDK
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
- **`optimizer.optimize(bytes, options?) -> OptimizeResult`**: Optimizes a WebAssembly binary (`level`: `'O0' | 'O1' | 'O2' | 'O3' | 'Os' | 'Oz'`, `converge`, `optimizeForWire`, `enableTailCall`, `trapsNeverHappen`, `enableRelaxedSimd`, `pgoInstrument`, `pgoProfile`, `stripDebug`, `stripProducers`, `stripTargetFeatures`, `emitWat`).
- **`packWire(bytes)` / `unpackWire(bwasm)` (`bloodywasm-optimizer/unpack`)**: Lossless 16-stream `.bwasm` (`BWASM\x01`) columnar wire packer and standalone `~1.3 KB` zero-Wasm pure-JS unpacker.
- **`readPgoProfile(instance)`**: Reads zero-import `BPGO v2` profiles from `--pgo-instrument` Wasm instances.
- **`optimizer.inspect(bytes, options?) -> InspectResult`**: Inspects structural counts, imports, exports, section sizes, and optional WAT disassembly.
- **`optimizer.reset()` / `optimizer.dispose()`**: Re-instantiates a clean Wasm instance or releases resources.
- **`optimizeWasm(bytes, options?)` / `inspectWasm(bytes, options?)`**: One-shot async helpers backed by a cached default optimizer.

## Links

- Live Studio: [ilyasakin.dev/bloodywasm-optimizer](https://ilyasakin.dev/bloodywasm-optimizer/) · [wasmopt.bloodpkgs.org](https://wasmopt.bloodpkgs.org/)
- Source & Benchmarks: [github.com/ilyasakin/bloodywasm-optimizer](https://github.com/ilyasakin/bloodywasm-optimizer)
- License: MIT © 2026 İlyas Akın
