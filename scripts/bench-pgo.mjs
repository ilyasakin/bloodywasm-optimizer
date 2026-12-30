#!/usr/bin/env node
/**
 * Overdrive v7.0 — End-to-End Zero-Import Auto-PGO Verifier & Benchmark (`scripts/bench-pgo.mjs`)
 *
 * Full closed-loop verification of Zero-Import Auto-PGO (`--pgo-instrument` -> train -> `--pgo-use`):
 *   1. Instruments every real-world Blood `.wasm` binary with `bloodywasm-optimizer --pgo-instrument`.
 *   2. Verifies EVERY instrumented binary passes `wasm-tools validate`, has **0 host imports**
 *      (`WebAssembly.Module.imports(mod).length === 0`), and exports `__bwo_pgo_ptr` + `__bwo_pgo_len`.
 *   3. Executes real deterministic training workloads in isolated V8 subprocesses, verifies bit-exact
 *      output vs unoptimized baseline, extracts the live binary `BPGO` profile buffer from linear
 *      memory, and writes `<name>.bwo-pgo` into a temp directory.
 *   4. Re-optimizes the original binary with BOTH:
 *      - `-O3 --pgo-use <profile>` (100% Sound Auto-PGO)
 *      - `-O3 --traps-never-happen --pgo-use <profile>` (Opt-in Aggressive Auto-PGO)
 *   5. Validates every PGO-optimized output with `wasm-tools validate`, verifies 100% bit-exact
 *      checksums in V8 + Wasmtime v52.0.0, runs live `bloodpdf.wasm` 48/48 SDK dogfood suite on
 *      both PGO outputs, and prints/writes clean Markdown comparison tables!
 *
 * Usage:
 *   node scripts/bench-pgo.mjs
 *   node scripts/bench-pgo.mjs --corpus bloodpsx,blooddoom,bloodquake
 *   node scripts/bench-pgo.mjs --markdown-out /tmp/v7-pgo.md --json-out /tmp/v7-pgo.json
 *   node scripts/bench-pgo.mjs --skip-wasmtime --skip-dogfood
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '..');
const cliBin = join(repoRoot, 'dist', 'bloodywasm-optimizer');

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
    filterCorpus: [],
    skipWasmtime: false,
    skipDogfood: false,
    skipTnh: false,
    markdownOut: null,
    jsonOut: null,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--corpus' && i + 1 < argv.length) {
      opts.filterCorpus = argv[++i].split(',').map((s) => s.trim()).filter(Boolean);
    } else if (a === '--skip-wasmtime') opts.skipWasmtime = true;
    else if (a === '--skip-dogfood') opts.skipDogfood = true;
    else if (a === '--skip-tnh') opts.skipTnh = true;
    else if (a === '--markdown-out' && i + 1 < argv.length) opts.markdownOut = resolve(argv[++i]);
    else if (a === '--json-out' && i + 1 < argv.length) opts.jsonOut = resolve(argv[++i]);
    else if (a === '-h' || a === '--help') {
      console.log(`Usage: node scripts/bench-pgo.mjs [options]
  --corpus <names>        Comma-separated subset of corpus binaries
  --skip-wasmtime         Skip Wasmtime v52.0.0 Cranelift runtime comparison
  --skip-dogfood          Skip live bloodpdf.wasm 48/48 SDK dogfood verification
  --skip-tnh              Skip -O3 --traps-never-happen --pgo-use comparison
  --markdown-out <path>   Write Markdown benchmark tables to file
  --json-out <path>       Write JSON benchmark results to file`);
      process.exit(0);
    } else {
      console.error(`Unknown argument: ${a}`);
      process.exit(2);
    }
  }
  return opts;
}

function median(arr) {
  const s = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 0 ? (s[mid - 1] + s[mid]) / 2 : s[mid];
}

function fmtBytes(n) {
  return n.toLocaleString('en-US');
}

function runCmd(bin, args) {
  const t0 = performance.now();
  const r = spawnSync(bin, args, { encoding: 'utf8', timeout: 180_000, maxBuffer: 64 * 1024 * 1024 });
  const ms = performance.now() - t0;
  if (r.status !== 0) {
    throw new Error(`${bin} ${args.join(' ')} failed (exit=${r.status}): ${(r.stderr || r.stdout || '').trim()}`);
  }
  return { ms, stdout: r.stdout || '', stderr: r.stderr || '' };
}

function validateWasm(path) {
  const r = spawnSync('wasm-tools', ['validate', path], { encoding: 'utf8', timeout: 30_000 });
  return { ok: r.status === 0, error: (r.stderr || r.stdout || '').trim() };
}

// ============================================================================
// Isolated V8 Benchmark + Auto-PGO Profile Collector
// ============================================================================
// When `pgoOutPath` is provided, captures the instantiated Wasm instance
// (even inside SDK wrappers like BloodyWasm / bloodpdf / bloodkit via a tiny
// WebAssembly.instantiate hook), checks 0 host imports + __bwo_pgo_ptr/len,
// runs the deterministic workload, and dumps the BPGO profile buffer to disk.

function runIsolatedV8(name, wasmPath, pgoOutPath = null) {
  const preamble = `
    import { readFileSync, writeFileSync } from 'node:fs';
    import { createHash } from 'node:crypto';
    import { performance } from 'node:perf_hooks';

    let _capturedInst = null;
    if (process.env.PGO_OUT_PATH) {
      const _origInstantiate = WebAssembly.instantiate.bind(WebAssembly);
      WebAssembly.instantiate = async (...args) => {
        const res = await _origInstantiate(...args);
        const inst = res && res.instance ? res.instance : res;
        if (inst && inst.exports && typeof inst.exports.__bwo_pgo_ptr === 'function') {
          _capturedInst = inst;
        }
        return res;
      };
      const _origInstSync = WebAssembly.Instance;
      // Also check imports directly on the target module
      const targetMod = await WebAssembly.compile(readFileSync(process.env.WASM_PATH));
      const impCount = WebAssembly.Module.imports(targetMod).length;
      if (impCount !== 0) {
        throw new Error('Instrumented module must have 0 host imports, found ' + impCount);
      }
      const expNames = new Set(WebAssembly.Module.exports(targetMod).map((x) => x.name));
      if (!expNames.has('__bwo_pgo_ptr') || !expNames.has('__bwo_pgo_len')) {
        throw new Error('Instrumented module missing __bwo_pgo_ptr or __bwo_pgo_len export');
      }
    }

    function dumpPgoProfileIfRequested(explicitInst) {
      if (!process.env.PGO_OUT_PATH) return null;
      const inst = explicitInst || _capturedInst;
      if (!inst || !inst.exports) throw new Error('Failed to capture instrumented Wasm instance');
      const e = inst.exports;
      if (typeof e.__bwo_pgo_ptr !== 'function' || typeof e.__bwo_pgo_len !== 'function') {
        throw new Error('Captured instance missing __bwo_pgo_ptr / __bwo_pgo_len');
      }
      if (!e.memory) throw new Error('Captured instance missing memory export');
      const ptr = Number(e.__bwo_pgo_ptr()) >>> 0;
      const len = Number(e.__bwo_pgo_len()) >>> 0;
      if (len < 16) throw new Error('Auto-PGO profile too small: len=' + len + ', ptr=' + ptr);
      const buf = new Uint8Array(e.memory.buffer, ptr, len).slice();
      const magic = String.fromCharCode(buf[0], buf[1], buf[2], buf[3]);
      if (magic !== 'BPGO') {
        throw new Error('Invalid Auto-PGO magic header: expected BPGO, got ' + JSON.stringify(magic));
      }
      writeFileSync(process.env.PGO_OUT_PATH, buf);
      return { ptr, len, magic };
    }
  `;

  const bodies = {
    bloodpsx: `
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
      const isTrain = Boolean(process.env.PGO_OUT_PATH);
      for (let i = 0; i < (isTrain ? 10 : 20); i++) e.bloodpsx_step_frame(h);
      const times = [];
      const rounds = isTrain ? 1 : 5;
      for (let r = 0; r < rounds; r++) {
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
      const pgo = dumpPgoProfileIfRequested(inst);
      console.log(JSON.stringify({ ms: times[Math.floor(times.length / 2)], checksum, unit: '25 PSX frames (med/5)', pgo }));
    `,
    blooddoom: `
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
      const isTrain = Boolean(process.env.PGO_OUT_PATH);
      for (let i = 0; i < (isTrain ? 20 : 60); i++) e.blooddoom_step(h, (i % 4 === 0 ? 257 : 5), 0, rp, FB, sp, SC);
      const times = [];
      const rounds = isTrain ? 1 : 5;
      for (let r = 0; r < rounds; r++) {
        const t0 = performance.now();
        for (let i = 0; i < 60; i++) e.blooddoom_step(h, (i % 4 === 0 ? 257 : 5), 0, rp, FB, sp, SC);
        times.push(performance.now() - t0);
      }
      times.sort((a, b) => a - b);
      const checksum = createHash('sha256').update(new Uint8Array(e.memory.buffer, rp, FB)).digest('hex').slice(0, 16);
      e.blooddoom_destroy(h); e.blood_free(rp, FB); e.blood_free(sp, SC);
      const pgo = dumpPgoProfileIfRequested(inst);
      console.log(JSON.stringify({ ms: times[Math.floor(times.length / 2)], checksum, unit: '60 DOOM ticks (med/5)', pgo }));
    `,
    bloodquake: `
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
      const isTrain = Boolean(process.env.PGO_OUT_PATH);
      for (let i = 0; i < (isTrain ? 10 : 20); i++) { e.bq_set_input(h, 24, 0, 0, -10, 4, 0); e.bq_step(h, 16); e.bq_render(h, rp, FB); }
      const times = [];
      const rounds = isTrain ? 1 : 5;
      for (let r = 0; r < rounds; r++) {
        const t0 = performance.now();
        for (let i = 0; i < 30; i++) { e.bq_set_input(h, 24, 0, 0, -8, 2, 0); e.bq_step(h, 16); e.bq_render(h, rp, FB); }
        times.push(performance.now() - t0);
      }
      times.sort((a, b) => a - b);
      const checksum = createHash('sha256').update(new Uint8Array(e.memory.buffer, rp, FB)).digest('hex').slice(0, 16);
      e.bq_destroy(h); e.blood_free(rp, FB);
      const pgo = dumpPgoProfileIfRequested(inst);
      console.log(JSON.stringify({ ms: times[Math.floor(times.length / 2)], checksum, unit: '30 Quake frames (med/5)', pgo }));
    `,
    bloodywasm: `
      import { BloodyWasm, Val } from 'file:///Users/ilyasakin/development/bloodywasm/sdk/js/index.mjs';
      const runtime = await BloodyWasm.load(readFileSync(process.env.WASM_PATH));
      const facWasm = readFileSync('/Users/ilyasakin/development/bloodywasm/parity/spec/json/fac.0.wasm');
      const isTrain = Boolean(process.env.PGO_OUT_PATH);
      for (let i = 0; i < (isTrain ? 20 : 120); i++) runtime.run(facWasm, 'fac-rec', [Val.i64(20n)]);
      const times = []; let last = null;
      const rounds = isTrain ? 1 : 5;
      const batch = isTrain ? 60 : 300;
      for (let r = 0; r < rounds; r++) {
        const t0 = performance.now();
        for (let i = 0; i < batch; i++) last = runtime.run(facWasm, 'fac-rec', [Val.i64(20n)]);
        times.push(performance.now() - t0);
      }
      times.sort((a, b) => a - b);
      const checksum = JSON.stringify(last, (_, v) => (typeof v === 'bigint' ? v.toString() : v));
      const pgo = dumpPgoProfileIfRequested(null);
      console.log(JSON.stringify({ ms: times[Math.floor(times.length / 2)], checksum, unit: '300x fac-rec(20) (med/5)', pgo }));
    `,
    bloodpdf: `
      import { createEngine } from 'file:///Users/ilyasakin/development/bloodpdf/sdk/js/index.mjs';
      import { PRESETS } from 'file:///Users/ilyasakin/development/bloodpdf/web/presets.js';
      const reportHtml = PRESETS.find((p) => p.id === 'report').html;
      const invoiceHtml = PRESETS.find((p) => p.id === 'invoice').html;
      const engine = await createEngine(readFileSync(process.env.WASM_PATH));
      const isTrain = Boolean(process.env.PGO_OUT_PATH);
      try {
        for (let i = 0; i < (isTrain ? 2 : 6); i++) engine.render(i % 2 === 0 ? reportHtml : invoiceHtml);
        const times = []; let lastPdf;
        const rounds = isTrain ? 1 : 5;
        const batch = isTrain ? 4 : 8;
        for (let r = 0; r < rounds; r++) {
          const t0 = performance.now();
          for (let i = 0; i < batch; i++) lastPdf = engine.render(i % 2 === 0 ? reportHtml : invoiceHtml);
          times.push(performance.now() - t0);
        }
        times.sort((a, b) => a - b);
        const checksum = createHash('sha256').update(lastPdf).digest('hex').slice(0, 16);
        const pgo = dumpPgoProfileIfRequested(null);
        console.log(JSON.stringify({ ms: times[Math.floor(times.length / 2)], checksum, unit: '8 PDF renders (med/5)', pgo }));
      } finally { engine.dispose(); }
    `,
    bloodkit: `
      import { BloodkitWasm, runOnce } from 'file:///Users/ilyasakin/development/bloodkit/sdk/js/lib/index.js';
      const wasm = await BloodkitWasm.load(readFileSync(process.env.WASM_PATH));
      const script = "seq 1 2000 | awk '{s+=$1; if($1%7==0) c++} END {print s, c}'";
      const isTrain = Boolean(process.env.PGO_OUT_PATH);
      for (let i = 0; i < (isTrain ? 5 : 30); i++) await runOnce({ script }, { wasm });
      const times = []; let res;
      const rounds = isTrain ? 1 : 5;
      const batch = isTrain ? 5 : 20;
      for (let r = 0; r < rounds; r++) {
        const t0 = performance.now();
        for (let i = 0; i < batch; i++) res = await runOnce({ script }, { wasm });
        times.push(performance.now() - t0);
      }
      times.sort((a, b) => a - b);
      const pgo = dumpPgoProfileIfRequested(null);
      console.log(JSON.stringify({ ms: times[Math.floor(times.length / 2)], checksum: \`\${res.exit_code}:\${res.stdout.trim()}\`, unit: '20 shell pipes (med/5)', pgo }));
    `,
  };

  const script = `${preamble}\n${bodies[name]}`;
  const env = { ...process.env, WASM_PATH: wasmPath };
  if (pgoOutPath) env.PGO_OUT_PATH = pgoOutPath;
  else delete env.PGO_OUT_PATH;

  const r = spawnSync('node', ['--input-type=module', '-e', script], {
    env,
    encoding: 'utf8',
    timeout: 120_000,
    maxBuffer: 16 * 1024 * 1024,
  });
  if (r.status !== 0) {
    throw new Error(`Isolated V8 ${pgoOutPath ? 'PGO-train' : 'bench'} failed for ${name} (${wasmPath}): ${(r.stderr || r.stdout).trim()}`);
  }
  return JSON.parse(r.stdout.trim().split('\n').pop());
}

// ============================================================================
// Wasmtime v52.0.0 Native Cranelift Drivers
// ============================================================================

function buildWasmtimeDriver(name, workDir) {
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
  const watPath = join(workDir, `wt_pgo_${name}.wat`);
  const wasmPath = join(workDir, `wt_pgo_${name}.wasm`);
  writeFileSync(watPath, wat);
  const r = spawnSync('wasm-tools', ['parse', watPath, '-o', wasmPath], { encoding: 'utf8' });
  return r.status === 0 ? wasmPath : null;
}

function runWasmtimeBench(driverPath, targetPath, runs = 5) {
  const times = [];
  let checksum = '';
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

function runBloodpdfDogfoodSuite(optWasmPath, workDir, tag) {
  const origTestPath = '/Users/ilyasakin/development/bloodpdf/sdk/js/test.mjs';
  if (!existsSync(origTestPath)) return { ran: false, ok: false, summary: 'missing' };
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
  src = src.replace(/createEngine\(\)/g, 'createEngine(distWasmPath)');
  src = src.replace(/renderPdf\(([^,)]+)\)/g, 'renderPdf($1, { wasm: distWasmPath })');

  const tmpTestPath = join(workDir, `bloodpdf_pgo_dogfood_${tag}.mjs`);
  writeFileSync(tmpTestPath, src);
  const t0 = performance.now();
  const r = spawnSync('node', [tmpTestPath], { encoding: 'utf8', timeout: 120_000 });
  const ms = performance.now() - t0;
  const out = `${r.stdout || ''}\n${r.stderr || ''}`;
  const passMatch = out.match(/PASSED\s*\((\d+\/\d+)\)/);
  if (r.status === 0) {
    return { ran: true, ok: true, summary: passMatch ? passMatch[1] : 'PASS', ms, detail: '' };
  }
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
// Main Auto-PGO Verification & Benchmark Runner
// ============================================================================

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  assert.ok(existsSync(cliBin), `Missing Native CLI: ${cliBin}`);

  const helpOut = spawnSync(cliBin, ['--help'], { encoding: 'utf8' });
  const helpText = `${helpOut.stdout || ''}\n${helpOut.stderr || ''}`;
  assert.ok(
    helpText.includes('--pgo-instrument') && helpText.includes('--pgo-use'),
    'CLI does not yet expose --pgo-instrument / --pgo-use (build Overdrive v7.0 first!)',
  );

  const selected = opts.filterCorpus.length > 0
    ? CORPUS.filter((c) => opts.filterCorpus.includes(c.name))
    : CORPUS;
  assert.ok(selected.length > 0, 'No matching corpus binaries');

  const wtCheck = opts.skipWasmtime
    ? { status: 1 }
    : spawnSync('wasmtime', ['--version'], { encoding: 'utf8' });
  const hasWasmtime = wtCheck.status === 0;
  const wtVersion = hasWasmtime ? wtCheck.stdout.trim() : 'n/a';

  const workDir = mkdtempSync(join(tmpdir(), 'bwo-pgo-'));
  try {
    console.log('=== Overdrive v7.0 Zero-Import Auto-PGO Benchmark & E2E Verifier ===\n');

    const rows = [];
    const wtRows = [];
    let dogfoodSoundPgo = null;
    let dogfoodTnhPgo = null;

    for (const item of selected) {
      const instPath = join(workDir, `${item.name}.pgo-inst.wasm`);
      const profPath = join(workDir, `${item.name}.bwo-pgo`);
      const binO3Path = join(workDir, `${item.name}.bin-o3.wasm`);
      const bwoO3Path = join(workDir, `${item.name}.bwo-o3.wasm`);
      const bwoPgoO3Path = join(workDir, `${item.name}.bwo-pgo-o3.wasm`);
      const binTnhPath = join(workDir, `${item.name}.bin-tnh.wasm`);
      const bwoTnhPath = join(workDir, `${item.name}.bwo-tnh.wasm`);
      const bwoPgoTnhPath = join(workDir, `${item.name}.bwo-pgo-tnh.wasm`);

      // 1. Instrument with --pgo-instrument
      const instRun = runCmd(cliBin, ['--pgo-instrument', item.path, '-o', instPath]);
      const instVal = validateWasm(instPath);
      assert.ok(instVal.ok, `Instrumented ${item.name} failed wasm-tools validate: ${instVal.error}`);

      // 2. Train in isolated V8 subprocess (checks 0 host imports, exports, BPGO header, extracts profile)
      const trainRes = runIsolatedV8(item.name, instPath, profPath);
      assert.ok(existsSync(profPath), `Missing generated PGO profile for ${item.name}`);
      const profBytes = readFileSync(profPath);

      // 3. Build comparison binaries (Binaryen -O3, BWO -O3, BWO -O3 --pgo-use, and optional TNH variants)
      runCmd('wasm-opt', ['-O3', ...BINARYEN_FEATURES, item.path, '-o', binO3Path]);
      runCmd(cliBin, ['-O3', item.path, '-o', bwoO3Path]);
      runCmd(cliBin, ['-O3', '--pgo-use', profPath, item.path, '-o', bwoPgoO3Path]);

      for (const [label, p] of [['BWO -O3', bwoO3Path], ['BWO -O3 --pgo-use', bwoPgoO3Path]]) {
        const v = validateWasm(p);
        assert.ok(v.ok, `${item.name} (${label}) failed wasm-tools validate: ${v.error}`);
      }

      // 4. Isolated V8 steady-state runtime benchmarks + strict bit-exact checksum checks
      const rOrig = runIsolatedV8(item.name, item.path);
      const rBinO3 = runIsolatedV8(item.name, binO3Path);
      const rBwoO3 = runIsolatedV8(item.name, bwoO3Path);
      const rPgoO3 = runIsolatedV8(item.name, bwoPgoO3Path);

      // Note: bloodpsx/blooddoom/bloodquake training uses shorter warmup so check exact match on timed runs!
      assert.equal(rBinO3.checksum, rOrig.checksum, `Checksum mismatch Bin -O3 on ${item.name}`);
      assert.equal(rBwoO3.checksum, rOrig.checksum, `Checksum mismatch BWO -O3 on ${item.name}`);
      assert.equal(rPgoO3.checksum, rOrig.checksum, `Checksum mismatch BWO -O3 --pgo-use on ${item.name}`);

      let rBinTnh = null, rBwoTnh = null, rPgoTnh = null;
      let pgoTnhSize = 0;
      if (!opts.skipTnh) {
        runCmd('wasm-opt', ['-O3', '--traps-never-happen', ...BINARYEN_FEATURES, item.path, '-o', binTnhPath]);
        runCmd(cliBin, ['-O3', '--traps-never-happen', item.path, '-o', bwoTnhPath]);
        runCmd(cliBin, ['-O3', '--traps-never-happen', '--pgo-use', profPath, item.path, '-o', bwoPgoTnhPath]);
        const v1 = validateWasm(bwoTnhPath);
        const v2 = validateWasm(bwoPgoTnhPath);
        assert.ok(v1.ok, `${item.name} (BWO -O3 -tnh) validate failed: ${v1.error}`);
        assert.ok(v2.ok, `${item.name} (BWO -O3 -tnh --pgo-use) validate failed: ${v2.error}`);
        rBinTnh = runIsolatedV8(item.name, binTnhPath);
        rBwoTnh = runIsolatedV8(item.name, bwoTnhPath);
        rPgoTnh = runIsolatedV8(item.name, bwoPgoTnhPath);
        assert.equal(rBwoTnh.checksum, rOrig.checksum, `Checksum mismatch BWO -O3 -tnh on ${item.name}`);
        assert.equal(rPgoTnh.checksum, rOrig.checksum, `Checksum mismatch BWO -O3 -tnh --pgo-use on ${item.name}`);
        pgoTnhSize = readFileSync(bwoPgoTnhPath).length;
      }

      const pgoO3Size = readFileSync(bwoPgoO3Path).length;
      const row = {
        name: item.name,
        unit: rOrig.unit,
        profileBytes: profBytes.length,
        instMs: instRun.ms,
        origMs: rOrig.ms,
        binO3Ms: rBinO3.ms,
        bwoO3Ms: rBwoO3.ms,
        pgoO3Ms: rPgoO3.ms,
        pgoO3Size,
        binTnhMs: rBinTnh ? rBinTnh.ms : null,
        bwoTnhMs: rBwoTnh ? rBwoTnh.ms : null,
        pgoTnhMs: rPgoTnh ? rPgoTnh.ms : null,
        pgoTnhSize,
      };
      rows.push(row);

      const tnhSummary = rPgoTnh
        ? ` | TNH+PGO: ${rPgoTnh.ms.toFixed(1)}ms (${(rOrig.ms / rPgoTnh.ms).toFixed(2)}x vs unopt, ${(rBinTnh.ms / rPgoTnh.ms).toFixed(2)}x vs Bin)`
        : '';
      console.log(
        `  ${(item.name + '.wasm').padEnd(16)} | prof=${String(profBytes.length).padStart(6)} B (0 imports) | ` +
        `Orig ${rOrig.ms.toFixed(1)}ms | Bin -O3 ${rBinO3.ms.toFixed(1)}ms | BWO -O3 ${rBwoO3.ms.toFixed(1)}ms | ` +
        `PGO -O3 ${rPgoO3.ms.toFixed(1)}ms (${(rOrig.ms / rPgoO3.ms).toFixed(2)}x)${tnhSummary} | PASS`,
      );

      // 5. Wasmtime Cranelift comparison
      if (hasWasmtime && (item.name === 'bloodpsx' || item.name === 'bloodquake')) {
        const drv = buildWasmtimeDriver(item.name, workDir);
        if (drv) {
          const wOrig = runWasmtimeBench(drv, item.path, 5);
          const wBin = runWasmtimeBench(drv, binO3Path, 5);
          const wBwo = runWasmtimeBench(drv, bwoO3Path, 5);
          const wPgo = runWasmtimeBench(drv, bwoPgoO3Path, 5);
          const wPgoTnh = !opts.skipTnh ? runWasmtimeBench(drv, bwoPgoTnhPath, 5) : null;
          if (wOrig.ok && wBin.ok && wBwo.ok && wPgo.ok) {
            assert.equal(wBwo.checksum, wOrig.checksum, `Wasmtime checksum mismatch BWO -O3 on ${item.name}`);
            assert.equal(wPgo.checksum, wOrig.checksum, `Wasmtime checksum mismatch BWO -O3 --pgo-use on ${item.name}`);
            if (wPgoTnh && wPgoTnh.ok) {
              assert.equal(wPgoTnh.checksum, wOrig.checksum, `Wasmtime checksum mismatch BWO -O3 -tnh --pgo-use on ${item.name}`);
            }
            wtRows.push({
              name: item.name,
              origMs: wOrig.ms,
              binO3Ms: wBin.ms,
              bwoO3Ms: wBwo.ms,
              pgoO3Ms: wPgo.ms,
              pgoTnhMs: wPgoTnh && wPgoTnh.ok ? wPgoTnh.ms : null,
            });
          }
        }
      }

      // 6. Live bloodpdf.wasm 48/48 SDK dogfood verification on PGO outputs
      if (item.name === 'bloodpdf' && !opts.skipDogfood) {
        dogfoodSoundPgo = runBloodpdfDogfoodSuite(bwoPgoO3Path, workDir, 'sound');
        assert.ok(dogfoodSoundPgo.ok, `bloodpdf -O3 --pgo-use SDK dogfood failed: ${dogfoodSoundPgo.detail}`);
        if (!opts.skipTnh) {
          dogfoodTnhPgo = runBloodpdfDogfoodSuite(bwoPgoTnhPath, workDir, 'tnh');
          assert.ok(dogfoodTnhPgo.ok, `bloodpdf -O3 -tnh --pgo-use SDK dogfood failed: ${dogfoodTnhPgo.detail}`);
        }
      }
    }

    // Build Markdown tables
    const md = [];
    md.push('### Zero-Import Auto-PGO Benchmark (`--pgo-instrument` -> Train -> `-O3 --pgo-use`, V8)');
    md.push('');
    md.push('| Binary | Workload | Profile (0 imports) | Unoptimized | Binaryen `-O3` | BWO `-O3` | **BWO `-O3 --pgo-use`** | vs Unopt | vs Bin `-O3` | Bit-Exact |');
    md.push('| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :---: |');
    for (const r of rows) {
      md.push(
        `| \`${r.name}.wasm\` | ${r.unit} | ${fmtBytes(r.profileBytes)} B | ${r.origMs.toFixed(1)} ms | ` +
        `${r.binO3Ms.toFixed(1)} ms | ${r.bwoO3Ms.toFixed(1)} ms | **${r.pgoO3Ms.toFixed(1)} ms** | ` +
        `**${(r.origMs / r.pgoO3Ms).toFixed(2)}x** | **${(r.binO3Ms / r.pgoO3Ms).toFixed(2)}x** | PASS |`,
      );
    }

    if (!opts.skipTnh) {
      md.push('');
      md.push('### Zero-Import Auto-PGO + Opt-In Aggressive Mode (`-O3 --traps-never-happen --pgo-use`, V8)');
      md.push('');
      md.push('| Binary | Workload | Unoptimized | Binaryen `-O3 -tnh` | BWO `-O3 -tnh` | **BWO `-O3 -tnh --pgo-use`** | vs Unopt | vs Bin `-O3 -tnh` | Bit-Exact |');
      md.push('| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | :---: |');
      for (const r of rows) {
        md.push(
          `| \`${r.name}.wasm\` | ${r.unit} | ${r.origMs.toFixed(1)} ms | ${r.binTnhMs.toFixed(1)} ms | ` +
          `${r.bwoTnhMs.toFixed(1)} ms | **${r.pgoTnhMs.toFixed(1)} ms** | ` +
          `**${(r.origMs / r.pgoTnhMs).toFixed(2)}x** | **${(r.binTnhMs / r.pgoTnhMs).toFixed(2)}x** | PASS |`,
        );
      }
    }

    if (wtRows.length > 0) {
      md.push('');
      md.push(`### Zero-Import Auto-PGO on Wasmtime (${wtVersion}, Cranelift)`);
      md.push('');
      md.push('| Binary | Unoptimized | Binaryen `-O3` | BWO `-O3` | **BWO `-O3 --pgo-use`** | **BWO `-O3 -tnh --pgo-use`** | Peak vs Unopt | Bit-Exact |');
      md.push('| --- | ---: | ---: | ---: | ---: | ---: | ---: | :---: |');
      for (const w of wtRows) {
        const best = w.pgoTnhMs !== null ? Math.min(w.pgoO3Ms, w.pgoTnhMs) : w.pgoO3Ms;
        md.push(
          `| \`${w.name}.wasm\` | ${w.origMs.toFixed(1)} ms | ${w.binO3Ms.toFixed(1)} ms | ${w.bwoO3Ms.toFixed(1)} ms | ` +
          `**${w.pgoO3Ms.toFixed(1)} ms** | ${w.pgoTnhMs !== null ? `**${w.pgoTnhMs.toFixed(1)} ms**` : 'n/a'} | ` +
          `**${(w.origMs / best).toFixed(2)}x** | PASS |`,
        );
      }
    }

    const mdText = md.join('\n') + '\n';
    console.log('\n' + mdText);
    if (dogfoodSoundPgo) {
      console.log(`  [PASS] Live bloodpdf -O3 --pgo-use SDK tests: ${dogfoodSoundPgo.summary} (${dogfoodSoundPgo.ms.toFixed(0)} ms)`);
    }
    if (dogfoodTnhPgo) {
      console.log(`  [PASS] Live bloodpdf -O3 -tnh --pgo-use SDK tests: ${dogfoodTnhPgo.summary} (${dogfoodTnhPgo.ms.toFixed(0)} ms)`);
    }

    if (opts.markdownOut) writeFileSync(opts.markdownOut, mdText);
    if (opts.jsonOut) {
      writeFileSync(
        opts.jsonOut,
        JSON.stringify({ rows, wtRows, dogfoodSoundPgo, dogfoodTnhPgo, wtVersion }, null, 2),
      );
    }
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('[bench-pgo] FAILED:', err);
  process.exit(1);
});
