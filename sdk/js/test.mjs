#!/usr/bin/env node
/**
 * Comprehensive Zero-Dependency Test Suite for `bloodywasm-optimizer` JS/TS ESM SDK.
 *
 * Covers:
 *  - Zero-import security gate (`WebAssembly.Module.imports(mod).length === 0`)
 *  - Rejection of synthetic Wasm binaries containing host imports
 *  - Multi-source loading (auto-load, Uint8Array, ArrayBuffer, WebAssembly.Module, URL, file path)
 *  - `inspectWasm` structural telemetry & section scanner accuracy
 *  - `optimizeWasm` across ALL optimization levels (`O0`, `O1`, `O2`, `O3`, `Os`, `Oz`) + `converge`
 *  - Strip flags (`stripDebug`, `stripProducers`, `stripTargetFeatures`) & `emitWat`
 *  - Semantic preservation via live V8 `WebAssembly.instantiate` execution before vs after optimization
 *  - Error handling on invalid / truncated / malformed Wasm bytes (without poisoning subsequent calls)
 *  - Automatic Wasm trap recovery (`WebAssembly.RuntimeError` -> fresh clean re-instantiation)
 *  - Strict SHA-256 determinism across repeated runs and independent optimizer instances
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { brotliCompressSync, constants as zlibConstants, gzipSync } from 'node:zlib';

import {
  BloodyWasmOptimizer,
  BloodyWasmOptimizerError,
  OPTIMIZATION_LEVELS,
  createOptimizer,
  inspectWasm,
  isWireWasm,
  optimizeWasm,
  packWire,
  readPgoProfile,
  unpackWire,
  unpackWireWasm,
} from './index.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '..', '..');
const distWasmPath = resolve(repoRoot, 'dist', 'bloodywasm-optimizer.wasm');
const distCliPath = resolve(repoRoot, 'dist', 'bloodywasm-optimizer');
const binCliPath = resolve(__dirname, 'bin.mjs');

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function encodeU32Leb(val) {
  const out = [];
  let v = val >>> 0;
  do {
    let b = v & 0x7f;
    v >>>= 7;
    if (v !== 0) b |= 0x80;
    out.push(b);
  } while (v !== 0);
  return out;
}

function encodeS32Leb(val) {
  const out = [];
  let v = val | 0;
  let more = true;
  while (more) {
    let b = v & 0x7f;
    v >>= 7;
    if ((v === 0 && (b & 0x40) === 0) || (v === -1 && (b & 0x40) !== 0)) {
      more = false;
    } else {
      b |= 0x80;
    }
    out.push(b);
  }
  return out;
}

function makeSection(id, payload) {
  return [id, ...encodeU32Leb(payload.length), ...payload];
}

function makeCustomSection(name, bodyBytes) {
  const nameBytes = Array.from(new TextEncoder().encode(name));
  return makeSection(0, [...encodeU32Leb(nameBytes.length), ...nameBytes, ...bodyBytes]);
}

/**
 * Build a valid, unoptimized test `.wasm` module containing:
 *  - Duplicate function types
 *  - Exported `compute(i32) -> i32` with constant-foldable math, dead nop, redundant locals, dead branch
 *  - Unreachable dead helper function
 *  - Custom `name` and `producers` sections
 */
function buildSampleUnoptimizedWasm() {
  // Type section: 2 identical types (i32) -> i32, plus () -> i32
  const typeSection = makeSection(1, [
    3, // 3 types
    0x60, 1, 0x7f, 1, 0x7f, // type 0: (i32) -> i32
    0x60, 1, 0x7f, 1, 0x7f, // type 1: duplicate (i32) -> i32
    0x60, 0, 1, 0x7f, // type 2: () -> i32
  ]);

  // Function section: func 0 (type 0), func 1 (type 1, dead), func 2 (type 2, exported const)
  const funcSection = makeSection(3, [3, 0, 1, 2]);

  // Memory section: 1 page min
  const memSection = makeSection(5, [1, 0x00, 1]);

  // Export section: export "compute" -> func 0, "answer" -> func 2
  const expCompute = Array.from(new TextEncoder().encode('compute'));
  const expAnswer = Array.from(new TextEncoder().encode('answer'));
  const exportSection = makeSection(7, [
    2,
    expCompute.length, ...expCompute, 0x00, 0,
    expAnswer.length, ...expAnswer, 0x00, 2,
  ]);

  // Body 0: (param i32) (local i32 i32) -> ((x + 0) + (20 + 22))
  const body0Code = [
    1, 2, 0x7f, // 2 extra i32 locals (local 1, local 2)
    0x01, // nop
    0x20, 0, // local.get 0
    0x41, ...encodeS32Leb(0), // i32.const 0
    0x6a, // i32.add
    0x21, 1, // local.set 1
    0x20, 1, // local.get 1
    0x41, ...encodeS32Leb(20), // i32.const 20
    0x41, ...encodeS32Leb(22), // i32.const 22
    0x6a, // i32.add
    0x6a, // i32.add
    0x01, // nop
    0x0b, // end
  ];

  // Body 1: dead function never called or exported
  const body1Code = [
    0,
    0x20, 0,
    0x41, ...encodeS32Leb(999),
    0x6c, // i32.mul
    0x0b,
  ];

  // Body 2: () -> i32 returning (6 * 7)
  const body2Code = [
    0,
    0x41, ...encodeS32Leb(6),
    0x41, ...encodeS32Leb(7),
    0x6c, // i32.mul
    0x0b,
  ];

  const codeSection = makeSection(10, [
    3,
    ...encodeU32Leb(body0Code.length), ...body0Code,
    ...encodeU32Leb(body1Code.length), ...body1Code,
    ...encodeU32Leb(body2Code.length), ...body2Code,
  ]);

  // Active data segment with leading & trailing zeros
  const dataPayload = [
    1, // 1 segment
    0, // mem 0 active
    0x41, ...encodeS32Leb(16), 0x0b, // offset 16
    20, // 20 bytes
    0, 0, 0, 0, 0, 0, 0x42, 0x4c, 0x4f, 0x4f, 0x44, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  ];
  const dataSection = makeSection(11, dataPayload);

  // Custom debug & producers sections
  const nameCustom = makeCustomSection('name', [1, 2, 3, 4, 5, 6, 7, 8]);
  const producersCustom = makeCustomSection('producers', [1, 8, 108, 97, 110, 103, 117, 97, 103, 101]);

  return new Uint8Array([
    0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
    ...typeSection,
    ...funcSection,
    ...memSection,
    ...exportSection,
    ...codeSection,
    ...dataSection,
    ...nameCustom,
    ...producersCustom,
  ]);
}

