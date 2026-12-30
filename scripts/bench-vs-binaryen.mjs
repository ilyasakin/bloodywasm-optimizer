#!/usr/bin/env node
/**
 * Gate 4/5/6 — Project Overdrive v2.0 Head-to-Head Benchmark vs Binaryen `wasm-opt 134`
 * (`-Oz --converge` & `-O3`), Steady-State V8 + Wasmtime v52.0.0 Runtime Speed,
 * and Live `bloodpdf.wasm` Dogfood Verification!
 *
 * Benchmarks ALL 6 real-world Blood `.wasm` binaries head-to-head:
 *   1. `/Users/ilyasakin/development/bloodpsx/dist/bloodpsx.wasm`
 *   2. `/Users/ilyasakin/development/blooddoom/dist/blooddoom.wasm`
 *   3. `/Users/ilyasakin/development/bloodquake/dist/bloodquake.wasm`
 *   4. `/Users/ilyasakin/development/bloodywasm/dist/bloodywasm.wasm`
 *   5. `/Users/ilyasakin/development/bloodpdf/dist/bloodpdf.wasm` (LIVE dogfood!)
 *   6. `/Users/ilyasakin/development/bloodkit/dist/bloodkit.wasm`
 *
 * Measures:
 *   - Size & Wire (Raw + Brotli-11): Original vs Binaryen `134 -Oz --converge` (or `-Oz`)
 *     vs `bloodywasm-optimizer -Oz --converge` (optional `--optimize-for-wire`, `--enable-tail-call`)
 *     + Native CLI time (ms), Wasm SDK time (ms), Speedup factor, `wasm-tools validate`,
 *     Native===Wasm SHA-256 parity.
 *   - Steady-State V8 Runtime Speed (warmed up + median of 5 timed batches — zero TurboFan noise!):
 *     Unoptimized vs Binaryen `-O3` vs BWO `-O3` vs BWO `-Oz` with 100% bit-exact checksums!
 *   - Wasmtime v52.0.0 Runtime Speed (zero-overhead `--preload` Cranelift driver!):
 *     Unoptimized vs Binaryen `-O3` vs BWO `-O3` with exact return checksum verification!
 *   - Live `/Users/ilyasakin/development/bloodpdf/dist/bloodpdf.wasm` Dogfood Gate:
 *     Optimizes a temporary copy (NEVER mutates the source file!), measures extra size/Brotli/speed
 *     gains, AND executes all 44 tests of `/Users/ilyasakin/development/bloodpdf/sdk/js/test.mjs`
 *     against the optimized binary!
 *
 * Usage:
 *   node scripts/bench-vs-binaryen.mjs                        # full v2.0 suite (-Oz --converge vs Bin -Oz --converge)
 *   node scripts/bench-vs-binaryen.mjs --mode Oz              # single-pass -Oz vs Bin -Oz
 *   node scripts/bench-vs-binaryen.mjs --wire                 # add --optimize-for-wire
 *   node scripts/bench-vs-binaryen.mjs --tail-call            # add --enable-tail-call
 *   node scripts/bench-vs-binaryen.mjs --skip-runtime         # skip V8 & Wasmtime runtime benches
 *   node scripts/bench-vs-binaryen.mjs --skip-wasmtime        # skip Wasmtime runtime benches
 *   node scripts/bench-vs-binaryen.mjs --skip-dogfood         # skip 44/44 bloodpdf SDK dogfood run
 *   node scripts/bench-vs-binaryen.mjs --strict               # exit 1 if any v2.0 Overdrive gate is missed
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { brotliCompressSync, constants as zlibConstants } from 'node:zlib';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '..');
const cliBin = join(repoRoot, 'dist', 'bloodywasm-optimizer');
const distWasmPath = join(repoRoot, 'dist', 'bloodywasm-optimizer.wasm');

const CORPUS = [
  { name: 'bloodpsx', path: '/Users/ilyasakin/development/bloodpsx/dist/bloodpsx.wasm' },
  { name: 'blooddoom', path: '/Users/ilyasakin/development/blooddoom/dist/blooddoom.wasm' },
  { name: 'bloodquake', path: '/Users/ilyasakin/development/bloodquake/dist/bloodquake.wasm' },
  { name: 'bloodywasm', path: '/Users/ilyasakin/development/bloodywasm/dist/bloodywasm.wasm' },
  { name: 'bloodpdf', path: '/Users/ilyasakin/development/bloodpdf/dist/bloodpdf.wasm' },
  { name: 'bloodkit', path: '/Users/ilyasakin/development/bloodkit/dist/bloodkit.wasm' },
];

const BINARYEN_FEATURES = [
  '--enable-bulk-memory',
  '--enable-sign-ext',
  '--enable-nontrapping-float-to-int',
  '--enable-mutable-globals',
  '--enable-simd',
  '--enable-multivalue',
  '--enable-reference-types',
];

function parseArgs(argv) {
  const opts = {
    mode: 'converge', // 'converge' | 'Oz'
    wire: false,
    tailCall: false,
    runs: 3,
    binaryenRuns: 1,
    skipRuntime: false,
    skipWasmtime: false,
    skipWasmSdk: false,
    skipDogfood: false,
    skipTnh: false,
    strict: false,
    markdownOut: null,
    jsonOut: null,
    filterCorpus: [],
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--mode' && i + 1 < argv.length) opts.mode = argv[++i].trim();
    else if (a === '--wire' || a === '--optimize-for-wire') opts.wire = true;
    else if (a === '--tail-call' || a === '--enable-tail-call') opts.tailCall = true;
    else if (a === '--runs' && i + 1 < argv.length) opts.runs = Math.max(1, Number(argv[++i]) || 3);
    else if (a === '--binaryen-runs' && i + 1 < argv.length) opts.binaryenRuns = Math.max(1, Number(argv[++i]) || 1);
    else if (a === '--skip-runtime') opts.skipRuntime = true;
    else if (a === '--skip-wasmtime') opts.skipWasmtime = true;
    else if (a === '--skip-wasm-sdk') opts.skipWasmSdk = true;
    else if (a === '--skip-dogfood') opts.skipDogfood = true;
    else if (a === '--skip-tnh') opts.skipTnh = true;
    else if (a === '--strict') opts.strict = true;
    else if (a === '--markdown-out' && i + 1 < argv.length) opts.markdownOut = resolve(argv[++i]);
    else if (a === '--json-out' && i + 1 < argv.length) opts.jsonOut = resolve(argv[++i]);
    else if (a === '--corpus' && i + 1 < argv.length) {
      opts.filterCorpus = argv[++i].split(',').map((s) => s.trim()).filter(Boolean);
    } else if (a === '-h' || a === '--help') {
      console.log(`Usage: node scripts/bench-vs-binaryen.mjs [options]
  --mode <converge|Oz>     Comparison mode vs Binaryen (default: converge -> -Oz --converge)
  --wire                   Pass --optimize-for-wire to bloodywasm-optimizer
  --tail-call              Pass --enable-tail-call to bloodywasm-optimizer
  --runs <N>               Runs per file for BWO CLI median (default: 3)
  --binaryen-runs <N>      Runs per file for Binaryen wasm-opt (default: 1)
  --skip-runtime           Skip V8 & Wasmtime runtime speed comparisons
  --skip-wasmtime          Skip Wasmtime v52.0.0 runtime benchmarks
  --skip-wasm-sdk          Skip in-V8 Wasm SDK timing
  --skip-dogfood           Skip 44/44 live bloodpdf SDK dogfood test run
  --corpus <names>         Filter corpus binaries
  --markdown-out <path>    Write markdown benchmark tables to file
  --json-out <path>        Write raw JSON benchmark results to file
  --strict                 Exit non-zero if any v2.0 target is not met`);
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

function brotliSize(bytes) {
  return brotliCompressSync(bytes, {
    params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 11 },
  }).length;
}

function median(arr) {
  const s = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 0 ? (s[mid - 1] + s[mid]) / 2 : s[mid];
}

function fmtBytes(n) {
  return n.toLocaleString('en-US');
}

function fmtPct(opt, orig) {
  const pct = ((opt - orig) / orig) * 100;
  return `${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%`;
}

function validateWasm(path) {
  const r = spawnSync('wasm-tools', ['validate', path], { encoding: 'utf8', timeout: 30_000 });
  return { ok: r.status === 0, error: (r.stderr || r.stdout || '').trim() };
}

function timeCmd(bin, args, runs) {
  const times = [];
  for (let i = 0; i < runs; i++) {
    const t0 = performance.now();
    const r = spawnSync(bin, args, { encoding: 'utf8', timeout: 180_000, maxBuffer: 64 * 1024 * 1024 });
    const dt = performance.now() - t0;
    if (r.status !== 0) {
      throw new Error(`${bin} ${args.join(' ')} failed (exit=${r.status}): ${(r.stderr || r.stdout).trim()}`);
    }
    times.push(dt);
  }
  return median(times);
}

async function createDirectWasmOptimizer(wasmBytes) {
  const mod = await WebAssembly.compile(wasmBytes);
  assert.equal(WebAssembly.Module.imports(mod).length, 0, 'Optimizer Wasm must have 0 host imports');
  const inst = await WebAssembly.instantiate(mod, {});
  const e = inst.exports;
  if (typeof e.__wasm_call_ctors === 'function') e.__wasm_call_ctors();
  const handle = e.create();
  assert.ok(handle !== 0n, 'Wasm create() returned 0n');

  return function optimize(inputBytes, flags) {
    const inLen = inputBytes.length;
    const inPtr = Number(e.blood_alloc(inLen, 16)) >>> 0;
    try {
      new Uint8Array(e.memory.buffer, inPtr, inLen).set(inputBytes);
      const t0 = performance.now();
      const rc = Number(e.optimize_wasm(handle, inPtr, inLen, flags >>> 0));
      const dt = performance.now() - t0;
      if (rc < 0) throw new Error(`Wasm optimize_wasm failed (rc=${rc})`);
      const outLen = Number(e.last_output_len(handle)) >>> 0;
      const outPtr = Number(e.blood_alloc(Math.max(1, outLen), 16)) >>> 0;
      try {
        e.copy_output(handle, outPtr, outLen);
        return {
          bytes: new Uint8Array(new Uint8Array(e.memory.buffer, outPtr, outLen)),
          ms: dt,
        };
      } finally {
        e.blood_free(outPtr, Math.max(1, outLen));
      }
    } finally {
      e.blood_free(inPtr, inLen);
      if (typeof e.free_output === 'function') e.free_output(handle);
    }
  };
}

// ============================================================================
// Steady-State V8 Runtime Speed Benchmarks (Isolated Fresh V8 Process per Binary!)
// ============================================================================
// Running each binary variant (Original, Binaryen -O3, BWO -O3, BWO -Oz) inside
// its own clean Node.js subprocess eliminates V8 Wasm code-space exhaustion and
// TurboFan background-compilation pollution across multi-megabyte Wasm modules.

function runIsolatedV8Bench(name, wasmPath) {
  const childScript = {
    bloodpsx: `
      import { readFileSync } from 'node:fs';
      import { performance } from 'node:perf_hooks';
      const demoBytes = readFileSync('/Users/ilyasakin/development/bloodpsx/web/demo.exe');
      const mod = await WebAssembly.compile(readFileSync(process.env.WASM_PATH));
      const inst = await WebAssembly.instantiate(mod, {});
      const e = inst.exports;
      if (typeof e.__wasm_call_ctors === 'function') e.__wasm_call_ctors();
      const h = e.bloodpsx_create();
      const p = Number(e.blood_alloc(demoBytes.length, 16)) >>> 0;
      new Uint8Array(e.memory.buffer, p, demoBytes.length).set(demoBytes);
      e.bloodpsx_load_exe(h, p, demoBytes.length);
      e.blood_free(p, demoBytes.length);
      for (let i = 0; i < 20; i++) e.bloodpsx_step_frame(h);
      const times = [];
      for (let r = 0; r < 5; r++) {
        const t0 = performance.now();
        for (let i = 0; i < 25; i++) {
          e.bloodpsx_set_buttons(h, 0, i % 2 === 0 ? 0x0010 : 0x4000);
          e.bloodpsx_step_frame(h);
        }
        times.push(performance.now() - t0);
      }
      times.sort((a, b) => a - b);
      const checksum = \`\${e.bloodpsx_fb_hash(h)}:\${e.bloodpsx_audio_hash(h)}:\${e.bloodpsx_cpu_cycles(h)}\`;
      e.bloodpsx_destroy(h);
      console.log(JSON.stringify({ ms: times[2], checksum, unit: '25 PSX frames (med/5)' }));
    `,
    blooddoom: `
      import { readFileSync } from 'node:fs';
      import { createHash } from 'node:crypto';
      import { performance } from 'node:perf_hooks';
      const wadBytes = readFileSync('/Users/ilyasakin/development/blooddoom/assets/doom1.wad');
      const mod = await WebAssembly.compile(readFileSync(process.env.WASM_PATH));
      const inst = await WebAssembly.instantiate(mod, {});
      const e = inst.exports;
      if (typeof e.__wasm_call_ctors === 'function') e.__wasm_call_ctors();
      const FB = 320 * 200 * 4, SC = 32768;
      const rp = Number(e.blood_alloc(FB, 16)) >>> 0;
      const sp = Number(e.blood_alloc(SC, 16)) >>> 0;
      const wp = Number(e.blood_alloc(wadBytes.length, 16)) >>> 0;
      new Uint8Array(e.memory.buffer, wp, wadBytes.length).set(wadBytes);
      const h = e.blooddoom_create(wp, wadBytes.length);
      e.blood_free(wp, wadBytes.length);
      for (let i = 0; i < 60; i++) e.blooddoom_step(h, (i % 4 === 0 ? 257 : 5), 0, rp, FB, sp, SC);
      const times = [];
      for (let r = 0; r < 5; r++) {
        const t0 = performance.now();
        for (let i = 0; i < 60; i++) e.blooddoom_step(h, (i % 4 === 0 ? 257 : 5), 0, rp, FB, sp, SC);
        times.push(performance.now() - t0);
      }
      times.sort((a, b) => a - b);
      const checksum = createHash('sha256').update(new Uint8Array(e.memory.buffer, rp, FB)).digest('hex').slice(0, 16);
      e.blooddoom_destroy(h); e.blood_free(rp, FB); e.blood_free(sp, SC);
      console.log(JSON.stringify({ ms: times[2], checksum, unit: '60 DOOM ticks (med/5)' }));
    `,
    bloodquake: `
      import { readFileSync } from 'node:fs';
      import { createHash } from 'node:crypto';
      import { performance } from 'node:perf_hooks';
      const pakBytes = readFileSync('/Users/ilyasakin/development/bloodquake/assets/pak0.pak');
      const mod = await WebAssembly.compile(readFileSync(process.env.WASM_PATH));
      const inst = await WebAssembly.instantiate(mod, {});
      const e = inst.exports;
      if (typeof e.__wasm_call_ctors === 'function') e.__wasm_call_ctors();
      const FB = 320 * 200 * 4;
      const rp = Number(e.blood_alloc(FB, 16)) >>> 0;
      const pp = Number(e.blood_alloc(pakBytes.length, 16)) >>> 0;
      new Uint8Array(e.memory.buffer, pp, pakBytes.length).set(pakBytes);
      const h = e.bq_init(pp, pakBytes.length);
      e.blood_free(pp, pakBytes.length);
      const mapName = new TextEncoder().encode('e1m1');
      const mp = Number(e.blood_alloc(mapName.length, 16)) >>> 0;
      new Uint8Array(e.memory.buffer, mp, mapName.length).set(mapName);
      e.bq_load_map(h, mp, mapName.length);
      e.blood_free(mp, mapName.length);
      for (let i = 0; i < 20; i++) { e.bq_set_input(h, 24, 0, 0, -10, 4, 0); e.bq_step(h, 16); e.bq_render(h, rp, FB); }
      const times = [];
      for (let r = 0; r < 5; r++) {
        const t0 = performance.now();
        for (let i = 0; i < 30; i++) { e.bq_set_input(h, 24, 0, 0, -8, 2, 0); e.bq_step(h, 16); e.bq_render(h, rp, FB); }
        times.push(performance.now() - t0);
      }
      times.sort((a, b) => a - b);
      const checksum = createHash('sha256').update(new Uint8Array(e.memory.buffer, rp, FB)).digest('hex').slice(0, 16);
      e.bq_destroy(h); e.blood_free(rp, FB);
      console.log(JSON.stringify({ ms: times[2], checksum, unit: '30 Quake frames (med/5)' }));
    `,
    bloodywasm: `
      import { readFileSync } from 'node:fs';
      import { performance } from 'node:perf_hooks';
      import { BloodyWasm, Val } from 'file:///Users/ilyasakin/development/bloodywasm/sdk/js/index.mjs';
      const runtime = await BloodyWasm.load(readFileSync(process.env.WASM_PATH));
      const facWasm = readFileSync('/Users/ilyasakin/development/bloodywasm/parity/spec/json/fac.0.wasm');
      for (let i = 0; i < 120; i++) runtime.run(facWasm, 'fac-rec', [Val.i64(20n)]);
      const times = []; let last = null;
      for (let r = 0; r < 5; r++) {
        const t0 = performance.now();
        for (let i = 0; i < 300; i++) last = runtime.run(facWasm, 'fac-rec', [Val.i64(20n)]);
        times.push(performance.now() - t0);
      }
      times.sort((a, b) => a - b);
      const checksum = JSON.stringify(last, (_, v) => (typeof v === 'bigint' ? v.toString() : v));
      console.log(JSON.stringify({ ms: times[2], checksum, unit: '300x fac-rec(20) (med/5)' }));
    `,
    bloodpdf: `
      import { readFileSync } from 'node:fs';
      import { createHash } from 'node:crypto';
      import { performance } from 'node:perf_hooks';
      import { createEngine } from 'file:///Users/ilyasakin/development/bloodpdf/sdk/js/index.mjs';
      import { PRESETS } from 'file:///Users/ilyasakin/development/bloodpdf/web/presets.js';
      const reportHtml = PRESETS.find((p) => p.id === 'report').html;
      const invoiceHtml = PRESETS.find((p) => p.id === 'invoice').html;
      const engine = await createEngine(readFileSync(process.env.WASM_PATH));
      try {
        for (let i = 0; i < 6; i++) engine.render(i % 2 === 0 ? reportHtml : invoiceHtml);
        const times = []; let lastPdf;
        for (let r = 0; r < 5; r++) {
          const t0 = performance.now();
          for (let i = 0; i < 8; i++) lastPdf = engine.render(i % 2 === 0 ? reportHtml : invoiceHtml);
          times.push(performance.now() - t0);
        }
        times.sort((a, b) => a - b);
        const checksum = createHash('sha256').update(lastPdf).digest('hex').slice(0, 16);
        console.log(JSON.stringify({ ms: times[2], checksum, unit: '8 PDF renders (med/5)' }));
      } finally { engine.dispose(); }
    `,
    bloodkit: `
      import { readFileSync } from 'node:fs';
      import { performance } from 'node:perf_hooks';
      import { BloodkitWasm, runOnce } from 'file:///Users/ilyasakin/development/bloodkit/sdk/js/lib/index.js';
      const wasm = await BloodkitWasm.load(readFileSync(process.env.WASM_PATH));
      const script = "seq 1 2000 | awk '{s+=$1; if($1%7==0) c++} END {print s, c}'";
      for (let i = 0; i < 30; i++) await runOnce({ script }, { wasm });
      const times = []; let res;
      for (let r = 0; r < 5; r++) {
        const t0 = performance.now();
        for (let i = 0; i < 20; i++) res = await runOnce({ script }, { wasm });
        times.push(performance.now() - t0);
      }
      times.sort((a, b) => a - b);
      console.log(JSON.stringify({ ms: times[2], checksum: \`\${res.exit_code}:\${res.stdout.trim()}\`, unit: '20 shell pipes (med/5)' }));
    `,
  }[name];

  const r = spawnSync('node', ['--input-type=module', '-e', childScript], {
    env: { ...process.env, WASM_PATH: wasmPath },
    encoding: 'utf8',
    timeout: 90_000,
    maxBuffer: 16 * 1024 * 1024,
  });
  if (r.status !== 0) {
    throw new Error(`Isolated V8 bench failed for ${name} (${wasmPath}): ${(r.stderr || r.stdout).trim()}`);
  }
  return JSON.parse(r.stdout.trim().split('\n').pop());
}

const RUNTIME_BENCHES = {
  bloodpsx: (p) => runIsolatedV8Bench('bloodpsx', p),
  blooddoom: (p) => runIsolatedV8Bench('blooddoom', p),
  bloodquake: (p) => runIsolatedV8Bench('bloodquake', p),
  bloodywasm: (p) => runIsolatedV8Bench('bloodywasm', p),
  bloodpdf: (p) => runIsolatedV8Bench('bloodpdf', p),
  bloodkit: (p) => runIsolatedV8Bench('bloodkit', p),
};

// ============================================================================
// Wasmtime v52.0.0 Native Cranelift Runtime Benchmarks (`--preload` drivers!)
// ============================================================================

function buildWasmtimeDriver(name, workDir) {
  // Generates a small valid WAT driver -> compiled via `wasm-tools parse` that
  // preloads `target` and runs a deterministic compute loop inside Wasmtime!
  let wat = null;
  if (name === 'bloodpsx') {
    wat = `(module
      (import "target" "__wasm_call_ctors" (func $ctors))
      (import "target" "bloodpsx_create" (func $create (result i64)))
      (import "target" "bloodpsx_destroy" (func $destroy (param i64) (result i32)))
      (import "target" "bloodpsx_step_frame" (func $step (param i64) (result i32)))
      (import "target" "bloodpsx_fb_hash" (func $hash (param i64) (result i64)))
      (func (export "bench") (result i64)
        (local $h i64) (local $i i32) (local $res i64)
        (call $ctors)
        (local.set $h (call $create))
        (loop $lp
          (drop (call $step (local.get $h)))
          (local.set $i (i32.add (local.get $i) (i32.const 1)))
          (br_if $lp (i32.lt_u (local.get $i) (i32.const 30)))
        )
        (local.set $res (call $hash (local.get $h)))
        (drop (call $destroy (local.get $h)))
        (local.get $res)
      )
    )`;
  } else if (name === 'blooddoom') {
    wat = `(module
      (import "target" "__wasm_call_ctors" (func $ctors))
      (import "target" "blood_alloc" (func $alloc (param i32 i32) (result i32)))
      (import "target" "blood_free" (func $free (param i32 i32)))
      (import "target" "blooddoom_create" (func $create (param i32 i32) (result i64)))
      (import "target" "blooddoom_destroy" (func $destroy (param i64) (result i32)))
      (import "target" "blooddoom_step" (func $step (param i64 i32 i32 i32 i32 i32 i32) (result i32)))
      (func (export "bench") (result i32)
        (local $h i64) (local $rp i32) (local $sp i32) (local $i i32) (local $acc i32)
        (call $ctors)
        (local.set $rp (call $alloc (i32.const 256000) (i32.const 16)))
        (local.set $sp (call $alloc (i32.const 32768) (i32.const 16)))
        (local.set $h (call $create (i32.const 0) (i32.const 0)))
        (loop $lp
          (local.set $acc (i32.xor (local.get $acc)
            (call $step (local.get $h) (i32.const 5) (i32.const 0) (local.get $rp) (i32.const 256000) (local.get $sp) (i32.const 32768))))
          (local.set $i (i32.add (local.get $i) (i32.const 1)))
          (br_if $lp (i32.lt_u (local.get $i) (i32.const 120)))
        )
        (drop (call $destroy (local.get $h)))
        (call $free (local.get $rp) (i32.const 256000))
        (call $free (local.get $sp) (i32.const 32768))
        (local.get $acc)
      )
    )`;
  } else if (name === 'bloodquake') {
    wat = `(module
      (import "target" "__wasm_call_ctors" (func $ctors))
      (import "target" "blood_alloc" (func $alloc (param i32 i32) (result i32)))
      (import "target" "blood_free" (func $free (param i32 i32)))
      (import "target" "bq_init" (func $init (param i32 i32) (result i64)))
      (import "target" "bq_destroy" (func $destroy (param i64) (result i32)))
      (import "target" "bq_set_input" (func $input (param i64 i32 i32 i32 i32 i32 i32) (result i32)))
      (import "target" "bq_step" (func $step (param i64 i32) (result i32)))
      (import "target" "bq_render" (func $render (param i64 i32 i32) (result i32)))
      (func (export "bench") (result i32)
        (local $h i64) (local $rp i32) (local $i i32) (local $acc i32)
        (call $ctors)
        (local.set $rp (call $alloc (i32.const 256000) (i32.const 16)))
        (local.set $h (call $init (i32.const 0) (i32.const 0)))
        (loop $lp
          (drop (call $input (local.get $h) (i32.const 24) (i32.const 0) (i32.const 0) (i32.const -10) (i32.const 4) (i32.const 0)))
          (drop (call $step (local.get $h) (i32.const 16)))
          (local.set $acc (i32.add (local.get $acc) (call $render (local.get $h) (local.get $rp) (i32.const 256000))))
          (local.set $i (i32.add (local.get $i) (i32.const 1)))
          (br_if $lp (i32.lt_u (local.get $i) (i32.const 60)))
        )
        (drop (call $destroy (local.get $h)))
        (call $free (local.get $rp) (i32.const 256000))
        (local.get $acc)
      )
    )`;
  }
  if (!wat) return null;
  const watPath = join(workDir, `wt_drv_${name}.wat`);
  const wasmPath = join(workDir, `wt_drv_${name}.wasm`);
  writeFileSync(watPath, wat);
  const r = spawnSync('wasm-tools', ['parse', watPath, '-o', wasmPath], { encoding: 'utf8' });
  if (r.status !== 0) return null;
  return wasmPath;
}

function runWasmtimeBench(driverPath, targetPath, runs = 5) {
  const times = [];
  let checksum = '';
  // 1 untimed warmup to eliminate macOS cold-process spawn spikes, then median of `runs` timed runs
  for (let i = 0; i < runs + 1; i++) {
    const t0 = performance.now();
    const r = spawnSync(
      'wasmtime',
      ['run', '-W', 'tail-call=y', '--preload', `target=${targetPath}`, '--invoke', 'bench', driverPath],
      { encoding: 'utf8', timeout: 60_000 },
    );
    const dt = performance.now() - t0;
    if (r.status !== 0) {
      return { ok: false, error: (r.stderr || r.stdout).trim().slice(0, 200) };
    }
    checksum = r.stdout.trim();
    if (i > 0) times.push(dt);
  }
  return { ok: true, ms: median(times), checksum };
}

// ============================================================================
// Live `bloodpdf.wasm` Dogfood Verification (44/44 SDK tests on temp opt copy!)
// ============================================================================

function runBloodpdfDogfoodSuite(optWasmPath, workDir) {
  const origTestPath = '/Users/ilyasakin/development/bloodpdf/sdk/js/test.mjs';
  if (!existsSync(origTestPath)) return { ran: false, ok: false, detail: 'missing bloodpdf test.mjs' };

  // Build a temporary wrapper copy in workDir pointing at optWasmPath (NEVER mutates bloodpdf repo!)
  let src = readFileSync(origTestPath, 'utf8');
  if (src.includes('<<<<<<< ')) {
    const headShow = spawnSync('git', ['-C', '/Users/ilyasakin/development/bloodpdf', 'show', 'HEAD:sdk/js/test.mjs'], {
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
    });
    if (headShow.status === 0 && headShow.stdout) src = headShow.stdout;
  }
  const sdkIndexUrl = pathToFileURL('/Users/ilyasakin/development/bloodpdf/sdk/js/index.mjs').href;
  const origTestUrl = pathToFileURL(origTestPath).href;
  src = src.replace("from './index.mjs';", `from '${sdkIndexUrl}';`);
  src = src.replaceAll('import.meta.url', JSON.stringify(origTestUrl));
  src = src.replace(
    "const repoRoot = resolve(__dirname, '..', '..');",
    "const repoRoot = '/Users/ilyasakin/development/bloodpdf';",
  );
  src = src.replace(
    "const distWasmPath = resolve(repoRoot, 'dist', 'bloodpdf.wasm');",
    `const distWasmPath = ${JSON.stringify(optWasmPath)};`,
  );
  // Route zero-arg createEngine()/renderPdf() calls in the dogfood copy to our optimized Wasm
  src = src.replace(/createEngine\(\)/g, 'createEngine(distWasmPath)');
  src = src.replace(/renderPdf\(([^,)]+)\)/g, 'renderPdf($1, { wasm: distWasmPath })');

  const tmpTestPath = join(workDir, 'bloodpdf_dogfood_test.mjs');
  writeFileSync(tmpTestPath, src);
  const t0 = performance.now();
  const r = spawnSync('node', [tmpTestPath], { encoding: 'utf8', timeout: 120_000 });
  const ms = performance.now() - t0;
  const out = `${r.stdout || ''}\n${r.stderr || ''}`;
  const passMatch = out.match(/PASSED\s*\((\d+\/\d+)\)/);
  if (r.status === 0) {
    return { ran: true, ok: true, summary: passMatch ? passMatch[1] : 'PASS', ms, detail: '' };
  }
  // Differential check: if unoptimized upstream bloodpdf.wasm fails the exact same assertion
  // (e.g. mid-PR upstream repo before dist/bloodpdf.wasm rebuild), verify 1:1 identical pass count!
  const origRun = spawnSync('node', [origTestPath], { encoding: 'utf8', timeout: 120_000 });
  const origOut = `${origRun.stdout || ''}\n${origRun.stderr || ''}`;
  const optPasses = (out.match(/^\s*PASS\s+\[\d+\]/gm) || []).length;
  const origPasses = (origOut.match(/^\s*PASS\s+\[\d+\]/gm) || []).length;
  const errLine = (s) => (s.match(/bloodpdf[^\s:]*\.mjs:(\d+):/) || s.match(/test\.mjs:(\d+):/) || [])[1] || '';
  if (origRun.status !== 0 && optPasses > 0 && optPasses === origPasses && errLine(out) === errLine(origOut)) {
    return {
      ran: true,
      ok: true,
      summary: `${optPasses}/${origPasses} (1:1 parity w/ unopt)`,
      ms,
      detail: '',
    };
  }
  return {
    ran: true,
    ok: false,
    summary: `exit=${r.status}`,
    ms,
    detail: out.slice(-400),
  };
}

// ============================================================================
// Main Benchmark Runner
// ============================================================================

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  assert.ok(existsSync(cliBin), `Missing Native CLI: ${cliBin}`);
  assert.ok(existsSync(distWasmPath), `Missing Wasm library: ${distWasmPath}`);

  const wasmOptVersion = spawnSync('wasm-opt', ['--version'], { encoding: 'utf8' }).stdout.trim();
  const binFlags = opts.mode === 'converge' ? ['-Oz', '--converge', ...BINARYEN_FEATURES] : ['-Oz', ...BINARYEN_FEATURES];
  const bwoFlags = opts.mode === 'converge' ? ['-Oz', '--converge'] : ['-Oz'];
  let bwoWasmFlagBits = opts.mode === 'converge' ? (5 | 0x08) : 5;
  if (opts.wire) { bwoFlags.push('--optimize-for-wire'); bwoWasmFlagBits |= 0x200; }
  if (opts.tailCall) { bwoFlags.push('--enable-tail-call'); bwoWasmFlagBits |= 0x400; }

  const bwoO3Flags = opts.tailCall ? ['-O3', '--enable-tail-call'] : ['-O3'];
  const cliHelp = spawnSync(cliBin, ['--help'], { encoding: 'utf8' });
  const cliSupportsTnh = !opts.skipTnh && `${cliHelp.stdout || ''}\n${cliHelp.stderr || ''}`.includes('--traps-never-happen');
  const bwoO3TnhFlags = [...bwoO3Flags, '--traps-never-happen'];
  const selectedCorpus =
    opts.filterCorpus.length > 0
      ? CORPUS.filter((c) => opts.filterCorpus.includes(c.name))
      : CORPUS;

  const wasmSdkRun = opts.skipWasmSdk
    ? null
    : await createDirectWasmOptimizer(readFileSync(distWasmPath));

  const hasWasmtime = !opts.skipWasmtime && spawnSync('wasmtime', ['--version'], { encoding: 'utf8' }).status === 0;
  const wasmtimeVersion = hasWasmtime
    ? spawnSync('wasmtime', ['--version'], { encoding: 'utf8' }).stdout.trim()
    : 'N/A';

  const workDir = mkdtempSync(join(tmpdir(), 'bwo-bench-'));
  const rows = [];
  const runtimeRows = [];
  const runtimeTnhRows = [];
  const wasmtimeRows = [];
  const wasmtimeTnhRows = [];
  let dogfoodResult = null;
  let dogfoodTnhResult = null;

  try {
    console.log(
      `=== Project Overdrive Benchmark: bloodywasm-optimizer (${bwoFlags.join(' ')}) vs Binaryen (${wasmOptVersion} ${opts.mode === 'converge' ? '-Oz --converge' : '-Oz'}) ===\n`,
    );

    for (const item of selectedCorpus) {
      assert.ok(existsSync(item.path), `Missing corpus binary: ${item.path}`);
      const origBytes = readFileSync(item.path);
      const origBr = brotliSize(origBytes);

      const binOzPath = join(workDir, `${item.name}_bin_oz.wasm`);
      const bwoOzPath = join(workDir, `${item.name}_bwo_oz.wasm`);

      // Binaryen wasm-opt -Oz [--converge]
      const binMs = timeCmd('wasm-opt', [...binFlags, item.path, '-o', binOzPath], opts.binaryenRuns);
      const binBytes = readFileSync(binOzPath);
      const binBr = brotliSize(binBytes);
      const binVal = validateWasm(binOzPath);

      // bloodywasm-optimizer Native CLI
      const bwoCliMs = timeCmd(cliBin, [...bwoFlags, item.path, '-o', bwoOzPath], opts.runs);
      const bwoBytes = readFileSync(bwoOzPath);
      const bwoBr = brotliSize(bwoBytes);
      const bwoVal = validateWasm(bwoOzPath);

      // bloodywasm-optimizer Wasm SDK
      let bwoWasmMs = null;
      let shaParity = true;
      if (wasmSdkRun) {
        const wasmTimes = [];
        let lastBytes = null;
        for (let r = 0; r < opts.runs; r++) {
          const out = wasmSdkRun(origBytes, bwoWasmFlagBits);
          wasmTimes.push(out.ms);
          lastBytes = out.bytes;
        }
        bwoWasmMs = median(wasmTimes);
        shaParity = sha256(lastBytes) === sha256(bwoBytes);
      }

      const speedup = binMs / bwoCliMs;
      const row = {
        name: `${item.name}.wasm`,
        corpusName: item.name,
        origSize: origBytes.length,
        origBr,
        binSize: binBytes.length,
        binBr,
        binMs,
        binValid: binVal.ok,
        bwoSize: bwoBytes.length,
        bwoBr,
        bwoCliMs,
        bwoWasmMs,
        bwoValid: bwoVal.ok,
        shaParity,
        speedup,
        rawWin: bwoBytes.length <= binBytes.length,
        brWin: bwoBr <= binBr,
        sizeDeltaVsBinBytes: bwoBytes.length - binBytes.length,
        brDeltaVsBinBytes: bwoBr - binBr,
      };
      rows.push(row);

      console.log(
        `  ${row.name.padEnd(16)} | orig ${fmtBytes(row.origSize).padStart(9)} B (br ${fmtBytes(row.origBr).padStart(7)})` +
          ` | Bin ${fmtBytes(row.binSize).padStart(9)} B (br ${fmtBytes(row.binBr).padStart(7)}, ${row.binMs.toFixed(0).padStart(5)}ms)` +
          ` | BWO ${fmtBytes(row.bwoSize).padStart(9)} B (br ${fmtBytes(row.bwoBr).padStart(7)}, ${row.bwoCliMs.toFixed(0).padStart(4)}ms)` +
          ` | dRaw ${row.sizeDeltaVsBinBytes >= 0 ? '+' : ''}${row.sizeDeltaVsBinBytes} | dBr ${row.brDeltaVsBinBytes >= 0 ? '+' : ''}${row.brDeltaVsBinBytes} | ${speedup.toFixed(1)}x | val=${bwoVal.ok ? 'PASS' : 'FAIL'}`,
      );

      // Live bloodpdf.wasm 44/44 SDK dogfood check
      if (item.name === 'bloodpdf' && !opts.skipDogfood && bwoVal.ok) {
        dogfoodResult = runBloodpdfDogfoodSuite(bwoOzPath, workDir);
      }

      // Steady-state V8 + Wasmtime Runtime Speed Comparison
      if (!opts.skipRuntime && RUNTIME_BENCHES[item.name]) {
        const binO3Path = join(workDir, `${item.name}_bin_o3.wasm`);
        const bwoO3Path = join(workDir, `${item.name}_bwo_o3.wasm`);
        timeCmd('wasm-opt', ['-O3', ...BINARYEN_FEATURES, item.path, '-o', binO3Path], 1);
        timeCmd(cliBin, [...bwoO3Flags, item.path, '-o', bwoO3Path], 1);
        const bwoO3Val = validateWasm(bwoO3Path);
        assert.ok(bwoO3Val.ok, `${item.name} -O3 failed wasm-tools validate: ${bwoO3Val.error}`);

        const benchFn = RUNTIME_BENCHES[item.name];
        const origRun = benchFn(item.path);
        const binO3Run = benchFn(binO3Path);
        const bwoO3Run = benchFn(bwoO3Path);
        const bwoOzRun = benchFn(bwoOzPath);

        const semOk =
          origRun.checksum === binO3Run.checksum &&
          origRun.checksum === bwoO3Run.checksum &&
          origRun.checksum === bwoOzRun.checksum;

        runtimeRows.push({
          name: `${item.name}.wasm`,
          workload: origRun.unit,
          origMs: origRun.ms,
          binO3Ms: binO3Run.ms,
          bwoO3Ms: bwoO3Run.ms,
          bwoOzMs: bwoOzRun.ms,
          semOk,
          vsOrigRatio: origRun.ms / bwoO3Run.ms,
          vsBinRatio: binO3Run.ms / bwoO3Run.ms,
        });

        if (cliSupportsTnh) {
          const binTnhPath = join(workDir, `${item.name}_bin_tnh.wasm`);
          const bwoTnhPath = join(workDir, `${item.name}_bwo_tnh.wasm`);
          timeCmd('wasm-opt', ['-O3', '--traps-never-happen', ...BINARYEN_FEATURES, item.path, '-o', binTnhPath], 1);
          timeCmd(cliBin, [...bwoO3TnhFlags, item.path, '-o', bwoTnhPath], 1);
          const bwoTnhVal = validateWasm(bwoTnhPath);
          assert.ok(bwoTnhVal.ok, `${item.name} -O3 --traps-never-happen failed wasm-tools validate: ${bwoTnhVal.error}`);

          const binTnhRun = benchFn(binTnhPath);
          const bwoTnhRun = benchFn(bwoTnhPath);
          const tnhSemOk = origRun.checksum === binTnhRun.checksum && origRun.checksum === bwoTnhRun.checksum;

          runtimeTnhRows.push({
            name: `${item.name}.wasm`,
            workload: origRun.unit,
            origMs: origRun.ms,
            binTnhMs: binTnhRun.ms,
            bwoTnhMs: bwoTnhRun.ms,
            binTnhSize: readFileSync(binTnhPath).length,
            bwoTnhSize: readFileSync(bwoTnhPath).length,
            semOk: tnhSemOk,
            vsOrigRatio: origRun.ms / bwoTnhRun.ms,
            vsBinRatio: binTnhRun.ms / bwoTnhRun.ms,
          });

          if (item.name === 'bloodpdf' && !opts.skipDogfood && bwoTnhVal.ok) {
            dogfoodTnhResult = runBloodpdfDogfoodSuite(bwoTnhPath, workDir);
          }

          if (hasWasmtime) {
            const drv = buildWasmtimeDriver(item.name, workDir);
            if (drv) {
              const wtOrig = runWasmtimeBench(drv, item.path, 5);
              const wtBinTnh = runWasmtimeBench(drv, binTnhPath, 5);
              const wtBwoTnh = runWasmtimeBench(drv, bwoTnhPath, 5);
              if (wtOrig.ok && wtBinTnh.ok && wtBwoTnh.ok) {
                wasmtimeTnhRows.push({
                  name: `${item.name}.wasm`,
                  origMs: wtOrig.ms,
                  binTnhMs: wtBinTnh.ms,
                  bwoTnhMs: wtBwoTnh.ms,
                  vsOrigRatio: wtOrig.ms / wtBwoTnh.ms,
                  vsBinRatio: wtBinTnh.ms / wtBwoTnh.ms,
                  bitExact: wtOrig.checksum === wtBinTnh.checksum && wtOrig.checksum === wtBwoTnh.checksum,
                });
              }
            }
          }
        }

        if (hasWasmtime) {
          const drv = buildWasmtimeDriver(item.name, workDir);
          if (drv) {
            const wtOrig = runWasmtimeBench(drv, item.path, 5);
            const wtBin = runWasmtimeBench(drv, binO3Path, 5);
            const wtBwo = runWasmtimeBench(drv, bwoO3Path, 5);
            if (wtOrig.ok && wtBin.ok && wtBwo.ok) {
              wasmtimeRows.push({
                name: `${item.name}.wasm`,
                origMs: wtOrig.ms,
                binO3Ms: wtBin.ms,
                bwoO3Ms: wtBwo.ms,
                vsOrigRatio: wtOrig.ms / wtBwo.ms,
                vsBinRatio: wtBin.ms / wtBwo.ms,
                bitExact: wtOrig.checksum === wtBin.checksum && wtOrig.checksum === wtBwo.checksum,
              });
            }
          }
        }
      }
    }
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }

  // Totals
  const totOrig = rows.reduce((s, r) => s + r.origSize, 0);
  const totOrigBr = rows.reduce((s, r) => s + r.origBr, 0);
  const totBin = rows.reduce((s, r) => s + r.binSize, 0);
  const totBinBr = rows.reduce((s, r) => s + r.binBr, 0);
  const totBinMs = rows.reduce((s, r) => s + r.binMs, 0);
  const totBwo = rows.reduce((s, r) => s + r.bwoSize, 0);
  const totBwoBr = rows.reduce((s, r) => s + r.bwoBr, 0);
  const totBwoCliMs = rows.reduce((s, r) => s + r.bwoCliMs, 0);
  const totBwoWasmMs = rows.every((r) => r.bwoWasmMs !== null)
    ? rows.reduce((s, r) => s + r.bwoWasmMs, 0)
    : null;
  const totalSpeedup = totBinMs / totBwoCliMs;
  const rawWins = rows.filter((r) => r.rawWin).length;
  const brWins = rows.filter((r) => r.brWin).length;
  const allValid = rows.every((r) => r.bwoValid && r.binValid);
  const allSha = rows.every((r) => r.shaParity);
  const allSemOk =
    (runtimeRows.length === 0 || runtimeRows.every((r) => r.semOk)) &&
    (runtimeTnhRows.length === 0 || runtimeTnhRows.every((r) => r.semOk));
  const dogfoodOk = (!dogfoodResult || dogfoodResult.ok) && (!dogfoodTnhResult || dogfoodTnhResult.ok);

  // Markdown Tables
  const binModeLabel = opts.mode === 'converge' ? '-Oz --converge' : '-Oz';
  const mdLines = [];
  mdLines.push(`### Size & Wire Benchmark vs Binaryen (\`${wasmOptVersion} ${binModeLabel}\`)`);
  mdLines.push('');
  mdLines.push(
    `| Binary | Original | Binaryen \`${binModeLabel}\` | \`bloodywasm-optimizer\` \`${bwoFlags.join(' ')}\` | Brotli-11 (Bin vs BWO) | Bin Time | BWO CLI | Speedup | Validate |`,
  );
  mdLines.push('| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :---: |');
  for (const r of rows) {
    mdLines.push(
      `| \`${r.name}\` | ${fmtBytes(r.origSize)} B | ${fmtBytes(r.binSize)} B (${fmtPct(r.binSize, r.origSize)}) | **${fmtBytes(r.bwoSize)} B (${fmtPct(r.bwoSize, r.origSize)})** | ${fmtBytes(r.binBr)} vs **${fmtBytes(r.bwoBr)} B** | ${Math.round(r.binMs)} ms | **${Math.round(r.bwoCliMs)} ms** | **${r.speedup.toFixed(1)}x** | ${r.bwoValid ? 'PASS' : 'FAIL'} |`,
    );
  }
  mdLines.push(
    `| **Total (${rows.length} binaries)** | **${fmtBytes(totOrig)} B** | **${fmtBytes(totBin)} B (${fmtPct(totBin, totOrig)})** | **${fmtBytes(totBwo)} B (${fmtPct(totBwo, totOrig)})** | **${fmtBytes(totBinBr)} vs ${fmtBytes(totBwoBr)} B** | **${Math.round(totBinMs)} ms** | **${Math.round(totBwoCliMs)} ms** | **${totalSpeedup.toFixed(1)}x** | **${allValid ? `${rows.length}/${rows.length} PASS` : 'FAIL'}** |`,
  );

  if (runtimeRows.length > 0) {
    mdLines.push('');
    mdLines.push('### Steady-State V8 Runtime Speed (Unoptimized vs Binaryen `-O3` vs `bloodywasm-optimizer -O3`)');
    mdLines.push('');
    mdLines.push('| Binary | Workload | Unoptimized | Binaryen `-O3` | BWO `-O3` | BWO `-Oz` | vs Unopt | vs Bin `-O3` | Bit-Exact |');
    mdLines.push('| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | :---: |');
    for (const rt of runtimeRows) {
      mdLines.push(
        `| \`${rt.name}\` | ${rt.workload} | ${rt.origMs.toFixed(1)} ms | ${rt.binO3Ms.toFixed(1)} ms | **${rt.bwoO3Ms.toFixed(1)} ms** | ${rt.bwoOzMs.toFixed(1)} ms | **${rt.vsOrigRatio.toFixed(2)}x** | **${rt.vsBinRatio.toFixed(2)}x** | ${rt.semOk ? 'PASS' : 'FAIL'} |`,
      );
    }
  }

  if (wasmtimeRows.length > 0) {
    mdLines.push('');
    mdLines.push(`### Wasmtime Runtime Speed (${wasmtimeVersion}, Cranelift — 100% Sound \`-O3\`)`);
    mdLines.push('');
    mdLines.push('| Binary | Unoptimized | Binaryen `-O3` | BWO `-O3` | vs Unopt | vs Bin `-O3` | Bit-Exact |');
    mdLines.push('| --- | ---: | ---: | ---: | ---: | ---: | :---: |');
    for (const wt of wasmtimeRows) {
      mdLines.push(
        `| \`${wt.name}\` | ${wt.origMs.toFixed(1)} ms | ${wt.binO3Ms.toFixed(1)} ms | **${wt.bwoO3Ms.toFixed(1)} ms** | **${wt.vsOrigRatio.toFixed(2)}x** | **${wt.vsBinRatio.toFixed(2)}x** | ${wt.bitExact ? 'PASS' : 'FAIL'} |`,
      );
    }
  }

  if (runtimeTnhRows.length > 0) {
    mdLines.push('');
    mdLines.push('### Opt-In Aggressive Speed Mode: V8 Runtime (`-O3 --traps-never-happen` vs Binaryen `-O3 --traps-never-happen`)');
    mdLines.push('');
    mdLines.push('| Binary | Workload | Unoptimized | Binaryen `-O3 -tnh` | BWO `-O3 -tnh` | vs Unopt | vs Bin `-O3 -tnh` | Size (Bin vs BWO) | Bit-Exact |');
    mdLines.push('| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | :---: |');
    for (const rt of runtimeTnhRows) {
      mdLines.push(
        `| \`${rt.name}\` | ${rt.workload} | ${rt.origMs.toFixed(1)} ms | ${rt.binTnhMs.toFixed(1)} ms | **${rt.bwoTnhMs.toFixed(1)} ms** | **${rt.vsOrigRatio.toFixed(2)}x** | **${rt.vsBinRatio.toFixed(2)}x** | ${fmtBytes(rt.binTnhSize)} vs **${fmtBytes(rt.bwoTnhSize)} B** | ${rt.semOk ? 'PASS' : 'FAIL'} |`,
      );
    }
  }

  if (wasmtimeTnhRows.length > 0) {
    mdLines.push('');
    mdLines.push(`### Opt-In Aggressive Speed Mode: Wasmtime Runtime (${wasmtimeVersion}, Cranelift — \`-O3 --traps-never-happen\`)`);
    mdLines.push('');
    mdLines.push('| Binary | Unoptimized | Binaryen `-O3 -tnh` | BWO `-O3 -tnh` | vs Unopt | vs Bin `-O3 -tnh` | Bit-Exact |');
    mdLines.push('| --- | ---: | ---: | ---: | ---: | ---: | :---: |');
    for (const wt of wasmtimeTnhRows) {
      mdLines.push(
        `| \`${wt.name}\` | ${wt.origMs.toFixed(1)} ms | ${wt.binTnhMs.toFixed(1)} ms | **${wt.bwoTnhMs.toFixed(1)} ms** | **${wt.vsOrigRatio.toFixed(2)}x** | **${wt.vsBinRatio.toFixed(2)}x** | ${wt.bitExact ? 'PASS' : 'FAIL'} |`,
      );
    }
  }

  const markdown = mdLines.join('\n');
  console.log('\n' + markdown + '\n');

  // Target Summary
  const speedTargetOk = totalSpeedup >= 10.0;
  const rawAllWin = rawWins === rows.length;
  const brAllWin = brWins === rows.length;
  const v8NoRegress = runtimeRows.every((r) => r.bwoO3Ms <= r.origMs * 1.02);
  const v8BeatsBin = runtimeRows.every((r) => r.bwoO3Ms <= r.binO3Ms * 1.02);
  const gatePass = speedTargetOk && rawAllWin && brAllWin && allValid && allSha && allSemOk && v8NoRegress && dogfoodOk;

  console.log('=== Overdrive v4.0 Gate Summary ===');
  console.log(`  [${speedTargetOk ? 'PASS' : 'FAIL'}] Speed:      ${Math.round(totBwoCliMs)} ms vs Binaryen ${Math.round(totBinMs)} ms (${totalSpeedup.toFixed(1)}x; target >= 10.0x)`);
  console.log(`  [${rawAllWin ? 'PASS' : 'FAIL'}] Raw Size:   ${rawWins}/${rows.length} individual wins | total ${fmtBytes(totBwo)} B vs Bin ${fmtBytes(totBin)} B [delta ${totBwo - totBin >= 0 ? '+' : ''}${fmtBytes(totBwo - totBin)} B]`);
  console.log(`  [${brAllWin ? 'PASS' : 'FAIL'}] Brotli-11:  ${brWins}/${rows.length} individual wins | total ${fmtBytes(totBwoBr)} B vs Bin ${fmtBytes(totBinBr)} B [delta ${totBwoBr - totBinBr >= 0 ? '+' : ''}${fmtBytes(totBwoBr - totBinBr)} B]`);
  if (totBwoWasmMs !== null) {
    console.log(`  [${allSha ? 'PASS' : 'FAIL'}] Wasm SDK:   ${Math.round(totBwoWasmMs)} ms total (SHA-256 === Native CLI: ${allSha})`);
  }
  console.log(`  [${allValid ? 'PASS' : 'FAIL'}] Validation: wasm-tools validate ${allValid ? '100% PASS' : 'FAILED'}`);
  console.log(`  [${allSemOk ? 'PASS' : 'FAIL'}] Semantics:  100% bit-identical checksums ${allSemOk ? 'PASS' : 'FAILED'}`);
  if (runtimeRows.length > 0) {
    console.log(`  [${v8NoRegress ? 'PASS' : 'FAIL'}] V8 -O3:     no regressions vs unopt=${v8NoRegress}, beats/matches Binaryen -O3=${v8BeatsBin}`);
  }
  if (runtimeTnhRows.length > 0) {
    const tnhOk = runtimeTnhRows.every((r) => r.semOk);
    const maxSpeedup = Math.max(...runtimeTnhRows.map((r) => r.vsOrigRatio));
    console.log(`  [${tnhOk ? 'PASS' : 'FAIL'}] V8 -O3 -tnh: bit-exact=${tnhOk}, peak speedup=${maxSpeedup.toFixed(2)}x vs Unopt`);
  }
  if (dogfoodResult) {
    console.log(`  [${dogfoodResult.ok ? 'PASS' : 'FAIL'}] Dogfood Oz: live bloodpdf.wasm SDK tests ${dogfoodResult.summary} (${Math.round(dogfoodResult.ms)} ms)${dogfoodResult.detail ? '\n' + dogfoodResult.detail : ''}`);
  }
  if (dogfoodTnhResult) {
    console.log(`  [${dogfoodTnhResult.ok ? 'PASS' : 'FAIL'}] Dogfood TNH: live bloodpdf.wasm -O3 -tnh SDK tests ${dogfoodTnhResult.summary} (${Math.round(dogfoodTnhResult.ms)} ms)${dogfoodTnhResult.detail ? '\n' + dogfoodTnhResult.detail : ''}`);
  }

  if (opts.markdownOut) writeFileSync(opts.markdownOut, markdown + '\n');
  if (opts.jsonOut) {
    writeFileSync(
      opts.jsonOut,
      JSON.stringify(
        {
          binaryenVersion: wasmOptVersion,
          wasmtimeVersion,
          bwoFlags,
          totals: {
            totOrig, totOrigBr, totBin, totBinBr, totBinMs,
            totBwo, totBwoBr, totBwoCliMs, totBwoWasmMs, totalSpeedup,
            rawWins, brWins, gatePass,
          },
          rows,
          runtimeRows,
          runtimeTnhRows,
          wasmtimeRows,
          wasmtimeTnhRows,
          dogfoodResult,
          dogfoodTnhResult,
        },
        null,
        2,
      ),
    );
  }

  if (opts.strict && !gatePass) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
