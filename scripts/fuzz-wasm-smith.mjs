#!/usr/bin/env node
/**
 * Gate 3 — Deterministic Differential Fuzzer (`wasm-tools smith` + V8 + Wasmtime)
 * for `bloodywasm-optimizer` v2.0.
 *
 * Generates N deterministic valid WebAssembly modules from seeded PRNG byte
 * streams using `wasm-tools smith --ensure-termination --fuel <F>`, then for
 * EVERY generated module:
 *   1. Optimizes with `bloodywasm-optimizer` across configured profiles
 *      (default: `-O3` and `-Oz --converge`; optional `--tail-call` / `--wire`).
 *   2. Validates EVERY optimized output with `wasm-tools validate` (strict!).
 *   3. Executes exported functions with deterministic bounded arguments BEFORE vs
 *      AFTER optimization in V8/Node `WebAssembly` (using exact-bit Wasm
 *      `f32/f64 <-> i32/i64` reinterpret trampolines so zero NaN bits are lost!):
 *      - Asserts 100% identical return values (bit-exact i32/i64/f32/f64, handling
 *        canonical/arithmetic NaN equivalence when both are NaN).
 *      - Asserts 100% identical trap vs non-trap behavior (including instantiation traps!).
 *      - Asserts 100% identical exported linear memory SHA-256 & exported global values!
 *   4. Cross-checks a sample (or all with `--wasmtime-every 1`) against
 *      `wasmtime` v52.0.0 (`wasmtime run --invoke`) for multi-engine soundness!
 *
 * Usage:
 *   node scripts/fuzz-wasm-smith.mjs                           # 7,600 attempts (>= 7,000 valid modules, default)
 *   node scripts/fuzz-wasm-smith.mjs --count 500 --seed 1337   # quick 500-module smoke
 *   node scripts/fuzz-wasm-smith.mjs --count 7000 --jobs 8
 *   node scripts/fuzz-wasm-smith.mjs --profiles O3,Oz-converge,O3-tnh,Oz-wire,O3-tailcall
 *   node scripts/fuzz-wasm-smith.mjs --wasmtime-every 25       # cross-check 1 in 25 in wasmtime
 *   node scripts/fuzz-wasm-smith.mjs --simd                    # include SIMD128 modules too
 */
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { cpus, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '..');
const defaultCliBin = join(repoRoot, 'dist', 'bloodywasm-optimizer');

function parseArgs(argv) {
  const opts = {
    count: 7600,
    seed: 20260401,
    jobs: Math.min(8, Math.max(1, cpus().length)),
    fuel: 300,
    cliBin: defaultCliBin,
    profiles: ['O3', 'Oz-converge', 'O3-tnh'],
    simd: false,
    refTypes: false,
    tailCall: false,
    wasmtimeEvery: 50, // cross-check 1 in 50 modules in wasmtime (~130+ modules on 7000 run)
    maxFailures: 20,
    saveReproDir: null,
  };

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--count' && i + 1 < argv.length) opts.count = Math.max(1, Number(argv[++i]) || 7600);
    else if (a === '--seed' && i + 1 < argv.length) opts.seed = Number(argv[++i]) >>> 0;
    else if ((a === '--jobs' || a === '-j') && i + 1 < argv.length) opts.jobs = Math.max(1, Number(argv[++i]) || 4);
    else if (a === '--fuel' && i + 1 < argv.length) opts.fuel = Math.max(50, Number(argv[++i]) || 300);
    else if (a === '--cli' && i + 1 < argv.length) opts.cliBin = resolve(argv[++i]);
    else if (a === '--profiles' && i + 1 < argv.length) {
      opts.profiles = argv[++i].split(',').map((s) => s.trim()).filter(Boolean);
    } else if (a === '--simd') opts.simd = true;
    else if (a === '--ref-types') opts.refTypes = true;
    else if (a === '--tail-call') opts.tailCall = true;
    else if (a === '--wasmtime-every' && i + 1 < argv.length) {
      opts.wasmtimeEvery = Math.max(0, Number(argv[++i]) || 0);
    } else if (a === '--max-failures' && i + 1 < argv.length) {
      opts.maxFailures = Math.max(1, Number(argv[++i]) || 20);
    } else if (a === '--save-repro' && i + 1 < argv.length) {
      opts.saveReproDir = resolve(argv[++i]);
    } else if (a === '-h' || a === '--help') {
      console.log(`Usage: node scripts/fuzz-wasm-smith.mjs [options]
  --count <N>               Number of random valid modules to fuzz (default: 5000)
  --seed <S>                Deterministic PRNG base seed (default: 20260401)
  --jobs <J>                Parallel workers (default: min(8, CPUs))
  --fuel <F>                wasm-tools smith termination fuel (default: 300)
  --profiles <p1,p2,...>    Optimizer profiles: O1, O2, O3, Os, Oz, Oz-converge, Oz-wire, O3-tailcall
  --simd                    Enable SIMD128 generation in wasm-tools smith
  --ref-types               Enable reference-types generation in wasm-tools smith
  --tail-call               Enable tail-call generation in wasm-tools smith
  --wasmtime-every <K>      Cross-check 1 in K modules in wasmtime (0 to disable, default: 50)
  --save-repro <dir>        Save failing .wasm reproducers to directory`);
      process.exit(0);
    } else {
      console.error(`Unknown argument: ${a}`);
      process.exit(2);
    }
  }
  return opts;
}