/**
 * Build a minimal valid Wasm module that declares 1 host import (used to verify
 * that `createOptimizer()` strictly rejects any Wasm module with non-zero imports).
 */
function buildWasmWithOneImport() {
  const typeSection = makeSection(1, [1, 0x60, 0, 0]);
  const importSection = makeSection(2, [
    1,
    3, 0x65, 0x6e, 0x76, // "env"
    4, 0x68, 0x6f, 0x6f, 0x6b, // "hook"
    0x00, 0, // func type 0
  ]);
  return new Uint8Array([
    0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
    ...typeSection,
    ...importSection,
  ]);
}

/**
 * Build a valid Wasm module with exported memory, indirect function table (hot/cold
 * targets), conditional branch, and loop for end-to-end Zero-Import Auto-PGO testing.
 */
function buildPgoBenchmarkWasm() {
  // Type 0: (i32) -> i32
  const typeSection = makeSection(1, [1, 0x60, 1, 0x7f, 1, 0x7f]);
  // 3 functions: 0=run (exported), 1=hot_op, 2=cold_op
  const funcSection = makeSection(3, [3, 0, 0, 0]);
  // Table: funcref min=2
  const tableSection = makeSection(4, [1, 0x70, 0x00, 2]);
  // Memory: min=1 page
  const memSection = makeSection(5, [1, 0x00, 1]);
  // Exports: "run" -> func 0, "memory" -> mem 0
  const expRun = Array.from(new TextEncoder().encode('run'));
  const expMem = Array.from(new TextEncoder().encode('memory'));
  const exportSection = makeSection(7, [
    2,
    expRun.length, ...expRun, 0x00, 0,
    expMem.length, ...expMem, 0x02, 0,
  ]);
  // Elem: table 0 offset 0 -> [func 1 (hot_op), func 2 (cold_op)]
  const elemSection = makeSection(9, [1, 0x00, 0x41, 0, 0x0b, 2, 1, 2]);

  // Body 0: run(n: i32) -> i32
  //   (local i32 i32) ;; 1=acc, 2=i
  //   if (n < 0) return call_indirect(type 0)(n, slot 1);
  //   loop: acc += call_indirect(type 0)(i, slot 0); i++; br_if (i < n)
  //   return acc
  const body0 = [
    1, 2, 0x7f, // locals 1 (acc), 2 (i)
    0x20, 0, 0x41, 0, 0x48, // local.get 0; i32.const 0; i32.lt_s
    0x04, 0x40, // if (void)
      0x20, 0, 0x41, 1, 0x11, 0, 0, // call_indirect type 0 table 0 (arg=n, idx=1 -> cold_op)
      0x0f, // return
    0x0b, // end if
    0x03, 0x40, // loop
      0x20, 1, // local.get acc
      0x20, 2, 0x41, 0, 0x11, 0, 0, // call_indirect type 0 table 0 (arg=i, idx=0 -> hot_op)
      0x6a, // i32.add
      0x21, 1, // local.set acc
      0x20, 2, 0x41, 1, 0x6a, 0x22, 2, // i = i + 1; local.tee i
      0x20, 0, 0x48, // i32.lt_s n
      0x0d, 0, // br_if 0
    0x0b, // end loop
    0x20, 1, // local.get acc
    0x0b, // end func
  ];
  // Body 1: hot_op(x) -> (x * 3) + 1
  const body1 = [0, 0x20, 0, 0x41, 3, 0x6c, 0x41, 1, 0x6a, 0x0b];
  // Body 2: cold_op(x) -> (x * 17) - 5
  const body2 = [0, 0x20, 0, 0x41, 17, 0x6c, 0x41, 5, 0x6b, 0x0b];

  const codeSection = makeSection(10, [
    3,
    ...encodeU32Leb(body0.length), ...body0,
    ...encodeU32Leb(body1.length), ...body1,
    ...encodeU32Leb(body2.length), ...body2,
  ]);

  return new Uint8Array([
    0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
    ...typeSection,
    ...funcSection,
    ...tableSection,
    ...memSection,
    ...exportSection,
    ...elemSection,
    ...codeSection,
  ]);
}

let passed = 0;
async function test(name, fn) {
  const t0 = performance.now();
  await fn();
  const dt = (performance.now() - t0).toFixed(1);
  passed += 1;
  console.log(`  PASS  ${name} (${dt} ms)`);
}

