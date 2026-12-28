#!/usr/bin/env node
/**
 * Gate 1 + Gate 2 — W3C WebAssembly 1.0 Spec Suite Verification Harness
 * for `bloodywasm-optimizer`.
 *
 * Runs ALL 74 W3C WebAssembly 1.0 Spec Test Suite files
 * (`/Users/ilyasakin/development/bloodywasm/parity/spec/json/*.json`):
 *   - Gate 1 (Structural Validation): `wasm-tools validate` on EVERY optimized
 *     valid `.wasm` module across `-O1`, `-O2`, `-O3`, `-Os`, `-Oz`, `--converge`.
 *   - Gate 2 (Differential 1:1 Semantic Equivalence):
 *       * Exact IEEE-754 bit-level V8/Node `WebAssembly` execution using Wasm
 *         `f32/f64 <-> i32/i64` reinterpret trampolines (zero JS Number NaN
 *         canonicalization! Preserves exact NaN payloads, signaling NaNs, -0.0).
 *       * Compares unoptimized baseline vs optimized modules on every `module`,
 *         `register`, `action`, `assert_return`, `assert_trap`, `assert_exhaustion`,
 *         and `assert_uninstantiable` command.
 *       * Optional `--bloodywasm` cross-check running optimized spec modules in
 *         `/Users/ilyasakin/development/bloodywasm/dist/bloodywasm` (`--json-stdio`).
 *       * Optional `--backend both` checking Native CLI === Wasm SDK SHA-256 parity.
 *
 * Usage:
 *   node scripts/test-spec.mjs                          # full Gate 1+2 across all 6 levels
 *   node scripts/test-spec.mjs --baseline-only          # verify V8 spec runner on unoptimized spec
 *   node scripts/test-spec.mjs --levels O2,O3,Oz,converge
 *   node scripts/test-spec.mjs --filter i32,f32,memory
 *   node scripts/test-spec.mjs --bloodywasm             # also cross-verify in bloodywasm
 *   node scripts/test-spec.mjs --backend wasm|cli|both
 */
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { cpus, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '..');
const defaultCliBin = join(repoRoot, 'dist', 'bloodywasm-optimizer');
const defaultWasmPath = join(repoRoot, 'dist', 'bloodywasm-optimizer.wasm');
const defaultSpecDir = '/Users/ilyasakin/development/bloodywasm/parity/spec/json';
const defaultBloodyWasmBin = '/Users/ilyasakin/development/bloodywasm/dist/bloodywasm';

const ALL_LEVELS = ['O1', 'O2', 'O3', 'Os', 'Oz', 'converge'];

function parseArgs(argv) {
  const opts = {
    levels: [...ALL_LEVELS],
    filters: [],
    baselineOnly: false,
    backend: 'cli', // 'cli' | 'wasm' | 'both'
    bloodywasm: false,
    bloodywasmLevels: ['Oz', 'converge'],
    specDir: defaultSpecDir,
    cliBin: defaultCliBin,
    wasmPath: defaultWasmPath,
    jobs: Math.min(8, Math.max(1, cpus().length)),
    maxFailures: 30,
    jsonReport: null,
    verbose: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--baseline-only') opts.baselineOnly = true;
    else if (a === '--bloodywasm') opts.bloodywasm = true;
    else if (a === '--verbose' || a === '-v') opts.verbose = true;
    else if (a === '--levels' && i + 1 < argv.length) {
      opts.levels = argv[++i]
        .split(',')
        .map((s) => s.trim().replace(/^-+/, ''))
        .filter(Boolean);
    } else if (a === '--bloodywasm-levels' && i + 1 < argv.length) {
      opts.bloodywasmLevels = argv[++i]
        .split(',')
        .map((s) => s.trim().replace(/^-+/, ''))
        .filter(Boolean);
    } else if ((a === '--filter' || a === '--file') && i + 1 < argv.length) {
      for (const p of argv[++i].split(',')) {
        if (p.trim()) opts.filters.push(p.trim());
      }
    } else if (a === '--backend' && i + 1 < argv.length) {
      opts.backend = argv[++i].trim();
    } else if (a === '--spec-dir' && i + 1 < argv.length) {
      opts.specDir = resolve(argv[++i]);
    } else if (a === '--cli' && i + 1 < argv.length) {
      opts.cliBin = resolve(argv[++i]);
    } else if (a === '--wasm' && i + 1 < argv.length) {
      opts.wasmPath = resolve(argv[++i]);
    } else if ((a === '--jobs' || a === '-j') && i + 1 < argv.length) {
      opts.jobs = Math.max(1, Number(argv[++i]) || 4);
    } else if (a === '--max-failures' && i + 1 < argv.length) {
      opts.maxFailures = Math.max(1, Number(argv[++i]) || 30);
    } else if (a === '--json-report' && i + 1 < argv.length) {
      opts.jsonReport = resolve(argv[++i]);
    } else if (a === '-h' || a === '--help') {
      console.log(`Usage: node scripts/test-spec.mjs [options]
  --baseline-only               Run V8 spec harness on unoptimized spec modules only
  --levels <O1,O2,O3,Os,Oz,converge>  Optimization levels to verify (default: all 6)
  --filter <a,b,...>            Filter spec JSON files by substring
  --backend <cli|wasm|both>     Optimizer backend (default: cli)
  --bloodywasm                  Also verify optimized modules inside bloodywasm runtime
  --bloodywasm-levels <l1,l2>   Levels to verify with bloodywasm (default: Oz,converge)
  --jobs <N>                    Parallel workers (default: min(8, CPUs))
  --max-failures <N>            Max failure diagnostics to display (default: 30)
  --json-report <path>          Write JSON summary report`);
      process.exit(0);
    } else {
      console.error(`Unknown argument: ${a}`);
      process.exit(2);
    }
  }
  return opts;
}

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function levelToCliFlags(level) {
  if (level === 'converge') return ['-Oz', '--converge'];
  return [`-${level}`];
}

function levelToSdkOpts(level) {
  if (level === 'converge') return { level: 'Oz', converge: true };
  return { level };
}

// ============================================================================
// Lightweight Wasm binary parser for exact exported function/global signatures
// ============================================================================

const VALTYPE_NAMES = {
  0x7f: 'i32',
  0x7e: 'i64',
  0x7d: 'f32',
  0x7c: 'f64',
  0x7b: 'v128',
  0x70: 'funcref',
  0x6f: 'externref',
};

const VALTYPE_BYTES = {
  i32: 0x7f,
  i64: 0x7e,
  f32: 0x7d,
  f64: 0x7c,
};