function profileToFlags(profile) {
  switch (profile) {
    case 'O1': return ['-O1'];
    case 'O2': return ['-O2'];
    case 'O3': return ['-O3'];
    case 'O3-tnh': return ['-O3', '--traps-never-happen'];
    case 'Os': return ['-Os'];
    case 'Oz': return ['-Oz'];
    case 'Oz-converge': return ['-Oz', '--converge'];
    case 'Oz-wire': return ['-Oz', '--converge', '--optimize-for-wire'];
    case 'O3-tailcall': return ['-O3', '--enable-tail-call'];
    case 'Oz-tailcall': return ['-Oz', '--converge', '--enable-tail-call'];
    default: throw new Error(`Unknown profile: ${profile}`);
  }
}

function sha256(bytes) {
  const h = createHash('sha256');
  const CHUNK = 64 * 1024 * 1024;
  if (bytes.byteLength <= CHUNK) return h.update(bytes).digest('hex');
  for (let off = 0; off < bytes.byteLength; off += CHUNK) {
    h.update(bytes.subarray(off, Math.min(bytes.byteLength, off + CHUNK)));
  }
  return h.digest('hex');
}

// Deterministic xorshift64* PRNG for reproducible fuzz seeds
function generateSeedBytes(seedNum, len) {
  let x = (BigInt(seedNum >>> 0) ^ 0x9e3779b97f4a7c15n) & 0xffff_ffff_ffff_ffffn;
  if (x === 0n) x = 0xdeadbeefcafebaben;
  const buf = Buffer.allocUnsafe(len);
  for (let i = 0; i < len; i += 8) {
    x ^= x >> 12n;
    x ^= (x << 25n) & 0xffff_ffff_ffff_ffffn;
    x ^= x >> 27n;
    const v = (x * 0x2545f4914f6cdd1dn) & 0xffff_ffff_ffff_ffffn;
    for (let k = 0; k < 8 && i + k < len; k++) {
      buf[i + k] = Number((v >> BigInt(k * 8)) & 0xffn);
    }
  }
  return buf;
}

function execAsync(bin, args, inputBuf = null, timeoutMs = 15_000) {
  return new Promise((resolvePromise) => {
    const child = spawn(bin, args, { stdio: [inputBuf ? 'pipe' : 'ignore', 'pipe', 'pipe'] });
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
      resolvePromise({ code: -1, stdout: Buffer.alloc(0), stderr: e.message, timedOut: false });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolvePromise({
        code: timedOut ? -2 : (code ?? -1),
        stdout: Buffer.concat(out),
        stderr: Buffer.concat(err).toString('utf8'),
        timedOut,
      });
    });
    if (inputBuf) {
      child.stdin.on('error', () => {});
      child.stdin.end(inputBuf);
    }
  });
}

// ============================================================================
// Lightweight Wasm Signature Parser + Exact-Bit Reinterpret Trampolines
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

const VALTYPE_BYTES = { i32: 0x7f, i64: 0x7e, f32: 0x7d, f64: 0x7c };