async function main() {
  console.log('bloodywasm-optimizer JS/TS SDK Test Suite');
  console.log('=========================================');

  assert.ok(
    existsSync(distWasmPath),
    `Missing ${distWasmPath}. Build with ./scripts/build.sh first.`
  );

  const optimizerWasmBytes = new Uint8Array(readFileSync(distWasmPath));
  const sampleWasm = buildSampleUnoptimizedWasm();
  assert.ok(WebAssembly.validate(sampleWasm), 'Synthetic sample Wasm must be valid');

  let opt;

  await test('loads dist/bloodywasm-optimizer.wasm and verifies 0 host imports', async () => {
    opt = await createOptimizer();
    assert.ok(opt instanceof BloodyWasmOptimizer);
    assert.equal(opt.abiVersion, 1, 'Expected ABI version 1');
    assert.ok(opt.module instanceof WebAssembly.Module);
    assert.equal(WebAssembly.Module.imports(opt.module).length, 0, 'Must have 0 host imports');
    assert.equal(opt.imports.length, 0);
    assert.ok(opt.wasmBytesLength > 0 && opt.wasmBytesLength < 1024 * 1024, 'Must be sub-1MB');
  });

  await test('rejects any Wasm module that declares host imports', async () => {
    const withImport = buildWasmWithOneImport();
    await assert.rejects(
      () => createOptimizer(withImport),
      (err) => err instanceof BloodyWasmOptimizerError && /0 host imports/i.test(err.message)
    );
  });

  await test('supports all wasmSource loading modes (Uint8Array, ArrayBuffer, Module, URL, path)', async () => {
    const o1 = await createOptimizer(optimizerWasmBytes);
    assert.equal(o1.imports.length, 0);

    const o2 = await createOptimizer(optimizerWasmBytes.buffer);
    assert.equal(o2.imports.length, 0);

    const compiled = await WebAssembly.compile(optimizerWasmBytes);
    const o3 = await createOptimizer(compiled);
    assert.equal(o3.wasmBytesLength, null);

    const o4 = await createOptimizer(pathToFileURL(distWasmPath));
    assert.equal(o4.wasmBytesLength, optimizerWasmBytes.byteLength);

    const o5 = await createOptimizer(distWasmPath);
    assert.equal(o5.wasmBytesLength, optimizerWasmBytes.byteLength);
  });

  await test('inspectWasm returns valid structural counts and section breakdown', async () => {
    const info = await inspectWasm(sampleWasm, { emitWat: true });
    assert.equal(info.size, sampleWasm.byteLength);
    assert.equal(info.valid, true);
    assert.equal(info.typeCount, 3);
    assert.equal(info.functionCount, 3);
    assert.equal(info.exportCount, 2);
    assert.ok(info.totalInstructions > 0, 'Expected non-zero instruction count');
    assert.ok(info.exports.some((e) => e.name === 'compute'), 'Expected export "compute"');
    assert.ok(info.sections.length >= 6, `Expected >= 6 sections, got ${info.sections.length}`);
    assert.ok(info.customSectionCount >= 2, 'Should report custom sections');
    assert.ok(typeof info.wat === 'string' && info.wat.includes('(module'), 'Expected WAT output');
  });

  await test('optimizeWasm works across all levels O0..Oz + converge and preserves semantics', async () => {
    const origInst = await WebAssembly.instantiate(sampleWasm, {});
    const origVal = origInst.instance.exports.compute(100);
    const origAns = origInst.instance.exports.answer();
    assert.equal(origVal, 142);
    assert.equal(origAns, 42);

    for (const level of OPTIMIZATION_LEVELS) {
      const res = await optimizeWasm(sampleWasm, {
        level,
        converge: level === 'Oz',
        stripDebug: level === 'Os' || level === 'Oz',
        stripProducers: level === 'Os' || level === 'Oz',
        emitWat: level === 'Oz',
      });

      assert.ok(res.bytes instanceof Uint8Array);
      assert.equal(res.originalSize, sampleWasm.byteLength);
      assert.equal(res.optimizedSize, res.bytes.byteLength);
      assert.equal(res.savedBytes, res.originalSize - res.optimizedSize);
      assert.ok(res.elapsedMs >= 0);
      assert.equal(res.report.level, level);
      assert.ok(Array.isArray(res.report.sections));
      assert.ok(WebAssembly.validate(res.bytes), `Optimized output at -${level} failed V8 validate`);

      const optInst = await WebAssembly.instantiate(res.bytes, {});
      assert.equal(optInst.instance.exports.compute(100), origVal, `compute(100) mismatch at -${level}`);
      assert.equal(optInst.instance.exports.compute(-50), 100 - 50 - 100 + 42, `compute(-50) mismatch at -${level}`);
      assert.equal(optInst.instance.exports.answer(), origAns, `answer() mismatch at -${level}`);
    }

    const oz = opt.optimize(sampleWasm, { level: 'Oz', converge: true });
    assert.ok(
      oz.optimizedSize < sampleWasm.byteLength,
      `Expected -Oz to shrink sample Wasm (${oz.optimizedSize} vs ${sampleWasm.byteLength})`
    );
  });

  await test('handles empty and malformed Wasm bytes cleanly without poisoning instance', async () => {
    assert.throws(
      () => opt.optimize(new Uint8Array(0), { level: 'Oz' }),
      (err) => err instanceof BloodyWasmOptimizerError
    );
    const garbage = new Uint8Array([0xde, 0xad, 0xbe, 0xef, 0x00, 0x01]);
    assert.throws(
      () => opt.optimize(garbage, { level: 'Oz' }),
      (err) => err instanceof BloodyWasmOptimizerError
    );
    assert.throws(
      () => opt.inspect(new Uint8Array([0x00, 0x61, 0x73])),
      (err) => err instanceof BloodyWasmOptimizerError
    );

    // Subsequent valid optimization must still succeed cleanly
    const ok = opt.optimize(sampleWasm, { level: 'O2', emitWat: true });
    assert.ok(WebAssembly.validate(ok.bytes));
    if (ok.wat !== undefined) {
      assert.ok(ok.wat.includes('(module'), 'Expected WAT output to contain "(module"');
    }
  });

  await test('automatic Wasm trap recovery re-instantiates cleanly from cached Module', async () => {
    const recoveryOpt = await createOptimizer(optimizerWasmBytes);
    const originalInstance = recoveryOpt._instance;
    const origExport = recoveryOpt._e.optimize_wasm;

    // Simulate a WebAssembly.RuntimeError trap (e.g. unreachable / OOM) during optimize_wasm
    recoveryOpt._e = {
      ...recoveryOpt._e,
      optimize_wasm() {
        throw new WebAssembly.RuntimeError('simulated unreachable trap');
      },
    };

    assert.throws(
      () => recoveryOpt.optimize(sampleWasm, { level: 'Oz' }),
      (err) =>
        err instanceof BloodyWasmOptimizerError &&
        err.cause instanceof WebAssembly.RuntimeError &&
        /recovered cleanly/i.test(err.message)
    );

    assert.equal(recoveryOpt.recoveryCount, 1, 'Expected recoveryCount to increment to 1');
    assert.notEqual(
      recoveryOpt._instance,
      originalInstance,
      'Expected a brand-new WebAssembly.Instance after trap recovery'
    );
    assert.equal(typeof origExport, 'function');

    // Next real call must work cleanly on the recovered instance
    const postTrap = recoveryOpt.optimize(sampleWasm, { level: 'Oz' });
    assert.ok(WebAssembly.validate(postTrap.bytes));
    const inst = await WebAssembly.instantiate(postTrap.bytes, {});
    assert.equal(inst.instance.exports.compute(5), 47);
  });

  await test('byte-for-byte SHA-256 determinism across repeated runs and fresh instances', async () => {
    const r1 = opt.optimize(sampleWasm, { level: 'Oz', converge: true });
    const r2 = opt.optimize(sampleWasm, { level: 'Oz', converge: true });
    const freshOpt = await createOptimizer(optimizerWasmBytes);
    const r3 = freshOpt.optimize(sampleWasm, { level: 'Oz', converge: true });

    const h1 = sha256(r1.bytes);
    const h2 = sha256(r2.bytes);
    const h3 = sha256(r3.bytes);
    assert.equal(h1, h2, 'Repeated runs must be SHA-256 identical');
    assert.equal(h1, h3, 'Independent instances must be SHA-256 identical');
  });

  await test('self-optimizes bloodywasm-optimizer.wasm with emitWat and pass telemetry', async () => {
    const res = opt.optimize(optimizerWasmBytes, {
      level: 'Oz',
      stripDebug: true,
      stripProducers: true,
      emitWat: true,
    });
    assert.ok(WebAssembly.validate(res.bytes), 'Self-optimized Wasm must validate');
    assert.ok(
      res.optimizedSize <= res.originalSize,
      `Self-optimization must not grow binary (${res.optimizedSize} vs ${res.originalSize})`
    );
    assert.ok(res.report.passes.length > 0, 'Expected non-empty pass report');
    assert.ok(res.report.sections.length > 0, 'Expected non-empty section diff');
    assert.ok(typeof res.wat === 'string' && res.wat.includes('(module'), 'Expected WAT output');

    const selfMod = await WebAssembly.compile(res.bytes);
    assert.equal(WebAssembly.Module.imports(selfMod).length, 0, 'Self-optimized Wasm must keep 0 imports');
  });

  await test('supports v2.0 optimizeForWire, enableTailCall flags and return_call roundtrip', async () => {
    const rWire = opt.optimize(sampleWasm, {
      level: 'Oz',
      optimizeForWire: true,
    });
    assert.ok(WebAssembly.validate(rWire.bytes), 'optimizeForWire output must validate');
    const instWire = await WebAssembly.instantiate(rWire.bytes, {});
    assert.equal(instWire.instance.exports.compute(10), 52);

    const rTail = opt.optimize(sampleWasm, {
      level: 'O3',
      enableTailCall: true,
    });
    assert.ok(WebAssembly.validate(rTail.bytes), 'enableTailCall output must validate');
    const instTail = await WebAssembly.instantiate(rTail.bytes, {});
    assert.equal(instTail.instance.exports.compute(10), 52);

    const rBoth = opt.optimize(sampleWasm, {
      level: 'Oz',
      converge: true,
      optimizeForWire: true,
      enableTailCall: true,
    });
    assert.ok(WebAssembly.validate(rBoth.bytes), 'Combined v2.0 flags output must validate');
    const instBoth = await WebAssembly.instantiate(rBoth.bytes, {});
    assert.equal(instBoth.instance.exports.answer(), 42);

    // Wasm 2.0 explicit return_call (opcode 0x12) roundtrip + execution check
    const expName = Array.from(new TextEncoder().encode('tail_inc'));
    const body0 = [0, 0x20, 0, 0x12, 1, 0x0b]; // local.get 0; return_call 1; end
    const body1 = [0, 0x20, 0, 0x41, 1, 0x6a, 0x0b]; // local.get 0; i32.const 1; i32.add; end
    const tailCallWasm = new Uint8Array([
      0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
      ...makeSection(1, [1, 0x60, 1, 0x7f, 1, 0x7f]),
      ...makeSection(3, [2, 0, 0]),
      ...makeSection(7, [1, expName.length, ...expName, 0x00, 0]),
      ...makeSection(10, [
        2,
        ...encodeU32Leb(body0.length), ...body0,
        ...encodeU32Leb(body1.length), ...body1,
      ]),
    ]);
    assert.ok(WebAssembly.validate(tailCallWasm), 'Synthetic return_call module must validate');
    const rTc = opt.optimize(tailCallWasm, { level: 'O3', enableTailCall: true });
    assert.ok(WebAssembly.validate(rTc.bytes), 'Optimized return_call module must validate');
    const tcInst = await WebAssembly.instantiate(rTc.bytes, {});
    assert.equal(tcInst.instance.exports.tail_inc(41), 42);
  });

  await test('preserves traps by default and eliminates if(cond){unreachable} ONLY when trapsNeverHappen: true', async () => {
    // (func (export "guarded") (param i32) (result i32)
    //   local.get 0
    //   if
    //     unreachable
    //   end
    //   local.get 0
    //   i32.const 7
    //   i32.add)
    const expName = Array.from(new TextEncoder().encode('guarded'));
    const body = [
      0,
      0x20, 0, // local.get 0
      0x04, 0x40, // if (void)
      0x00, // unreachable
      0x0b, // end
      0x20, 0, // local.get 0
      0x41, 7, // i32.const 7
      0x6a, // i32.add
      0x0b, // end
    ];
    const guardedWasm = new Uint8Array([
      0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
      ...makeSection(1, [1, 0x60, 1, 0x7f, 1, 0x7f]),
      ...makeSection(3, [1, 0]),
      ...makeSection(7, [1, expName.length, ...expName, 0x00, 0]),
      ...makeSection(10, [1, ...encodeU32Leb(body.length), ...body]),
    ]);
    assert.ok(WebAssembly.validate(guardedWasm), 'Synthetic guarded Wasm must validate');

    // Default (trapsNeverHappen omitted / false): trap MUST be preserved!
    const safeRes = opt.optimize(guardedWasm, { level: 'O3' });
    assert.ok(WebAssembly.validate(safeRes.bytes), 'Default -O3 guarded output must validate');
    const safeInst = await WebAssembly.instantiate(safeRes.bytes, {});
    assert.equal(safeInst.instance.exports.guarded(0), 7);
    assert.throws(
      () => safeInst.instance.exports.guarded(1),
      WebAssembly.RuntimeError,
      'Default -O3 MUST preserve trap when cond != 0'
    );

    // Opt-in trapsNeverHappen: true: if(cond){unreachable} branch MUST be eliminated!
    const tnhRes = opt.optimize(guardedWasm, { level: 'O3', trapsNeverHappen: true, emitWat: true });
    assert.ok(WebAssembly.validate(tnhRes.bytes), 'TNH -O3 output must validate');
    assert.ok(
      tnhRes.optimizedSize < safeRes.optimizedSize,
      `Expected trapsNeverHappen to shrink guarded binary (${tnhRes.optimizedSize} vs ${safeRes.optimizedSize})`
    );
    assert.ok(
      !tnhRes.wat || !tnhRes.wat.includes('unreachable'),
      'Expected trapsNeverHappen WAT to eliminate unreachable'
    );
    const tnhInst = await WebAssembly.instantiate(tnhRes.bytes, {});
    assert.equal(tnhInst.instance.exports.guarded(0), 7);
    assert.equal(tnhInst.instance.exports.guarded(1), 8, 'TNH -O3 should have eliminated the trap guard');
  });

  await test('zero-install npx CLI (sdk/js/bin.mjs) matches native CLI SHA-256 and supports all flags', async () => {
    const ver = execFileSync(process.execPath, [binCliPath, '--version'], { encoding: 'utf8' }).trim();
    assert.equal(ver, 'bloodywasm-optimizer 2.0.0');

    const help = execFileSync(process.execPath, [binCliPath, '--help'], { encoding: 'utf8' });
    assert.ok(
      help.includes('--traps-never-happen') &&
        help.includes('--optimize-for-wire') &&
        help.includes('--pgo-instrument') &&
        help.includes('--pgo-use') &&
        help.includes('--pack-wire') &&
        help.includes('--unpack-wire')
    );

    const workDir = mkdtempSync(join(tmpdir(), 'bwo-bin-test-'));
    try {
      const inPath = join(workDir, 'sample.wasm');
      const outJsPath = join(workDir, 'out-js.wasm');
      const outNativePath = join(workDir, 'out-native.wasm');
      const outTnhPath = join(workDir, 'out-tnh.wasm');
      writeFileSync(inPath, sampleWasm);

      // 1. -Oz --converge + --stats + --print-passes
      const statsOut = execFileSync(
        process.execPath,
        [binCliPath, inPath, '-Oz', '--converge', '--stats', '--print-passes', '-o', outJsPath],
        { encoding: 'utf8' }
      );
      assert.ok(statsOut.includes('bloodywasm-optimizer -Oz --converge:'), `Unexpected stats: ${statsOut}`);
      assert.ok(statsOut.includes('Passes (level=-Oz, converge'), 'Expected pass table');
      const jsOutBytes = new Uint8Array(readFileSync(outJsPath));
      assert.ok(WebAssembly.validate(jsOutBytes), 'CLI -Oz output must validate');

      // 2. Assert SHA-256 bit-identical parity with native dist/bloodywasm-optimizer (when built)
      if (existsSync(distCliPath)) {
        execFileSync(distCliPath, [inPath, '-Oz', '--converge', '-o', outNativePath]);
        const nativeOutBytes = new Uint8Array(readFileSync(outNativePath));
        assert.equal(
          sha256(jsOutBytes),
          sha256(nativeOutBytes),
          'npx CLI output must be SHA-256 bit-identical to native dist/bloodywasm-optimizer'
        );
      }

      // 3. --inspect --json
      const inspJson = execFileSync(
        process.execPath,
        [binCliPath, '--inspect', '--json', inPath],
        { encoding: 'utf8' }
      );
      const insp = JSON.parse(inspJson);
      assert.equal(insp.ok, true);
      assert.equal(insp.func_count, 3);

      // 4. -O3 --traps-never-happen via file and stdin/stdout '-'
      const expName = Array.from(new TextEncoder().encode('guarded'));
      const gBody = [0, 0x20, 0, 0x04, 0x40, 0x00, 0x0b, 0x20, 0, 0x41, 7, 0x6a, 0x0b];
      const guardedWasm = new Uint8Array([
        0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
        ...makeSection(1, [1, 0x60, 1, 0x7f, 1, 0x7f]),
        ...makeSection(3, [1, 0]),
        ...makeSection(7, [1, expName.length, ...expName, 0x00, 0]),
        ...makeSection(10, [1, ...encodeU32Leb(gBody.length), ...gBody]),
      ]);
      const gInPath = join(workDir, 'guarded.wasm');
      writeFileSync(gInPath, guardedWasm);
      execFileSync(process.execPath, [binCliPath, gInPath, '-O3', '--traps-never-happen', '-o', outTnhPath]);
      const tnhBytes = new Uint8Array(readFileSync(outTnhPath));
      assert.ok(WebAssembly.validate(tnhBytes));
      const tnhInst = await WebAssembly.instantiate(tnhBytes, {});
      assert.equal(tnhInst.instance.exports.guarded(1), 8);

      // 5. stdin '-' -> stdout '-'
      const piped = execFileSync(process.execPath, [binCliPath, '-', '-Oz', '--converge', '-o', '-'], {
        input: sampleWasm,
      });
      assert.equal(sha256(piped), sha256(jsOutBytes), 'stdin/stdout pipe must match file output');
    } finally {
      rmSync(workDir, { recursive: true, force: true });
    }
  });

  await test('end-to-end Zero-Import Auto-PGO (pgoInstrument -> V8 run -> __bwo_pgo_ptr/len -> pgoProfile & CLI)', async () => {
    const pgoSample = buildPgoBenchmarkWasm();
    assert.ok(WebAssembly.validate(pgoSample), 'Synthetic PGO sample Wasm must validate');

    const baseInst = await WebAssembly.instantiate(pgoSample, {});
    const expectedHot = baseInst.instance.exports.run(50);
    const expectedCold = baseInst.instance.exports.run(-5);
    assert.equal(expectedHot, 3725); // sum_{i=0}^{49} (3i + 1) = 3*(49*50/2) + 50 = 3725
    assert.equal(expectedCold, -90); // (-5 * 17) - 5 = -90

    // 1. Instrument with pgoInstrument: true (flag 0x1000)
    const instRes = opt.optimize(pgoSample, { level: 'O3', pgoInstrument: true });
    assert.ok(WebAssembly.validate(instRes.bytes), 'Instrumented Wasm must validate');
    const instMod = await WebAssembly.compile(instRes.bytes);
    assert.equal(
      WebAssembly.Module.imports(instMod).length,
      0,
      'Instrumented Wasm must have 0 host imports'
    );

    // 2. Execute training workload in V8 and read profile via __bwo_pgo_ptr() / __bwo_pgo_len()
    const inst = new WebAssembly.Instance(instMod, {});
    assert.equal(typeof inst.exports.__bwo_pgo_ptr, 'function', 'Missing __bwo_pgo_ptr export');
    assert.equal(typeof inst.exports.__bwo_pgo_len, 'function', 'Missing __bwo_pgo_len export');
    assert.equal(inst.exports.run(50), expectedHot, 'Instrumented execution must be bit-exact');

    const pgoPtr = Number(inst.exports.__bwo_pgo_ptr()) >>> 0;
    const pgoLen = Number(inst.exports.__bwo_pgo_len()) >>> 0;
    assert.ok(pgoLen >= 24, `Expected non-empty BPGO v2 profile (>= 24 B), got ${pgoLen}`);
    const rawProfile = new Uint8Array(inst.exports.memory.buffer, pgoPtr, pgoLen).slice();
    assert.equal(
      new TextDecoder().decode(rawProfile.subarray(0, 4)),
      'BPGO',
      'Expected BPGO profile magic header'
    );
    const dv = new DataView(rawProfile.buffer, rawProfile.byteOffset, rawProfile.byteLength);
    assert.equal(dv.getUint32(4, true), 2, 'Expected BPGO v2 version header');
    assert.equal(dv.getUint32(8, true), 3, 'Expected 3 defined functions in BPGO v2 header');
    assert.ok(dv.getUint32(12, true) >= 1, 'Expected >= 1 ICP site in BPGO v2 header');
    const helperProfile = readPgoProfile(inst);
    assert.equal(sha256(helperProfile), sha256(rawProfile), 'readPgoProfile() must match raw slice');

    // 3. Re-optimize with collected BPGO v2 profile (SDK) and verify bit-exact behavior
    const pgoOpt = opt.optimize(pgoSample, { level: 'O3', pgoProfile: rawProfile });
    assert.ok(WebAssembly.validate(pgoOpt.bytes), 'PGO-optimized Wasm must validate');
    const pgoOptInst = await WebAssembly.instantiate(pgoOpt.bytes, {});
    assert.equal(pgoOptInst.instance.exports.run(50), expectedHot, 'PGO -O3 hot path mismatch');
    assert.equal(pgoOptInst.instance.exports.run(-5), expectedCold, 'PGO -O3 cold path mismatch');

    // 3b. Verify backward compatibility with legacy BPGO v1 (16-byte header + func counts)
    const v1Buf = new ArrayBuffer(16 + 3 * 8);
    const v1Dv = new DataView(v1Buf);
    v1Dv.setUint32(0, 0x4f475042, true); // "BPGO"
    v1Dv.setUint32(4, 1, true); // version = 1
    v1Dv.setUint32(8, 3, true); // num_funcs = 3
    v1Dv.setUint32(12, 0, true); // num_icp = 0
    v1Dv.setBigUint64(16, 1n, true); // func 0 (run)
    v1Dv.setBigUint64(24, 50n, true); // func 1 (hot_op)
    v1Dv.setBigUint64(32, 0n, true); // func 2 (cold_op)
    const v1Opt = opt.optimize(pgoSample, { level: 'O3', pgoProfile: new Uint8Array(v1Buf) });
    assert.ok(WebAssembly.validate(v1Opt.bytes), 'Legacy BPGO v1 output must validate');
    const v1Inst = await WebAssembly.instantiate(v1Opt.bytes, {});
    assert.equal(v1Inst.instance.exports.run(50), expectedHot, 'BPGO v1 hot path mismatch');
    assert.equal(v1Inst.instance.exports.run(-5), expectedCold, 'BPGO v1 cold path mismatch');

    // Subsequent call without pgoProfile must have cleared profile cleanly
    const plainOpt = opt.optimize(pgoSample, { level: 'O3' });
    assert.ok(WebAssembly.validate(plainOpt.bytes));

    // 4. Verify npx CLI --pgo-instrument and --pgo-use SHA-256 parity with SDK
    const workDir = mkdtempSync(join(tmpdir(), 'bwo-pgo-cli-'));
    try {
      const inPath = join(workDir, 'pgo-sample.wasm');
      const instPath = join(workDir, 'pgo-inst.wasm');
      const profPath = join(workDir, 'run.bwo-pgo');
      const outPath = join(workDir, 'pgo-opt.wasm');
      writeFileSync(inPath, pgoSample);
      writeFileSync(profPath, rawProfile);

      execFileSync(process.execPath, [binCliPath, inPath, '--pgo-instrument', '-o', instPath]);
      assert.equal(
        sha256(new Uint8Array(readFileSync(instPath))),
        sha256(instRes.bytes),
        'CLI --pgo-instrument must be SHA-256 identical to SDK pgoInstrument'
      );

      execFileSync(process.execPath, [
        binCliPath,
        inPath,
        '-O3',
        '--pgo-use',
        profPath,
        '-o',
        outPath,
      ]);
      assert.equal(
        sha256(new Uint8Array(readFileSync(outPath))),
        sha256(pgoOpt.bytes),
        'CLI --pgo-use must be SHA-256 identical to SDK pgoProfile'
      );
    } finally {
      rmSync(workDir, { recursive: true, force: true });
    }
  });

  await test('Track B BWASM v1 columnar wire codec: pure-JS unpackWire === Wasm === CLI SHA-256 bit-exact', async () => {
    // 1. Sample Wasm roundtrip (pure-JS zero-Wasm unpackWire + Wasm unpackWireWasm)
    assert.equal(isWireWasm(sampleWasm), false);
    const samplePacked = await packWire(sampleWasm);
    assert.equal(isWireWasm(samplePacked), true, 'Packed bytes must carry BWASM\\x01 header');
    const sampleUnpackedJs = unpackWire(samplePacked);
    const sampleUnpackedWasm = await unpackWireWasm(samplePacked);
    assert.equal(
      sha256(sampleUnpackedJs),
      sha256(sampleWasm),
      'Pure-JS unpackWire(packWire(sample)) must be SHA-256 bit-identical'
    );
    assert.equal(
      sha256(sampleUnpackedWasm),
      sha256(sampleWasm),
      'Wasm unpackWireWasm(packWire(sample)) must be SHA-256 bit-identical'
    );

    // 2. Full self-hosted ~630KB optimizer.wasm roundtrip + real Gzip-9 & Brotli-11 savings
    const selfPacked = opt.packWire(optimizerWasmBytes);
    assert.equal(isWireWasm(selfPacked), true);
    const selfUnpackedJs = unpackWire(selfPacked);
    const selfUnpackedWasm = opt.unpackWireWasm(selfPacked);
    assert.equal(
      sha256(selfUnpackedJs),
      sha256(optimizerWasmBytes),
      'Pure-JS unpackWire(packWire(bloodywasm-optimizer.wasm)) must be SHA-256 bit-identical'
    );
    assert.equal(
      sha256(selfUnpackedWasm),
      sha256(optimizerWasmBytes),
      'Wasm unpackWireWasm(packWire(bloodywasm-optimizer.wasm)) must be SHA-256 bit-identical'
    );
    const wasmGz = gzipSync(optimizerWasmBytes, { level: 9 }).byteLength;
    const wireGz = gzipSync(selfPacked, { level: 9 }).byteLength;
    const wasmBr = brotliCompressSync(optimizerWasmBytes, {
      params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 11 },
    }).byteLength;
    const wireBr = brotliCompressSync(selfPacked, {
      params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 11 },
    }).byteLength;
    assert.ok(wireGz < wasmGz, `Expected .bwasm gzip-9 (${wireGz}) < .wasm gzip-9 (${wasmGz})`);
    assert.ok(wireBr < wasmBr, `Expected .bwasm brotli-11 (${wireBr}) < .wasm brotli-11 (${wasmBr})`);

    // 3. Reject invalid BWASM containers cleanly in both pure-JS and Wasm unpackers
    assert.throws(() => unpackWire(new Uint8Array([0, 1, 2, 3, 4, 5, 6])), /BWASM/);
    assert.throws(
      () => opt.unpackWireWasm(new Uint8Array([0, 1, 2, 3, 4, 5, 6])),
      (err) => err instanceof BloodyWasmOptimizerError
    );

    // 4. npx CLI --pack-wire / --unpack-wire (standalone & combined -Oz --converge --pack-wire)
    const workDir = mkdtempSync(join(tmpdir(), 'bwo-wire-cli-'));
    try {
      const inPath = join(workDir, 'sample.wasm');
      const bwPath = join(workDir, 'sample.bwasm');
      const unpPath = join(workDir, 'sample.unpacked.wasm');
      const optBwPath = join(workDir, 'sample.oz.bwasm');
      writeFileSync(inPath, sampleWasm);

      execFileSync(process.execPath, [binCliPath, '--pack-wire', inPath, '-o', bwPath]);
      const cliPacked = new Uint8Array(readFileSync(bwPath));
      assert.equal(sha256(cliPacked), sha256(samplePacked), 'CLI --pack-wire must match SDK SHA-256');

      execFileSync(process.execPath, [binCliPath, '--unpack-wire', bwPath, '-o', unpPath]);
      const cliUnpacked = new Uint8Array(readFileSync(unpPath));
      assert.equal(sha256(cliUnpacked), sha256(sampleWasm), 'CLI --unpack-wire must be SHA-256 exact');

      execFileSync(process.execPath, [
        binCliPath,
        inPath,
        '-Oz',
        '--converge',
        '--pack-wire',
        '-o',
        optBwPath,
      ]);
      const optBw = new Uint8Array(readFileSync(optBwPath));
      assert.equal(isWireWasm(optBw), true);
      const optUnpacked = unpackWire(optBw);
      assert.ok(WebAssembly.validate(optUnpacked), 'Unpacked -Oz --pack-wire output must validate');

      if (existsSync(distCliPath)) {
        const nativeBwPath = join(workDir, 'native.oz.bwasm');
        execFileSync(distCliPath, [
          inPath,
          '-Oz',
          '--converge',
          '--pack-wire',
          '-o',
          nativeBwPath,
        ]);
        const nativeBw = new Uint8Array(readFileSync(nativeBwPath));
        assert.equal(
          sha256(optBw),
          sha256(nativeBw),
          'npx CLI --pack-wire output must be SHA-256 bit-identical to native CLI'
        );
      }
    } finally {
      rmSync(workDir, { recursive: true, force: true });
    }
  });

  await test('supports opt-in enableRelaxedSimd (0x2000) FMA lowering & CLI parity', async () => {
    // Build valid SIMD128 module:
    //   (memory (export "memory") 1)
    //   (func (export "fma") (param i32 i32 i32 i32)
    //     local.get 0
    //     local.get 1; v128.load
    //     local.get 2; v128.load
    //     f32x4.mul
    //     local.get 3; v128.load
    //     f32x4.add
    //     v128.store)
    const body = [
      0x00, // 0 locals
      0x20, 0x00, // local.get 0 (dst)
      0x20, 0x01, 0xfd, 0x00, 0x02, 0x00, // local.get 1; v128.load align=2 offset=0
      0x20, 0x02, 0xfd, 0x00, 0x02, 0x00, // local.get 2; v128.load align=2 offset=0
      0xfd, 0xe6, 0x01, // f32x4.mul (230)
      0x20, 0x03, 0xfd, 0x00, 0x02, 0x00, // local.get 3; v128.load align=2 offset=0
      0xfd, 0xe4, 0x01, // f32x4.add (228)
      0xfd, 0x0b, 0x02, 0x00, // v128.store align=2 offset=0
      0x0b, // end
    ];
    const simdWasm = new Uint8Array([
      0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
      // Type section: (func (param i32 i32 i32 i32))
      0x01, 0x08, 0x01, 0x60, 0x04, 0x7f, 0x7f, 0x7f, 0x7f, 0x00,
      // Function section: func 0 -> type 0
      0x03, 0x02, 0x01, 0x00,
      // Memory section: 1 page
      0x05, 0x03, 0x01, 0x00, 0x01,
      // Export section: "memory" (mem 0), "fma" (func 0)
      0x07, 0x10, 0x02,
      0x06, 0x6d, 0x65, 0x6d, 0x6f, 0x72, 0x79, 0x02, 0x00,
      0x03, 0x66, 0x6d, 0x61, 0x00, 0x00,
      // Code section
      0x0a, body.length + 2, 0x01, body.length, ...body,
    ]);
    assert.ok(WebAssembly.validate(simdWasm), 'Input SIMD128 fixture must validate');

    const hasRelaxedMadd = (bytes) => {
      for (let i = 0; i + 2 < bytes.length; i++) {
        if (bytes[i] === 0xfd && bytes[i + 1] === 0x85 && bytes[i + 2] === 0x02) return true;
      }
      return false;
    };

    const runFma = async (wasmBytes) => {
      const { instance } = await WebAssembly.instantiate(wasmBytes, {});
      const f32 = new Float32Array(instance.exports.memory.buffer);
      f32.set([2, 3, 4, 5], 4); // a at byte 16
      f32.set([10, 20, 30, 40], 8); // b at byte 32
      f32.set([1, 2, 3, 4], 12); // c at byte 48
      instance.exports.fma(0, 16, 32, 48);
      return Array.from(f32.subarray(0, 4));
    };

    const standardRes = opt.optimize(simdWasm, { level: 'O3' });
    assert.ok(WebAssembly.validate(standardRes.bytes), 'Standard -O3 SIMD output must validate');
    assert.equal(
      hasRelaxedMadd(standardRes.bytes),
      false,
      'Must NOT emit f32x4.relaxed_madd when enableRelaxedSimd is false'
    );
    assert.deepEqual(await runFma(standardRes.bytes), [21, 62, 123, 204]);

    const relaxedRes = opt.optimize(simdWasm, { level: 'O3', enableRelaxedSimd: true });
    assert.ok(WebAssembly.validate(relaxedRes.bytes), 'Relaxed SIMD -O3 output must validate');
    assert.equal(
      hasRelaxedMadd(relaxedRes.bytes),
      true,
      'Must fuse f32x4.mul + f32x4.add into f32x4.relaxed_madd when enableRelaxedSimd: true'
    );
    assert.deepEqual(await runFma(relaxedRes.bytes), [21, 62, 123, 204]);

    // Verify npx CLI --enable-relaxed-simd SHA-256 parity with SDK (and native CLI if present)
    const workDir = mkdtempSync(join(tmpdir(), 'bwo-rsimd-cli-'));
    try {
      const inPath = join(workDir, 'fma.wasm');
      const npxOut = join(workDir, 'fma.npx.wasm');
      writeFileSync(inPath, simdWasm);
      execFileSync(process.execPath, [
        binCliPath,
        inPath,
        '-O3',
        '--enable-relaxed-simd',
        '-o',
        npxOut,
      ]);
      const npxBytes = new Uint8Array(readFileSync(npxOut));
      assert.equal(
        sha256(npxBytes),
        sha256(relaxedRes.bytes),
        'npx CLI --enable-relaxed-simd must be SHA-256 identical to SDK enableRelaxedSimd'
      );
      if (existsSync(distCliPath)) {
        const nativeOut = join(workDir, 'fma.native.wasm');
        execFileSync(distCliPath, [
          inPath,
          '-O3',
          '--enable-relaxed-simd',
          '-o',
          nativeOut,
        ]);
        const nativeBytes = new Uint8Array(readFileSync(nativeOut));
        assert.equal(
          sha256(npxBytes),
          sha256(nativeBytes),
          'npx CLI --enable-relaxed-simd must be SHA-256 identical to native CLI'
        );
      }
    } finally {
      rmSync(workDir, { recursive: true, force: true });
    }
  });

  await test('supports reset() and dispose() lifecycle', async () => {
    const lifeOpt = await createOptimizer(optimizerWasmBytes);
    const beforeInst = lifeOpt._instance;
    lifeOpt.reset();
    assert.notEqual(lifeOpt._instance, beforeInst, 'reset() must create a fresh Wasm instance');
    const ok = lifeOpt.optimize(sampleWasm, { level: 'O1' });
    assert.ok(WebAssembly.validate(ok.bytes));
    lifeOpt.dispose();
    assert.throws(
      () => lifeOpt.optimize(sampleWasm, { level: 'O1' }),
      (err) => err instanceof BloodyWasmOptimizerError && /disposed/i.test(err.message)
    );
  });

  await test('validates option type checking', async () => {
    assert.throws(() => opt.optimize(sampleWasm, { level: 'O9' }), TypeError);
    assert.throws(() => opt.optimize('not-bytes'), TypeError);
  });

  console.log(`\nALL ${passed} SDK TESTS PASSED.`);
}

main().catch((err) => {
  console.error('\nSDK TEST FAILURE:', err);
  process.exit(1);
});