function parseModuleSignatures(wasmBytes) {
  const b = wasmBytes;
  let pos = 8; // skip magic + version
  const types = [];
  const funcTypes = [];
  const globalTypes = [];
  const exportFuncs = new Map();
  const exportGlobals = new Map();

  const readUleb = () => {
    let res = 0;
    let shift = 0;
    while (pos < b.length) {
      const byte = b[pos++];
      res |= (byte & 0x7f) << shift;
      if ((byte & 0x80) === 0) return res >>> 0;
      shift += 7;
    }
    throw new Error('Unexpected EOF reading ULEB128');
  };

  const utf8Dec = new TextDecoder('utf-8', { ignoreBOM: true });
  const readStr = () => {
    const len = readUleb();
    const s = utf8Dec.decode(b.subarray(pos, pos + len));
    pos += len;
    return s;
  };

  const skipLimits = () => {
    const flags = b[pos++];
    readUleb();
    if (flags & 1) readUleb();
  };

  const skipInitExpr = () => {
    while (pos < b.length) {
      const op = b[pos++];
      if (op === 0x0b) return;
      if (op === 0x41 || op === 0x42) {
        // sleb32 / sleb64
        while (pos < b.length && (b[pos++] & 0x80) !== 0) {}
      } else if (op === 0x43) {
        pos += 4;
      } else if (op === 0x44) {
        pos += 8;
      } else if (op === 0x23 || op === 0xd0 || op === 0xd2) {
        readUleb();
      } else if (op === 0xfd) {
        readUleb();
        pos += 16;
      }
    }
  };

  while (pos < b.length) {
    const secId = b[pos++];
    const secSize = readUleb();
    const secEnd = pos + secSize;

    if (secId === 1) {
      // Type section
      const count = readUleb();
      for (let i = 0; i < count; i++) {
        const form = b[pos++];
        if (form !== 0x60) break;
        const nParams = readUleb();
        const params = [];
        for (let j = 0; j < nParams; j++) params.push(VALTYPE_NAMES[b[pos++]] || 'unknown');
        const nResults = readUleb();
        const results = [];
        for (let j = 0; j < nResults; j++) results.push(VALTYPE_NAMES[b[pos++]] || 'unknown');
        types.push({ params, results });
      }
    } else if (secId === 2) {
      // Import section
      const count = readUleb();
      for (let i = 0; i < count; i++) {
        readStr();
        readStr();
        const kind = b[pos++];
        if (kind === 0) {
          funcTypes.push(readUleb());
        } else if (kind === 1) {
          pos++; // elemtype
          skipLimits();
        } else if (kind === 2) {
          skipLimits();
        } else if (kind === 3) {
          const vt = VALTYPE_NAMES[b[pos++]] || 'unknown';
          const mut = b[pos++] === 1;
          globalTypes.push({ type: vt, mutable: mut });
        }
      }
    } else if (secId === 3) {
      // Function section
      const count = readUleb();
      for (let i = 0; i < count; i++) funcTypes.push(readUleb());
    } else if (secId === 6) {
      // Global section
      const count = readUleb();
      for (let i = 0; i < count; i++) {
        const vt = VALTYPE_NAMES[b[pos++]] || 'unknown';
        const mut = b[pos++] === 1;
        globalTypes.push({ type: vt, mutable: mut });
        skipInitExpr();
      }
    } else if (secId === 7) {
      // Export section
      const count = readUleb();
      for (let i = 0; i < count; i++) {
        const name = readStr();
        const kind = b[pos++];
        const idx = readUleb();
        if (kind === 0) {
          const tIdx = funcTypes[idx];
          if (tIdx !== undefined && types[tIdx]) {
            exportFuncs.set(name, types[tIdx]);
          }
        } else if (kind === 3) {
          if (globalTypes[idx]) {
            exportGlobals.set(name, globalTypes[idx]);
          }
        }
      }
    }

    pos = secEnd;
  }

  return { exportFuncs, exportGlobals };
}

// ============================================================================
// Exact-bit Wasm Reinterpret Trampolines (Zero JS float NaN canonicalization!)
// ============================================================================

function uleb(n) {
  const out = [];
  let v = n >>> 0;
  do {
    let byte = v & 0x7f;
    v >>>= 7;
    if (v !== 0) byte |= 0x80;
    out.push(byte);
  } while (v !== 0);
  return out;
}

function wasmStr(s) {
  const bytes = [...new TextEncoder().encode(s)];
  return [...uleb(bytes.length), ...bytes];
}

function wasmSection(id, payload) {
  return [id, ...uleb(payload.length), ...payload];
}

const funcTrampolineCache = new Map();

function rawTypeOf(t) {
  if (t === 'f32') return 'i32';
  if (t === 'f64') return 'i64';
  return t;
}

/**
 * Compile (and cache) a tiny Wasm module that imports `t.f` with exact signature
 * `(params) -> (results)` and exports `run` taking/returning raw bit patterns
 * (`f32` as `i32`, `f64` as `i64`), using `f32.reinterpret_i32` / `i32.reinterpret_f32`
 * and `f64.reinterpret_i64` / `i64.reinterpret_f64`.
 */
function getFuncTrampolineModule(sig) {
  const key = `${sig.params.join(',')}->${sig.results.join(',')}`;
  let mod = funcTrampolineCache.get(key);
  if (mod) return mod;

  const rawParams = sig.params.map(rawTypeOf);
  const rawResults = sig.results.map(rawTypeOf);

  const typePayload = [
    ...uleb(2),
    // type 0: imported target fn
    0x60,
    ...uleb(sig.params.length),
    ...sig.params.map((t) => VALTYPE_BYTES[t]),
    ...uleb(sig.results.length),
    ...sig.results.map((t) => VALTYPE_BYTES[t]),
    // type 1: exported raw-bit trampoline
    0x60,
    ...uleb(rawParams.length),
    ...rawParams.map((t) => VALTYPE_BYTES[t]),
    ...uleb(rawResults.length),
    ...rawResults.map((t) => VALTYPE_BYTES[t]),
  ];

  const importPayload = [...uleb(1), ...wasmStr('t'), ...wasmStr('f'), 0x00, ...uleb(0)];
  const funcPayload = [...uleb(1), ...uleb(1)];
  const exportPayload = [...uleb(1), ...wasmStr('run'), 0x00, ...uleb(1)];

  const code = [];
  for (let i = 0; i < sig.params.length; i++) {
    code.push(0x20, ...uleb(i)); // local.get i
    if (sig.params[i] === 'f32') code.push(0xbe); // f32.reinterpret_i32
    else if (sig.params[i] === 'f64') code.push(0xbf); // f64.reinterpret_i64
  }
  code.push(0x10, ...uleb(0)); // call 0 (imported target)
  // Handle single or multi-value results: for 1 result, reinterpret directly;
  // for >1 results, stash into locals and reinterpret in order.
  const locals = [];
  if (sig.results.length === 1) {
    if (sig.results[0] === 'f32') code.push(0xbc); // i32.reinterpret_f32
    else if (sig.results[0] === 'f64') code.push(0xbd); // i64.reinterpret_f64
  } else if (sig.results.length > 1) {
    const baseLocal = sig.params.length;
    for (let i = 0; i < sig.results.length; i++) {
      locals.push([1, VALTYPE_BYTES[sig.results[i]]]);
    }
    for (let i = sig.results.length - 1; i >= 0; i--) {
      code.push(0x21, ...uleb(baseLocal + i)); // local.set
    }
    for (let i = 0; i < sig.results.length; i++) {
      code.push(0x20, ...uleb(baseLocal + i)); // local.get
      if (sig.results[i] === 'f32') code.push(0xbc);
      else if (sig.results[i] === 'f64') code.push(0xbd);
    }
  }
  code.push(0x0b); // end

  const body = [...uleb(locals.length)];
  for (const [cnt, vt] of locals) body.push(...uleb(cnt), vt);
  body.push(...code);

  const codePayload = [...uleb(1), ...uleb(body.length), ...body];

  const bytes = Uint8Array.from([
    0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
    ...wasmSection(1, typePayload),
    ...wasmSection(2, importPayload),
    ...wasmSection(3, funcPayload),
    ...wasmSection(7, exportPayload),
    ...wasmSection(10, codePayload),
  ]);

  mod = new WebAssembly.Module(bytes);
  funcTrampolineCache.set(key, mod);
  return mod;
}

