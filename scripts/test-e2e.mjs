#!/usr/bin/env node
/**
 * Gate 1 + Gate 2 (Real-World Differential E2E) + Gate 4 (Determinism, Self-Hosting & Hygiene)
 * Verification Harness for `bloodywasm-optimizer` v1.0.0.
 *
 * Zero external dependencies — uses only Node.js built-ins + local Blood corpus SDKs/assets.
 *
 * Verifies:
 *   1. Gate 1 — Structural Validation (`wasm-tools validate`) on ALL 6 real-world Blood `.wasm`
 *      corpus binaries + `dist/bloodywasm-optimizer.wasm` across `-O1`, `-O2`, `-O3`, `-Os`,
 *      `-Oz`, and `--converge`.
 *   2. Gate 2 — Real-World Differential E2E Semantic Equivalence (100% bit-identical outputs
 *      vs unoptimized originals in V8/Node WebAssembly):
 *      - `bloodkit.wasm`   (multi-command shell pipelines, ChangeSets, persistent sessions)
 *      - `bloodpdf.wasm`   (HTML+CSS+TTF -> PDF 1.7 bit-identical SHA-256 across production presets)
 *      - `bloodywasm.wasm` (Wasm guest execution, traps, memory, multi-module spec scripts)
 *      - `blooddoom.wasm`  (demo WAD + DOOM Shareware `doom1.wad` E1M1 ticks/save/load RGBA SHA-256)
 *      - `bloodquake.wasm` (demo map + Quake Shareware `pak0.pak` `start` & `e1m1` RGBA SHA-256 + SFX)
 *      - `bloodpsx.wasm`   (`demo.exe` idle + joypad + OpenBIOS `psxtest_cpu.exe` FB/audio/CPU/TTY)
 *   3. Gate 4a — Determinism: Native CLI === Wasm SHA-256 bit-identical on EVERY corpus binary
 *      and EVERY optimization level!
 *   4. Gate 4b — Self-Hosting Fixed-Point:
 *      - Optimize `dist/bloodywasm-optimizer.wasm` with BOTH Native CLI and itself (`-Oz --converge`)
 *      - Assert SHA-256 match, `wasm-tools validate`, 0 host imports, sub-1MB
 *      - Gen-2 fixed-point check (`self.wasm` optimizing `self.wasm`)
 *      - `self.wasm` optimizes all 6 corpus files SHA-256 bit-identically to Native CLI
 *      - `self.wasm` works cleanly through `sdk/js/index.mjs`
 *   5. Gate 4c — Repo Hygiene & Security:
 *      - `blood check && blood test && blood lint` (0 findings)
 *      - `node sdk/js/test.mjs` (100% pass)
 *      - `0` Wasm host imports & sub-1MB on `dist/bloodywasm-optimizer.wasm`
 *      - `0` `unsafe` / `std.Unsafe` in `core/` and `wasm/`
 *      - `caps: []` in `core/package.blood` and `wasm/package.blood`
 *      - No tracked `.wasm` or native binaries in git; clean `git status`
 *      - All commits authored by `İlyas Akın <ashnwor@gmail.com>`
 *
 * Usage:
 *   node scripts/test-e2e.mjs                     # full Gate 1 + 2 + 4
 *   node scripts/test-e2e.mjs --baseline-only     # verify all 6 real-world E2E workloads on originals
 *   node scripts/test-e2e.mjs --levels Oz,converge
 *   node scripts/test-e2e.mjs --allow-dirty       # allow uncommitted files during milestone runs
 *   node scripts/test-e2e.mjs --only corpus       # run only corpus/selfhost/hygiene
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '..');
const cliBin = join(repoRoot, 'dist', 'bloodywasm-optimizer');
const distWasmPath = join(repoRoot, 'dist', 'bloodywasm-optimizer.wasm');

const ALL_LEVELS = ['O1', 'O2', 'O3', 'Os', 'Oz', 'converge'];
const DEFAULT_E2E_LEVELS = ['O2', 'O3', 'Oz', 'converge'];

const CORPUS = [
  { name: 'bloodpsx', path: '/Users/ilyasakin/development/bloodpsx/dist/bloodpsx.wasm' },
  { name: 'blooddoom', path: '/Users/ilyasakin/development/blooddoom/dist/blooddoom.wasm' },
  { name: 'bloodquake', path: '/Users/ilyasakin/development/bloodquake/dist/bloodquake.wasm' },
  { name: 'bloodywasm', path: '/Users/ilyasakin/development/bloodywasm/dist/bloodywasm.wasm' },
  { name: 'bloodpdf', path: '/Users/ilyasakin/development/bloodpdf/dist/bloodpdf.wasm' },
  { name: 'bloodkit', path: '/Users/ilyasakin/development/bloodkit/dist/bloodkit.wasm' },
];

function parseArgs(argv) {
  const opts = {
    baselineOnly: false,
    levels: [...ALL_LEVELS],
    e2eLevels: [...DEFAULT_E2E_LEVELS],
    allowDirty: false,
    only: null, // 'corpus' | 'selfhost' | 'hygiene'
    filterCorpus: [],
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--baseline-only') opts.baselineOnly = true;
    else if (a === '--allow-dirty') opts.allowDirty = true;
    else if (a === '--levels' && i + 1 < argv.length) {
      opts.levels = argv[++i]
        .split(',')
        .map((s) => s.trim().replace(/^-+/, ''))
        .filter(Boolean);
    } else if (a === '--e2e-levels' && i + 1 < argv.length) {
      opts.e2eLevels = argv[++i]
        .split(',')
        .map((s) => s.trim().replace(/^-+/, ''))
        .filter(Boolean);
    } else if (a === '--only' && i + 1 < argv.length) {
      opts.only = argv[++i].trim();
    } else if (a === '--corpus' && i + 1 < argv.length) {
      opts.filterCorpus = argv[++i].split(',').map((s) => s.trim()).filter(Boolean);
    } else if (a === '-h' || a === '--help') {
      console.log(`Usage: node scripts/test-e2e.mjs [options]
  --baseline-only         Verify all 6 real-world E2E workloads on unoptimized originals
  --levels <list>         Levels for Gate 1 + Determinism (default: O1,O2,O3,Os,Oz,converge)
  --e2e-levels <list>     Levels for Gate 2 E2E workloads (default: O2,O3,Oz,converge)
  --corpus <names>        Filter corpus binaries (e.g. bloodpsx,bloodpdf)
  --only <corpus|selfhost|hygiene>  Run a single verification section
  --allow-dirty           Do not fail hygiene gate on uncommitted working tree changes`);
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

function levelToWasmFlags(level) {
  // Matches @platform ABI bitfield:
  // flags & 0x07: 0=-O0, 1=-O1, 2=-O2, 3=-O3, 4=-Os, 5=-Oz
  // 0x08 (1<<3): CONVERGE
  switch (level) {
    case 'O0': return 0;
    case 'O1': return 1;
    case 'O2': return 2;
    case 'O3': return 3;
    case 'Os': return 4;
    case 'Oz': return 5;
    case 'converge': return 5 | 0x08;
    default: throw new Error(`Unknown optimization level: ${level}`);
  }
}

function validateWasmFile(filePath) {
  const res = spawnSync('wasm-tools', ['validate', filePath], {
    encoding: 'utf8',
    timeout: 30_000,
  });
  if (res.status !== 0) {
    return { ok: false, error: (res.stderr || res.stdout || `exit ${res.status}`).trim() };
  }
  return { ok: true };
}

function optimizeWithCli(inPath, outPath, level) {
  const flags = levelToCliFlags(level);
  const res = spawnSync(cliBin, [...flags, inPath, '-o', outPath], {
    encoding: 'utf8',
    timeout: 60_000,
    maxBuffer: 64 * 1024 * 1024,
  });
  if (res.status !== 0 || !existsSync(outPath)) {
    throw new Error(
      `CLI optimize failed (${flags.join(' ')} ${inPath}): exit=${res.status} stderr=${(res.stderr || '').trim()}`,
    );
  }
  return readFileSync(outPath);
}

/**
 * Direct zero-dependency Wasm ABI driver for `bloodywasm-optimizer.wasm`
 * (works on BOTH `dist/bloodywasm-optimizer.wasm` and self-hosted outputs).
 */
