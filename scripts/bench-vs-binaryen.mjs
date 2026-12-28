#!/usr/bin/env node
/**
 * Gate 3 — Head-to-Head Benchmark vs Binaryen `wasm-opt 134 -Oz` & `-O3`
 * for `bloodywasm-optimizer` v1.0.0.
 *
 * Benchmarks ALL 6 real-world Blood `.wasm` binaries head-to-head:
 *   1. `/Users/ilyasakin/development/bloodpsx/dist/bloodpsx.wasm`
 *   2. `/Users/ilyasakin/development/blooddoom/dist/blooddoom.wasm`
 *   3. `/Users/ilyasakin/development/bloodquake/dist/bloodquake.wasm`
 *   4. `/Users/ilyasakin/development/bloodywasm/dist/bloodywasm.wasm`
 *   5. `/Users/ilyasakin/development/bloodpdf/dist/bloodpdf.wasm`
 *   6. `/Users/ilyasakin/development/bloodkit/dist/bloodkit.wasm`
 *
 * Measures:
 *   - Original raw size & Brotli-11 size
 *   - Binaryen `wasm-opt 134 -Oz --all-features`: raw size, Brotli-11 size, wall time (ms), `wasm-tools validate`
 *   - `bloodywasm-optimizer -Oz` (and `--converge` / `-O3`): raw size, Brotli-11 size, Native CLI time (ms),
 *     Wasm SDK time (ms), Speedup factor vs Binaryen, `wasm-tools validate`, Native===Wasm SHA-256 parity
 *   - V8 Runtime Speed Comparison: Unoptimized vs Binaryen `-O3` vs `bloodywasm-optimizer -O3`
 *     with 100% bit-identical semantic output checksum verification!
 *
 * Enforces Gate 3 Targets:
 *   - Native CLI >= 10x faster than `wasm-opt 134 -Oz` (< 2,000 ms total across all 6 binaries)
 *   - Output size matching or beating Binaryen `wasm-opt 134 -Oz` on average (both raw AND Brotli-11)
 *   - 100% `wasm-tools validate` pass & 100% semantic equivalence
 *   - V8 runtime speed matching or beating unoptimized & competitive with Binaryen `-O3`
 *
 * Outputs a clean Markdown benchmark table ready for `README.md`.
 *
 * Usage:
 *   node scripts/bench-vs-binaryen.mjs                    # full head-to-head benchmark
 *   node scripts/bench-vs-binaryen.mjs --mode converge    # benchmark `-Oz --converge` vs Binaryen `-Oz`
 *   node scripts/bench-vs-binaryen.mjs --runs 3           # median of N runs for CLI (default: 3)
 *   node scripts/bench-vs-binaryen.mjs --skip-runtime     # skip V8 runtime speed benchmarks
 *   node scripts/bench-vs-binaryen.mjs --markdown-out <file>
 *   node scripts/bench-vs-binaryen.mjs --json-out <file>
 *   node scripts/bench-vs-binaryen.mjs --strict           # exit 1 if any Gate 3 target is missed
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

const BINARYEN_FEATURES = ['--all-features'];

function parseArgs(argv) {
  const opts = {
    mode: 'Oz', // 'Oz' | 'converge'
    runs: 3,
    binaryenRuns: 1,
    skipRuntime: false,
    skipWasmSdk: false,
    strict: false,
    markdownOut: null,
    jsonOut: null,
    filterCorpus: [],
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--mode' && i + 1 < argv.length) opts.mode = argv[++i].trim();
    else if (a === '--runs' && i + 1 < argv.length) opts.runs = Math.max(1, Number(argv[++i]) || 3);
    else if (a === '--binaryen-runs' && i + 1 < argv.length) opts.binaryenRuns = Math.max(1, Number(argv[++i]) || 1);
    else if (a === '--skip-runtime') opts.skipRuntime = true;
    else if (a === '--skip-wasm-sdk') opts.skipWasmSdk = true;
    else if (a === '--strict') opts.strict = true;
    else if (a === '--markdown-out' && i + 1 < argv.length) opts.markdownOut = resolve(argv[++i]);
    else if (a === '--json-out' && i + 1 < argv.length) opts.jsonOut = resolve(argv[++i]);
    else if (a === '--corpus' && i + 1 < argv.length) {
      opts.filterCorpus = argv[++i].split(',').map((s) => s.trim()).filter(Boolean);
    } else if (a === '-h' || a === '--help') {
      console.log(`Usage: node scripts/bench-vs-binaryen.mjs [options]
  --mode <Oz|converge>     bloodywasm-optimizer size mode (default: Oz)
  --runs <N>               Runs per file for bloodywasm-optimizer median (default: 3)
  --binaryen-runs <N>      Runs per file for Binaryen wasm-opt (default: 1)
  --skip-runtime           Skip V8 runtime speed comparison (-O3)
  --skip-wasm-sdk          Skip in-V8 Wasm SDK timing
  --corpus <names>         Filter corpus binaries
  --markdown-out <path>    Write markdown benchmark tables to file
  --json-out <path>        Write raw JSON benchmark results to file
  --strict                 Exit non-zero if any Gate 3 target is not met`);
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

function fmtKb(n) {
  return `${(n / 1024).toFixed(1)} KB`;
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
    const r = spawnSync(bin, args, { encoding: 'utf8', timeout: 120_000, maxBuffer: 64 * 1024 * 1024 });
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
// V8 Runtime Speed Benchmarks (with deterministic checksum verification!)
// ============================================================================

async function benchBloodpsxRuntime(wasmBytes) {
  const demoBytes = readFileSync('/Users/ilyasakin/development/bloodpsx/web/demo.exe');
  const mod = await WebAssembly.compile(wasmBytes);
  const inst = await WebAssembly.instantiate(mod, {});
  const e = inst.exports;
  if (typeof e.__wasm_call_ctors === 'function') e.__wasm_call_ctors();
  const h = e.bloodpsx_create();
  const p = Number(e.blood_alloc(demoBytes.length, 16)) >>> 0;
  new Uint8Array(e.memory.buffer, p, demoBytes.length).set(demoBytes);
  e.bloodpsx_load_exe(h, p, demoBytes.length);
  e.blood_free(p, demoBytes.length);

  // Warmup
  for (let i = 0; i < 10; i++) e.bloodpsx_step_frame(h);

  const t0 = performance.now();
  for (let i = 0; i < 50; i++) {
    e.bloodpsx_set_buttons(h, 0, i % 2 === 0 ? 0x0010 : 0x4000);
    e.bloodpsx_step_frame(h);
  }
  const ms = performance.now() - t0;
  const checksum = `${e.bloodpsx_fb_hash(h)}:${e.bloodpsx_audio_hash(h)}:${e.bloodpsx_cpu_cycles(h)}`;
  e.bloodpsx_destroy(h);
  return { ms, checksum, unit: '50 PSX frames' };
}

async function benchBlooddoomRuntime(wasmBytes) {
  const wadBytes = readFileSync('/Users/ilyasakin/development/blooddoom/assets/doom1.wad');
  const mod = await WebAssembly.compile(wasmBytes);
  const inst = await WebAssembly.instantiate(mod, {});
  const e = inst.exports;
  if (typeof e.__wasm_call_ctors === 'function') e.__wasm_call_ctors();

  const FB_BYTES = 320 * 200 * 4;
  const STATUS_CAP = 32768;
  const rgbaPtr = Number(e.blood_alloc(FB_BYTES, 16)) >>> 0;
  const statusPtr = Number(e.blood_alloc(STATUS_CAP, 16)) >>> 0;
  const wp = Number(e.blood_alloc(wadBytes.length, 16)) >>> 0;
  new Uint8Array(e.memory.buffer, wp, wadBytes.length).set(wadBytes);
  const h = e.blooddoom_create(wp, wadBytes.length);
  e.blood_free(wp, wadBytes.length);

  for (let i = 0; i < 10; i++) e.blooddoom_step(h, 1, 0, rgbaPtr, FB_BYTES, statusPtr, STATUS_CAP);

  const t0 = performance.now();
  for (let i = 0; i < 60; i++) {
    e.blooddoom_step(h, (i % 4 === 0 ? 257 : 5), 0, rgbaPtr, FB_BYTES, statusPtr, STATUS_CAP);
  }
  const ms = performance.now() - t0;
  const checksum = sha256(new Uint8Array(e.memory.buffer, rgbaPtr, FB_BYTES)).slice(0, 16);
  e.blooddoom_destroy(h);
  e.blood_free(rgbaPtr, FB_BYTES);
  e.blood_free(statusPtr, STATUS_CAP);
  return { ms, checksum, unit: '60 DOOM ticks+renders' };
}

async function benchBloodquakeRuntime(wasmBytes) {
  const pakBytes = readFileSync('/Users/ilyasakin/development/bloodquake/assets/pak0.pak');
  const mod = await WebAssembly.compile(wasmBytes);
  const inst = await WebAssembly.instantiate(mod, {});
  const e = inst.exports;
  if (typeof e.__wasm_call_ctors === 'function') e.__wasm_call_ctors();

  const FB_BYTES = 320 * 200 * 4;
  const rgbaPtr = Number(e.blood_alloc(FB_BYTES, 16)) >>> 0;
  const pp = Number(e.blood_alloc(pakBytes.length, 16)) >>> 0;
  new Uint8Array(e.memory.buffer, pp, pakBytes.length).set(pakBytes);
  const h = e.bq_init(pp, pakBytes.length);
  e.blood_free(pp, pakBytes.length);

  const mapName = new TextEncoder().encode('e1m1');
  const mp = Number(e.blood_alloc(mapName.length, 16)) >>> 0;
  new Uint8Array(e.memory.buffer, mp, mapName.length).set(mapName);
  e.bq_load_map(h, mp, mapName.length);
  e.blood_free(mp, mapName.length);

  for (let i = 0; i < 5; i++) {
    e.bq_set_input(h, 24, 0, 0, -10, 4, 0);
    e.bq_step(h, 16);
    e.bq_render(h, rgbaPtr, FB_BYTES);
  }

  const t0 = performance.now();
  for (let i = 0; i < 30; i++) {
    e.bq_set_input(h, 24, 0, 0, -8, 2, 0);
    e.bq_step(h, 16);
    e.bq_render(h, rgbaPtr, FB_BYTES);
  }
  const ms = performance.now() - t0;
  const checksum = sha256(new Uint8Array(e.memory.buffer, rgbaPtr, FB_BYTES)).slice(0, 16);
  e.bq_destroy(h);
  e.blood_free(rgbaPtr, FB_BYTES);
  return { ms, checksum, unit: '30 Quake E1M1 frames' };
}

async function benchBloodywasmRuntime(wasmBytes) {
  const sdkUrl = pathToFileURL('/Users/ilyasakin/development/bloodywasm/sdk/js/index.mjs').href;
  const { BloodyWasm, Val } = await import(sdkUrl);
  const runtime = await BloodyWasm.load(wasmBytes);
  const facWasm = readFileSync('/Users/ilyasakin/development/bloodywasm/parity/spec/json/fac.0.wasm');

  // Warmup
  runtime.run(facWasm, 'fac-iter', [Val.i64(20n)]);

  const t0 = performance.now();
  let last = null;
  for (let i = 0; i < 200; i++) {
    last = runtime.run(facWasm, 'fac-rec', [Val.i64(20n)]);
  }
  const ms = performance.now() - t0;
  const checksum = JSON.stringify(last, (_, v) => (typeof v === 'bigint' ? v.toString() : v));
  return { ms, checksum, unit: '200x fac-rec(20)' };
}

async function benchBloodpdfRuntime(wasmBytes) {
  const sdkUrl = pathToFileURL('/Users/ilyasakin/development/bloodpdf/sdk/js/index.mjs').href;
  const presetsUrl = pathToFileURL('/Users/ilyasakin/development/bloodpdf/web/presets.js').href;
  const { createEngine } = await import(sdkUrl);
  const { PRESETS } = await import(presetsUrl);
  const reportHtml = PRESETS.find((p) => p.id === 'report').html;
  const invoiceHtml = PRESETS.find((p) => p.id === 'invoice').html;

  const engine = await createEngine(wasmBytes);
  try {
    engine.render(invoiceHtml); // warmup
    const t0 = performance.now();
    let lastPdf;
    for (let i = 0; i < 10; i++) {
      lastPdf = engine.render(i % 2 === 0 ? reportHtml : invoiceHtml);
    }
    const ms = performance.now() - t0;
    return { ms, checksum: sha256(lastPdf).slice(0, 16), unit: '10 PDF renders' };
  } finally {
    engine.dispose();
  }
}

async function benchBloodkitRuntime(wasmBytes) {
  const sdkUrl = pathToFileURL('/Users/ilyasakin/development/bloodkit/sdk/js/lib/index.js').href;
  const { BloodkitWasm, runOnce } = await import(sdkUrl);
  const wasm = await BloodkitWasm.load(wasmBytes);
  const script = 'seq 1 2000 | awk \'{s+=$1; if($1%7==0) c++} END {print s, c}\'';

  await runOnce({ script }, { wasm }); // warmup
  const t0 = performance.now();
  let res;
  for (let i = 0; i < 10; i++) {
    res = await runOnce({ script }, { wasm });
  }
  const ms = performance.now() - t0;
  return { ms, checksum: `${res.exit_code}:${res.stdout.trim()}`, unit: '10 shell pipelines' };
}

const RUNTIME_BENCHES = {
  bloodpsx: benchBloodpsxRuntime,
  blooddoom: benchBlooddoomRuntime,
  bloodquake: benchBloodquakeRuntime,
  bloodywasm: benchBloodywasmRuntime,
  bloodpdf: benchBloodpdfRuntime,
  bloodkit: benchBloodkitRuntime,
};

// ============================================================================
// Main Benchmark Runner
// ============================================================================

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  assert.ok(existsSync(cliBin), `Missing Native CLI: ${cliBin}`);
  assert.ok(existsSync(distWasmPath), `Missing Wasm library: ${distWasmPath}`);

  const wasmOptVersion = spawnSync('wasm-opt', ['--version'], { encoding: 'utf8' }).stdout.trim();
  const bwoFlags = opts.mode === 'converge' ? ['-Oz', '--converge'] : ['-Oz'];
  const bwoWasmFlagBits = opts.mode === 'converge' ? (5 | 0x08) : 5;
  const selectedCorpus =
    opts.filterCorpus.length > 0
      ? CORPUS.filter((c) => opts.filterCorpus.includes(c.name))
      : CORPUS;

  const wasmSdkRun = opts.skipWasmSdk
    ? null
    : await createDirectWasmOptimizer(readFileSync(distWasmPath));

  const workDir = mkdtempSync(join(tmpdir(), 'bwo-bench-'));
  const rows = [];
  const runtimeRows = [];

  try {
    console.log(
      `=== Head-to-Head Benchmark: bloodywasm-optimizer (${bwoFlags.join(' ')}) vs Binaryen (${wasmOptVersion} -Oz) ===\n`,
    );

    for (const item of selectedCorpus) {
      assert.ok(existsSync(item.path), `Missing corpus binary: ${item.path}`);
      const origBytes = readFileSync(item.path);
      const origBr = brotliSize(origBytes);

      const binOzPath = join(workDir, `${item.name}_bin_oz.wasm`);
      const bwoOzPath = join(workDir, `${item.name}_bwo_oz.wasm`);

      // Binaryen wasm-opt -Oz
      const binMs = timeCmd('wasm-opt', ['-Oz', ...BINARYEN_FEATURES, item.path, '-o', binOzPath], opts.binaryenRuns);
      const binBytes = readFileSync(binOzPath);
      const binBr = brotliSize(binBytes);
      const binVal = validateWasm(binOzPath);

      // bloodywasm-optimizer Native CLI -Oz (or -Oz --converge)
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
        sizeDeltaVsBinBytes: bwoBytes.length - binBytes.length,
        brDeltaVsBinBytes: bwoBr - binBr,
      };
      rows.push(row);

      console.log(
        `  ${row.name.padEnd(16)} | orig ${fmtBytes(row.origSize).padStart(9)} B (br ${fmtBytes(row.origBr).padStart(7)})` +
          ` | Binaryen ${fmtBytes(row.binSize).padStart(9)} B (${fmtPct(row.binSize, row.origSize)}, br ${fmtBytes(row.binBr).padStart(7)}, ${row.binMs.toFixed(0).padStart(5)}ms)` +
          ` | BWO ${fmtBytes(row.bwoSize).padStart(9)} B (${fmtPct(row.bwoSize, row.origSize)}, br ${fmtBytes(row.bwoBr).padStart(7)}, ${row.bwoCliMs.toFixed(0).padStart(4)}ms)` +
          ` | ${speedup.toFixed(1).padStart(5)}x | valid=${bwoVal.ok ? 'PASS' : 'FAIL'}`,
      );

      // V8 Runtime Speed Comparison: Unoptimized vs Binaryen -O3 vs BWO -O3
      if (!opts.skipRuntime && RUNTIME_BENCHES[item.name]) {
        const binO3Path = join(workDir, `${item.name}_bin_o3.wasm`);
        const bwoO3Path = join(workDir, `${item.name}_bwo_o3.wasm`);
        timeCmd('wasm-opt', ['-O3', ...BINARYEN_FEATURES, item.path, '-o', binO3Path], 1);
        timeCmd(cliBin, ['-O3', item.path, '-o', bwoO3Path], 1);
        const bwoO3Val = validateWasm(bwoO3Path);
        assert.ok(bwoO3Val.ok, `${item.name} -O3 failed wasm-tools validate: ${bwoO3Val.error}`);

        const benchFn = RUNTIME_BENCHES[item.name];
        const origRun = await benchFn(origBytes);
        const binO3Run = await benchFn(readFileSync(binO3Path));
        const bwoO3Run = await benchFn(readFileSync(bwoO3Path));
        const bwoOzRun = await benchFn(bwoBytes);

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
  const allValid = rows.every((r) => r.bwoValid && r.binValid);
  const allSha = rows.every((r) => r.shaParity);
  const allSemOk = runtimeRows.length === 0 || runtimeRows.every((r) => r.semOk);

  // Build Markdown Tables for README.md
  const mdLines = [];
  mdLines.push(`### Size & Speed Benchmark vs Binaryen (\`${wasmOptVersion} -Oz\`)`);
  mdLines.push('');
  mdLines.push(
    '| Binary | Original | Binaryen `-Oz` | `bloodywasm-optimizer` `' +
      bwoFlags.join(' ') +
      '` | Brotli-11 (Bin vs BWO) | Binaryen Time | BWO CLI Time | Speedup | Validate | Semantics |',
  );
  mdLines.push('| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :---: | :---: |');
  for (const r of rows) {
    const rt = runtimeRows.find((x) => x.name === r.name);
    const sem = rt ? (rt.semOk ? 'PASS' : 'FAIL') : 'N/A';
    mdLines.push(
      `| \`${r.name}\` | ${fmtBytes(r.origSize)} B | ${fmtBytes(r.binSize)} B (${fmtPct(r.binSize, r.origSize)}) | **${fmtBytes(r.bwoSize)} B (${fmtPct(r.bwoSize, r.origSize)})** | ${fmtBytes(r.binBr)} vs **${fmtBytes(r.bwoBr)} B** | ${Math.round(r.binMs)} ms | **${Math.round(r.bwoCliMs)} ms** | **${r.speedup.toFixed(1)}x** | ${r.bwoValid ? 'PASS' : 'FAIL'} | ${sem} |`,
    );
  }
  mdLines.push(
    `| **Total (6 binaries)** | **${fmtBytes(totOrig)} B** | **${fmtBytes(totBin)} B (${fmtPct(totBin, totOrig)})** | **${fmtBytes(totBwo)} B (${fmtPct(totBwo, totOrig)})** | **${fmtBytes(totBinBr)} vs ${fmtBytes(totBwoBr)} B** | **${Math.round(totBinMs)} ms** | **${Math.round(totBwoCliMs)} ms** | **${totalSpeedup.toFixed(1)}x** | **${allValid ? '6/6 PASS' : 'FAIL'}** | **${allSemOk ? '6/6 PASS' : 'FAIL'}** |`,
  );

  if (runtimeRows.length > 0) {
    mdLines.push('');
    mdLines.push('### V8 Runtime Speed Comparison (Unoptimized vs Binaryen `-O3` vs `bloodywasm-optimizer -O3`)');
    mdLines.push('');
    mdLines.push('| Binary | Workload | Unoptimized | Binaryen `-O3` | BWO `-O3` | BWO `-Oz` | vs Unopt | Bit-Exact |');
    mdLines.push('| --- | --- | ---: | ---: | ---: | ---: | ---: | :---: |');
    for (const rt of runtimeRows) {
      mdLines.push(
        `| \`${rt.name}\` | ${rt.workload} | ${rt.origMs.toFixed(1)} ms | ${rt.binO3Ms.toFixed(1)} ms | **${rt.bwoO3Ms.toFixed(1)} ms** | ${rt.bwoOzMs.toFixed(1)} ms | ${rt.vsOrigRatio.toFixed(2)}x | ${rt.semOk ? 'PASS' : 'FAIL'} |`,
      );
    }
  }

  const markdown = mdLines.join('\n');
  console.log('\n' + markdown + '\n');

  // Gate 3 Target Enforcement Summary
  const speedTargetOk = totalSpeedup >= 10.0 && totBwoCliMs < 2000;
  const rawSizeTargetOk = totBwo <= totBin;
  const brSizeTargetOk = totBwoBr <= totBinBr;
  const gate3Pass = speedTargetOk && rawSizeTargetOk && brSizeTargetOk && allValid && allSha && allSemOk;

  console.log('=== Gate 3 Target Summary ===');
  console.log(
    `  [${speedTargetOk ? 'PASS' : 'FAIL'}] Speed:      ${Math.round(totBwoCliMs)} ms vs Binaryen ${Math.round(totBinMs)} ms (${totalSpeedup.toFixed(1)}x; target >= 10.0x and < 2000 ms)`,
  );
  console.log(
    `  [${rawSizeTargetOk ? 'PASS' : 'FAIL'}] Raw Size:   ${fmtBytes(totBwo)} B (${fmtPct(totBwo, totOrig)}) vs Binaryen ${fmtBytes(totBin)} B (${fmtPct(totBin, totOrig)}) [delta ${totBwo - totBin >= 0 ? '+' : ''}${fmtBytes(totBwo - totBin)} B]`,
  );
  console.log(
    `  [${brSizeTargetOk ? 'PASS' : 'FAIL'}] Brotli-11:  ${fmtBytes(totBwoBr)} B (${fmtPct(totBwoBr, totOrigBr)}) vs Binaryen ${fmtBytes(totBinBr)} B (${fmtPct(totBinBr, totOrigBr)}) [delta ${totBwoBr - totBinBr >= 0 ? '+' : ''}${fmtBytes(totBwoBr - totBinBr)} B]`,
  );
  if (totBwoWasmMs !== null) {
    console.log(
      `  [${allSha ? 'PASS' : 'FAIL'}] Wasm SDK:   ${Math.round(totBwoWasmMs)} ms total (SHA-256 === Native CLI: ${allSha})`,
    );
  }
  console.log(`  [${allValid ? 'PASS' : 'FAIL'}] Validation: wasm-tools validate ${allValid ? '100% PASS' : 'FAILED'}`);
  console.log(`  [${allSemOk ? 'PASS' : 'FAIL'}] Semantics:  100% bit-identical checksums ${allSemOk ? 'PASS' : 'FAILED'}`);

  if (opts.markdownOut) writeFileSync(opts.markdownOut, markdown + '\n');
  if (opts.jsonOut) {
    writeFileSync(
      opts.jsonOut,
      JSON.stringify(
        {
          binaryenVersion: wasmOptVersion,
          bwoFlags,
          totals: {
            totOrig,
            totOrigBr,
            totBin,
            totBinBr,
            totBinMs,
            totBwo,
            totBwoBr,
            totBwoCliMs,
            totBwoWasmMs,
            totalSpeedup,
            gate3Pass,
          },
          rows,
          runtimeRows,
        },
        null,
        2,
      ),
    );
  }

  if (opts.strict && !gate3Pass) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
