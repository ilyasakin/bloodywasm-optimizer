# `bloodywasm-optimizer`

Zero-dependency ESM and TypeScript SDK, `npx` CLI, and standalone `.bwasm` unpacker bundling `bloodywasm-optimizer.wasm` — a pure-Blood (`caps: []`, zero `unsafe`, **0 host imports**) WebAssembly binary optimizer, SIMD128 auto-vectorizer, and wire codec.

- **Zero host imports:** `WebAssembly.Module.imports(mod).length === 0` — no filesystem, network, or host syscalls; safe on untrusted `.wasm` inputs.
- **Deterministic:** Produces SHA-256 identical output across Node.js, browsers, Cloudflare Workers, Python, .NET, and the Native CLI.
- **Compact & self-contained:** Bundles `bloodywasm-optimizer.wasm` (`634.2 KiB` raw / `223.3 KiB` Brotli) with module caching and automatic trap recovery.
- **Wire compression & Auto-PGO:** Includes `--optimize-for-wire`, lossless `.bwasm` (`BWASM\x01`) packing with a standalone `~1.3 KiB` pure-JS `bloodywasm-optimizer/unpack` decoder, and zero-import `BPGO v2` profiling.

## Installation

```sh
# Zero-install CLI
npx bloodywasm-optimizer input.wasm -Oz --converge -o output.wasm
npx bloodywasm-optimizer input.wasm -Oz --converge --optimize-for-wire --pack-wire -o output.bwasm

# ESM + TypeScript SDK
npm install bloodywasm-optimizer
```

## Quick Start

### Node.js

```js
import { readFileSync, writeFileSync } from 'node:fs';
import { createOptimizer, optimizeWasm } from 'bloodywasm-optimizer';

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

// Reusable instance (verifies 0 host imports, caches compiled Module)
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

### Browser & `.bwasm` Unpacker

```js
import { unpackWire } from 'bloodywasm-optimizer/unpack';

const packed = new Uint8Array(await (await fetch('/app.bwasm')).arrayBuffer());
const wasmBytes = unpackWire(packed);
const { instance } = await WebAssembly.instantiate(wasmBytes, {});
```

## API Reference

- `createOptimizer(wasmSource?)` — loads `bloodywasm-optimizer.wasm` (`Uint8Array | ArrayBuffer | WebAssembly.Module | URL | Response | string`), verifies 0 host imports, and returns a `BloodyWasmOptimizer`.
- `optimizer.optimize(bytes, options?) -> OptimizeResult` — options: `level` (`'O0' | 'O1' | 'O2' | 'O3' | 'Os' | 'Oz'`), `converge`, `optimizeForWire`, `enableTailCall`, `trapsNeverHappen`, `enableRelaxedSimd`, `pgoInstrument`, `pgoProfile`, `stripDebug`, `stripProducers`, `stripTargetFeatures`, `emitWat`.
- `packWire(bytes)` / `unpackWire(bwasm)` (`bloodywasm-optimizer/unpack`) — lossless `.bwasm` (`BWASM\x01`) packer and zero-Wasm JS unpacker.
- `readPgoProfile(instance)` — reads `BPGO v2` profiles from `--pgo-instrument` Wasm instances.
- `optimizer.inspect(bytes, options?) -> InspectResult` — returns structural counts, imports, exports, section sizes, and optional WAT.
- `optimizer.reset()` / `optimizer.dispose()` — resets the Wasm instance or releases resources.
- `optimizeWasm(bytes, options?)` / `inspectWasm(bytes, options?)` — async helpers using a cached default instance.

## Links

- Live Studio: [ilyasakin.dev/bloodywasm-optimizer](https://ilyasakin.dev/bloodywasm-optimizer/)
- Source & Benchmarks: [github.com/ilyasakin/bloodywasm-optimizer](https://github.com/ilyasakin/bloodywasm-optimizer)
- Security Policy: [SECURITY.md](https://github.com/ilyasakin/bloodywasm-optimizer/blob/main/SECURITY.md)
- License: MIT © 2026 İlyas Akın
