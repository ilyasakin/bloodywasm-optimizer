export type WasmSource =
  | Uint8Array
  | ArrayBuffer
  | ArrayBufferView
  | WebAssembly.Module
  | URL
  | Response
  | string;

export type OptimizationLevel = 'O0' | 'O1' | 'O2' | 'O3' | 'Os' | 'Oz';

export interface OptimizeOptions {
  /** Optimization preset level. Defaults to `'O2'`. */
  level?: OptimizationLevel;
  /** Repeat the optimization pipeline until output byte size stops shrinking (fixed-point). */
  converge?: boolean;
  /** Strip debug custom sections (`name`, `.debug_*`, `sourceMappingURL`, etc.). */
  stripDebug?: boolean;
  /** Strip the `producers` custom section. */
  stripProducers?: boolean;
  /** Strip the `target_features` custom section. */
  stripTargetFeatures?: boolean;
  /** Include WAT disassembly text in the returned result (`wat`). */
  emitWat?: boolean;
  /** Enable 4-gram Jaccard TSP + adjacent local alignment wire clustering (`--optimize-for-wire`). */
  optimizeForWire?: boolean;
  /** Enable WebAssembly 2.0 tail-call optimization (`return_call` / `return_call_indirect`). */
  enableTailCall?: boolean;
  /**
   * Opt-in WebAssembly Relaxed SIMD lowering (`--enable-relaxed-simd`, flag `0x2000`):
   * fuses `f32x4`/`f64x2` mul+add into `relaxed_madd` and lowers safe LUTs to `i8x16.relaxed_swizzle`.
   * Disabled (`false`) by default.
   */
  enableRelaxedSimd?: boolean;
  /**
   * Opt-in aggressive speed mode (`--traps-never-happen` / `--assume-no-traps`):
   * assumes traps (`unreachable`, bounds/overflow checks) never execute at runtime
   * and eliminates trap-only branches. Disabled (`false`) by default.
   */
  trapsNeverHappen?: boolean;
  /**
   * Emit a zero-import Auto-PGO instrumented `.wasm` binary (`--pgo-instrument`, flag `0x1000`)
   * preserving original function indices `0..N-1` 1:1 and exporting `__bwo_pgo_ptr()` / `__bwo_pgo_len()`.
   */
  pgoInstrument?: boolean;
  /**
   * Binary `.bwo-pgo` runtime profile collected from a `--pgo-instrument` run (`--pgo-use`).
   * Guides BOLT `HFSort+` layout, Hot/Warm/Cold splitting, PGO inlining, Top-K `call_indirect`
   * promotion, and mispredict-guided `CMOVConversion`.
   */
  pgoProfile?: Uint8Array | ArrayBuffer | ArrayBufferView;
}

export interface TopLevelOptimizeOptions extends OptimizeOptions {
  /** Optional custom `bloodywasm-optimizer.wasm` binary source. */
  wasmSource?: WasmSource;
}

export interface InspectOptions {
  /** Include WAT disassembly text in the inspection result. */
  emitWat?: boolean;
  /** Optional custom `bloodywasm-optimizer.wasm` binary source (for top-level `inspectWasm`). */
  wasmSource?: WasmSource;
}

export interface SectionSize {
  id: number;
  name: string;
  beforeBytes: number;
  afterBytes: number;
  deltaBytes: number;
}

export interface PassEntry {
  name: string;
  beforeBytes: number;
  afterBytes: number;
  deltaBytes: number;
  changed: boolean;
  iteration?: number;
}

export interface PassReport {
  level: OptimizationLevel;
  converge: boolean;
  iterations: number;
  originalSize: number;
  optimizedSize: number;
  savedBytes: number;
  savedPercent: number;
  funcsBefore?: number;
  funcsAfter?: number;
  instrsBefore?: number;
  instrsAfter?: number;
  passes: PassEntry[];
  sections: SectionSize[];
  raw: Record<string, unknown> | null;
}

export interface OptimizeResult {
  /** Optimized WebAssembly binary bytes. */
  bytes: Uint8Array;
  /** Input binary size in bytes. */
  originalSize: number;
  /** Output binary size in bytes. */
  optimizedSize: number;
  /** Net bytes saved (`originalSize - optimizedSize`). */
  savedBytes: number;
  /** Percentage of bytes saved (`(savedBytes / originalSize) * 100`). */
  savedPercent: number;
  /** Wall-clock optimization time in milliseconds. */
  elapsedMs: number;
  /** Structured pass-by-pass and section-by-section telemetry report. */
  report: PassReport;
  /** Optional WAT disassembly of the optimized module (when `emitWat: true`). */
  wat?: string;
}

export interface InspectSection {
  id: number;
  name: string;
  bytes: number;
  customName?: string;
}

export interface InspectImportEntry {
  module: string;
  name: string;
  kind: string;
}

export interface InspectExportEntry {
  name: string;
  kind: string;
  index: number;
}

export interface InspectResult {
  size: number;
  valid: boolean;
  typeCount: number;
  importCount: number;
  functionCount: number;
  tableCount: number;
  memoryCount: number;
  globalCount: number;
  exportCount: number;
  elementCount: number;
  dataCount: number;
  customSectionCount: number;
  totalInstructions: number;
  imports: InspectImportEntry[];
  exports: InspectExportEntry[];
  sections: InspectSection[];
  wat?: string;
  raw: Record<string, unknown> | null;
}