const globalTrampolineCache = new Map();

function getGlobalTrampolineModule(type, mutable) {
  const key = `${type}:${mutable ? 1 : 0}`;
  let mod = globalTrampolineCache.get(key);
  if (mod) return mod;

  const rawRes = rawTypeOf(type);
  const typePayload = [...uleb(1), 0x60, 0x00, 0x01, VALTYPE_BYTES[rawRes]];
  const importPayload = [
    ...uleb(1),
    ...wasmStr('t'),
    ...wasmStr('g'),
    0x03,
    VALTYPE_BYTES[type],
    mutable ? 1 : 0,
  ];
  const funcPayload = [...uleb(1), ...uleb(0)];
  const exportPayload = [...uleb(1), ...wasmStr('get'), 0x00, ...uleb(0)];
  const body = [0x00, 0x23, 0x00]; // 0 locals, global.get 0
  if (type === 'f32') body.push(0xbc);
  else if (type === 'f64') body.push(0xbd);
  body.push(0x0b);
  const codePayload = [...uleb(1), ...uleb(body.length), ...body];

  const bytes = Uint8Array.from([
    0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
    ...wasmSection(1, typePayload),
    ...wasmSection(2, importPayload),
    ...wasmSection(3, funcPayload),
    ...wasmSection(7, exportPayload),
    ...wasmSection(10, codePayload),
  ]);

  mod = new WebAssembly.Module(bytes);
  globalTrampolineCache.set(key, mod);
  return mod;
}

// ============================================================================
// Exact W3C Spec Value Encoding & Matching
// ============================================================================

function encodeSpecArgRaw(arg) {
  const t = arg.type;
  const raw = String(arg.value);
  if (t === 'i32' || t === 'f32') {
    return Number(BigInt.asIntN(32, BigInt(raw))) | 0;
  }
  if (t === 'i64' || t === 'f64') {
    return BigInt.asIntN(64, BigInt(raw));
  }
  throw new Error(`Unsupported spec arg type: ${t}`);
}

function decodeRawResult(val, type) {
  if (type === 'i32') {
    return { type: 'i32', bits: BigInt.asUintN(32, BigInt(val | 0)) };
  }
  if (type === 'i64') {
    return { type: 'i64', bits: BigInt.asUintN(64, BigInt(val)) };
  }
  if (type === 'f32') {
    return { type: 'f32', bits: BigInt.asUintN(32, BigInt(val | 0)) };
  }
  if (type === 'f64') {
    return { type: 'f64', bits: BigInt.asUintN(64, BigInt(val)) };
  }
  throw new Error(`Unsupported result type: ${type}`);
}

function matchExpectedVal(actual, expected) {
  if (!actual || actual.type !== expected.type) {
    return {
      ok: false,
      detail: `type mismatch: got ${actual ? actual.type : 'none'}, want ${expected.type}`,
    };
  }
  const t = expected.type;
  const expStr = String(expected.value);

  if (t === 'i32') {
    const want = BigInt.asUintN(32, BigInt(expStr));
    if (actual.bits !== want) {
      return {
        ok: false,
        detail: `i32 got u32=${actual.bits} (i32=${BigInt.asIntN(32, actual.bits)}), want u32=${want} (i32=${BigInt.asIntN(32, want)})`,
      };
    }
    return { ok: true };
  }
  if (t === 'i64') {
    const want = BigInt.asUintN(64, BigInt(expStr));
    if (actual.bits !== want) {
      return {
        ok: false,
        detail: `i64 got u64=${actual.bits} (i64=${BigInt.asIntN(64, actual.bits)}), want u64=${want} (i64=${BigInt.asIntN(64, want)})`,
      };
    }
    return { ok: true };
  }
  if (t === 'f32') {
    const got = Number(actual.bits) >>> 0;
    if (expStr === 'nan:canonical') {
      if ((got & 0x7fff_ffff) !== 0x7fc0_0000) {
        return {
          ok: false,
          detail: `f32 got 0x${got.toString(16).padStart(8, '0')}, want nan:canonical`,
        };
      }
      return { ok: true };
    }
    if (expStr === 'nan:arithmetic') {
      if ((got & 0x7fc0_0000) !== 0x7fc0_0000) {
        return {
          ok: false,
          detail: `f32 got 0x${got.toString(16).padStart(8, '0')}, want nan:arithmetic`,
        };
      }
      return { ok: true };
    }
    const want = Number(BigInt.asUintN(32, BigInt(expStr))) >>> 0;
    if (got !== want) {
      return {
        ok: false,
        detail: `f32 got 0x${got.toString(16).padStart(8, '0')}, want 0x${want.toString(16).padStart(8, '0')}`,
      };
    }
    return { ok: true };
  }
  if (t === 'f64') {
    const got = actual.bits;
    if (expStr === 'nan:canonical') {
      if ((got & 0x7fff_ffff_ffff_ffffn) !== 0x7ff8_0000_0000_0000n) {
        return {
          ok: false,
          detail: `f64 got 0x${got.toString(16).padStart(16, '0')}, want nan:canonical`,
        };
      }
      return { ok: true };
    }
    if (expStr === 'nan:arithmetic') {
      if ((got & 0x7ff8_0000_0000_0000n) !== 0x7ff8_0000_0000_0000n) {
        return {
          ok: false,
          detail: `f64 got 0x${got.toString(16).padStart(16, '0')}, want nan:arithmetic`,
        };
      }
      return { ok: true };
    }
    const want = BigInt.asUintN(64, BigInt(expStr));
    if (got !== want) {
      return {
        ok: false,
        detail: `f64 got 0x${got.toString(16).padStart(16, '0')}, want 0x${want.toString(16).padStart(16, '0')}`,
      };
    }
    return { ok: true };
  }
  return { ok: false, detail: `unsupported expected type ${t}` };
}