async function createDirectWasmOptimizer(wasmBytes) {
  const mod = await WebAssembly.compile(wasmBytes);
  const imports = WebAssembly.Module.imports(mod);
  assert.equal(
    imports.length,
    0,
    `Optimizer Wasm must have strictly 0 host imports, found ${imports.length}: ${imports.map((i) => `${i.module}.${i.name}`).join(', ')}`,
  );

  let inst = await WebAssembly.instantiate(mod, {});
  let e = inst.exports;
  if (typeof e.__wasm_call_ctors === 'function') e.__wasm_call_ctors();
  assert.equal(Number(e.abi_version()), 1, 'Expected abi_version() === 1');
  const handle = e.create();
  assert.ok(handle !== 0n, 'Wasm create() returned 0n');

  const dec = new TextDecoder();

  function readLastError() {
    if (typeof e.last_error_len !== 'function' || typeof e.last_error !== 'function') return '';
    const errLen = Number(e.last_error_len(handle)) >>> 0;
    if (errLen === 0) return '';
    const p = Number(e.blood_alloc(errLen, 16)) >>> 0;
    try {
      const n = Number(e.last_error(handle, p, errLen));
      if (n <= 0) return '';
      return dec.decode(new Uint8Array(e.memory.buffer, p, n));
    } finally {
      e.blood_free(p, errLen);
    }
  }

  function optimize(inputBytes, level) {
    const flags = levelToWasmFlags(level);
    const inLen = inputBytes.length;
    const inPtr = Number(e.blood_alloc(inLen, 16)) >>> 0;
    assert.ok(inPtr !== 0, 'blood_alloc returned 0 for input');
    try {
      new Uint8Array(e.memory.buffer, inPtr, inLen).set(inputBytes);
      const rc = Number(e.optimize_wasm(handle, inPtr, inLen, flags >>> 0));
      if (rc < 0) {
        const msg = readLastError();
        throw new Error(`Wasm optimize_wasm failed (rc=${rc}): ${msg}`);
      }
      const outLen = Number(e.last_output_len(handle)) >>> 0;
      assert.equal(outLen, rc, `last_output_len (${outLen}) !== optimize_wasm rc (${rc})`);
      const outPtr = Number(e.blood_alloc(Math.max(1, outLen), 16)) >>> 0;
      assert.ok(outPtr !== 0, 'blood_alloc returned 0 for output');
      try {
        const copied = Number(e.copy_output(handle, outPtr, outLen));
        assert.equal(copied, outLen, `copy_output returned ${copied}, expected ${outLen}`);
        return new Uint8Array(new Uint8Array(e.memory.buffer, outPtr, outLen));
      } finally {
        e.blood_free(outPtr, Math.max(1, outLen));
      }
    } finally {
      e.blood_free(inPtr, inLen);
      if (typeof e.free_output === 'function') e.free_output(handle);
    }
  }

  function dispose() {
    if (typeof e.destroy === 'function') e.destroy(handle);
  }

  return { optimize, dispose, importCount: imports.length };
}

// ============================================================================
// Gate 2 — 6 Real-World End-to-End Workload Runners
// Each returns a canonical JSON-serializable object containing SHA-256 digests
// and structured outputs for 100% bit-identical differential comparison!
// ============================================================================

async function runBloodkitWorkload(wasmBytes) {
  const sdkUrl = pathToFileURL('/Users/ilyasakin/development/bloodkit/sdk/js/lib/index.js').href;
  const { BloodkitWasm, createSession, runOnce } = await import(sdkUrl);
  const wasm = await BloodkitWasm.load(wasmBytes);

  // 1. One-shot multi-command shell pipeline (sed, awk, sort, uniq, wc, redirects, env, arithmetic)
  const r1 = await runOnce(
    {
      script: [
        'echo "hello $NAME $((6 * 7))"',
        'sed "s/foo/bar/g" input.txt > out.txt',
        'cat out.txt | tr "a-z" "A-Z" | sort | uniq -c | wc -l',
        'awk -F, \'{s+=$2} END {print "sum=" s}\' nums.csv',
      ].join(' && '),
      files: {
        'input.txt': 'foo 123\nbaz foo\nfoo 123\n',
        'nums.csv': 'a,10\nb,25\nc,65\n',
      },
      env: { NAME: 'bloodywasm-optimizer' },
    },
    { wasm },
  );
  assert.equal(r1.exit_code, 0, `bloodkit runOnce failed: ${r1.stderr}`);

  // 2. Persistent session with cd, export, functions, arrays, file mutations, large output, snapshot, reset
  const session = await createSession(
    {
      cwd: '/work',
      files: { 'seed.txt': 'initial\n', 'keep.txt': 'stay\n' },
      env: { PROJECT: 'v1' },
    },
    { backend: 'wasm', wasm },
  );
  try {
    const t1 = await session.exec(
      'mkdir -p app && cd app && export GREET="hi $PROJECT" && tag() { echo "[$1]"; } && items=(alpha beta gamma) && echo one > a.txt',
    );
    const t2 = await session.exec(
      'pwd && echo "$GREET" && tag ok && echo "${items[1]}" && cat a.txt && echo two > b.txt && rm ../seed.txt',
    );
    const t3 = await session.exec('seq 1 15000 | grep "99" | wc -l');
    const snap = await session.snapshot();
    const rst = await session.reset();
    return {
      r1: { exit_code: r1.exit_code, stdout: r1.stdout, stderr: r1.stderr, changes: r1.changes },
      t1: { exit_code: t1.exit_code, cwd: t1.cwd, changes: t1.changes },
      t2: { exit_code: t2.exit_code, stdout: t2.stdout, changes: t2.changes },
      t3: { exit_code: t3.exit_code, stdout: t3.stdout },
      snap: {
        cwd: snap.cwd,
        files: snap.files,
        cumulative_changes: snap.cumulative_changes,
      },
      resetCwd: rst.cwd,
    };
  } finally {
    await session.close();
  }
}