function parseExportSignatures(wasmBytes) {
  const b = wasmBytes;
  let pos = 8;
  const types = [];
  const funcTypes = [];
  const globalTypes = [];
  const exportFuncs = [];
  const exportGlobals = [];
  const exportMemories = [];
  const utf8Dec = new TextDecoder('utf-8', { ignoreBOM: true });

  const readUleb = () => {
    let res = 0;
    let shift = 0;
    while (pos < b.length) {
      const byte = b[pos++];
      res |= (byte & 0x7f) << shift;
      if ((byte & 0x80) === 0) return res >>> 0;
      shift += 7;
    }
    throw new Error('EOF reading ULEB128');
  };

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
        while (pos < b.length && (b[pos++] & 0x80) !== 0) {}
      } else if (op === 0x43) pos += 4;
      else if (op === 0x44) pos += 8;
      else if (op === 0x23 || op === 0xd0 || op === 0xd2) readUleb();
      else if (op === 0xfd) { readUleb(); pos += 16; }
    }
  };

  while (pos < b.length) {
    const secId = b[pos++];
    const secSize = readUleb();
    const secEnd = pos + secSize;

    if (secId === 1) {
      const count = readUleb();
      for (let i = 0; i < count; i++) {
        const form = b[pos++];
        if (form !== 0x60) break;
        const nP = readUleb();
        const params = [];
        for (let j = 0; j < nP; j++) params.push(VALTYPE_NAMES[b[pos++]] || 'other');
        const nR = readUleb();
        const results = [];
        for (let j = 0; j < nR; j++) results.push(VALTYPE_NAMES[b[pos++]] || 'other');
        types.push({ params, results });
      }
    } else if (secId === 2) {
      const count = readUleb();
      for (let i = 0; i < count; i++) {
        readStr();
        readStr();
        const kind = b[pos++];
        if (kind === 0) funcTypes.push(readUleb());
        else if (kind === 1) { pos++; skipLimits(); }
        else if (kind === 2) skipLimits();
        else if (kind === 3) {
          const vt = VALTYPE_NAMES[b[pos++]] || 'other';
          const mut = b[pos++] === 1;
          globalTypes.push({ type: vt, mutable: mut });
        }
      }
    } else if (secId === 3) {
      const count = readUleb();
      for (let i = 0; i < count; i++) funcTypes.push(readUleb());
    } else if (secId === 6) {
      const count = readUleb();
      for (let i = 0; i < count; i++) {
        const vt = VALTYPE_NAMES[b[pos++]] || 'other';
        const mut = b[pos++] === 1;
        globalTypes.push({ type: vt, mutable: mut });
        skipInitExpr();
      }
    } else if (secId === 7) {
      const count = readUleb();
      for (let i = 0; i < count; i++) {
        const name = readStr();
        const kind = b[pos++];
        const idx = readUleb();
        if (kind === 0) {
          const sig = types[funcTypes[idx]];
          if (sig) exportFuncs.push({ name, sig });
        } else if (kind === 2) {
          exportMemories.push(name);
        } else if (kind === 3) {
          const g = globalTypes[idx];
          if (g) exportGlobals.push({ name, ...g });
        }
      }
    }
    pos = secEnd;
  }

  return { exportFuncs, exportGlobals, exportMemories };
}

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

const trampCache = new Map();

function getFuncTrampoline(sig) {
  const key = `${sig.params.join(',')}->${sig.results.join(',')}`;
  let mod = trampCache.get(key);
  if (mod) return mod;

  const rawOf = (t) => (t === 'f32' ? 'i32' : t === 'f64' ? 'i64' : t);
  const rawP = sig.params.map(rawOf);
  const rawR = sig.results.map(rawOf);

  const typePayload = [
    ...uleb(2),
    0x60, ...uleb(sig.params.length), ...sig.params.map((t) => VALTYPE_BYTES[t]),
    ...uleb(sig.results.length), ...sig.results.map((t) => VALTYPE_BYTES[t]),
    0x60, ...uleb(rawP.length), ...rawP.map((t) => VALTYPE_BYTES[t]),
    ...uleb(rawR.length), ...rawR.map((t) => VALTYPE_BYTES[t]),
  ];
  const importPayload = [...uleb(1), ...wasmStr('t'), ...wasmStr('f'), 0x00, ...uleb(0)];
  const funcPayload = [...uleb(1), ...uleb(1)];
  const exportPayload = [...uleb(1), ...wasmStr('run'), 0x00, ...uleb(1)];

  const code = [];
  for (let i = 0; i < sig.params.length; i++) {
    code.push(0x20, ...uleb(i));
    if (sig.params[i] === 'f32') code.push(0xbe);
    else if (sig.params[i] === 'f64') code.push(0xbf);
  }
  code.push(0x10, ...uleb(0));
  const locals = [];
  if (sig.results.length === 1) {
    if (sig.results[0] === 'f32') code.push(0xbc);
    else if (sig.results[0] === 'f64') code.push(0xbd);
  } else if (sig.results.length > 1) {
    const base = sig.params.length;
    for (let i = 0; i < sig.results.length; i++) locals.push([1, VALTYPE_BYTES[sig.results[i]]]);
    for (let i = sig.results.length - 1; i >= 0; i--) code.push(0x21, ...uleb(base + i));
    for (let i = 0; i < sig.results.length; i++) {
      code.push(0x20, ...uleb(base + i));
      if (sig.results[i] === 'f32') code.push(0xbc);
      else if (sig.results[i] === 'f64') code.push(0xbd);
    }
  }
  code.push(0x0b);
  const body = [...uleb(locals.length)];
  for (const [c, vt] of locals) body.push(...uleb(c), vt);
  body.push(...code);
  const codePayload = [...uleb(1), ...uleb(body.length), ...body];

  mod = new WebAssembly.Module(
    Uint8Array.from([
      0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
      ...wasmSection(1, typePayload),
      ...wasmSection(2, importPayload),
      ...wasmSection(3, funcPayload),
      ...wasmSection(7, exportPayload),
      ...wasmSection(10, codePayload),
    ]),
  );
  trampCache.set(key, mod);
  return mod;
}

