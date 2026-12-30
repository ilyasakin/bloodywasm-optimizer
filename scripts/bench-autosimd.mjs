#!/usr/bin/env node
/**
 * bench-autosimd.mjs — Automatic SIMD128 & General SLP Benchmark Suite
 * (Overdrive v17.0: True VPlan Auto-SIMD + General SLP vs Binaryen wasm-opt)
 *
 * Compiles 8 real pure-scalar Wasm 1.0 MVP compute kernels using
 * `zig cc -target wasm32-freestanding -O2 -mno-simd128 -fno-builtin -fno-unroll-loops`
 * (verifying 0 pre-existing SIMD128 instructions in every baseline binary!):
 *   1. saxpy_f32    — dst[i] = a * x[i] + y[i]                     (f32x4 + Relaxed FMA)
 *   2. xor_add_u8   — dst[i] = (uint8_t)((a[i] ^ mask) + b[i])     (i8x16, 16-lane)
 *   3. clamp_f32    — dst[i] = x[i] < lo ? lo : (x[i] > hi ? hi : x[i]) (f32x4 predicated)
 *   4. dot_i32      — sum += a[i] * b[i]                           (i32x4 reduction + unroll)
 *   5. dist_f32     — out[i] = sqrtf((x1-x0)^2 + (y1-y0)^2)        (f32x4 multi-op DAG)
 *   6. memcmp_u8    — scalar byte compare loop (blooddoom #195)    (i8x16 memcmp)
 *   7. strlen_u8    — scalar null-byte scan loop (blooddoom #384)  (i8x16 strlen)
 *   8. dot4_slp_f32 — unrolled 4-lane f32 transform + dot4 SLP     (f32x4 tree + horiz SLP)
 *
 * Benchmarks Original Scalar vs Binaryen `-O3` vs BWO `-O3` vs BWO `-O3 --enable-relaxed-simd`
 * in BOTH Node V8 and Wasmtime, asserting `wasm-tools validate`, 100% bit-exact checksums,
 * exact SIMD128 instruction counts added, and speedup multipliers.
 *
 * Usage:
 *   node scripts/bench-autosimd.mjs
 *   node scripts/bench-autosimd.mjs --markdown-out /tmp/autosimd.md --json-out /tmp/autosimd.json
 */

import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '..');
const cliBin = join(repoRoot, 'dist', 'bloodywasm-optimizer');

const BINARYEN_FEATURES = [
  '--enable-bulk-memory',
  '--enable-sign-ext',
  '--enable-nontrapping-float-to-int',
  '--enable-mutable-globals',
  '--enable-simd',
  '--enable-multivalue',
  '--enable-reference-types',
];

// ============================================================================
// 8 Pure-Scalar Wasm 1.0 MVP Compute Kernels (C via zig cc -mno-simd128)
// All f32 test inputs use exact dyadic rationals / Pythagorean triples so
// even fused multiply-add (--enable-relaxed-simd) is 100% bit-exact!
// ============================================================================