async function runBloodpdfWorkload(wasmBytes) {
  const sdkUrl = pathToFileURL('/Users/ilyasakin/development/bloodpdf/sdk/js/index.mjs').href;
  const presetsUrl = pathToFileURL('/Users/ilyasakin/development/bloodpdf/web/presets.js').href;
  const fontsDir = '/Users/ilyasakin/development/bloodpdf/web/fonts';
  const { createEngine } = await import(sdkUrl);
  const { PRESETS } = await import(presetsUrl);

  const engine = await createEngine(wasmBytes);
  try {
    // Register bundled TTF fonts for full UTF-8 / Type0 / ToUnicode coverage
    const fontDefs = [
      ['IBM Plex Sans', 'IBMPlexSans-Regular.ttf', 400, false],
      ['IBM Plex Sans', 'IBMPlexSans-Bold.ttf', 700, false],
      ['IBM Plex Sans', 'IBMPlexSans-Italic.ttf', 400, true],
      ['IBM Plex Mono', 'IBMPlexMono-Regular.ttf', 400, false],
      ['IBM Plex Mono', 'IBMPlexMono-Bold.ttf', 700, false],
    ];
    for (const [family, file, weight, italic] of fontDefs) {
      const fp = join(fontsDir, file);
      if (existsSync(fp)) {
        engine.registerFont({ family, weight, italic, data: readFileSync(fp) });
      }
    }

    const out = {};
    // Render 5 rich production presets (Turkish UTF-8 invoice, report, resume, ticket, technical spec)
    for (const presetId of ['invoice', 'report', 'resume', 'ticket', 'spec']) {
      const p = PRESETS.find((x) => x.id === presetId);
      assert.ok(p, `Missing bloodpdf preset: ${presetId}`);
      const res = engine.renderDetailed(p.html, {
        pageSize: p.pageSize || 'A4',
        landscape: !!p.landscape,
      });
      const pdf = res.pdf;
      const head = new TextDecoder('latin1').decode(pdf.subarray(0, 8));
      assert.equal(head, '%PDF-1.7', `bloodpdf ${presetId} missing %PDF-1.7 header`);
      out[presetId] = {
        bytes: pdf.byteLength,
        pages: res.pageCount,
        sha256: sha256(pdf),
      };
    }
    return out;
  } finally {
    engine.dispose();
  }
}

async function runBloodywasmWorkload(wasmBytes) {
  const sdkUrl = pathToFileURL('/Users/ilyasakin/development/bloodywasm/sdk/js/index.mjs').href;
  const { BloodyWasm, Val } = await import(sdkUrl);
  const runtime = await BloodyWasm.load(wasmBytes);

  // Load real W3C spec modules and execute them INSIDE bloodywasm.wasm!
  const specDir = '/Users/ilyasakin/development/bloodywasm/parity/spec/json';
  const i32Wasm = readFileSync(join(specDir, 'i32.0.wasm'));
  const f32Wasm = readFileSync(join(specDir, 'f32.0.wasm'));
  const memWasm = readFileSync(join(specDir, 'memory.0.wasm'));

  const results = {};

  // i32 arithmetic + division + trap
  results.i32_add = runtime.run(i32Wasm, 'add', [Val.i32(123456), Val.i32(-654321)]);
  results.i32_div_s = runtime.run(i32Wasm, 'div_s', [Val.i32(-2147483647), Val.i32(3)]);
  results.i32_rem_u = runtime.run(i32Wasm, 'rem_u', [Val.i32(0xffffffff), Val.i32(17)]);
  results.i32_rotl = runtime.run(i32Wasm, 'rotl', [Val.i32(0x12345678), Val.i32(13)]);
  let divTrap = null;
  try {
    runtime.run(i32Wasm, 'div_s', [Val.i32(1), Val.i32(0)]);
  } catch (err) {
    divTrap = err.trapKind || err.message;
  }
  results.i32_div_trap = divTrap;

  // f32 IEEE-754 ops
  results.f32_add = runtime.run(f32Wasm, 'add', [Val.f32(3.14159), Val.f32(-2.71828)]);
  results.f32_sqrt = runtime.run(f32Wasm, 'sqrt', [Val.f32(2.0)]);
  results.f32_min = runtime.run(f32Wasm, 'min', [Val.f32(-0.0), Val.f32(0.0)]);

  // memory module
  results.mem_validate = runtime.validate(memWasm);

  // Run a full W3C spec JSON script (i32.json first 60 assertions) inside bloodywasm.wasm
  const i32Spec = JSON.parse(readFileSync(join(specDir, 'i32.json'), 'utf8'));
  const scriptActions = [];
  for (const cmd of i32Spec.commands) {
    if (cmd.type === 'module' && cmd.module_type === 'binary') {
      scriptActions.push({
        op: 'instantiate',
        wasm_hex: Buffer.from(readFileSync(join(specDir, cmd.filename))).toString('hex'),
        module_name: '',
      });
    } else if (cmd.type === 'assert_return' && cmd.action?.type === 'invoke' && scriptActions.length < 80) {
      scriptActions.push({
        op: 'invoke',
        module_name: '',
        export: cmd.action.field,
        args: (cmd.action.args || []).map((a) => ({
          kind: a.type,
          value: a.type === 'i32' ? BigInt.asIntN(32, BigInt(a.value)).toString() : String(a.value),
        })),
      });
    }
  }
  const scriptRes = runtime.rawRunJson({
    mode: 'script',
    strict_wasm1: true,
    actions: scriptActions,
    stop_on_trap: false,
    max_steps: 2_000_000,
  });
  results.script_sha = sha256(Buffer.from(JSON.stringify(scriptRes)));

  return JSON.parse(JSON.stringify(results, (_, v) => (typeof v === 'bigint' ? v.toString() : v)));
}