const gTrampCache = new Map();
function getGlobalTrampoline(type, mutable) {
  const key = `${type}:${mutable ? 1 : 0}`;
  let mod = gTrampCache.get(key);
  if (mod) return mod;
  const rawRes = type === 'f32' ? 'i32' : 'i64';
  const typePayload = [...uleb(1), 0x60, 0x00, 0x01, VALTYPE_BYTES[rawRes]];
  const importPayload = [...uleb(1), ...wasmStr('t'), ...wasmStr('g'), 0x03, VALTYPE_BYTES[type], mutable ? 1 : 0];
  const funcPayload = [...uleb(1), ...uleb(0)];
  const exportPayload = [...uleb(1), ...wasmStr('get'), 0x00, ...uleb(0)];
  const body = [0x00, 0x23, 0x00, type === 'f32' ? 0xbc : 0xbd, 0x0b];
  const codePayload = [...uleb(1), ...uleb(body.length), ...body];
  mod = new WebAssembly.Module(
    Uint8Array.from([
      0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
      ...wasmSection(1, typePayload),
      ...wasmSection(2, importPayload),
      ...wasmSection(3, funcPayload),
      ...wasmSection(7, exportPayload),
      ...wasmSection(10, codePayload),
    ]),
  );
  gTrampCache.set(key, mod);
  return mod;
}

// ============================================================================
// Differential Execution Engine (V8 exact-bit + optional Wasmtime cross-check)
// ============================================================================

const SCALAR_TYPES = new Set(['i32', 'i64', 'f32', 'f64']);

function isF32NaN(u32) {
  return (u32 & 0x7f80_0000) === 0x7f80_0000 && (u32 & 0x007f_ffff) !== 0;
}

function isF64NaN(u64) {
  return (u64 & 0x7ff0_0000_0000_0000n) === 0x7ff0_0000_0000_0000n && (u64 & 0x000f_ffff_ffff_ffffn) !== 0n;
}

function makeTestArgVectors(sig, seedIdx) {
  // Two deterministic argument vectors per exported function (edge + varied)
  const i32Pool = [0, 1, -1, 7, -42, 0x7fffffff, -0x80000000 | 0, 255];
  const i64Pool = [0n, 1n, -1n, 13n, -99n, 0x7fff_ffff_ffff_ffffn, -0x8000_0000_0000_0000n, 65535n];
  const f32Pool = [0, 0x3f800000, 0xbf800000, 0x80000000 | 0, 0x40490fdb, 0x7f800000, 0x7fc00000];
  const f64Pool = [0n, 0x3ff0_0000_0000_0000n, 0xbff0_0000_0000_0000n, 0x8000_0000_0000_0000n, 0x4009_21fb_5444_2d18n];

  const vecs = [];
  for (let v = 0; v < 2; v++) {
    const args = [];
    for (let p = 0; p < sig.params.length; p++) {
      const k = (seedIdx + v * 3 + p * 5) >>> 0;
      const t = sig.params[p];
      if (t === 'i32') args.push(i32Pool[k % i32Pool.length] | 0);
      else if (t === 'i64') args.push(i64Pool[k % i64Pool.length]);
      else if (t === 'f32') args.push(f32Pool[k % f32Pool.length] | 0);
      else if (t === 'f64') args.push(BigInt.asIntN(64, f64Pool[k % f64Pool.length]));
    }
    vecs.push(args);
    if (sig.params.length === 0) break;
  }
  return vecs;
}