function matchExpectedList(actualList, expectedList) {
  const actual = actualList || [];
  const expected = expectedList || [];
  if (actual.length !== expected.length) {
    return {
      ok: false,
      detail: `arity mismatch: got ${actual.length}, want ${expected.length}`,
    };
  }
  for (let i = 0; i < expected.length; i++) {
    const m = matchExpectedVal(actual[i], expected[i]);
    if (!m.ok) return { ok: false, detail: `result[${i}]: ${m.detail}` };
  }
  return { ok: true };
}

// ============================================================================
// V8 W3C Spec File Executor
// ============================================================================

function createSpectestImports() {
  return {
    spectest: {
      print: () => {},
      print_i32: () => {},
      print_i64: () => {},
      print_f32: () => {},
      print_f64: () => {},
      print_i32_f32: () => {},
      print_f64_f64: () => {},
      global_i32: new WebAssembly.Global({ value: 'i32', mutable: false }, 666),
      global_i64: new WebAssembly.Global({ value: 'i64', mutable: false }, 666n),
      global_f32: new WebAssembly.Global({ value: 'f32', mutable: false }, 666.6),
      global_f64: new WebAssembly.Global({ value: 'f64', mutable: false }, 666.6),
      table: new WebAssembly.Table({ initial: 10, maximum: 20, element: 'anyfunc' }),
      memory: new WebAssembly.Memory({ initial: 1, maximum: 2 }),
    },
  };
}

/**
 * Execute one W3C spec JSON file in V8 using a resolver `getWasmBytes(filename)`
 * that supplies either the original or optimized `.wasm` bytes.
 */
function executeSpecFileInV8(specName, data, getWasmBytes, maxFailures = 30) {
  const imports = createSpectestImports();
  const namedInstances = new Map();
  let current = null; // { instance, sigs, filename }
  let passed = 0;
  let failed = 0;
  const failures = [];
  const outcomes = new Map(); // cmdIdx -> summary for differential comparison

  const recordFail = (cmdIdx, cmd, detail) => {
    failed++;
    if (failures.length < maxFailures) {
      failures.push({
        file: specName,
        line: cmd.line || 0,
        cmdIdx,
        kind: cmd.type,
        filename: cmd.filename || current?.filename || '',
        detail,
      });
    }
  };

  for (let i = 0; i < data.commands.length; i++) {
    const cmd = data.commands[i];

    if (cmd.type === 'module') {
      if (cmd.module_type !== 'binary') continue;
      const bytes = getWasmBytes(cmd.filename);
      try {
        const sigs = parseModuleSignatures(bytes);
        const mod = new WebAssembly.Module(bytes);
        const inst = new WebAssembly.Instance(mod, imports);
        current = { instance: inst, sigs, filename: cmd.filename };
        if (cmd.name) namedInstances.set(cmd.name, current);
        passed++;
        outcomes.set(i, { ok: true, kind: 'module' });
      } catch (err) {
        current = null;
        recordFail(i, cmd, `module instantiation failed (${cmd.filename}): ${err.message}`);
        outcomes.set(i, { ok: false, kind: 'module', error: err.message });
      }
      continue;
    }

    if (cmd.type === 'register') {
      const target = cmd.name ? namedInstances.get(cmd.name) : current;
      if (!target) {
        recordFail(i, cmd, `register "${cmd.as}" failed: missing target module`);
        continue;
      }
      imports[cmd.as] = target.instance.exports;
      continue;
    }

    if (cmd.type === 'assert_uninstantiable' || (cmd.type === 'assert_trap' && !cmd.action && cmd.filename)) {
      if (cmd.module_type === 'text') continue;
      const bytes = getWasmBytes(cmd.filename);
      let trapped = false;
      let errMsg = '';
      try {
        const mod = new WebAssembly.Module(bytes);
        new WebAssembly.Instance(mod, imports);
      } catch (err) {
        if (err instanceof WebAssembly.RuntimeError) {
          trapped = true;
        } else {
          errMsg = `${err.name}: ${err.message}`;
        }
      }
      if (trapped) {
        passed++;
        outcomes.set(i, { ok: true, kind: 'trap' });
      } else {
        recordFail(
          i,
          cmd,
          `${cmd.filename}: expected instantiation trap "${cmd.text || ''}", got ${errMsg || 'success'}`,
        );
        outcomes.set(i, { ok: false, kind: 'no_trap', error: errMsg });
      }
      continue;
    }

    if (
      cmd.type === 'action' ||
      cmd.type === 'assert_return' ||
      cmd.type === 'assert_trap' ||
      cmd.type === 'assert_exhaustion'
    ) {
      const target = cmd.action?.module ? namedInstances.get(cmd.action.module) : current;
      if (!target) {
        recordFail(i, cmd, `no active module instance for ${cmd.action?.field}`);
        continue;
      }
      const field = cmd.action.field;
      const expVal = target.instance.exports[field];
      if (expVal === undefined) {
        recordFail(i, cmd, `missing export "${field}" in ${target.filename}`);
        continue;
      }

      let threw = null;
      let rawResults = [];
      try {
        if (cmd.action.type === 'invoke') {
          const sig = target.sigs.exportFuncs.get(field);
          if (!sig) {
            throw new Error(`missing parsed signature for exported func "${field}"`);
          }
          const needsTrampoline =
            sig.params.some((t) => t === 'f32' || t === 'f64') ||
            sig.results.some((t) => t === 'f32' || t === 'f64');
          const rawArgs = (cmd.action.args || []).map(encodeSpecArgRaw);
          let ret;
          if (needsTrampoline) {
            const trampMod = getFuncTrampolineModule(sig);
            const trampInst = new WebAssembly.Instance(trampMod, { t: { f: expVal } });
            ret = trampInst.exports.run(...rawArgs);
          } else {
            ret = expVal(...rawArgs);
          }
          if (sig.results.length === 0) {
            rawResults = [];
          } else if (sig.results.length === 1) {
            rawResults = [decodeRawResult(ret, sig.results[0])];
          } else {
            rawResults = sig.results.map((t, idx) => decodeRawResult(ret[idx], t));
          }
        } else if (cmd.action.type === 'get') {
          const gSig = target.sigs.exportGlobals.get(field);
          if (!gSig) {
            throw new Error(`missing parsed signature for exported global "${field}"`);
          }
          if (gSig.type === 'f32' || gSig.type === 'f64') {
            const trampMod = getGlobalTrampolineModule(gSig.type, gSig.mutable);
            const trampInst = new WebAssembly.Instance(trampMod, { t: { g: expVal } });
            rawResults = [decodeRawResult(trampInst.exports.get(), gSig.type)];
          } else {
            const v = expVal instanceof WebAssembly.Global ? expVal.value : expVal;
            rawResults = [decodeRawResult(v, gSig.type)];
          }
        } else {
          throw new Error(`unsupported action type: ${cmd.action.type}`);
        }
      } catch (err) {
        threw = err;
      }

      if (cmd.type === 'action') {
        if (!threw) {
          passed++;
          outcomes.set(i, { ok: true, kind: 'return', results: rawResults });
        } else {
          recordFail(i, cmd, `bare action "${field}" trapped: ${threw.name}: ${threw.message}`);
          outcomes.set(i, { ok: false, kind: 'trap', error: threw.message });
        }
      } else if (cmd.type === 'assert_return') {
        if (threw) {
          recordFail(i, cmd, `${field}: unexpected ${threw.name}: ${threw.message}`);
          outcomes.set(i, { ok: false, kind: 'trap', error: threw.message });
        } else {
          const m = matchExpectedList(rawResults, cmd.expected);
          if (m.ok) {
            passed++;
            outcomes.set(i, { ok: true, kind: 'return', results: rawResults });
          } else {
            recordFail(i, cmd, `${field}: ${m.detail}`);
            outcomes.set(i, { ok: false, kind: 'mismatch', detail: m.detail });
          }
        }
      } else if (cmd.type === 'assert_trap') {
        if (threw && threw instanceof WebAssembly.RuntimeError) {
          passed++;
          outcomes.set(i, { ok: true, kind: 'trap' });
        } else if (threw) {
          recordFail(i, cmd, `${field}: expected WebAssembly.RuntimeError ("${cmd.text}"), got ${threw.name}: ${threw.message}`);
          outcomes.set(i, { ok: false, kind: 'wrong_err', error: threw.message });
        } else {
          recordFail(i, cmd, `${field}: expected trap "${cmd.text}", but returned ${JSON.stringify(rawResults, (_, v) => (typeof v === 'bigint' ? v.toString() : v))}`);
          outcomes.set(i, { ok: false, kind: 'no_trap' });
        }
      } else if (cmd.type === 'assert_exhaustion') {
        if (threw && (threw instanceof RangeError || threw instanceof WebAssembly.RuntimeError)) {
          passed++;
          outcomes.set(i, { ok: true, kind: 'exhaustion' });
        } else if (threw) {
          recordFail(i, cmd, `${field}: expected RangeError/RuntimeError, got ${threw.name}: ${threw.message}`);
          outcomes.set(i, { ok: false, kind: 'wrong_err', error: threw.message });
        } else {
          recordFail(i, cmd, `${field}: expected stack exhaustion, but returned`);
          outcomes.set(i, { ok: false, kind: 'no_trap' });
        }
      }
      continue;
    }

    // assert_malformed, assert_invalid, assert_unlinkable are skipped in Gate 2
    // (assert_unlinkable valid modules are still Gate-1 validated separately).
  }

  return { passed, failed, failures, outcomes };
}