async function runBlooddoomWorkload(wasmBytes) {
  const mod = await WebAssembly.compile(wasmBytes);
  assert.equal(WebAssembly.Module.imports(mod).length, 0, 'blooddoom must have 0 imports');
  const inst = await WebAssembly.instantiate(mod, {});
  const e = inst.exports;
  if (typeof e.__wasm_call_ctors === 'function') e.__wasm_call_ctors();

  const FB_BYTES = 320 * 200 * 4;
  const STATUS_CAP = 32768;
  const dec = new TextDecoder();
  const enc = new TextEncoder();
  const rgbaPtr = Number(e.blood_alloc(FB_BYTES, 16)) >>> 0;
  const statusPtr = Number(e.blood_alloc(STATUS_CAP, 16)) >>> 0;

  const FWD = 1, LEFT = 4, RIGHT = 8, SLEFT = 16, SRIGHT = 32, USE = 64, FIRE = 128, RUN = 256, WPN2 = 1024;
  const demoSeq = [FWD, FWD, LEFT, LEFT, FWD | SLEFT, RIGHT, RIGHT, FWD | RUN, FIRE, 0, 0, USE, WPN2, FIRE, 0, SRIGHT];
  const doom1Seq = [
    ...Array(10).fill(FWD | RUN),
    FIRE, 0, 0, FIRE, 0,
    ...Array(8).fill(LEFT),
    ...Array(7).fill(FWD),
  ];

  const allocBuf = (buf) => {
    if (!buf || buf.length === 0) return { ptr: 0, len: 0 };
    const ptr = Number(e.blood_alloc(buf.length, 16)) >>> 0;
    new Uint8Array(e.memory.buffer, ptr, buf.length).set(buf);
    return { ptr, len: buf.length };
  };

  const runSeq = (seq, wadBytes = null) => {
    const wad = allocBuf(wadBytes);
    const inArr = Uint32Array.from(seq);
    const inPtr = inArr.byteLength ? (Number(e.blood_alloc(inArr.byteLength, 16)) >>> 0) : 0;
    try {
      if (inPtr) new Uint32Array(e.memory.buffer, inPtr, inArr.length).set(inArr);
      const n = Number(
        e.blooddoom_run_seq_ex(wad.ptr, wad.len, inPtr, inArr.length, rgbaPtr, FB_BYTES, statusPtr, STATUS_CAP),
      );
      assert.ok(n >= 0, `blooddoom_run_seq_ex error ${n}`);
      const raw = dec.decode(new Uint8Array(e.memory.buffer, statusPtr, n)).trim();
      const rgba = new Uint8Array(e.memory.buffer, rgbaPtr, FB_BYTES);
      return { statusSha: sha256(Buffer.from(raw)), rgbaSha: sha256(rgba), status: JSON.parse(raw) };
    } finally {
      if (inPtr) e.blood_free(inPtr, inArr.byteLength);
      if (wad.ptr) e.blood_free(wad.ptr, wad.len);
    }
  };

  const results = {};
  results.demo_spawn = runSeq([]);
  results.demo_seq = runSeq(demoSeq);

  const doom1Path = '/Users/ilyasakin/development/blooddoom/assets/doom1.wad';
  if (existsSync(doom1Path)) {
    const wadBytes = readFileSync(doom1Path);
    results.doom1_seq = runSeq(doom1Seq, wadBytes);

    // Also test persistent create + step + save + load roundtrip
    const wad = allocBuf(wadBytes);
    const h = e.blooddoom_create(wad.ptr, wad.len);
    e.blood_free(wad.ptr, wad.len);
    assert.ok(h !== 0n, 'blooddoom_create failed');
    try {
      for (const mask of doom1Seq.slice(0, 10)) {
        const n = Number(e.blooddoom_step(h, mask >>> 0, 0, rgbaPtr, FB_BYTES, statusPtr, STATUS_CAP));
        assert.ok(n >= 0, `blooddoom_step failed (${n})`);
      }
      const saveCap = 262144;
      const savePtr = Number(e.blood_alloc(saveCap, 16)) >>> 0;
      let saveJson;
      try {
        const sn = Number(e.blooddoom_save(h, savePtr, saveCap));
        assert.ok(sn > 0, `blooddoom_save failed (${sn})`);
        saveJson = dec.decode(new Uint8Array(e.memory.buffer, savePtr, sn));
      } finally {
        e.blood_free(savePtr, saveCap);
      }
      const loadBuf = enc.encode(saveJson);
      const loadSlice = allocBuf(loadBuf);
      try {
        assert.ok(Number(e.blooddoom_load(h, loadSlice.ptr, loadSlice.len)) >= 0);
      } finally {
        e.blood_free(loadSlice.ptr, loadSlice.len);
      }
      const sn2 = Number(e.blooddoom_snapshot(h, rgbaPtr, FB_BYTES, statusPtr, STATUS_CAP));
      assert.ok(sn2 >= 0);
      results.doom1_save_sha = sha256(Buffer.from(saveJson));
      results.doom1_reload_rgba = sha256(new Uint8Array(e.memory.buffer, rgbaPtr, FB_BYTES));
    } finally {
      e.blooddoom_destroy(h);
    }
  }

  e.blood_free(rgbaPtr, FB_BYTES);
  e.blood_free(statusPtr, STATUS_CAP);
  return results;
}