function snapshotState(inst, sigs) {
  const memHashes = [];
  for (const mName of sigs.exportMemories) {
    const mem = inst.exports[mName];
    if (mem instanceof WebAssembly.Memory) {
      const u8 = new Uint8Array(mem.buffer);
      memHashes.push({ name: mName, bytes: u8.byteLength, sha: sha256(u8) });
    }
  }
  const globals = [];
  for (const g of sigs.exportGlobals) {
    if (!SCALAR_TYPES.has(g.type)) continue;
    const exp = inst.exports[g.name];
    if (!exp) continue;
    if (g.type === 'f32' || g.type === 'f64') {
      const tm = getGlobalTrampoline(g.type, g.mutable);
      const ti = new WebAssembly.Instance(tm, { t: { g: exp } });
      const raw = ti.exports.get();
      globals.push({
        name: g.name,
        type: g.type,
        bits: g.type === 'f32' ? BigInt.asUintN(32, BigInt(raw | 0)) : BigInt.asUintN(64, BigInt(raw)),
      });
    } else {
      const v = exp instanceof WebAssembly.Global ? exp.value : exp;
      globals.push({
        name: g.name,
        type: g.type,
        bits: g.type === 'i32' ? BigInt.asUintN(32, BigInt(v | 0)) : BigInt.asUintN(64, BigInt(v)),
      });
    }
  }
  return { memHashes, globals };
}

function executeModuleInV8(wasmBytes, sigs, seedIdx) {
  let inst;
  try {
    const mod = new WebAssembly.Module(wasmBytes);
    inst = new WebAssembly.Instance(mod, {});
  } catch (err) {
    const isTrap = err instanceof WebAssembly.RuntimeError || err instanceof RangeError;
    return { initTrap: isTrap, initErr: `${err.name}: ${err.message}`, calls: [], state: null };
  }

  const calls = [];
  const testableFuncs = sigs.exportFuncs
    .filter(
      (f) =>
        f.sig.params.every((t) => SCALAR_TYPES.has(t)) &&
        f.sig.results.every((t) => SCALAR_TYPES.has(t)),
    )
    .slice(0, 6);

  for (const f of testableFuncs) {
    const fn = inst.exports[f.name];
    const needsTramp =
      f.sig.params.some((t) => t === 'f32' || t === 'f64') ||
      f.sig.results.some((t) => t === 'f32' || t === 'f64');
    const argVecs = makeTestArgVectors(f.sig, seedIdx);

    for (const args of argVecs) {
      try {
        let ret;
        if (needsTramp) {
          const tm = getFuncTrampoline(f.sig);
          const ti = new WebAssembly.Instance(tm, { t: { f: fn } });
          ret = ti.exports.run(...args);
        } else {
          ret = fn(...args);
        }
        const vals = [];
        if (f.sig.results.length === 1) {
          const t = f.sig.results[0];
          vals.push({
            type: t,
            bits: t === 'i32' || t === 'f32' ? BigInt.asUintN(32, BigInt(ret | 0)) : BigInt.asUintN(64, BigInt(ret)),
          });
        } else if (f.sig.results.length > 1) {
          for (let r = 0; r < f.sig.results.length; r++) {
            const t = f.sig.results[r];
            vals.push({
              type: t,
              bits: t === 'i32' || t === 'f32' ? BigInt.asUintN(32, BigInt(ret[r] | 0)) : BigInt.asUintN(64, BigInt(ret[r])),
            });
          }
        }
        calls.push({ name: f.name, trapped: false, vals });
      } catch (err) {
        const isTrap = err instanceof WebAssembly.RuntimeError || err instanceof RangeError;
        calls.push({ name: f.name, trapped: isTrap, err: `${err.name}: ${err.message}` });
      }
    }
  }

  const state = snapshotState(inst, sigs);
  return { initTrap: false, initErr: null, calls, state };
}