export class BloodyWasmOptimizerError extends Error {
  code: number;
  cause?: unknown;
  constructor(message: string, details?: { code?: number; cause?: unknown });
}

export const OPTIMIZATION_LEVELS: readonly OptimizationLevel[];

export class BloodyWasmOptimizer {
  /** ABI version reported by `abi_version()`. */
  readonly abiVersion: number;
  /** Compiled WebAssembly.Module cached for instant clean re-instantiation on trap recovery. */
  readonly module: WebAssembly.Module;
  /** Host imports required by the compiled optimizer Wasm module (always empty `[]`). */
  readonly imports: WebAssembly.ModuleImportDescriptor[];
  /** Raw byte length of the loaded optimizer Wasm binary (or `null` if passed a precompiled module). */
  readonly wasmBytesLength: number | null;
  /** Count of automatic trap recoveries performed on this optimizer instance. */
  readonly recoveryCount: number;

  /**
   * Optimize a WebAssembly binary with the configured level and flags.
   * Automatically recovers from any Wasm runtime trap by re-instantiating from the cached module.
   */
  optimize(bytes: Uint8Array | ArrayBuffer | ArrayBufferView, options?: OptimizeOptions): OptimizeResult;

  /**
   * Inspect a WebAssembly binary and return structural counts, section sizes, and optional WAT.
   */
  inspect(bytes: Uint8Array | ArrayBuffer | ArrayBufferView, options?: Pick<InspectOptions, 'emitWat'>): InspectResult;

  /**
   * Losslessly pack a valid `.wasm` binary into a `BWASM\x01` 16-stream columnar wire container.
   */
  packWire(bytes: Uint8Array | ArrayBuffer | ArrayBufferView): Uint8Array;

  /**
   * Losslessly unpack a `BWASM\x01` wire container back into the exact bit-identical `.wasm` via Wasm.
   */
  unpackWireWasm(bytes: Uint8Array | ArrayBuffer | ArrayBufferView): Uint8Array;

  /**
   * Explicitly replace the underlying Wasm instance with a fresh clean instance from the cached module.
   */
  reset(): void;

  /**
   * Release the underlying Wasm optimizer handle.
   */
  dispose(): void;
}

/**
 * Load `bloodywasm-optimizer.wasm`, verify ZERO host imports, compile and cache the
 * `WebAssembly.Module`, and return a ready `BloodyWasmOptimizer` instance.
 */
export function createOptimizer(wasmSource?: WasmSource): Promise<BloodyWasmOptimizer>;

/**
 * One-shot helper: optimize WebAssembly bytes using a cached `BloodyWasmOptimizer` instance.
 */
export function optimizeWasm(
  bytes: Uint8Array | ArrayBuffer | ArrayBufferView,
  options?: TopLevelOptimizeOptions
): Promise<OptimizeResult>;

/**
 * One-shot helper: inspect WebAssembly bytes using a cached `BloodyWasmOptimizer` instance.
 */
export function inspectWasm(
  bytes: Uint8Array | ArrayBuffer | ArrayBufferView,
  options?: InspectOptions
): Promise<InspectResult>;

/**
 * O(1) check whether a buffer starts with the 6-byte `BWASM\x01` columnar wire header.
 */
export function isWireWasm(
  bytes: Uint8Array | ArrayBuffer | ArrayBufferView
): boolean;

/**
 * Losslessly unpack a `BWASM\x01` columnar wire container back into the exact
 * bit-identical WebAssembly binary (`.wasm`) in pure JavaScript (zero Wasm, zero deps).
 */
export function unpackWire(
  bwasm: Uint8Array | ArrayBuffer | ArrayBufferView
): Uint8Array;

/**
 * One-shot helper: losslessly pack `.wasm` bytes into a `BWASM\x01` columnar wire container.
 */
export function packWire(
  bytes: Uint8Array | ArrayBuffer | ArrayBufferView,
  options?: { wasmSource?: WasmSource }
): Promise<Uint8Array>;

/**
 * One-shot helper: losslessly unpack `BWASM\x01` bytes via the compiled Wasm codec.
 */
export function unpackWireWasm(
  bytes: Uint8Array | ArrayBuffer | ArrayBufferView,
  options?: { wasmSource?: WasmSource }
): Promise<Uint8Array>;

/**
 * Extract the collected zero-import Auto-PGO `.bwo-pgo` profile buffer from an executed
 * WebAssembly instance instrumented with `{ pgoInstrument: true }`.
 */
export function readPgoProfile(
  instanceOrExports: WebAssembly.Instance | WebAssembly.Exports
): Uint8Array;

declare const _default: {
  createOptimizer: typeof createOptimizer;
  optimizeWasm: typeof optimizeWasm;
  inspectWasm: typeof inspectWasm;
  packWire: typeof packWire;
  unpackWire: typeof unpackWire;
  unpackWireWasm: typeof unpackWireWasm;
  isWireWasm: typeof isWireWasm;
  readPgoProfile: typeof readPgoProfile;
  BloodyWasmOptimizer: typeof BloodyWasmOptimizer;
  BloodyWasmOptimizerError: typeof BloodyWasmOptimizerError;
  OPTIMIZATION_LEVELS: typeof OPTIMIZATION_LEVELS;
};

export default _default;
