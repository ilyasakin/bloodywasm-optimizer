/**
 * bloodywasm-optimizer JavaScript / TypeScript ESM SDK
 *
 * Zero-dependency wrapper around `bloodywasm-optimizer.wasm` — a pure-Blood (`caps: []`,
 * 0 `unsafe`, 0 Wasm host imports) WebAssembly binary optimizer.
 *
 * Works in Node.js 20+/24+ and modern Browsers with automatic `WebAssembly.Module`
 * caching and automatic Wasm trap recovery.
 */

import { isWireWasm, unpackWire } from './unpack.mjs';

const textDecoder = new TextDecoder();

export { isWireWasm, unpackWire };

export const OPTIMIZATION_LEVELS = Object.freeze(['O0', 'O1', 'O2', 'O3', 'Os', 'Oz']);

const LEVEL_TO_CODE = Object.freeze({
  O0: 0,
  O1: 1,
  O2: 2,
  O3: 3,
  Os: 4,
  Oz: 5,
});

// Wasm ABI flag bit layout (per wasm/src/lib.blood):
// Bits 0..2 (0x07): optimization level (0=O0, 1=O1, 2=O2, 3=O3, 4=Os, 5=Oz)
// Bit 3 (0x08): CONVERGE
// Bit 4 (0x10): STRIP_DEBUG
// Bit 5 (0x20): STRIP_PRODUCERS
// Bit 6 (0x40): STRIP_TARGET_FEATURES
// Bit 7 (0x80): EMIT_WAT
// Bit 8 (0x100): KEEP_DEBUG (overrides default -Os/-Oz debug stripping)
// Bit 9 (0x200): OPTIMIZE_FOR_WIRE (--optimize-for-wire)
// Bit 10 (0x400): ENABLE_TAIL_CALL (--enable-tail-call)
// Bit 11 (0x800): TRAPS_NEVER_HAPPEN (--traps-never-happen / --assume-no-traps; opt-in)
// Bit 12 (0x1000): PGO_INSTRUMENT (--pgo-instrument; zero-import Auto-PGO)
// Bit 13 (0x2000): ENABLE_RELAXED_SIMD (--enable-relaxed-simd; opt-in Relaxed SIMD FMA/swizzle)
const FLAG_CONVERGE = 1 << 3;
const FLAG_STRIP_DEBUG = 1 << 4;
const FLAG_STRIP_PRODUCERS = 1 << 5;
const FLAG_STRIP_TARGET_FEATURES = 1 << 6;
const FLAG_EMIT_WAT = 1 << 7;
const FLAG_KEEP_DEBUG = 1 << 8;
const FLAG_OPTIMIZE_FOR_WIRE = 1 << 9;
const FLAG_ENABLE_TAIL_CALL = 1 << 10;
const FLAG_TRAPS_NEVER_HAPPEN = 1 << 11;
const FLAG_PGO_INSTRUMENT = 1 << 12;
const FLAG_ENABLE_RELAXED_SIMD = 1 << 13;

const WASM_SECTION_NAMES = Object.freeze({
  0: 'Custom',
  1: 'Type',
  2: 'Import',
  3: 'Function',
  4: 'Table',
  5: 'Memory',
  6: 'Global',
  7: 'Export',
  8: 'Start',
  9: 'Element',
  10: 'Code',
  11: 'Data',
  12: 'DataCount',
});

/**
 * Error thrown when `bloodywasm-optimizer` fails to load Wasm, rejects invalid input,
 * or recovers from a Wasm runtime trap.
 */
export class BloodyWasmOptimizerError extends Error {
  /**
   * @param {string} message
   * @param {{ code?: number, cause?: unknown }} [details]
   */
  constructor(message, details = {}) {
    super(message, details && 'cause' in details ? { cause: details.cause } : undefined);
    this.name = 'BloodyWasmOptimizerError';
    this.code = details.code ?? -1;
    if (details && 'cause' in details && this.cause === undefined) {
      this.cause = details.cause;
    }
  }
}