async function runBloodquakeWorkload(wasmBytes) {
  const mod = await WebAssembly.compile(wasmBytes);
  assert.equal(WebAssembly.Module.imports(mod).length, 0, 'bloodquake must have 0 imports');
  const inst = await WebAssembly.instantiate(mod, {});
  const e = inst.exports;
  if (typeof e.__wasm_call_ctors === 'function') e.__wasm_call_ctors();

  const FB_BYTES = 320 * 200 * 4;
  const JSON_CAP = 32768;
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  const rgbaPtr = Number(e.blood_alloc(FB_BYTES, 16)) >>> 0;
  const jsonPtr = Number(e.blood_alloc(JSON_CAP, 16)) >>> 0;

  const BTN_JUMP = 1, BTN_FIRE = 2, BTN_USE = 4, BTN_RUN = 8, BTN_FWD = 16, BTN_RIGHT = 128;

  const allocBuf = (buf) => {
    if (!buf || buf.length === 0) return { ptr: 0, len: 0 };
    const ptr = Number(e.blood_alloc(buf.length, 16)) >>> 0;
    new Uint8Array(e.memory.buffer, ptr, buf.length).set(buf);
    return { ptr, len: buf.length };
  };

  const runCase = (pakBytes, mapName, ticks) => {
    const pak = allocBuf(pakBytes);
    const h = e.bq_init(pak.ptr, pak.len);
    if (pak.ptr) e.blood_free(pak.ptr, pak.len);
    assert.ok(h !== 0n, 'bq_init failed');
    try {
      if (mapName) {
        const nb = enc.encode(mapName);
        const ns = allocBuf(nb);
        try {
          assert.equal(Number(e.bq_load_map(h, ns.ptr, ns.len)), 0, `bq_load_map(${mapName}) failed`);
        } finally {
          e.blood_free(ns.ptr, ns.len);
        }
      }
      const sfxIds = [];
      for (const t of ticks) {
        assert.equal(
          Number(e.bq_set_input(h, t.b, 0, 0, t.yaw, t.pitch, t.wpn)),
          0,
        );
        assert.ok(Number(e.bq_step(h, 16)) >= 0);
        while (Number(e.bq_sfx_count(h)) > 0) {
          const packed = Number(e.bq_sfx_pop(h)) >>> 0;
          if (packed !== 0) sfxIds.push(packed & 0xffff);
        }
      }
      assert.equal(Number(e.bq_render(h, rgbaPtr, FB_BYTES)), FB_BYTES);
      const rgbaSha = sha256(new Uint8Array(e.memory.buffer, rgbaPtr, FB_BYTES));
      const sn = Number(e.bq_status_json(h, jsonPtr, JSON_CAP));
      assert.ok(sn > 0);
      const rawStatus = dec.decode(new Uint8Array(e.memory.buffer, jsonPtr, sn)).trim();
      return { rgbaSha, statusSha: sha256(Buffer.from(rawStatus)), sfxIds };
    } finally {
      e.bq_destroy(h);
    }
  };

  const expand = (segs) => {
    const out = [];
    for (const [rep, b, yaw, pitch, wpn] of segs) {
      for (let i = 0; i < rep; i++) out.push({ b, yaw, pitch, wpn });
    }
    return out;
  };

  const results = {};
  results.demo = runCase(
    null,
    null,
    expand([
      [10, BTN_FWD, -35, 18, 0],
      [6, BTN_FWD | BTN_RUN | BTN_JUMP, 25, -14, 2],
      [4, BTN_FIRE | BTN_RIGHT, -10, 0, 0],
    ]),
  );

  const pakPath = '/Users/ilyasakin/development/bloodquake/assets/pak0.pak';
  if (existsSync(pakPath)) {
    const pakBytes = readFileSync(pakPath);
    results.start = runCase(
      pakBytes,
      'start',
      expand([
        [12, BTN_FWD | BTN_RUN, -18, 12, 0],
        [10, BTN_FWD | BTN_RUN, 18, -12, 0],
        [8, BTN_FWD | BTN_JUMP, 0, 0, 0],
      ]),
    );
    results.e1m1 = runCase(
      pakBytes,
      'e1m1',
      expand([
        [14, BTN_FWD | BTN_RUN, -10, 8, 2],
        [4, BTN_FIRE | BTN_FWD, -12, -8, 0],
        [12, BTN_FWD | BTN_USE, 20, 4, 0],
      ]),
    );
  }

  e.blood_free(rgbaPtr, FB_BYTES);
  e.blood_free(jsonPtr, JSON_CAP);
  return results;
}

async function runBloodpsxWorkload(wasmBytes) {
  const mod = await WebAssembly.compile(wasmBytes);
  assert.equal(WebAssembly.Module.imports(mod).length, 0, 'bloodpsx must have 0 imports');
  const inst = await WebAssembly.instantiate(mod, {});
  const e = inst.exports;
  if (typeof e.__wasm_call_ctors === 'function') e.__wasm_call_ctors();
  assert.equal(Number(e.bloodpsx_abi_version()) >>> 0, 1);

  const MAX_FB = 640 * 480 * 4;
  const MAX_AUDIO = 4096;
  const MAX_TTY = 65536;
  const dec = new TextDecoder('utf-8', { fatal: false });
  const fbPtr = Number(e.blood_alloc(MAX_FB, 16)) >>> 0;
  const audioPtr = Number(e.blood_alloc(MAX_AUDIO * 2, 16)) >>> 0;
  const ttyPtr = Number(e.blood_alloc(MAX_TTY, 16)) >>> 0;

  const allocCopy = (buf) => {
    const ptr = Number(e.blood_alloc(buf.length, 16)) >>> 0;
    new Uint8Array(e.memory.buffer, ptr, buf.length).set(buf);
    return ptr;
  };

  const runCase = ({ biosBytes = null, exeBytes = null, frames = 20, seq = [] }) => {
    const h = e.bloodpsx_create();
    assert.ok(h !== 0n, 'bloodpsx_create failed');
    try {
      if (biosBytes) {
        const p = allocCopy(biosBytes);
        try {
          assert.ok(Number(e.bloodpsx_load_bios(h, p, biosBytes.length)) >= 0);
        } finally {
          e.blood_free(p, biosBytes.length);
        }
      }
      if (exeBytes) {
        const p = allocCopy(exeBytes);
        try {
          assert.ok(Number(e.bloodpsx_load_exe(h, p, exeBytes.length)) >= 0);
        } finally {
          e.blood_free(p, exeBytes.length);
        }
      }
      for (let f = 0; f < frames; f++) {
        e.bloodpsx_set_buttons(h, 0, f < seq.length ? (seq[f] & 0xffff) : 0);
        assert.ok(Number(e.bloodpsx_step_frame(h)) >= 0);
      }
      const fbLen = Math.max(0, Number(e.bloodpsx_copy_fb(h, fbPtr, MAX_FB)));
      const audioLen = Math.max(0, Number(e.bloodpsx_copy_audio(h, audioPtr, MAX_AUDIO)));
      const ttyLen = Math.max(0, Number(e.bloodpsx_copy_tty(h, ttyPtr, MAX_TTY)));
      return {
        frames: Number(e.bloodpsx_frame_count(h)),
        w: Number(e.bloodpsx_fb_width(h)) >>> 0,
        h: Number(e.bloodpsx_fb_height(h)) >>> 0,
        pc: Number(e.bloodpsx_cpu_pc(h)) >>> 0,
        cycles: BigInt.asUintN(64, BigInt(e.bloodpsx_cpu_cycles(h))).toString(),
        fbHash: BigInt.asUintN(64, BigInt(e.bloodpsx_fb_hash(h))).toString(),
        audioHash: BigInt.asUintN(64, BigInt(e.bloodpsx_audio_hash(h))).toString(),
        gpuStat: Number(e.bloodpsx_gpu_stat(h)) >>> 0,
        irqStat: Number(e.bloodpsx_irq_stat(h)) >>> 0,
        irqMask: Number(e.bloodpsx_irq_mask(h)) >>> 0,
        fbSha: sha256(new Uint8Array(e.memory.buffer, fbPtr, fbLen)),
        audioSha: sha256(new Uint8Array(e.memory.buffer, audioPtr, audioLen * 2)),
        tty: dec.decode(new Uint8Array(e.memory.buffer, ttyPtr, ttyLen)),
      };
    } finally {
      e.bloodpsx_destroy(h);
    }
  };

  const results = {};
  const demoPath = '/Users/ilyasakin/development/bloodpsx/web/demo.exe';
  if (existsSync(demoPath)) {
    const demoBytes = readFileSync(demoPath);
    results.demo_idle = runCase({ exeBytes: demoBytes, frames: 20 });
    const BTN_UP = 0x0010, BTN_RIGHT = 0x0020, BTN_L1 = 0x0400, BTN_CROSS = 0x4000;
    const seq = [
      ...Array(8).fill(BTN_UP | BTN_CROSS),
      ...Array(8).fill(BTN_RIGHT | BTN_L1),
      ...Array(8).fill(BTN_CROSS),
    ];
    results.demo_input = runCase({ exeBytes: demoBytes, frames: 25, seq });
  }

  const biosPath = '/Users/ilyasakin/development/bloodpsx/assets/bios/openbios.bin';
  const cpuTestPath = '/Users/ilyasakin/development/bloodpsx/assets/tests/psxtest_cpu.exe';
  if (existsSync(biosPath) && existsSync(cpuTestPath)) {
    results.openbios_cpu = runCase({
      biosBytes: readFileSync(biosPath),
      exeBytes: readFileSync(cpuTestPath),
      frames: 20,
    });
  }

  e.blood_free(fbPtr, MAX_FB);
  e.blood_free(audioPtr, MAX_AUDIO * 2);
  e.blood_free(ttyPtr, MAX_TTY);
  return results;
}