// ============================================================================
// Optional bloodywasm Cross-Verification Engine
// ============================================================================

function normalizeArgForBloodyWasm(arg) {
  const t = arg.type;
  const raw = String(arg.value);
  if (t === 'i32') return { kind: 'i32', value: BigInt.asIntN(32, BigInt(raw)).toString() };
  if (t === 'i64') return { kind: 'i64', value: BigInt.asIntN(64, BigInt(raw)).toString() };
  if (t === 'f32') return { kind: 'f32', value: BigInt.asUintN(32, BigInt(raw)).toString() };
  if (t === 'f64') return { kind: 'f64', value: BigInt.asUintN(64, BigInt(raw)).toString() };
  return { kind: t, value: raw };
}

function runBloodyWasmScript(req, timeoutMs = 20_000) {
  return new Promise((resolvePromise) => {
    const child = spawn(defaultBloodyWasmBin, ['--json-stdio'], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const out = [];
    const err = [];
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, timeoutMs);
    child.stdout.on('data', (d) => out.push(d));
    child.stderr.on('data', (d) => err.push(d));
    child.on('error', (e) => {
      clearTimeout(timer);
      resolvePromise({ ok: false, trap_kind: 'runner_error', error: e.message });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (timedOut) {
        resolvePromise({ ok: false, trap_kind: 'runner_timeout', error: 'timeout' });
        return;
      }
      if (code !== 0) {
        resolvePromise({
          ok: false,
          trap_kind: 'runner_crash',
          error: Buffer.concat(err).toString('utf8').slice(0, 300),
        });
        return;
      }
      try {
        resolvePromise(JSON.parse(Buffer.concat(out).toString('utf8').trim()));
      } catch (e) {
        resolvePromise({ ok: false, trap_kind: 'runner_bad_json', error: e.message });
      }
    });
    child.stdin.end(JSON.stringify(req));
  });
}