function nowMs() {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

/**
 * Normalize binary inputs into a `Uint8Array`.
 * @param {Uint8Array | ArrayBuffer | ArrayBufferView} input
 * @returns {Uint8Array}
 */
function toUint8Array(input) {
  if (input instanceof Uint8Array) {
    return input;
  }
  if (input instanceof ArrayBuffer) {
    return new Uint8Array(input);
  }
  if (ArrayBuffer.isView(input)) {
    return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  }
  throw new TypeError('Expected Uint8Array, ArrayBuffer, or ArrayBufferView');
}

/**
 * Normalize optimization options and compute ABI flags.
 * @param {import('./index.d.ts').OptimizeOptions} [options]
 */
function normalizeOptimizeOptions(options = {}) {
  const level = options.level ?? 'O2';
  if (!(level in LEVEL_TO_CODE)) {
    throw new TypeError(
      `Invalid optimization level: "${String(level)}" (expected one of ${OPTIMIZATION_LEVELS.join(', ')})`
    );
  }
  const sizeDefaultStrip = level === 'Os' || level === 'Oz';
  const converge = Boolean(options.converge);
  const stripDebug = options.stripDebug !== undefined ? Boolean(options.stripDebug) : sizeDefaultStrip;
  const stripProducers =
    options.stripProducers !== undefined ? Boolean(options.stripProducers) : sizeDefaultStrip;
  const stripTargetFeatures = Boolean(options.stripTargetFeatures);
  const emitWat = Boolean(options.emitWat);
  const optimizeForWire = Boolean(options.optimizeForWire);
  const enableTailCall = Boolean(options.enableTailCall);
  const trapsNeverHappen = Boolean(options.trapsNeverHappen);
  const pgoInstrument = Boolean(options.pgoInstrument);
  const enableRelaxedSimd = Boolean(options.enableRelaxedSimd);
  const pgoProfile =
    options.pgoProfile !== undefined && options.pgoProfile !== null
      ? toUint8Array(options.pgoProfile)
      : null;

  let flags = LEVEL_TO_CODE[level];
  if (converge) flags |= FLAG_CONVERGE;
  if (stripDebug) {
    flags |= FLAG_STRIP_DEBUG;
  } else if (sizeDefaultStrip && options.stripDebug === false) {
    flags |= FLAG_KEEP_DEBUG;
  }
  if (stripProducers) flags |= FLAG_STRIP_PRODUCERS;
  if (stripTargetFeatures) flags |= FLAG_STRIP_TARGET_FEATURES;
  if (emitWat) flags |= FLAG_EMIT_WAT;
  if (optimizeForWire) flags |= FLAG_OPTIMIZE_FOR_WIRE;
  if (enableTailCall) flags |= FLAG_ENABLE_TAIL_CALL;
  if (trapsNeverHappen) flags |= FLAG_TRAPS_NEVER_HAPPEN;
  if (pgoInstrument) flags |= FLAG_PGO_INSTRUMENT;
  if (enableRelaxedSimd) flags |= FLAG_ENABLE_RELAXED_SIMD;

  return {
    level,
    converge,
    stripDebug,
    stripProducers,
    stripTargetFeatures,
    emitWat,
    optimizeForWire,
    enableTailCall,
    trapsNeverHappen,
    pgoInstrument,
    enableRelaxedSimd,
    pgoProfile,
    flags,
  };
}

/**
 * Lightweight, zero-dependency Wasm binary section scanner for exact section-by-section
 * byte breakdowns.
 * @param {Uint8Array} bytes
 * @returns {Array<{ id: number, name: string, bytes: number, customName?: string }>}
 */
export function scanWasmSections(bytes) {
  if (
    bytes.byteLength < 8 ||
    bytes[0] !== 0x00 ||
    bytes[1] !== 0x61 ||
    bytes[2] !== 0x73 ||
    bytes[3] !== 0x6d
  ) {
    return [];
  }
  const sections = [];
  let pos = 8;
  while (pos < bytes.byteLength) {
    const startPos = pos;
    const id = bytes[pos++];
    // Decode u32 LEB128 section payload length
    let payloadLen = 0;
    let shift = 0;
    let valid = false;
    while (pos < bytes.byteLength && shift < 35) {
      const b = bytes[pos++];
      payloadLen |= (b & 0x7f) << shift;
      if ((b & 0x80) === 0) {
        valid = true;
        break;
      }
      shift += 7;
    }
    payloadLen >>>= 0;
    if (!valid || pos + payloadLen > bytes.byteLength) {
      break;
    }
    const payloadStart = pos;
    const totalBytes = pos + payloadLen - startPos;
    let customName;
    if (id === 0) {
      let cpos = payloadStart;
      let nameLen = 0;
      let cshift = 0;
      let cvalid = false;
      while (cpos < payloadStart + payloadLen && cshift < 35) {
        const b = bytes[cpos++];
        nameLen |= (b & 0x7f) << cshift;
        if ((b & 0x80) === 0) {
          cvalid = true;
          break;
        }
        cshift += 7;
      }
      nameLen >>>= 0;
      if (cvalid && cpos + nameLen <= payloadStart + payloadLen) {
        customName = textDecoder.decode(bytes.subarray(cpos, cpos + nameLen));
      }
    }
    sections.push({
      id,
      name: id === 0 && customName ? `Custom (${customName})` : WASM_SECTION_NAMES[id] ?? `Section(${id})`,
      bytes: totalBytes,
      ...(customName !== undefined ? { customName } : {}),
    });
    pos = payloadStart + payloadLen;
  }
  return sections;
}

/**
 * Compute before/after section byte deltas directly from input and output Wasm binaries.
 * @param {Uint8Array} beforeBytes
 * @param {Uint8Array} afterBytes
 */
function buildSectionDiff(beforeBytes, afterBytes) {
  const beforeMap = new Map();
  const afterMap = new Map();
  const order = [];

  const keyFor = (sec) => (sec.id === 0 ? `0:${sec.customName ?? ''}` : String(sec.id));

  for (const sec of scanWasmSections(beforeBytes)) {
    const key = keyFor(sec);
    if (!beforeMap.has(key)) {
      beforeMap.set(key, { id: sec.id, name: sec.name, bytes: 0 });
      order.push(key);
    }
    beforeMap.get(key).bytes += sec.bytes;
  }

  for (const sec of scanWasmSections(afterBytes)) {
    const key = keyFor(sec);
    if (!afterMap.has(key)) {
      afterMap.set(key, { id: sec.id, name: sec.name, bytes: 0 });
      if (!beforeMap.has(key)) {
        order.push(key);
      }
    }
    afterMap.get(key).bytes += sec.bytes;
  }

  return order.map((key) => {
    const b = beforeMap.get(key);
    const a = afterMap.get(key);
    const beforeSize = b ? b.bytes : 0;
    const afterSize = a ? a.bytes : 0;
    return {
      id: (b ?? a).id,
      name: (b ?? a).name,
      beforeBytes: beforeSize,
      afterBytes: afterSize,
      deltaBytes: afterSize - beforeSize,
    };
  });
}

/**
 * Load and compile `bloodywasm-optimizer.wasm` from bytes, `WebAssembly.Module`,
 * `Response`, `URL`, file path, or auto-discovered local/bundled path.
 * @param {import('./index.d.ts').WasmSource} [source]
 * @returns {Promise<{ module: WebAssembly.Module, byteLength: number | null }>}
 */
async function loadWasmModule(source) {
  if (source instanceof WebAssembly.Module) {
    return { module: source, byteLength: null };
  }

  if (typeof Response !== 'undefined' && source instanceof Response) {
    if (!source.ok) {
      throw new BloodyWasmOptimizerError(
        `Failed to load bloodywasm-optimizer.wasm Response: HTTP ${source.status}`
      );
    }
    const bytes = new Uint8Array(await source.arrayBuffer());
    return { module: await WebAssembly.compile(bytes), byteLength: bytes.byteLength };
  }

  if (source instanceof Uint8Array || source instanceof ArrayBuffer || ArrayBuffer.isView(source)) {
    const bytes = toUint8Array(source);
    return { module: await WebAssembly.compile(bytes), byteLength: bytes.byteLength };
  }

  const isNode =
    typeof process !== 'undefined' &&
    Boolean(process.versions && process.versions.node);

  if (source === undefined || source === null) {
    const candidates = [
      new URL('./bloodywasm-optimizer.wasm', import.meta.url),
      new URL('../../dist/bloodywasm-optimizer.wasm', import.meta.url),
      new URL('../../web/bloodywasm-optimizer.wasm', import.meta.url),
    ];
    if (isNode) {
      const { readFile } = await import('node:fs/promises');
      const { fileURLToPath } = await import('node:url');
      let lastErr = null;
      for (const candidate of candidates) {
        try {
          const buf = await readFile(fileURLToPath(candidate));
          const bytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
          return { module: await WebAssembly.compile(bytes), byteLength: bytes.byteLength };
        } catch (err) {
          lastErr = err;
        }
      }
      throw new BloodyWasmOptimizerError(
        'Could not locate bloodywasm-optimizer.wasm. Run `./scripts/build.sh` or pass an explicit wasmSource to createOptimizer().',
        { cause: lastErr }
      );
    }
    if (typeof fetch === 'function') {
      const resp = await fetch(candidates[0]);
      if (!resp.ok) {
        throw new BloodyWasmOptimizerError(
          `Failed to fetch ${candidates[0]}: HTTP ${resp.status}`
        );
      }
      const bytes = new Uint8Array(await resp.arrayBuffer());
      return { module: await WebAssembly.compile(bytes), byteLength: bytes.byteLength };
    }
    throw new BloodyWasmOptimizerError(
      'Unable to auto-load bloodywasm-optimizer.wasm in this runtime. Pass a WebAssembly.Module, Uint8Array, ArrayBuffer, URL, or Response.'
    );
  }

  if (source instanceof URL) {
    if (source.protocol === 'file:' && isNode) {
      const { readFile } = await import('node:fs/promises');
      const { fileURLToPath } = await import('node:url');
      const buf = await readFile(fileURLToPath(source));
      const bytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
      return { module: await WebAssembly.compile(bytes), byteLength: bytes.byteLength };
    }
    const resp = await fetch(source);
    if (!resp.ok) {
      throw new BloodyWasmOptimizerError(`Failed to fetch ${source}: HTTP ${resp.status}`);
    }
    const bytes = new Uint8Array(await resp.arrayBuffer());
    return { module: await WebAssembly.compile(bytes), byteLength: bytes.byteLength };
  }

  if (typeof source === 'string') {
    if (/^(https?|data|blob):/i.test(source)) {
      const resp = await fetch(source);
      if (!resp.ok) {
        throw new BloodyWasmOptimizerError(`Failed to fetch ${source}: HTTP ${resp.status}`);
      }
      const bytes = new Uint8Array(await resp.arrayBuffer());
      return { module: await WebAssembly.compile(bytes), byteLength: bytes.byteLength };
    }
    if (isNode) {
      const { readFile } = await import('node:fs/promises');
      const target = source.startsWith('file://')
        ? (await import('node:url')).fileURLToPath(source)
        : source;
      const buf = await readFile(target);
      const bytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
      return { module: await WebAssembly.compile(bytes), byteLength: bytes.byteLength };
    }
    const resp = await fetch(source);
    if (!resp.ok) {
      throw new BloodyWasmOptimizerError(`Failed to fetch ${source}: HTTP ${resp.status}`);
    }
    const bytes = new Uint8Array(await resp.arrayBuffer());
    return { module: await WebAssembly.compile(bytes), byteLength: bytes.byteLength };
  }

  throw new TypeError('Unsupported bloodywasm-optimizer.wasm source type');
}

/**
 * Instantiate a zero-import WebAssembly.Module cleanly and invoke `__wasm_call_ctors` if exported.
 * @param {WebAssembly.Module} module
 * @returns {WebAssembly.Instance}
 */
function instantiateClean(module) {
  const instance = new WebAssembly.Instance(module, {});
  const e = instance.exports;
  if (!(e.memory instanceof WebAssembly.Memory)) {
    throw new BloodyWasmOptimizerError(
      'bloodywasm-optimizer.wasm is missing exported WebAssembly.Memory'
    );
  }
  if (typeof e.__wasm_call_ctors === 'function') {
    e.__wasm_call_ctors();
  }
  return instance;
}

/**
 * Pure-Blood WebAssembly binary optimizer backed by a cached zero-import `WebAssembly.Module`
 * with automatic Wasm trap recovery.
 */
export class BloodyWasmOptimizer {
  /**
   * @param {WebAssembly.Module} module
   * @param {WebAssembly.Instance} instance
   * @param {number | null} wasmBytesLength
   */
  constructor(module, instance, wasmBytesLength) {
    this._module = module;
    this._instance = instance;
    this._e = instance.exports;
    this._wasmBytesLength = wasmBytesLength;
    this._recoveryCount = 0;
    this._disposed = false;
    this._handle = this._e.create();
    if (this._handle === 0n) {
      throw new BloodyWasmOptimizerError('create() failed to allocate optimizer handle');
    }
  }

  get abiVersion() {
    return typeof this._e.abi_version === 'function' ? Number(this._e.abi_version()) >>> 0 : 1;
  }

  get module() {
    return this._module;
  }

  get imports() {
    return WebAssembly.Module.imports(this._module);
  }

  get wasmBytesLength() {
    return this._wasmBytesLength;
  }

  get recoveryCount() {
    return this._recoveryCount;
  }

  _ensureActive() {
    if (this._disposed || this._handle === 0n) {
      throw new BloodyWasmOptimizerError('BloodyWasmOptimizer has already been disposed');
    }
  }

  /**
   * Explicitly instantiate a brand-new Wasm instance from the cached `WebAssembly.Module`.
   */
  reset() {
    if (!this._disposed && this._handle !== 0n && this._e) {
      try {
        this._e.destroy(this._handle);
      } catch {
        // Ignore errors when resetting a broken instance
      }
    }
    this._instance = instantiateClean(this._module);
    this._e = this._instance.exports;
    this._handle = this._e.create();
    if (this._handle === 0n) {
      throw new BloodyWasmOptimizerError('create() failed during reset()');
    }
    this._disposed = false;
  }

  /**
   * Release the underlying Wasm handle.
   */
  dispose() {
    if (!this._disposed && this._handle !== 0n && this._e) {
      try {
        this._e.destroy(this._handle);
      } catch {
        // Ignore trap on disposal
      }
      this._handle = 0n;
      this._disposed = true;
    }
  }

  /**
   * Discard a trapped/poisoned Wasm instance, transparently re-instantiate a clean instance
   * from the cached `WebAssembly.Module`, and throw a clean `BloodyWasmOptimizerError`.
   * @param {WebAssembly.RuntimeError} trapErr
   * @returns {never}
   */
  _recoverFromTrap(trapErr) {
    this._instance = null;
    this._e = null;
    this._handle = 0n;
    try {
      this._instance = instantiateClean(this._module);
      this._e = this._instance.exports;
      this._handle = this._e.create();
      if (this._handle === 0n) {
        this._disposed = true;
        throw new BloodyWasmOptimizerError('create() returned 0n during trap recovery');
      }
      this._recoveryCount += 1;
    } catch (reinitErr) {
      this._disposed = true;
      throw new BloodyWasmOptimizerError(
        'Wasm runtime trap; failed to re-instantiate clean optimizer instance',
        { cause: reinitErr }
      );
    }
    throw new BloodyWasmOptimizerError(
      'Wasm runtime trap; optimizer instance recovered cleanly',
      { cause: trapErr }
    );
  }

  /**
   * Allocate memory inside the Wasm linear memory.
   * @param {number} len
   * @returns {number}
   */
  _alloc(len) {
    const size = len >>> 0;
    if (size === 0) return 0;
    const ptr =
      typeof this._e.alloc === 'function'
        ? this._e.alloc(size) >>> 0
        : this._e.blood_alloc(size, 16) >>> 0;
    if (ptr === 0) {
      throw new BloodyWasmOptimizerError(`Wasm alloc(${size}) failed`);
    }
    return ptr;
  }

  /**
   * Free memory inside the Wasm linear memory.
   * @param {number} ptr
   * @param {number} len
   */
  _dealloc(ptr, len) {
    if (ptr === 0 || len === 0) return;
    if (typeof this._e.dealloc === 'function') {
      this._e.dealloc(ptr >>> 0, len >>> 0);
    } else if (typeof this._e.blood_free === 'function') {
      this._e.blood_free(ptr >>> 0, len >>> 0);
    }
  }

  /**
   * Copy JS bytes into a freshly allocated Wasm buffer.
   * @param {Uint8Array} bytes
   */
  _writeBytes(bytes) {
    const len = bytes.byteLength >>> 0;
    if (len === 0) return { ptr: 0, len: 0 };
    const ptr = this._alloc(len);
    new Uint8Array(this._e.memory.buffer, ptr, len).set(bytes);
    return { ptr, len };
  }

  /**
   * Read a UTF-8 buffer via `(lenFn(handle), copyFn(handle, ptr, len))`.
   * @param {string} lenFn
   * @param {string} copyFn
   * @returns {string}
   */
  _readStringBuffer(lenFn, copyFn) {
    const e = this._e;
    if (typeof e[lenFn] !== 'function' || typeof e[copyFn] !== 'function') return '';
    const len = Number(e[lenFn](this._handle)) >>> 0;
    if (len === 0) return '';
    const ptr = this._alloc(len);
    try {
      const copied = Number(e[copyFn](this._handle, ptr, len));
      if (copied <= 0) return '';
      return textDecoder.decode(new Uint8Array(e.memory.buffer, ptr, copied));
    } finally {
      this._dealloc(ptr, len);
    }
  }

  /**
   * Read the last error message from the Wasm module.
   * @returns {string}
   */
  _readLastError() {
    return this._readStringBuffer('last_error_len', 'last_error');
  }

  /**
   * Read the last JSON report string from the Wasm module.
   * @returns {string}
   */
  _readLastReportJson() {
    return this._readStringBuffer('last_report_json_len', 'last_report_json');
  }

  /**
   * Read the last WAT disassembly string from the Wasm module.
   * @returns {string}
   */
  _readLastWat() {
    return this._readStringBuffer('last_wat_len', 'last_wat');
  }

  /**
   * Release cached output/report/wat/error buffers inside Wasm linear memory.
   */
  _freeOutput() {
    if (typeof this._e.free_output === 'function') {
      this._e.free_output(this._handle);
    }
  }

  /**
   * Read the last output bytes from the Wasm module into an independent JS `Uint8Array`.
   * @param {number} [explicitLen]
   * @returns {Uint8Array}
   */
  _readOutputBytes(explicitLen) {
    const e = this._e;
    const len =
      typeof e.last_output_len === 'function'
        ? Number(e.last_output_len(this._handle)) >>> 0
        : (explicitLen ?? 0) >>> 0;

    if (len === 0) return new Uint8Array(0);

    const ptr = this._alloc(len);
    try {
      const copied = Number(e.copy_output(this._handle, ptr, len));
      if (copied < 0) {
        throw new BloodyWasmOptimizerError(`copy_output failed with code ${copied}`, {
          code: copied,
        });
      }
      return new Uint8Array(e.memory.buffer, ptr, copied).slice();
    } finally {
      this._dealloc(ptr, len);
    }
  }

  /**
   * Optimize a WebAssembly binary.
   * @param {Uint8Array | ArrayBuffer | ArrayBufferView} input
   * @param {import('./index.d.ts').OptimizeOptions} [options]
   * @returns {import('./index.d.ts').OptimizeResult}
   */
  optimize(input, options = {}) {
    this._ensureActive();
    const bytes = toUint8Array(input);
    const opts = normalizeOptimizeOptions(options);
    const t0 = nowMs();

    let inSlice = { ptr: 0, len: 0 };
    let pgoSlice = { ptr: 0, len: 0 };
    let pgoProfileSet = false;
    let trapped = false;
    try {
      if (opts.pgoProfile && opts.pgoProfile.byteLength > 0) {
        if (typeof this._e.set_pgo_profile !== 'function') {
          throw new BloodyWasmOptimizerError(
            'bloodywasm-optimizer.wasm does not export set_pgo_profile (v7.0+ ABI required)'
          );
        }
        pgoSlice = this._writeBytes(opts.pgoProfile);
        const prc = Number(this._e.set_pgo_profile(this._handle, pgoSlice.ptr, pgoSlice.len));
        this._dealloc(pgoSlice.ptr, pgoSlice.len);
        pgoSlice = { ptr: 0, len: 0 };
        if (prc < 0) {
          throw new BloodyWasmOptimizerError(`set_pgo_profile failed with code ${prc}`, {
            code: prc,
          });
        }
        pgoProfileSet = true;
      }

      inSlice = this._writeBytes(bytes);
      const rc = Number(this._e.optimize_wasm(this._handle, inSlice.ptr, inSlice.len, opts.flags));
      if (rc < 0) {
        const msg = this._readLastError() || `optimize_wasm failed with code ${rc}`;
        this._freeOutput();
        throw new BloodyWasmOptimizerError(msg, { code: rc });
      }

      const outBytes = this._readOutputBytes(rc > 0 ? rc : undefined);
      const reportText = this._readLastReportJson();
      const watFromExport = opts.emitWat ? this._readLastWat() : '';
      this._freeOutput();

      let rawReport = null;
      if (reportText) {
        try {
          rawReport = JSON.parse(reportText);
        } catch {
          rawReport = null;
        }
      }

      const elapsedMs = Math.max(0, nowMs() - t0);
      const originalSize = bytes.byteLength;
      const optimizedSize = outBytes.byteLength;
      const savedBytes = originalSize - optimizedSize;
      const savedPercent = originalSize > 0 ? (savedBytes / originalSize) * 100 : 0;

      const rawPasses = Array.isArray(rawReport?.passes) ? rawReport.passes : [];
      const passes = rawPasses.map((p) => {
        const before = Number(p.bytes_before ?? p.before_bytes ?? p.beforeBytes ?? p.before ?? 0);
        const after = Number(p.bytes_after ?? p.after_bytes ?? p.afterBytes ?? p.after ?? 0);
        // Signed change in bytes (negative = shrunk)
        const delta = after - before;
        return {
          name: String(p.name ?? p.pass ?? 'unknown'),
          beforeBytes: before,
          afterBytes: after,
          deltaBytes: delta,
          changed: p.changed !== undefined ? Boolean(p.changed) : delta !== 0,
          ...(p.iteration !== undefined ? { iteration: Number(p.iteration) } : {}),
        };
      });

      const sections = buildSectionDiff(bytes, outBytes);
      const iterations = Number(rawReport?.iterations ?? 1);

      const report = {
        level: opts.level,
        converge: opts.converge,
        iterations,
        originalSize,
        optimizedSize,
        savedBytes,
        savedPercent,
        ...(rawReport?.funcs_before !== undefined
          ? { funcsBefore: Number(rawReport.funcs_before) }
          : {}),
        ...(rawReport?.funcs_after !== undefined
          ? { funcsAfter: Number(rawReport.funcs_after) }
          : {}),
        ...(rawReport?.instrs_before !== undefined
          ? { instrsBefore: Number(rawReport.instrs_before) }
          : {}),
        ...(rawReport?.instrs_after !== undefined
          ? { instrsAfter: Number(rawReport.instrs_after) }
          : {}),
        passes,
        sections,
        raw: rawReport,
      };

      const wat =
        watFromExport ||
        (typeof rawReport?.wat_after === 'string' && rawReport.wat_after.length > 0
          ? rawReport.wat_after
          : typeof rawReport?.wat === 'string' && rawReport.wat.length > 0
            ? rawReport.wat
            : undefined);

      /** @type {import('./index.d.ts').OptimizeResult} */
      const result = {
        bytes: outBytes,
        originalSize,
        optimizedSize,
        savedBytes,
        savedPercent,
        elapsedMs,
        report,
      };
      if (opts.emitWat && wat !== undefined) {
        result.wat = wat;
      }
      return result;
    } catch (err) {
      if (err instanceof WebAssembly.RuntimeError) {
        trapped = true;
        this._recoverFromTrap(err);
      }
      throw err;
    } finally {
      if (!trapped) {
        if (pgoSlice.ptr !== 0) {
          this._dealloc(pgoSlice.ptr, pgoSlice.len);
        }
        if (pgoProfileSet && typeof this._e.clear_pgo_profile === 'function') {
          try {
            this._e.clear_pgo_profile(this._handle);
          } catch {
            // Ignore cleanup failure if handle is already torn down
          }
        }
        this._dealloc(inSlice.ptr, inSlice.len);
      }
    }
  }

  /**
   * Inspect a WebAssembly binary and return structural counts, section sizes, and optional WAT.
   * @param {Uint8Array | ArrayBuffer | ArrayBufferView} input
   * @param {{ emitWat?: boolean }} [options]
   * @returns {import('./index.d.ts').InspectResult}
   */
  inspect(input, options = {}) {
    this._ensureActive();
    const bytes = toUint8Array(input);
    const flags = options.emitWat ? FLAG_EMIT_WAT : 0;

    let inSlice = { ptr: 0, len: 0 };
    let trapped = false;
    try {
      inSlice = this._writeBytes(bytes);
      const rc = Number(this._e.inspect_wasm(this._handle, inSlice.ptr, inSlice.len, flags));
      if (rc < 0) {
        const msg = this._readLastError() || `inspect_wasm failed with code ${rc}`;
        this._freeOutput();
        throw new BloodyWasmOptimizerError(msg, { code: rc });
      }

      const jsonText = this._readLastReportJson();
      const watFromExport = options.emitWat ? this._readLastWat() : '';
      this._freeOutput();

      let raw = null;
      if (jsonText) {
        try {
          raw = JSON.parse(jsonText);
        } catch {
          raw = null;
        }
      }

      const sections = scanWasmSections(bytes);
      const imports = Array.isArray(raw?.imports)
        ? raw.imports.map((imp) =>
            typeof imp === 'object' && imp !== null
              ? {
                  module: String(imp.module ?? ''),
                  name: String(imp.name ?? ''),
                  kind: String(imp.kind ?? 'func'),
                }
              : { module: '', name: String(imp), kind: 'unknown' }
          )
        : [];
      const exports = Array.isArray(raw?.exports)
        ? raw.exports.map((exp) =>
            typeof exp === 'object' && exp !== null
              ? {
                  name: String(exp.name ?? ''),
                  kind: String(exp.kind ?? 'func'),
                  index: Number(exp.index ?? 0),
                }
              : { name: String(exp), kind: 'unknown', index: 0 }
          )
        : [];
      const wat =
        watFromExport ||
        (typeof raw?.wat === 'string' && raw.wat.length > 0
          ? raw.wat
          : typeof raw?.wat_preview === 'string' && raw.wat_preview.length > 0
            ? raw.wat_preview
            : undefined);

      /** @type {import('./index.d.ts').InspectResult} */
      const res = {
        size: Number(raw?.total_bytes ?? bytes.byteLength),
        valid: raw?.ok !== undefined ? Boolean(raw.ok) : raw?.valid !== undefined ? Boolean(raw.valid) : true,
        typeCount: Number(raw?.type_count ?? raw?.types ?? 0),
        importCount: Number(raw?.import_count ?? raw?.imports_count ?? imports.length),
        functionCount: Number(raw?.func_count ?? raw?.function_count ?? raw?.functions ?? 0),
        tableCount: Number(raw?.table_count ?? raw?.tables ?? 0),
        memoryCount: Number(raw?.memory_count ?? raw?.memories ?? 0),
        globalCount: Number(raw?.global_count ?? raw?.globals ?? 0),
        exportCount: Number(raw?.export_count ?? raw?.exports_count ?? exports.length),
        elementCount: Number(raw?.elem_count ?? raw?.element_count ?? raw?.elements ?? 0),
        dataCount: Number(raw?.data_count ?? raw?.data_segments ?? 0),
        customSectionCount: Number(
          raw?.custom_count ??
            raw?.custom_section_count ??
            raw?.custom_sections ??
            sections.filter((s) => s.id === 0).length
        ),
        totalInstructions: Number(raw?.total_instrs ?? 0),
        imports,
        exports,
        sections,
        raw,
      };
      if (wat !== undefined) {
        res.wat = wat;
      }
      return res;
    } catch (err) {
      if (err instanceof WebAssembly.RuntimeError) {
        trapped = true;
        this._recoverFromTrap(err);
      }
      throw err;
    } finally {
      if (!trapped) {
        this._dealloc(inSlice.ptr, inSlice.len);
      }
    }
  }

  /**
   * Losslessly pack a valid `.wasm` binary into the `BWASM\x01` 16-stream columnar wire
   * container (for dramatically smaller Brotli/Gzip transfer size; unpack via pure-JS `unpackWire()`).
   * @param {Uint8Array | ArrayBuffer | ArrayBufferView} input
   * @returns {Uint8Array}
   */
  packWire(input) {
    this._ensureActive();
    if (typeof this._e.pack_wire_wasm !== 'function') {
      throw new BloodyWasmOptimizerError(
        'bloodywasm-optimizer.wasm does not export pack_wire_wasm (v15.0+ ABI required)'
      );
    }
    const bytes = toUint8Array(input);
    let inSlice = { ptr: 0, len: 0 };
    let trapped = false;
    try {
      inSlice = this._writeBytes(bytes);
      const rc = Number(this._e.pack_wire_wasm(this._handle, inSlice.ptr, inSlice.len));
      if (rc < 0) {
        const msg = this._readLastError() || `pack_wire_wasm failed with code ${rc}`;
        this._freeOutput();
        throw new BloodyWasmOptimizerError(msg, { code: rc });
      }
      const outBytes = this._readOutputBytes(rc > 0 ? rc : undefined);
      this._freeOutput();
      return outBytes;
    } catch (err) {
      if (err instanceof WebAssembly.RuntimeError) {
        trapped = true;
        this._recoverFromTrap(err);
      }
      throw err;
    } finally {
      if (!trapped) {
        this._dealloc(inSlice.ptr, inSlice.len);
      }
    }
  }

  /**
   * Losslessly unpack a `BWASM\x01` wire container back into the exact bit-identical `.wasm`
   * using the compiled Wasm codec (for zero-Wasm browser decoding, use `unpackWire()` instead).
   * @param {Uint8Array | ArrayBuffer | ArrayBufferView} input
   * @returns {Uint8Array}
   */
  unpackWireWasm(input) {
    this._ensureActive();
    if (typeof this._e.unpack_wire_wasm !== 'function') {
      throw new BloodyWasmOptimizerError(
        'bloodywasm-optimizer.wasm does not export unpack_wire_wasm (v15.0+ ABI required)'
      );
    }
    const bytes = toUint8Array(input);
    let inSlice = { ptr: 0, len: 0 };
    let trapped = false;
    try {
      inSlice = this._writeBytes(bytes);
      const rc = Number(this._e.unpack_wire_wasm(this._handle, inSlice.ptr, inSlice.len));
      if (rc < 0) {
        const msg = this._readLastError() || `unpack_wire_wasm failed with code ${rc}`;
        this._freeOutput();
        throw new BloodyWasmOptimizerError(msg, { code: rc });
      }
      const outBytes = this._readOutputBytes(rc > 0 ? rc : undefined);
      this._freeOutput();
      return outBytes;
    } catch (err) {
      if (err instanceof WebAssembly.RuntimeError) {
        trapped = true;
        this._recoverFromTrap(err);
      }
      throw err;
    } finally {
      if (!trapped) {
        this._dealloc(inSlice.ptr, inSlice.len);
      }
    }
  }
}

/**
 * Load `bloodywasm-optimizer.wasm`, verify ZERO host imports, compile & cache the
 * `WebAssembly.Module`, and return a ready `BloodyWasmOptimizer`.
 * @param {import('./index.d.ts').WasmSource} [wasmSource]
 * @returns {Promise<BloodyWasmOptimizer>}
 */
export async function createOptimizer(wasmSource) {
  const { module, byteLength } = await loadWasmModule(wasmSource);

  const imports = WebAssembly.Module.imports(module);
  if (imports.length !== 0) {
    const names = imports.map((i) => `${i.module}.${i.name}`).join(', ');
    throw new BloodyWasmOptimizerError(
      `bloodywasm-optimizer.wasm must have 0 host imports, found ${imports.length}: ${names}`
    );
  }

  const instance = instantiateClean(module);
  const e = instance.exports;

  const hasAlloc = typeof e.alloc === 'function' || typeof e.blood_alloc === 'function';
  const hasDealloc = typeof e.dealloc === 'function' || typeof e.blood_free === 'function';
  if (!hasAlloc || !hasDealloc) {
    throw new BloodyWasmOptimizerError(
      'bloodywasm-optimizer.wasm is missing required allocator exports (alloc/dealloc)'
    );
  }
  const required = [
    'abi_version',
    'create',
    'destroy',
    'optimize_wasm',
    'last_output_len',
    'copy_output',
    'free_output',
    'inspect_wasm',
    'last_report_json_len',
    'last_report_json',
    'last_wat_len',
    'last_wat',
    'last_error_len',
    'last_error',
  ];
  for (const name of required) {
    if (typeof e[name] !== 'function') {
      throw new BloodyWasmOptimizerError(
        `bloodywasm-optimizer.wasm is missing required export: ${name}`
      );
    }
  }

  return new BloodyWasmOptimizer(module, instance, byteLength);
}

/** @type {Promise<BloodyWasmOptimizer> | null} */
let defaultOptimizerPromise = null;

async function getDefaultOptimizer(wasmSource) {
  if (wasmSource !== undefined) {
    return createOptimizer(wasmSource);
  }
  if (!defaultOptimizerPromise) {
    defaultOptimizerPromise = createOptimizer().catch((err) => {
      defaultOptimizerPromise = null;
      throw err;
    });
  }
  return defaultOptimizerPromise;
}

/**
 * One-shot helper: optimize WebAssembly bytes using a cached `BloodyWasmOptimizer` instance.
 * @param {Uint8Array | ArrayBuffer | ArrayBufferView} bytes
 * @param {import('./index.d.ts').TopLevelOptimizeOptions} [options]
 * @returns {Promise<import('./index.d.ts').OptimizeResult>}
 */
export async function optimizeWasm(bytes, options = {}) {
  const optimizer = await getDefaultOptimizer(options?.wasmSource);
  return optimizer.optimize(bytes, options);
}

/**
 * One-shot helper: inspect WebAssembly bytes using a cached `BloodyWasmOptimizer` instance.
 * @param {Uint8Array | ArrayBuffer | ArrayBufferView} bytes
 * @param {import('./index.d.ts').InspectOptions} [options]
 * @returns {Promise<import('./index.d.ts').InspectResult>}
 */
export async function inspectWasm(bytes, options = {}) {
  const optimizer = await getDefaultOptimizer(options?.wasmSource);
  return optimizer.inspect(bytes, options);
}

/**
 * Extract the collected zero-import Auto-PGO `.bwo-pgo` profile buffer from an
 * executed WebAssembly instance instrumented with `{ pgoInstrument: true }`.
 *
 * Reads `__bwo_pgo_ptr()` and `__bwo_pgo_len()` out of the instance's exported
 * linear memory and returns an independent `Uint8Array` copy ready to pass to
 * `optimize(..., { pgoProfile })`.
 *
 * @param {WebAssembly.Instance | WebAssembly.Exports} instanceOrExports
 * @returns {Uint8Array}
 */
export function readPgoProfile(instanceOrExports) {
  const exports =
    instanceOrExports instanceof WebAssembly.Instance
      ? instanceOrExports.exports
      : instanceOrExports;
  if (!exports || typeof exports !== 'object') {
    throw new TypeError('Expected a WebAssembly.Instance or WebAssembly.Exports object');
  }
  const ptrFn = exports.__bwo_pgo_ptr;
  const lenFn = exports.__bwo_pgo_len;
  if (typeof ptrFn !== 'function' || typeof lenFn !== 'function') {
    throw new BloodyWasmOptimizerError(
      'Instrumented Wasm instance is missing __bwo_pgo_ptr() / __bwo_pgo_len() exports'
    );
  }
  let memory = exports.memory;
  if (!(memory instanceof WebAssembly.Memory)) {
    for (const val of Object.values(exports)) {
      if (val instanceof WebAssembly.Memory) {
        memory = val;
        break;
      }
    }
  }
  if (!(memory instanceof WebAssembly.Memory)) {
    throw new BloodyWasmOptimizerError(
      'Instrumented Wasm instance does not export WebAssembly.Memory'
    );
  }
  const ptr = Number(ptrFn()) >>> 0;
  const len = Number(lenFn()) >>> 0;
  if (len === 0) {
    return new Uint8Array(0);
  }
  if (ptr + len > memory.buffer.byteLength) {
    throw new BloodyWasmOptimizerError(
      `Invalid PGO profile slice [${ptr}..${ptr + len}) exceeds memory size ${memory.buffer.byteLength}`
    );
  }
  return new Uint8Array(memory.buffer, ptr, len).slice();
}

/**
 * One-shot helper: losslessly pack `.wasm` bytes into a `BWASM\x01` columnar wire container.
 * @param {Uint8Array | ArrayBuffer | ArrayBufferView} bytes
 * @param {{ wasmSource?: import('./index.d.ts').WasmSource }} [options]
 * @returns {Promise<Uint8Array>}
 */
export async function packWire(bytes, options = {}) {
  const optimizer = await getDefaultOptimizer(options?.wasmSource);
  return optimizer.packWire(bytes);
}

/**
 * One-shot helper: losslessly unpack `BWASM\x01` bytes via the compiled Wasm codec.
 * For zero-Wasm browser runtime decoding, import `unpackWire` directly (or `bloodywasm-optimizer/unpack`).
 * @param {Uint8Array | ArrayBuffer | ArrayBufferView} bytes
 * @param {{ wasmSource?: import('./index.d.ts').WasmSource }} [options]
 * @returns {Promise<Uint8Array>}
 */
export async function unpackWireWasm(bytes, options = {}) {
  const optimizer = await getDefaultOptimizer(options?.wasmSource);
  return optimizer.unpackWireWasm(bytes);
}

export default {
  createOptimizer,
  optimizeWasm,
  inspectWasm,
  packWire,
  unpackWire,
  unpackWireWasm,
  isWireWasm,
  readPgoProfile,
  BloodyWasmOptimizer,
  BloodyWasmOptimizerError,
  OPTIMIZATION_LEVELS,
};