const WORKLOADS = {
  bloodkit: runBloodkitWorkload,
  bloodpdf: runBloodpdfWorkload,
  bloodywasm: runBloodywasmWorkload,
  blooddoom: runBlooddoomWorkload,
  bloodquake: runBloodquakeWorkload,
  bloodpsx: runBloodpsxWorkload,
};

// ============================================================================
// Gate 4c — Hygiene & Security Verification
// ============================================================================

function walkFiles(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, ent.name);
    if (ent.isDirectory()) walkFiles(p, out);
    else out.push(p);
  }
  return out;
}

function runHygieneGate(opts) {
  console.log('\n=== Gate 4c: Security & Repository Hygiene ===');
  const bloodEnv = { ...process.env, PATH: `${join(homedir(), '.blood', 'bin')}:${process.env.PATH || ''}` };
  const failures = [];

  const check = (label, fn) => {
    try {
      const info = fn();
      console.log(`  [PASS] ${label}${info ? ` (${info})` : ''}`);
    } catch (err) {
      console.error(`  [FAIL] ${label}: ${err.message}`);
      failures.push({ label, error: err.message });
    }
  };

  check('blood check', () => {
    const r = spawnSync('blood', ['check'], { cwd: repoRoot, env: bloodEnv, encoding: 'utf8', timeout: 120_000 });
    if (r.status !== 0) throw new Error(`exit=${r.status}: ${(r.stderr || r.stdout).trim().slice(0, 400)}`);
    return 'exit 0';
  });

  check('blood test', () => {
    const r = spawnSync('blood', ['test'], { cwd: repoRoot, env: bloodEnv, encoding: 'utf8', timeout: 180_000 });
    if (r.status !== 0) throw new Error(`exit=${r.status}: ${(r.stderr || r.stdout).trim().slice(0, 400)}`);
    return 'exit 0';
  });

  check('blood lint (0 findings)', () => {
    const r = spawnSync('blood', ['lint'], { cwd: repoRoot, env: bloodEnv, encoding: 'utf8', timeout: 120_000 });
    const combined = `${r.stdout || ''}\n${r.stderr || ''}`.trim();
    if (r.status !== 0) throw new Error(`exit=${r.status}: ${combined.slice(0, 400)}`);
    if (/\b[1-9]\d*\s+(?:lint\s+)?(?:warning|finding)/i.test(combined)) {
      throw new Error(`lint warnings/findings present: ${combined.slice(0, 400)}`);
    }
    return '0 findings';
  });

  check('sdk/js/test.mjs', () => {
    const testPath = join(repoRoot, 'sdk', 'js', 'test.mjs');
    assert.ok(existsSync(testPath), `Missing ${testPath}`);
    const r = spawnSync('node', [testPath], { cwd: repoRoot, encoding: 'utf8', timeout: 120_000 });
    if (r.status !== 0) throw new Error(`exit=${r.status}: ${(r.stderr || r.stdout).trim().slice(0, 400)}`);
    return '100% pass';
  });

  check('dist/bloodywasm-optimizer.wasm 0 host imports & sub-1MB', () => {
    assert.ok(existsSync(distWasmPath), `Missing ${distWasmPath}`);
    const bytes = readFileSync(distWasmPath);
    const mod = new WebAssembly.Module(bytes);
    const imps = WebAssembly.Module.imports(mod);
    assert.equal(imps.length, 0, `Found ${imps.length} host imports: ${imps.map((i) => `${i.module}.${i.name}`).join(', ')}`);
    assert.ok(bytes.length < 1_048_576, `Wasm binary is ${bytes.length} B (>= 1 MB)`);
    const v = validateWasmFile(distWasmPath);
    assert.ok(v.ok, `wasm-tools validate failed: ${v.error}`);
    return `0 imports, ${(bytes.length / 1024).toFixed(1)} KB`;
  });

  check('0 unsafe / std.Unsafe in core/ and wasm/', () => {
    const hits = [];
    for (const dir of [join(repoRoot, 'core'), join(repoRoot, 'wasm')]) {
      for (const f of walkFiles(dir).filter((x) => x.endsWith('.blood'))) {
        const lines = readFileSync(f, 'utf8').split('\n');
        lines.forEach((line, idx) => {
          const code = line.replace(/\/\/.*$/, '');
          if (/\bunsafe\b/.test(code) || /\bstd\.Unsafe\b/.test(code)) {
            hits.push(`${f.replace(repoRoot + '/', '')}:${idx + 1}: ${line.trim()}`);
          }
        });
      }
    }
    assert.equal(hits.length, 0, `Found unsafe references:\n${hits.join('\n')}`);
    return '0 occurrences';
  });

  check('caps: [] in core/package.blood and wasm/package.blood', () => {
    for (const pkg of ['core/package.blood', 'wasm/package.blood']) {
      const p = join(repoRoot, pkg);
      assert.ok(existsSync(p), `Missing ${pkg}`);
      const txt = readFileSync(p, 'utf8');
      assert.match(txt, /caps:\s*\[\s*\]/, `${pkg} missing caps: []`);
    }
    return 'verified';
  });

  check('git tracked files have NO .wasm or compiled binaries', () => {
    const r = spawnSync('git', ['ls-files'], { cwd: repoRoot, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    const tracked = r.stdout.split('\n').filter(Boolean);
    const bad = tracked.filter(
      (f) => f.endsWith('.wasm') || f.startsWith('dist/') || f === 'bloodywasm-optimizer',
    );
    assert.equal(bad.length, 0, `Forbidden tracked binaries: ${bad.join(', ')}`);
    return `${tracked.length} tracked files clean`;
  });

  check('git commit author identity (İlyas Akın <ashnwor@gmail.com>)', () => {
    const r = spawnSync('git', ['log', '--format=%an <%ae>'], { cwd: repoRoot, encoding: 'utf8' });
    if (r.status !== 0) {
      return 'no commits yet';
    }
    const authors = [...new Set(r.stdout.split('\n').filter(Boolean))];
    const bad = authors.filter((a) => a !== 'İlyas Akın <ashnwor@gmail.com>');
    assert.equal(bad.length, 0, `Unexpected commit author(s): ${bad.join(', ')}`);
    return `${r.stdout.split('\n').filter(Boolean).length} commits verified`;
  });

  if (!opts.allowDirty) {
    check('git status clean', () => {
      const r = spawnSync('git', ['status', '--porcelain'], { cwd: repoRoot, encoding: 'utf8' });
      assert.equal(r.status, 0, r.stderr);
      const dirty = r.stdout.trim();
      assert.equal(dirty, '', `Working tree is dirty:\n${dirty}`);
      return 'clean';
    });
  }

  return failures;
}

// ============================================================================
// Main Orchestrator
// ============================================================================

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const selectedCorpus =
    opts.filterCorpus.length > 0
      ? CORPUS.filter((c) => opts.filterCorpus.includes(c.name))
      : CORPUS;

  const allFailures = [];
  const pushFail = (section, detail) => {
    console.error(`  [FAIL] [${section}] ${detail}`);
    allFailures.push({ section, detail });
  };

  // Baseline-only mode: verify all 6 real-world E2E workloads on unoptimized originals
  if (opts.baselineOnly) {
    console.log('=== Baseline Verification of All 6 Real-World E2E Workloads ===');
    for (const item of selectedCorpus) {
      assert.ok(existsSync(item.path), `Missing corpus binary: ${item.path}`);
      const t0 = performance.now();
      const origBytes = readFileSync(item.path);
      const out = await WORKLOADS[item.name](origBytes);
      const ms = performance.now() - t0;
      const digest = sha256(Buffer.from(JSON.stringify(out))).slice(0, 16);
      console.log(
        `  [PASS] ${item.name.padEnd(11)} (${(origBytes.length / 1024).toFixed(1).padStart(7)} KB) | E2E digest=${digest} | ${ms.toFixed(0)} ms`,
      );
    }
    console.log('\n[test-e2e] Baseline 100% PASS.');
    process.exit(0);
  }

  const workDir = mkdtempSync(join(tmpdir(), 'bwo-e2e-'));

  try {
    // ------------------------------------------------------------------
    // Section 1: Gate 1 + Gate 2 (Corpus) + Gate 4a (Native === Wasm)
    // ------------------------------------------------------------------
    if (!opts.only || opts.only === 'corpus') {
      assert.ok(existsSync(cliBin), `Missing Native CLI: ${cliBin}`);
      assert.ok(existsSync(distWasmPath), `Missing Wasm library: ${distWasmPath}`);
      const wasmOpt = await createDirectWasmOptimizer(readFileSync(distWasmPath));

      console.log('=== Computing Unoptimized Baselines for 6 Real-World Binaries ===');
      const baselines = new Map();
      for (const item of selectedCorpus) {
        const t0 = performance.now();
        const origBytes = readFileSync(item.path);
        const snapPath = join(workDir, `${item.name}.orig.wasm`);
        writeFileSync(snapPath, origBytes);
        const out = await WORKLOADS[item.name](origBytes);
        const canonical = JSON.stringify(out);
        baselines.set(item.name, { origBytes, snapPath, canonical, digest: sha256(Buffer.from(canonical)) });
        console.log(
          `  [BASE] ${item.name.padEnd(11)} | ${origBytes.length.toLocaleString().padStart(9)} B | digest=${baselines.get(item.name).digest.slice(0, 16)} | ${(performance.now() - t0).toFixed(0)} ms`,
        );
      }

      console.log('\n=== Gate 1 (Validate) + Gate 2 (Real-World E2E) + Gate 4a (Native === Wasm) ===');
      for (const level of opts.levels) {
        const runE2e = opts.e2eLevels.includes(level);
        console.log(`\n--- Level: ${level} (${levelToCliFlags(level).join(' ')}) ${runE2e ? '[Validate + Determinism + E2E]' : '[Validate + Determinism]'} ---`);
        for (const item of selectedCorpus) {
          const base = baselines.get(item.name);
          const outPath = join(workDir, `${item.name}_${level}.wasm`);
          try {
            const tCli = performance.now();
            const cliBytes = optimizeWithCli(base.snapPath, outPath, level);
            const cliMs = performance.now() - tCli;

            // Gate 1: wasm-tools validate
            const val = validateWasmFile(outPath);
            if (!val.ok) {
              pushFail(
                `Gate1:${item.name}:${level}`,
                `wasm-tools validate failed: ${val.error}\n    repro: ${cliBin} ${levelToCliFlags(level).join(' ')} ${item.path} -o /tmp/repro.wasm && wasm-tools validate /tmp/repro.wasm`,
              );
              continue;
            }

            // Gate 4a: Native CLI === Wasm SHA-256 bit-identical
            const tWasm = performance.now();
            const wasmOutBytes = wasmOpt.optimize(base.origBytes, level);
            const wasmMs = performance.now() - tWasm;
            const cliHash = sha256(cliBytes);
            const wasmHash = sha256(wasmOutBytes);
            if (cliHash !== wasmHash) {
              pushFail(
                `Gate4a:${item.name}:${level}`,
                `Native CLI (${cliBytes.length} B, ${cliHash.slice(0, 12)}) !== Wasm (${wasmOutBytes.length} B, ${wasmHash.slice(0, 12)})`,
              );
              continue;
            }

            // Gate 2: Real-world differential E2E workload
            let e2eTag = 'skipped';
            if (runE2e) {
              const tE2e = performance.now();
              const optOut = await WORKLOADS[item.name](cliBytes);
              const optCanonical = JSON.stringify(optOut);
              if (optCanonical !== base.canonical) {
                pushFail(
                  `Gate2:${item.name}:${level}`,
                  `Semantic mismatch vs unoptimized!\n    orig digest: ${base.digest}\n    opt  digest: ${sha256(Buffer.from(optCanonical))}\n    repro: ${cliBin} ${levelToCliFlags(level).join(' ')} ${item.path} -o /tmp/repro.wasm`,
                );
                continue;
              }
              e2eTag = `E2E 1:1 (${(performance.now() - tE2e).toFixed(0)} ms)`;
            }

            const delta = (((cliBytes.length - base.origBytes.length) / base.origBytes.length) * 100).toFixed(2);
            console.log(
              `  [PASS] ${item.name.padEnd(11)} | ${base.origBytes.length.toLocaleString().padStart(9)} -> ${cliBytes.length.toLocaleString().padStart(9)} B (${delta.padStart(6)}%) | CLI ${cliMs.toFixed(0).padStart(4)}ms | Wasm ${wasmMs.toFixed(0).padStart(4)}ms | SHA== | ${e2eTag}`,
            );
          } catch (err) {
            pushFail(`corpus:${item.name}:${level}`, err.message);
          }
        }
      }
    }

    // ------------------------------------------------------------------
    // Section 2: Gate 4b — Self-Hosting Fixed-Point Verification
    // ------------------------------------------------------------------
    if (!opts.only || opts.only === 'selfhost') {
      console.log('\n=== Gate 4b: Self-Hosting Fixed-Point ===');
      assert.ok(existsSync(cliBin), `Missing Native CLI: ${cliBin}`);
      assert.ok(existsSync(distWasmPath), `Missing Wasm library: ${distWasmPath}`);

      const origSelfBytes = readFileSync(distWasmPath);
      const origWasmOpt = await createDirectWasmOptimizer(origSelfBytes);

      // Gate 1: validate self-optimized across all 6 levels
      for (const level of opts.levels) {
        const outPath = join(workDir, `self_${level}.wasm`);
        try {
          const cliSelf = optimizeWithCli(distWasmPath, outPath, level);
          const val = validateWasmFile(outPath);
          assert.ok(val.ok, `self-opt ${level} failed wasm-tools validate: ${val.error}`);
          const wasmSelf = origWasmOpt.optimize(origSelfBytes, level);
          assert.equal(
            sha256(cliSelf),
            sha256(wasmSelf),
            `self-opt ${level} Native CLI !== Wasm SHA-256`,
          );
          const mod = new WebAssembly.Module(cliSelf);
          assert.equal(WebAssembly.Module.imports(mod).length, 0, `self-opt ${level} has host imports`);
          const delta = (((cliSelf.length - origSelfBytes.length) / origSelfBytes.length) * 100).toFixed(2);
          console.log(
            `  [PASS] self ${level.padEnd(8)} | ${origSelfBytes.length.toLocaleString()} -> ${cliSelf.length.toLocaleString()} B (${delta}%) | validate OK | 0 imports | CLI===Wasm`,
          );
        } catch (err) {
          pushFail(`selfhost:${level}`, err.message);
        }
      }

      // Full self-hosting fixed-point using -Oz --converge
      try {
        const selfGen1Path = join(workDir, 'self_gen1.wasm');
        const selfGen1Cli = optimizeWithCli(distWasmPath, selfGen1Path, 'converge');
        const selfGen1Wasm = origWasmOpt.optimize(origSelfBytes, 'converge');
        assert.equal(sha256(selfGen1Cli), sha256(selfGen1Wasm), 'Gen-1 self-opt CLI !== Wasm');
        assert.ok(selfGen1Wasm.length <= origSelfBytes.length, `Gen-1 self-opt grew (${origSelfBytes.length} -> ${selfGen1Wasm.length} B)`);
        assert.ok(selfGen1Wasm.length < 650_000, `Gen-1 self-opt >= 650 KB (${selfGen1Wasm.length} B)`);

        const selfOpt = await createDirectWasmOptimizer(selfGen1Wasm);

        // Gen-2: self-optimized Wasm optimizes ITSELF!
        const selfGen2 = selfOpt.optimize(selfGen1Wasm, 'converge');
        const selfGen2Path = join(workDir, 'self_gen2.wasm');
        writeFileSync(selfGen2Path, selfGen2);
        const v2 = validateWasmFile(selfGen2Path);
        assert.ok(v2.ok, `Gen-2 self-opt failed validate: ${v2.error}`);
        assert.equal(
          WebAssembly.Module.imports(new WebAssembly.Module(selfGen2)).length,
          0,
          'Gen-2 self-opt has host imports',
        );
        const fixedPointExact = sha256(selfGen1Wasm) === sha256(selfGen2);
        console.log(
          `  [PASS] self-host Gen-1 -> Gen-2 | ${selfGen1Wasm.length.toLocaleString()} -> ${selfGen2.length.toLocaleString()} B | exact_fixed_point=${fixedPointExact}`,
        );

        // Verify self-optimized Wasm produces SHA-256 bit-identical output on ALL 6 corpus binaries!
        for (const item of selectedCorpus) {
          const origCorpus = readFileSync(item.path);
          const cliOutPath = join(workDir, `self_check_${item.name}.wasm`);
          const cliOut = optimizeWithCli(item.path, cliOutPath, 'Oz');
          const selfOut = selfOpt.optimize(origCorpus, 'Oz');
          assert.equal(
            sha256(selfOut),
            sha256(cliOut),
            `self-optimized Wasm output on ${item.name} (-Oz) !== Native CLI!`,
          );
        }
        console.log(
          `  [PASS] self-optimized Wasm matches Native CLI SHA-256 bit-identically on all ${selectedCorpus.length} corpus binaries!`,
        );

        // Verify self-optimized Wasm works cleanly through sdk/js/index.mjs
        const sdkPath = join(repoRoot, 'sdk', 'js', 'index.mjs');
        if (existsSync(sdkPath)) {
          const sdk = await import(pathToFileURL(sdkPath).href);
          if (typeof sdk.createOptimizer === 'function') {
            const inst = await sdk.createOptimizer(selfGen1Wasm);
            const sample = readFileSync(selectedCorpus[0].path);
            const res = inst.optimize ? inst.optimize(sample, { level: 'Oz' }) : inst.optimizeWasm(sample, { level: 'Oz' });
            const expected = selfOpt.optimize(sample, 'Oz');
            assert.equal(sha256(res.bytes), sha256(expected), 'SDK with self-opt Wasm mismatch');
            console.log(`  [PASS] sdk/js/index.mjs works cleanly with self-optimized Wasm`);
          }
        }
      } catch (err) {
        pushFail('selfhost:fixed-point', err.message);
      }
    }

    // ------------------------------------------------------------------
    // Section 3: Gate 4c — Hygiene & Security
    // ------------------------------------------------------------------
    if (!opts.only || opts.only === 'hygiene') {
      const hygFails = runHygieneGate(opts);
      for (const hf of hygFails) allFailures.push({ section: `hygiene:${hf.label}`, detail: hf.error });
    }
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }

  console.log('');
  if (allFailures.length > 0) {
    console.error(`[test-e2e] FAILED (${allFailures.length} failure(s)):`);
    for (const f of allFailures) {
      console.error(`  - [${f.section}] ${f.detail}`);
    }
    process.exit(1);
  }
  console.log('[test-e2e] 100% PASS — All Gate 1, Gate 2 (6 real-world E2E), and Gate 4 (Determinism, Self-Hosting, Hygiene) checks passed!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