const KERNELS = [
  {
    name: 'saxpy_f32',
    desc: 'dst[i] = a*x[i] + y[i] (f32x4)',
    iters: 10000,
    src: `
#include <stdint.h>
#define N 4096
static float X[N], Y[N], DST[N];
static int inited = 0;

__attribute__((noinline))
static void saxpy_kernel(float *dst, const float *x, const float *y, float a, uint32_t n) {
  for (uint32_t i = 0; i < n; i++) {
    dst[i] = a * x[i] + y[i];
  }
}

uint32_t bench(int32_t iters) {
  if (!inited) {
    for (uint32_t i = 0; i < N; i++) {
      X[i] = (float)((i & 63) - 32) * 0.25f;
      Y[i] = (float)(((i * 7) & 63) - 32) * 0.5f;
    }
    inited = 1;
  }
  for (int32_t r = 0; r < iters; r++) {
    float a = (r & 1) ? 1.5f : 0.75f;
    saxpy_kernel(DST, X, Y, a, N);
  }
  uint32_t h = 2166136261u;
  const uint32_t *u = (const uint32_t *)DST;
  for (uint32_t i = 0; i < N; i++) h = (h ^ u[i]) * 16777619u;
  return h;
}
`,
  },
  {
    name: 'xor_add_u8',
    desc: 'dst[i] = (a[i]^m) + b[i] (i8x16)',
    iters: 3600,
    src: `
#include <stdint.h>
#define N 16384
static uint8_t A[N], B[N], DST[N];
static int inited = 0;

__attribute__((noinline))
static void xor_add_kernel(uint8_t *dst, const uint8_t *a, const uint8_t *b, uint8_t mask, uint32_t n) {
  for (uint32_t i = 0; i < n; i++) {
    dst[i] = (uint8_t)((a[i] ^ mask) + b[i]);
  }
}

uint32_t bench(int32_t iters) {
  if (!inited) {
    for (uint32_t i = 0; i < N; i++) {
      A[i] = (uint8_t)((i * 37 + 13) & 255);
      B[i] = (uint8_t)((i * 73 + 5) & 255);
    }
    inited = 1;
  }
  for (int32_t r = 0; r < iters; r++) {
    xor_add_kernel(DST, A, B, (uint8_t)(0x5Au ^ (uint8_t)(r & 0x0F)), N);
  }
  uint32_t h = 2166136261u;
  for (uint32_t i = 0; i < N; i++) h = (h ^ DST[i]) * 16777619u;
  return h;
}
`,
  },
  {
    name: 'clamp_f32',
    desc: 'clamp(x[i], lo, hi) (f32x4 select)',
    iters: 8000,
    src: `
#include <stdint.h>
#define N 4096
static float X[N], DST[N];
static int inited = 0;

__attribute__((noinline))
static void clamp_kernel(float *dst, const float *x, float lo, float hi, uint32_t n) {
  for (uint32_t i = 0; i < n; i++) {
    float v = x[i];
    if (v < lo) v = lo;
    if (v > hi) v = hi;
    dst[i] = v;
  }
}

uint32_t bench(int32_t iters) {
  if (!inited) {
    for (uint32_t i = 0; i < N; i++) {
      X[i] = (float)(((int32_t)(i * 19) & 127) - 64) * 0.25f;
    }
    inited = 1;
  }
  for (int32_t r = 0; r < iters; r++) {
    float lo = (r & 1) ? -8.0f : -6.0f;
    float hi = (r & 1) ? 8.0f : 6.0f;
    clamp_kernel(DST, X, lo, hi, N);
  }
  uint32_t h = 2166136261u;
  const uint32_t *u = (const uint32_t *)DST;
  for (uint32_t i = 0; i < N; i++) h = (h ^ u[i]) * 16777619u;
  return h;
}
`,
  },
  {
    name: 'dot_i32',
    desc: 'sum += a[i] * b[i] (i32x4 reduc)',
    iters: 10000,
    src: `
#include <stdint.h>
#define N 4096
static int32_t A[N], B[N];
static int inited = 0;

__attribute__((noinline))
static int32_t dot_kernel(const int32_t *a, const int32_t *b, uint32_t n) {
  int32_t sum = 0;
  for (uint32_t i = 0; i < n; i++) {
    sum += a[i] * b[i];
  }
  return sum;
}

uint32_t bench(int32_t iters) {
  if (!inited) {
    for (uint32_t i = 0; i < N; i++) {
      A[i] = (int32_t)((i * 131 + 7) & 1023) - 512;
      B[i] = (int32_t)((i * 257 + 19) & 1023) - 512;
    }
    inited = 1;
  }
  uint32_t acc = 0;
  for (int32_t r = 0; r < iters; r++) {
    acc ^= (uint32_t)dot_kernel(A, B, N - (uint32_t)(r & 3));
    acc = (acc << 5) | (acc >> 27);
  }
  return acc;
}
`,
  },
  {
    name: 'dist_f32',
    desc: 'sqrt(dx*dx + dy*dy) (f32x4 DAG)',
    iters: 6000,
    src: `
#include <stdint.h>
#define N 4096
static float X0[N], Y0[N], X1[N], Y1[N], OUT[N];
static int inited = 0;

__attribute__((noinline))
static void dist_kernel(float *out, const float *x0, const float *y0, const float *x1, const float *y1, uint32_t n) {
  for (uint32_t i = 0; i < n; i++) {
    float dx = x1[i] - x0[i];
    float dy = y1[i] - y0[i];
    out[i] = __builtin_sqrtf(dx * dx + dy * dy);
  }
}

uint32_t bench(int32_t iters) {
  if (!inited) {
    static const float DX[4] = { 3.0f, 5.0f, 8.0f, 7.0f };
    static const float DY[4] = { 4.0f, 12.0f, 15.0f, 24.0f };
    for (uint32_t i = 0; i < N; i++) {
      float bx = (float)(i & 31) * 0.5f;
      float by = (float)((i >> 2) & 31) * 0.5f;
      X0[i] = bx;
      Y0[i] = by;
      X1[i] = bx + DX[i & 3];
      Y1[i] = by + DY[i & 3];
    }
    inited = 1;
  }
  for (int32_t r = 0; r < iters; r++) {
    dist_kernel(OUT, X0, Y0, X1, Y1, N);
  }
  uint32_t h = 2166136261u;
  const uint32_t *u = (const uint32_t *)OUT;
  for (uint32_t i = 0; i < N; i++) h = (h ^ u[i]) * 16777619u;
  return h;
}
`,
  },
  {
    name: 'memcmp_u8',
    desc: 'byte compare loop (blooddoom #195)',
    iters: 6000,
    src: `
#include <stdint.h>
#define N 16384
static uint8_t A[N], B[N];
static int inited = 0;

__attribute__((noinline))
static int32_t memcmp_kernel(const uint8_t *a, const uint8_t *b, uint32_t n) {
  while (n > 0) {
    uint8_t ca = *a;
    uint8_t cb = *b;
    if (ca != cb) return (int32_t)ca - (int32_t)cb;
    a++;
    b++;
    n--;
  }
  return 0;
}

uint32_t bench(int32_t iters) {
  if (!inited) {
    for (uint32_t i = 0; i < N; i++) {
      uint8_t v = (uint8_t)((i * 29 + 3) & 255);
      A[i] = v;
      B[i] = v;
    }
    B[N - 1] ^= 1;
    inited = 1;
  }
  uint32_t acc = 0;
  for (int32_t r = 0; r < iters; r++) {
    acc = acc * 31u + (uint32_t)memcmp_kernel(A, B, N - (uint32_t)(r & 1));
  }
  return acc;
}
`,
  },
  {
    name: 'strlen_u8',
    desc: 'null-byte scan (blooddoom #384)',
    iters: 8000,
    src: `
#include <stdint.h>
#define N 16384
static uint8_t STR[N + 16];
static int inited = 0;

__attribute__((noinline))
static uint32_t strlen_kernel(const uint8_t *s) {
  uint32_t i = 0;
  while (s[i] != 0) {
    i++;
  }
  return i;
}

uint32_t bench(int32_t iters) {
  if (!inited) {
    for (uint32_t i = 0; i < N; i++) {
      STR[i] = (uint8_t)(1 + ((i * 17 + 5) % 250));
    }
    STR[N] = 0;
    inited = 1;
  }
  uint32_t acc = 0;
  for (int32_t r = 0; r < iters; r++) {
    acc = acc * 33u + strlen_kernel(STR + (uint32_t)(r & 7));
  }
  return acc;
}
`,
  },
  {
    name: 'dot4_slp_f32',
    desc: 'unrolled 4-lane vec4 SLP + dot4',
    iters: 7200,
    src: `
#include <stdint.h>
#define VEC_N 1024
static float A[VEC_N * 4], B[VEC_N * 4], OUT[VEC_N * 4];
static int inited = 0;

__attribute__((noinline))
static float vec4_slp_kernel(float *out, const float *a, const float *b, float s, uint32_t n) {
  float total = 0.0f;
  for (uint32_t i = 0; i < n; i++) {
    uint32_t base = i * 4;
    float a0 = a[base + 0], a1 = a[base + 1], a2 = a[base + 2], a3 = a[base + 3];
    float b0 = b[base + 0], b1 = b[base + 1], b2 = b[base + 2], b3 = b[base + 3];
    out[base + 0] = a0 * s + b0;
    out[base + 1] = a1 * s + b1;
    out[base + 2] = a2 * s + b2;
    out[base + 3] = a3 * s + b3;
    float d = (a0 * b0 + a1 * b1) + (a2 * b2 + a3 * b3);
    total += d;
  }
  return total;
}

uint32_t bench(int32_t iters) {
  if (!inited) {
    for (uint32_t i = 0; i < VEC_N * 4; i++) {
      A[i] = (float)((i & 15) - 8) * 0.25f;
      B[i] = (float)(((i * 5) & 15) - 8) * 0.25f;
    }
    inited = 1;
  }
  float sum = 0.0f;
  for (int32_t r = 0; r < iters; r++) {
    sum = vec4_slp_kernel(OUT, A, B, (r & 1) ? 1.5f : 0.5f, VEC_N);
  }
  uint32_t h = *(uint32_t *)&sum;
  const uint32_t *u = (const uint32_t *)OUT;
  for (uint32_t i = 0; i < VEC_N * 4; i++) h = (h ^ u[i]) * 16777619u;
  return h;
}
`,
  },
];