async function verifySpecFileInBloodyWasm(specName, data, getWasmBytes, maxFailures = 10) {
  const actions = [];
  const entries = [];
  for (let i = 0; i < data.commands.length; i++) {
    const cmd = data.commands[i];
    if (cmd.type === 'register') {
      actions.push({ op: 'register', as_name: cmd.as, module_name: cmd.name || '' });
      entries.push({ cmd, i });
    } else if (cmd.type === 'module' && cmd.module_type === 'binary') {
      const bytes = getWasmBytes(cmd.filename);
      actions.push({
        op: 'instantiate',
        wasm_hex: Buffer.from(bytes).toString('hex'),
        module_name: cmd.name || '',
      });
      entries.push({ cmd, i });
    } else if (
      cmd.type === 'assert_uninstantiable' ||
      (cmd.type === 'assert_trap' && !cmd.action && cmd.filename)
    ) {
      if (cmd.module_type === 'text') continue;
      const bytes = getWasmBytes(cmd.filename);
      actions.push({
        op: 'instantiate',
        wasm_hex: Buffer.from(bytes).toString('hex'),
        module_name: '',
      });
      entries.push({ cmd, i, isModuleTrap: true });
    } else if (
      cmd.action &&
      (cmd.type === 'action' ||
        cmd.type === 'assert_return' ||
        cmd.type === 'assert_trap' ||
        cmd.type === 'assert_exhaustion')
    ) {
      if (cmd.action.type === 'invoke') {
        actions.push({
          op: 'invoke',
          module_name: cmd.action.module || '',
          export: cmd.action.field,
          args: (cmd.action.args || []).map(normalizeArgForBloodyWasm),
        });
        entries.push({ cmd, i });
      } else if (cmd.action.type === 'get') {
        actions.push({
          op: 'get_global',
          module_name: cmd.action.module || '',
          export: cmd.action.field,
          args: [],
        });
        entries.push({ cmd, i });
      }
    }
  }

  if (actions.length === 0) return { passed: 0, failed: 0, failures: [] };

  const res = await runBloodyWasmScript({
    mode: 'script',
    strict_wasm1: true,
    actions,
    stop_on_trap: false,
    max_steps: 5_000_000,
  });

  if (!res.ok) {
    return {
      passed: 0,
      failed: 1,
      failures: [
        {
          file: specName,
          line: 0,
          kind: 'bloodywasm_script',
          detail: `bloodywasm script error (${res.trap_kind}): ${res.error}`,
        },
      ],
    };
  }

  const NON_RUNTIME = new Set([
    'bad_request',
    'bad_arg',
    'runner_error',
    'runner_crash',
    'runner_timeout',
    'runner_bad_json',
    'decode_error',
    'validation_error',
    'invalid',
    'unlinkable',
    'missing_module',
    'unimplemented',
  ]);

  let passed = 0;
  let failed = 0;
  const failures = [];
  const results = res.action_results || [];

  for (let idx = 0; idx < entries.length; idx++) {
    const { cmd, isModuleTrap } = entries[idx];
    const r = results[idx];
    if (!r) {
      failed++;
      continue;
    }
    if (cmd.type === 'register') continue;
    if (cmd.type === 'module') {
      if (r.ok) passed++;
      else {
        failed++;
        if (failures.length < maxFailures) {
          failures.push({
            file: specName,
            line: cmd.line || 0,
            kind: 'bloodywasm:module',
            detail: `${cmd.filename}: ${r.trap_kind}: ${r.error}`,
          });
        }
      }
      continue;
    }
    if (cmd.type === 'assert_uninstantiable' || isModuleTrap) {
      if (!r.ok && !NON_RUNTIME.has(r.trap_kind)) passed++;
      else {
        failed++;
        if (failures.length < maxFailures) {
          failures.push({
            file: specName,
            line: cmd.line || 0,
            kind: 'bloodywasm:uninstantiable',
            detail: `${cmd.filename}: expected trap, got ok=${r.ok} trap=${r.trap_kind}`,
          });
        }
      }
      continue;
    }
    if (cmd.type === 'action') {
      if (r.ok) passed++;
      else {
        failed++;
        if (failures.length < maxFailures) {
          failures.push({
            file: specName,
            line: cmd.line || 0,
            kind: 'bloodywasm:action',
            detail: `${cmd.action.field}: ${r.trap_kind}: ${r.error}`,
          });
        }
      }
    } else if (cmd.type === 'assert_return') {
      if (!r.ok) {
        failed++;
        if (failures.length < maxFailures) {
          failures.push({
            file: specName,
            line: cmd.line || 0,
            kind: 'bloodywasm:assert_return',
            detail: `${cmd.action.field}: unexpected trap ${r.trap_kind}: ${r.error}`,
          });
        }
      } else {
        const actual = (r.results || []).map((v) => ({
          type: v.kind,
          bits:
            v.kind === 'i32' || v.kind === 'f32'
              ? BigInt.asUintN(32, BigInt(v.value))
              : BigInt.asUintN(64, BigInt(v.value)),
        }));
        const m = matchExpectedList(actual, cmd.expected);
        if (m.ok) passed++;
        else {
          failed++;
          if (failures.length < maxFailures) {
            failures.push({
              file: specName,
              line: cmd.line || 0,
              kind: 'bloodywasm:assert_return',
              detail: `${cmd.action.field}: ${m.detail}`,
            });
          }
        }
      }
    } else if (cmd.type === 'assert_trap') {
      if (!r.ok && !NON_RUNTIME.has(r.trap_kind)) passed++;
      else {
        failed++;
        if (failures.length < maxFailures) {
          failures.push({
            file: specName,
            line: cmd.line || 0,
            kind: 'bloodywasm:assert_trap',
            detail: `${cmd.action.field}: expected runtime trap, got ok=${r.ok} trap=${r.trap_kind}`,
          });
        }
      }
    } else if (cmd.type === 'assert_exhaustion') {
      if (!r.ok && (r.trap_kind === 'call_stack_exhausted' || r.trap_kind === 'stack_overflow')) {
        passed++;
      } else {
        failed++;
        if (failures.length < maxFailures) {
          failures.push({
            file: specName,
            line: cmd.line || 0,
            kind: 'bloodywasm:assert_exhaustion',
            detail: `${cmd.action.field}: expected exhaustion, got ok=${r.ok} trap=${r.trap_kind}`,
          });
        }
      }
    }
  }
  return { passed, failed, failures };
}

// ============================================================================
// Optimizer & Validation Runners (Parallel Pool)
// ============================================================================

async function runPool(items, concurrency, workerFn) {
  const results = new Array(items.length);
  let nextIdx = 0;
  async function worker() {
    while (true) {
      const idx = nextIdx++;
      if (idx >= items.length) break;
      results[idx] = await workerFn(items[idx], idx);
    }
  }
  const n = Math.min(concurrency, Math.max(1, items.length));
  await Promise.all(Array.from({ length: n }, () => worker()));
  return results;
}

function execAsync(bin, args, timeoutMs = 30_000) {
  return new Promise((resolvePromise) => {
    const child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const out = [];
    const err = [];
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, timeoutMs);
    child.stdout.on('data', (d) => out.push(d));
    child.stderr.on('data', (d) => err.push(d));
    child.on('error', (e) => {
      clearTimeout(timer);
      resolvePromise({ code: -1, stdout: '', stderr: e.message, timedOut: false });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolvePromise({
        code: timedOut ? -2 : (code ?? -1),
        stdout: Buffer.concat(out).toString('utf8'),
        stderr: Buffer.concat(err).toString('utf8'),
        timedOut,
      });
    });
  });
}