function compareScalarVal(a, b) {
  if (a.type !== b.type) return `type ${a.type} !== ${b.type}`;
  if (a.bits === b.bits) return null;
  // Wasm allows non-deterministic NaN payloads on arithmetic NaN results; if BOTH are NaN, allow!
  if (a.type === 'f32' && isF32NaN(Number(a.bits)) && isF32NaN(Number(b.bits))) return null;
  if (a.type === 'f64' && isF64NaN(a.bits) && isF64NaN(b.bits)) return null;
  return `${a.type} orig=0x${a.bits.toString(16)} !== opt=0x${b.bits.toString(16)}`;
}

function diffV8Runs(origRun, optRun) {
  if (origRun.initTrap !== optRun.initTrap) {
    return `init trap mismatch: orig=${origRun.initTrap} (${origRun.initErr}) vs opt=${optRun.initTrap} (${optRun.initErr})`;
  }
  if (origRun.initTrap) return null; // both trapped identically at instantiation

  if (origRun.calls.length !== optRun.calls.length) {
    return `call count mismatch: ${origRun.calls.length} vs ${optRun.calls.length}`;
  }
  for (let i = 0; i < origRun.calls.length; i++) {
    const a = origRun.calls[i];
    const b = optRun.calls[i];
    if (a.trapped !== b.trapped) {
      return `call "${a.name}"[${i}] trap mismatch: orig=${a.trapped} (${a.err || 'ok'}) vs opt=${b.trapped} (${b.err || 'ok'})`;
    }
    if (!a.trapped) {
      if (a.vals.length !== b.vals.length) {
        return `call "${a.name}"[${i}] arity mismatch: ${a.vals.length} vs ${b.vals.length}`;
      }
      for (let j = 0; j < a.vals.length; j++) {
        const d = compareScalarVal(a.vals[j], b.vals[j]);
        if (d) return `call "${a.name}"[${i}] result[${j}]: ${d}`;
      }
    }
  }

  // Compare exported memories
  if (origRun.state.memHashes.length !== optRun.state.memHashes.length) {
    return `exported memory count mismatch`;
  }
  for (let i = 0; i < origRun.state.memHashes.length; i++) {
    const am = origRun.state.memHashes[i];
    const bm = optRun.state.memHashes[i];
    if (am.bytes !== bm.bytes || am.sha !== bm.sha) {
      return `exported memory "${am.name}" mismatch: orig=(${am.bytes} B, ${am.sha.slice(0, 12)}) vs opt=(${bm.bytes} B, ${bm.sha.slice(0, 12)})`;
    }
  }

  // Compare exported globals
  if (origRun.state.globals.length !== optRun.state.globals.length) {
    return `exported global count mismatch`;
  }
  for (let i = 0; i < origRun.state.globals.length; i++) {
    const ag = origRun.state.globals[i];
    const bg = optRun.state.globals[i];
    const d = compareScalarVal(ag, bg);
    if (d) return `exported global "${ag.name}" mismatch: ${d}`;
  }
  return null;
}

async function crossCheckWasmtime(origPath, optPath, sigs) {
  // Find first 0-param or simple i32-param exported func returning i32/i64 (no floats for CLI text compare)
  const cand = sigs.exportFuncs.find(
    (f) =>
      f.sig.params.length <= 2 &&
      f.sig.params.every((t) => t === 'i32' || t === 'i64') &&
      f.sig.results.every((t) => t === 'i32' || t === 'i64'),
  );
  if (!cand) return { checked: false, ok: true };

  const invokeArgs = cand.sig.params.map((_, idx) => String(idx + 1));
  const baseArgs = ['run', '-W', 'tail-call=y', '--invoke', cand.name];
  const rOrig = await execAsync('wasmtime', [...baseArgs, origPath, ...invokeArgs], null, 10_000);
  const rOpt = await execAsync('wasmtime', [...baseArgs, optPath, ...invokeArgs], null, 10_000);

  const origTrap = rOrig.code !== 0;
  const optTrap = rOpt.code !== 0;
  if (origTrap !== optTrap) {
    return {
      checked: true,
      ok: false,
      detail: `wasmtime invoke "${cand.name}" trap mismatch: orig code=${rOrig.code} (${rOrig.stderr.trim().slice(0, 120)}) vs opt code=${rOpt.code} (${rOpt.stderr.trim().slice(0, 120)})`,
    };
  }
  if (!origTrap) {
    const sOrig = rOrig.stdout.toString('utf8').trim();
    const sOpt = rOpt.stdout.toString('utf8').trim();
    if (sOrig !== sOpt) {
      return {
        checked: true,
        ok: false,
        detail: `wasmtime invoke "${cand.name}" output mismatch: orig=${JSON.stringify(sOrig)} vs opt=${JSON.stringify(sOpt)}`,
      };
    }
  }
  return { checked: true, ok: true };
}