// ============================================================================
// Helpers
// ============================================================================

function validateWasm(path, allowAll = false) {
  const args = allowAll ? ['validate', '--features', 'all', path] : ['validate', path];
  const r = spawnSync('wasm-tools', args, { encoding: 'utf8' });
  return { ok: r.status === 0, error: (r.stderr || r.stdout || '').trim() };
}

function countSimdOps(wasmPath) {
  const r = spawnSync('wasm-tools', ['print', wasmPath], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`wasm-tools print failed (${wasmPath}): ${r.stderr}`);
  let simd = 0;
  let relaxed = 0;
  for (const line of r.stdout.split('\n')) {
    const t = line.trim();
    if (/^(v128\.|i8x16\.|i16x8\.|i32x4\.|i64x2\.|f32x4\.|f64x2\.)/.test(t)) {
      simd++;
      if (t.includes('relaxed_')) relaxed++;
    }
  }
  return { simd, relaxed };
}

function median(arr) {
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

function runIsolatedV8(wasmPath, iters) {
  const script = `
    import { readFileSync } from 'node:fs';
    import { performance } from 'node:perf_hooks';
    const { instance } = await WebAssembly.instantiate(readFileSync(process.env.P), {});
    const bench = instance.exports.bench;
    for (let w = 0; w < 3; w++) bench(${Math.max(1, Math.floor(iters / 4))});
    const ts = [];
    let out = null;
    for (let r = 0; r < 5; r++) {
      const t0 = performance.now();
      out = bench(${iters}) >>> 0;
      ts.push(performance.now() - t0);
    }
    ts.sort((a, b) => a - b);
    console.log(JSON.stringify({ ms: ts[2], checksum: String(out) }));
  `;
  const r = spawnSync('node', ['--input-type=module', '-e', script], {
    env: { ...process.env, P: wasmPath },
    encoding: 'utf8',
    timeout: 60_000,
  });
  if (r.status !== 0) throw new Error(`V8 run failed (${wasmPath}): ${r.stderr || r.stdout}`);
  return JSON.parse(r.stdout.trim().split('\n').pop());
}

function runWasmtime(wasmPath, iters) {
  const times = [];
  let checksum = null;
  // 1 untimed warmup + median of 5 timed runs
  for (let r = 0; r < 6; r++) {
    const t0 = performance.now();
    const res = spawnSync('wasmtime', ['run', '--invoke', 'bench', wasmPath, String(iters)], {
      encoding: 'utf8',
      timeout: 60_000,
    });
    const dt = performance.now() - t0;
    if (res.status !== 0) return { ok: false, error: (res.stderr || res.stdout).trim() };
    const raw = res.stdout.trim().split('\n').pop().trim();
    checksum = String(Number(raw) >>> 0);
    if (r > 0) times.push(dt);
  }
  return { ok: true, ms: median(times), checksum };
}

function parseArgs(argv) {
  const opts = { markdownOut: null, jsonOut: null, skipWasmtime: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--markdown-out' && i + 1 < argv.length) opts.markdownOut = resolve(argv[++i]);
    else if (argv[i] === '--json-out' && i + 1 < argv.length) opts.jsonOut = resolve(argv[++i]);
    else if (argv[i] === '--skip-wasmtime') opts.skipWasmtime = true;
  }
  return opts;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  assert.ok(existsSync(cliBin), `Missing CLI binary: ${cliBin}`);

  const zigVer = `zig ${spawnSync('zig', ['version'], { encoding: 'utf8' }).stdout.trim()}`;
  const binVer = spawnSync('wasm-opt', ['--version'], { encoding: 'utf8' }).stdout.trim();
  const wtVer = spawnSync('wasmtime', ['--version'], { encoding: 'utf8' }).stdout.trim();
  const cliHelp = spawnSync(cliBin, ['--help'], { encoding: 'utf8' });
  const hasRelaxed = `${cliHelp.stdout || ''}\n${cliHelp.stderr || ''}`.includes('--enable-relaxed-simd');

  const workDir = mkdtempSync(join(tmpdir(), 'bwo-autosimd-'));
  try {
    console.log(`=== Automatic SIMD128 & General SLP Benchmark (${zigVer} cc -O2 -mno-simd128 vs ${binVer}) ===\n`);

    const rows = [];
    let allOk = true;

    for (const k of KERNELS) {
      const cPath = join(workDir, `${k.name}.c`);
      const origPath = join(workDir, `${k.name}.orig.wasm`);
      const binPath = join(workDir, `${k.name}.bin.wasm`);
      const bwoPath = join(workDir, `${k.name}.bwo.wasm`);
      const rlxPath = join(workDir, `${k.name}.rlx.wasm`);

      writeFileSync(cPath, k.src);
      execFileSync('zig', [
        'cc',
        '-target', 'wasm32-freestanding',
        '-O2',
        '-mno-simd128',
        '-fno-builtin',
        '-fno-unroll-loops',
        '-Wl,--no-entry',
        '-Wl,--export=bench',
        '-Wl,--strip-debug',
        cPath,
        '-o', origPath,
      ]);

      const origOps = countSimdOps(origPath);
      assert.equal(origOps.simd, 0, `${k.name}: baseline must have 0 pre-existing SIMD128 ops (got ${origOps.simd})`);

      execFileSync('wasm-opt', [origPath, '-O3', ...BINARYEN_FEATURES, '-o', binPath]);
      execFileSync(cliBin, [origPath, '-O3', '-o', bwoPath]);
      if (hasRelaxed) {
        execFileSync(cliBin, [origPath, '-O3', '--enable-relaxed-simd', '-o', rlxPath]);
      }

      const vBin = validateWasm(binPath);
      const vBwo = validateWasm(bwoPath);
      const vRlx = hasRelaxed ? validateWasm(rlxPath, true) : { ok: true, error: '' };
      assert.ok(vBin.ok, `Binaryen validate failed on ${k.name}: ${vBin.error}`);
      assert.ok(vBwo.ok, `BWO -O3 validate failed on ${k.name}: ${vBwo.error}`);
      assert.ok(vRlx.ok, `BWO -O3 --enable-relaxed-simd validate failed on ${k.name}: ${vRlx.error}`);

      const binOps = countSimdOps(binPath);
      const bwoOps = countSimdOps(bwoPath);
      const rlxOps = hasRelaxed ? countSimdOps(rlxPath) : { simd: 0, relaxed: 0 };

      const v8Orig = runIsolatedV8(origPath, k.iters);
      const v8Bin = runIsolatedV8(binPath, k.iters);
      const v8Bwo = runIsolatedV8(bwoPath, k.iters);
      const v8Rlx = hasRelaxed ? runIsolatedV8(rlxPath, k.iters) : null;

      let exact = v8Bin.checksum === v8Orig.checksum && v8Bwo.checksum === v8Orig.checksum;
      if (v8Rlx && v8Rlx.checksum !== v8Orig.checksum) exact = false;

      let wtOrig = null, wtBin = null, wtBwo = null, wtRlx = null;
      if (!opts.skipWasmtime) {
        wtOrig = runWasmtime(origPath, k.iters);
        wtBin = runWasmtime(binPath, k.iters);
        wtBwo = runWasmtime(bwoPath, k.iters);
        wtRlx = hasRelaxed ? runWasmtime(rlxPath, k.iters) : null;
        if (!wtOrig.ok || !wtBin.ok || !wtBwo.ok || (wtRlx && !wtRlx.ok)) exact = false;
        if (wtOrig.ok && wtBwo.ok && wtBwo.checksum !== wtOrig.checksum) exact = false;
        if (wtOrig.ok && wtRlx && wtRlx.ok && wtRlx.checksum !== wtOrig.checksum) exact = false;
      }

      if (!exact) allOk = false;

      const v8VsOrig = v8Orig.ms / v8Bwo.ms;
      const v8VsBin = v8Bin.ms / v8Bwo.ms;
      const v8RlxVsOrig = v8Rlx ? v8Orig.ms / v8Rlx.ms : 0;
      const wtVsOrig = wtOrig?.ok && wtBwo?.ok ? wtOrig.ms / wtBwo.ms : null;
      const wtVsBin = wtBin?.ok && wtBwo?.ok ? wtBin.ms / wtBwo.ms : null;

      rows.push({
        name: k.name,
        desc: k.desc,
        origBytes: readFileSync(origPath).length,
        bwoBytes: readFileSync(bwoPath).length,
        binSimd: binOps.simd,
        bwoSimd: bwoOps.simd,
        rlxSimd: rlxOps.simd,
        rlxFused: rlxOps.relaxed,
        v8Orig: v8Orig.ms,
        v8Bin: v8Bin.ms,
        v8Bwo: v8Bwo.ms,
        v8Rlx: v8Rlx ? v8Rlx.ms : null,
        v8VsOrig,
        v8VsBin,
        v8RlxVsOrig,
        wtOrig: wtOrig?.ok ? wtOrig.ms : null,
        wtBin: wtBin?.ok ? wtBin.ms : null,
        wtBwo: wtBwo?.ok ? wtBwo.ms : null,
        wtRlx: wtRlx?.ok ? wtRlx.ms : null,
        wtVsOrig,
        wtVsBin,
        exact,
      });

      const wtStr = wtVsOrig !== null ? ` | WT ${wtOrig.ms.toFixed(1)} -> ${wtBwo.ms.toFixed(1)}ms (${wtVsOrig.toFixed(2)}x)` : '';
      const rlxStr = v8Rlx ? ` | Rlx ${v8Rlx.ms.toFixed(1)}ms (${v8RlxVsOrig.toFixed(2)}x, +${rlxOps.relaxed} rlx)` : '';
      console.log(
        `  ${k.name.padEnd(13)} | SIMD: Bin +${String(binOps.simd).padStart(2)}, BWO +${String(bwoOps.simd).padStart(2)} | ` +
        `V8: Orig ${v8Orig.ms.toFixed(1)}ms, Bin ${v8Bin.ms.toFixed(1)}ms, BWO ${v8Bwo.ms.toFixed(1)}ms (${v8VsOrig.toFixed(2)}x orig, ${v8VsBin.toFixed(2)}x Bin)${rlxStr}${wtStr} | ${exact ? 'PASS' : 'FAIL'}`
      );
    }

    const mdLines = [
      `### Automatic SIMD128 & General SLP Benchmark (Pure Scalar \`${zigVer} cc -O2 -mno-simd128\` -> V8 & \`${wtVer}\`)`,
      '',
      '| Kernel | Pattern | SIMD Ops (Bin vs BWO) | V8 Scalar | V8 Bin `-O3` | **V8 BWO `-O3`** | **V8 BWO `-O3` + Relaxed** | vs Bin `-O3` | Wasmtime (Scalar / BWO `-O3`) | Bit-Exact |',
      '| --- | --- | :---: | ---: | ---: | ---: | ---: | ---: | ---: | :---: |',
    ];
    for (const r of rows) {
      const rlxCell = r.v8Rlx !== null ? `**${r.v8Rlx.toFixed(1)} ms** (${r.v8RlxVsOrig.toFixed(2)}x${r.rlxFused > 0 ? `, ${r.rlxFused} rlx` : ''})` : 'n/a';
      const wtCell = r.wtOrig !== null && r.wtBwo !== null ? `${r.wtOrig.toFixed(1)} / **${r.wtBwo.toFixed(1)} ms** (${r.wtVsOrig.toFixed(2)}x)` : 'n/a';
      mdLines.push(
        `| \`${r.name}\` | ${r.desc} | +${r.binSimd} vs **+${r.bwoSimd}** | ${r.v8Orig.toFixed(1)} ms | ${r.v8Bin.toFixed(1)} ms | **${r.v8Bwo.toFixed(1)} ms** (${r.v8VsOrig.toFixed(2)}x) | ${rlxCell} | **${r.v8VsBin.toFixed(2)}x** | ${wtCell} | ${r.exact ? 'PASS' : 'FAIL'} |`
      );
    }
    const gmeanV8Orig = Math.exp(rows.reduce((a, r) => a + Math.log(r.v8VsOrig), 0) / rows.length);
    const gmeanV8Bin = Math.exp(rows.reduce((a, r) => a + Math.log(r.v8VsBin), 0) / rows.length);
    const totBinSimd = rows.reduce((a, r) => a + r.binSimd, 0);
    const totBwoSimd = rows.reduce((a, r) => a + r.bwoSimd, 0);
    const wtRows = rows.filter(r => r.wtVsOrig !== null);
    const gmeanWtOrig = wtRows.length ? Math.exp(wtRows.reduce((a, r) => a + Math.log(r.wtVsOrig), 0) / wtRows.length) : null;
    mdLines.push(
      `| **Geomean / Total (8 kernels)** | **Pure scalar -> auto-SIMD128** | **+${totBinSimd} vs +${totBwoSimd}** | — | — | **${gmeanV8Orig.toFixed(2)}x vs scalar** | — | **${gmeanV8Bin.toFixed(2)}x vs Bin** | ${gmeanWtOrig !== null ? `**${gmeanWtOrig.toFixed(2)}x vs scalar**` : 'n/a'} | **${rows.filter(r => r.exact).length}/${rows.length} PASS** |`
    );

    const markdown = mdLines.join('\n');
    console.log('\n' + markdown + '\n');
    if (opts.markdownOut) writeFileSync(opts.markdownOut, markdown + '\n');
    if (opts.jsonOut) writeFileSync(opts.jsonOut, JSON.stringify({ zigVer, binVer, wtVer, rows, gmeanV8Orig, gmeanV8Bin, gmeanWtOrig }, null, 2));

    if (!allOk) {
      console.error('FAIL: one or more auto-SIMD kernels failed validation or bit-exactness!');
      process.exit(1);
    }
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