async function loadSdkOptimizer(wasmPath) {
  const sdkPath = join(repoRoot, 'sdk', 'js', 'index.mjs');
  if (!existsSync(sdkPath)) {
    throw new Error(`Missing JS SDK at ${sdkPath}`);
  }
  const sdk = await import(pathToFileURL(sdkPath).href);
  if (typeof sdk.createOptimizer === 'function') {
    return await sdk.createOptimizer(readFileSync(wasmPath));
  }
  return {
    optimize: (bytes, opts) => sdk.optimizeWasm(bytes, { ...opts, wasm: readFileSync(wasmPath) }),
  };
}

// ============================================================================
// Main Driver
// ============================================================================

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (!existsSync(opts.specDir)) {
    console.error(`Spec directory not found: ${opts.specDir}`);
    process.exit(1);
  }

  let jsonFiles = readdirSync(opts.specDir)
    .filter((f) => f.endsWith('.json') && f !== '_meta.json')
    .sort();

  if (opts.filters.length > 0) {
    jsonFiles = jsonFiles.filter((f) =>
      opts.filters.some((sub) => f.toLowerCase().includes(sub.toLowerCase())),
    );
  }

  if (jsonFiles.length === 0) {
    console.error('No spec JSON files matched filter.');
    process.exit(1);
  }

  // Load all spec files and collect unique valid binary .wasm files
  const specFiles = [];
  const execWasmFiles = new Set(); // module + assert_uninstantiable + module assert_trap
  const unlinkableWasmFiles = new Set(); // valid Wasm that fails linking (Gate 1 validate only)

  for (const jf of jsonFiles) {
    const data = JSON.parse(readFileSync(join(opts.specDir, jf), 'utf8'));
    const specName = jf.replace(/\.json$/, '');
    specFiles.push({ specName, jsonFile: jf, data });
    for (const cmd of data.commands) {
      if (!cmd.filename || !cmd.filename.endsWith('.wasm')) continue;
      if (
        cmd.type === 'module' ||
        cmd.type === 'assert_uninstantiable' ||
        (cmd.type === 'assert_trap' && !cmd.action)
      ) {
        if (cmd.module_type !== 'text') execWasmFiles.add(cmd.filename);
      } else if (cmd.type === 'assert_unlinkable') {
        if (cmd.module_type !== 'text') unlinkableWasmFiles.add(cmd.filename);
      }
    }
  }

  const origBytesMap = new Map();
  for (const wf of new Set([...execWasmFiles, ...unlinkableWasmFiles])) {
    origBytesMap.set(wf, readFileSync(join(opts.specDir, wf)));
  }

  console.log(
    `[test-spec] Loaded ${specFiles.length} W3C Wasm 1.0 spec files (${execWasmFiles.size} executable + ${unlinkableWasmFiles.size} unlinkable valid .wasm modules)`,
  );

  // Step 0: Run V8 unoptimized baseline
  const tBase0 = performance.now();
  let basePassed = 0;
  let baseFailed = 0;
  const baseFailures = [];
  const baseOutcomesByFile = new Map();

  for (const sf of specFiles) {
    const res = executeSpecFileInV8(
      sf.specName,
      sf.data,
      (fn) => origBytesMap.get(fn),
      opts.maxFailures,
    );
    basePassed += res.passed;
    baseFailed += res.failed;
    baseOutcomesByFile.set(sf.specName, res.outcomes);
    for (const fl of res.failures) {
      if (baseFailures.length < opts.maxFailures) baseFailures.push(fl);
    }
  }
  const baseMs = performance.now() - tBase0;
  console.log(
    `[baseline] V8 unoptimized: ${basePassed} passed, ${baseFailed} failed (${baseMs.toFixed(0)} ms)`,
  );
  if (baseFailed > 0) {
    console.error('[baseline] ERROR: Unoptimized V8 baseline had failures!');
    for (const fl of baseFailures) {
      console.error(`  - ${fl.file}:${fl.line} [${fl.kind}] ${fl.detail}`);
    }
    process.exit(1);
  }

  if (opts.baselineOnly) {
    console.log('[baseline] 100% PASS — V8 spec harness verified.');
    process.exit(0);
  }

  // Verify optimizer binaries exist
  if ((opts.backend === 'cli' || opts.backend === 'both') && !existsSync(opts.cliBin)) {
    console.error(`Missing Native CLI binary: ${opts.cliBin}`);
    process.exit(1);
  }
  let sdkOpt = null;
  if (opts.backend === 'wasm' || opts.backend === 'both') {
    if (!existsSync(opts.wasmPath)) {
      console.error(`Missing Wasm binary: ${opts.wasmPath}`);
      process.exit(1);
    }
    sdkOpt = await loadSdkOptimizer(opts.wasmPath);
  }

  const workDir = mkdtempSync(join(tmpdir(), 'bwo-spec-'));
  const summaryReport = {
    specFiles: specFiles.length,
    execModules: execWasmFiles.size,
    unlinkableModules: unlinkableWasmFiles.size,
    baselinePassed: basePassed,
    levels: [],
  };
  let anyFailure = false;

  try {
    const allValidWasmList = [...new Set([...execWasmFiles, ...unlinkableWasmFiles])].sort();

    for (const level of opts.levels) {
      const tLvl0 = performance.now();
      const cliFlags = levelToCliFlags(level);
      const sdkOpts = levelToSdkOpts(level);

      const optBytesMap = new Map();
      let origTotalBytes = 0;
      let optTotalBytes = 0;
      let optErrors = 0;
      let validatePassed = 0;
      let validateFailed = 0;
      let parityMismatches = 0;
      const levelFailures = [];

      const pushFail = (entry) => {
        if (levelFailures.length < opts.maxFailures) levelFailures.push(entry);
      };

      // Optimize + Gate 1 wasm-tools validate across all valid spec .wasm files
      await runPool(allValidWasmList, opts.jobs, async (wf, idx) => {
        const inPath = join(opts.specDir, wf);
        const origBytes = origBytesMap.get(wf);
        origTotalBytes += origBytes.length;
        const outPath = join(workDir, `${level}_${idx}_${wf}`);

        let cliBytes = null;
        let wasmBytes = null;

        if (opts.backend === 'cli' || opts.backend === 'both') {
          const r = await execAsync(opts.cliBin, [...cliFlags, inPath, '-o', outPath]);
          if (r.code !== 0 || !existsSync(outPath)) {
            optErrors++;
            pushFail({
              gate: 'optimize',
              file: wf,
              detail: `CLI exited ${r.code}: ${(r.stderr || r.stdout).trim().slice(0, 300)}`,
              repro: `${opts.cliBin} ${cliFlags.join(' ')} ${inPath} -o /tmp/repro.wasm`,
            });
            return;
          }
          cliBytes = readFileSync(outPath);
        }

        if (opts.backend === 'wasm' || opts.backend === 'both') {
          try {
            const res = sdkOpt.optimize
              ? sdkOpt.optimize(origBytes, sdkOpts)
              : sdkOpt.optimizeWasm(origBytes, sdkOpts);
            wasmBytes = res.bytes ?? res;
            if (!cliBytes) writeFileSync(outPath, wasmBytes);
          } catch (err) {
            optErrors++;
            pushFail({
              gate: 'optimize-wasm',
              file: wf,
              detail: `Wasm SDK threw: ${err.message}`,
              repro: `level=${level} file=${inPath}`,
            });
            return;
          }
        }

        if (cliBytes && wasmBytes && sha256(cliBytes) !== sha256(wasmBytes)) {
          parityMismatches++;
          pushFail({
            gate: 'determinism',
            file: wf,
            detail: `Native CLI (${cliBytes.length} B, ${sha256(cliBytes).slice(0, 12)}) !== Wasm (${wasmBytes.length} B, ${sha256(wasmBytes).slice(0, 12)})`,
            repro: `${opts.cliBin} ${cliFlags.join(' ')} ${inPath} -o /tmp/repro.wasm`,
          });
        }

        const outBytes = cliBytes || wasmBytes;
        optBytesMap.set(wf, outBytes);
        optTotalBytes += outBytes.length;

        // Gate 1: wasm-tools validate (strict Wasm 1.0 + standard features)
        const vr = await execAsync('wasm-tools', ['validate', outPath]);
        if (vr.code === 0) {
          validatePassed++;
        } else {
          validateFailed++;
          pushFail({
            gate: 'Gate1:validate',
            file: wf,
            detail: `wasm-tools validate failed: ${(vr.stderr || vr.stdout).trim().slice(0, 350)}`,
            repro: `${opts.cliBin} ${cliFlags.join(' ')} ${inPath} -o /tmp/repro.wasm && wasm-tools validate /tmp/repro.wasm`,
          });
        }
      });

      // Gate 2 (V8): Execute ALL spec files against optimized modules
      let v8Passed = 0;
      let v8Failed = 0;
      let regressions = 0;

      for (const sf of specFiles) {
        // Check if any executable module in this file failed to optimize
        const missing = sf.data.commands.some(
          (c) =>
            c.filename &&
            execWasmFiles.has(c.filename) &&
            !optBytesMap.has(c.filename),
        );
        if (missing) {
          v8Failed++;
          continue;
        }

        const res = executeSpecFileInV8(
          sf.specName,
          sf.data,
          (fn) => optBytesMap.get(fn),
          opts.maxFailures,
        );
        v8Passed += res.passed;
        v8Failed += res.failed;

        const baseOut = baseOutcomesByFile.get(sf.specName);
        for (const fl of res.failures) {
          const b = baseOut?.get(fl.cmdIdx);
          if (b && b.ok) regressions++;
          pushFail({
            gate: 'Gate2:V8',
            file: `${fl.file}:${fl.line}`,
            detail: `[${fl.kind}] (${fl.filename}) ${fl.detail}`,
            repro: `${opts.cliBin} ${cliFlags.join(' ')} ${join(opts.specDir, fl.filename)} -o /tmp/repro.wasm`,
          });
        }
      }

      // Optional Gate 2 (bloodywasm cross-verification)
      let bwPassed = 0;
      let bwFailed = 0;
      const runBw =
        opts.bloodywasm &&
        existsSync(defaultBloodyWasmBin) &&
        opts.bloodywasmLevels.includes(level);
      if (runBw) {
        await runPool(specFiles, opts.jobs, async (sf) => {
          const missing = sf.data.commands.some(
            (c) =>
              c.filename &&
              execWasmFiles.has(c.filename) &&
              !optBytesMap.has(c.filename),
          );
          if (missing) {
            bwFailed++;
            return;
          }
          const r = await verifySpecFileInBloodyWasm(
            sf.specName,
            sf.data,
            (fn) => optBytesMap.get(fn),
            5,
          );
          bwPassed += r.passed;
          bwFailed += r.failed;
          for (const fl of r.failures) {
            pushFail({
              gate: 'Gate2:bloodywasm',
              file: `${fl.file}:${fl.line}`,
              detail: `[${fl.kind}] ${fl.detail}`,
              repro: `node scripts/test-spec.mjs --levels ${level} --filter ${sf.specName} --bloodywasm`,
            });
          }
        });
      }

      const elapsedMs = performance.now() - tLvl0;
      const deltaPct =
        origTotalBytes > 0 ? (((optTotalBytes - origTotalBytes) / origTotalBytes) * 100).toFixed(2) : '0.00';

      const lvlPass =
        optErrors === 0 &&
        validateFailed === 0 &&
        v8Failed === 0 &&
        parityMismatches === 0 &&
        bwFailed === 0;
      if (!lvlPass) anyFailure = true;

      const row = {
        level,
        flags: cliFlags.join(' '),
        pass: lvlPass,
        optErrors,
        validatePassed,
        validateFailed,
        v8Passed,
        v8Failed,
        regressions,
        parityMismatches,
        bwPassed,
        bwFailed,
        origTotalBytes,
        optTotalBytes,
        deltaPct: Number(deltaPct),
        elapsedMs: Math.round(elapsedMs),
      };
      summaryReport.levels.push(row);

      const statusIcon = lvlPass ? 'PASS' : 'FAIL';
      const bwStr = runBw ? ` | bloodywasm: ${bwPassed} pass/${bwFailed} fail` : '';
      const parityStr = opts.backend === 'both' ? ` | parity_diff: ${parityMismatches}` : '';
      console.log(
        `[${statusIcon}] ${level.padEnd(8)} | validate: ${validatePassed}/${allValidWasmList.length} (fail ${validateFailed}) | V8: ${v8Passed}/${basePassed} (fail ${v8Failed}, regr ${regressions})${bwStr}${parityStr} | size: ${origTotalBytes} -> ${optTotalBytes} B (${deltaPct}%) | ${elapsedMs.toFixed(0)} ms`,
      );

      if (!lvlPass) {
        for (const fl of levelFailures) {
          console.error(`  FAIL [${fl.gate}] ${fl.file}: ${fl.detail}`);
          if (fl.repro) console.error(`       repro: ${fl.repro}`);
        }
      }
    }
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }

  if (opts.jsonReport) {
    writeFileSync(opts.jsonReport, JSON.stringify(summaryReport, null, 2));
  }

  console.log('');
  if (anyFailure) {
    console.error('[test-spec] FAILED — one or more W3C spec verification gates failed.');
    process.exit(1);
  }
  console.log(
    `[test-spec] 100% PASS across all ${opts.levels.length} optimization levels (${basePassed} spec assertions/level, 0 validation errors, 0 regressions).`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