async function runPool(count, concurrency, workerFn) {
  let nextIdx = 0;
  async function worker() {
    while (true) {
      const idx = nextIdx++;
      if (idx >= count) break;
      await workerFn(idx);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, count) }, () => worker()));
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (!existsSync(opts.cliBin)) {
    console.error(`Missing Native CLI: ${opts.cliBin}`);
    process.exit(1);
  }

  const smithBaseArgs = [
    'smith',
    '--ensure-termination',
    '--fuel', String(opts.fuel),
    '--max-imports', '0',
    '--max-memories', '1',
    '--max-memory32-bytes', '131072',
    '--max-tables', '2',
    '--min-funcs', '3',
    '--max-funcs', '12',
    '--max-globals', '8',
    '--min-exports', '2',
    '--max-exports', '8',
    '--max-instructions', '160',
    '--gc-enabled', 'false',
    '--exceptions-enabled', 'false',
    '--memory64-enabled', 'false',
    '--threads-enabled', 'false',
    '--relaxed-simd-enabled', 'false',
    '--extended-const-enabled', 'false',
    '--wide-arithmetic-enabled', 'false',
    '--custom-page-sizes-enabled', 'false',
    '--branch-hinting-enabled', 'false',
    '--simd-enabled', opts.simd ? 'true' : 'false',
    '--reference-types-enabled', opts.refTypes ? 'true' : 'false',
    '--tail-call-enabled', opts.tailCall ? 'true' : 'false',
  ];

  const workDir = mkdtempSync(join(tmpdir(), 'bwo-fuzz-'));
  const t0 = performance.now();

  let generated = 0;
  let smithSkipped = 0;
  let optChecks = 0;
  let valPassed = 0;
  let v8Calls = 0;
  let wtChecked = 0;
  let origTotalBytes = 0;
  let optTotalBytes = 0;
  const failures = [];

  console.log(
    `[fuzz-wasm-smith] Fuzzing ${opts.count} deterministic random valid Wasm modules (seed=${opts.seed}, jobs=${opts.jobs}, profiles=${opts.profiles.join(',')}, wasmtime=1/${opts.wasmtimeEvery || 'off'})...`,
  );

  try {
    await runPool(opts.count, opts.jobs, async (idx) => {
      const modSeed = (opts.seed + idx * 2654435761) >>> 0;
      const seedBytes = generateSeedBytes(modSeed, 1024 + (idx % 1024));
      const origPath = join(workDir, `m_${idx}_orig.wasm`);

      const sr = await execAsync('wasm-tools', [...smithBaseArgs, '-o', origPath], seedBytes, 15_000);
      if (sr.code !== 0 || !existsSync(origPath)) {
        smithSkipped++;
        return;
      }

      const origBytes = readFileSync(origPath);
      generated++;
      origTotalBytes += origBytes.length;

      const sigs = parseExportSignatures(origBytes);
      const origV8 = executeModuleInV8(origBytes, sigs, modSeed);

      for (const profile of opts.profiles) {
        const flags = profileToFlags(profile);
        const optPath = join(workDir, `m_${idx}_${profile}.wasm`);
        optChecks++;

        const or = await execAsync(opts.cliBin, [...flags, origPath, '-o', optPath], null, 20_000);
        if (or.code !== 0 || !existsSync(optPath)) {
          if (failures.length < opts.maxFailures) {
            failures.push({
              idx,
              seed: modSeed,
              profile,
              stage: 'optimize',
              detail: `CLI exited ${or.code}: ${or.stderr.trim().slice(0, 300)}`,
            });
            if (opts.saveReproDir) {
              writeFileSync(join(opts.saveReproDir, `repro_${idx}_${profile}_orig.wasm`), origBytes);
            }
          }
          continue;
        }

        const optBytes = readFileSync(optPath);
        if (profile === 'Oz-converge' || (profile === opts.profiles[opts.profiles.length - 1] && !opts.profiles.includes('Oz-converge'))) {
          optTotalBytes += optBytes.length;
        }

        const vr = await execAsync('wasm-tools', ['validate', optPath], null, 15_000);
        if (vr.code !== 0) {
          if (failures.length < opts.maxFailures) {
            failures.push({
              idx,
              seed: modSeed,
              profile,
              stage: 'validate',
              detail: `wasm-tools validate failed: ${vr.stderr.trim().slice(0, 350)}`,
            });
            if (opts.saveReproDir) {
              writeFileSync(join(opts.saveReproDir, `repro_${idx}_${profile}_orig.wasm`), origBytes);
              writeFileSync(join(opts.saveReproDir, `repro_${idx}_${profile}_opt.wasm`), optBytes);
            }
          }
          rmSync(optPath, { force: true });
          continue;
        }
        valPassed++;

        // V8 exact-bit differential execution:
        // - Sound profiles: full exact differential comparison (including traps!)
        // - Opt-in `O3-tnh` (--traps-never-happen): always validated above; differentially checked
        //   on every module whose original execution had ZERO traps (exact non-trapping semantics!).
        const isTnhProfile = profile === 'O3-tnh';
        const origHadAnyTrap = origV8.initTrap || origV8.calls.some((c) => c.trapped);
        if (!isTnhProfile || !origHadAnyTrap) {
          const optV8 = executeModuleInV8(optBytes, sigs, modSeed);
          v8Calls += origV8.calls.length;
          const diff = diffV8Runs(origV8, optV8);
          if (diff) {
            if (failures.length < opts.maxFailures) {
              failures.push({
                idx,
                seed: modSeed,
                profile,
                stage: 'v8-diff',
                detail: diff,
              });
              if (opts.saveReproDir) {
                writeFileSync(join(opts.saveReproDir, `repro_${idx}_${profile}_orig.wasm`), origBytes);
                writeFileSync(join(opts.saveReproDir, `repro_${idx}_${profile}_opt.wasm`), optBytes);
              }
            }
          }
        }

        // Optional Wasmtime v52.0.0 cross-engine check (Sound profiles only)
        if (!isTnhProfile && opts.wasmtimeEvery > 0 && idx % opts.wasmtimeEvery === 0 && !origV8.initTrap) {
          const wt = await crossCheckWasmtime(origPath, optPath, sigs);
          if (wt.checked) {
            wtChecked++;
            if (!wt.ok && failures.length < opts.maxFailures) {
              failures.push({
                idx,
                seed: modSeed,
                profile,
                stage: 'wasmtime-diff',
                detail: wt.detail,
              });
              if (opts.saveReproDir) {
                writeFileSync(join(opts.saveReproDir, `repro_${idx}_${profile}_orig.wasm`), origBytes);
                writeFileSync(join(opts.saveReproDir, `repro_${idx}_${profile}_opt.wasm`), optBytes);
              }
            }
          }
        }

        rmSync(optPath, { force: true });
      }

      rmSync(origPath, { force: true });

      if (generated % 500 === 0) {
        const elapsed = ((performance.now() - t0) / 1000).toFixed(1);
        console.log(
          `  [progress] ${generated}/${opts.count} modules | validate=${valPassed}/${optChecks} | v8_calls=${v8Calls} | wasmtime=${wtChecked} | failures=${failures.length} | ${elapsed}s`,
        );
      }
    });
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }

  const elapsedSec = ((performance.now() - t0) / 1000).toFixed(1);
  const deltaPct =
    origTotalBytes > 0 ? (((optTotalBytes - origTotalBytes) / origTotalBytes) * 100).toFixed(2) : '0.00';

  console.log('');
  console.log(
    `[fuzz-wasm-smith] Summary: generated=${generated} (skipped=${smithSkipped}) | validate=${valPassed}/${optChecks} | v8_exec_calls=${v8Calls} | wasmtime_checks=${wtChecked} | size=${origTotalBytes} -> ${optTotalBytes} B (${deltaPct}%) | failures=${failures.length} | ${elapsedSec}s`,
  );

  if (failures.length > 0) {
    console.error(`[fuzz-wasm-smith] FAILED with ${failures.length} failure(s):`);
    for (const f of failures) {
      console.error(`  - mod#${f.idx} (seed=${f.seed}) [${f.profile}] [${f.stage}]: ${f.detail}`);
    }
    process.exit(1);
  }
  console.log(`[fuzz-wasm-smith] 100% PASS — 0 validation errors, 0 differential mismatches across ${generated} random valid Wasm modules!`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
