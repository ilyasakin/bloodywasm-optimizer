#!/usr/bin/env node
/**
 * Track A (--optimize-for-wire pure .wasm) & Track B (.bwasm BWASM\x01 16-stream
 * columnar wire codec) compression benchmark + 3-way SHA-256 bit-exactness verifier
 * (Native CLI === Wasm SDK === Standalone Pure-JS unpackWire) across all 6 real Blood
 * binaries + W3C WebAssembly 1.0 spec corpus.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, constants as zlibConstants, gzipSync } from 'node:zlib';
import { createOptimizer } from '../sdk/js/index.mjs';
import { isWireWasm, unpackWire } from '../sdk/js/unpack.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '..');
const cliBin = join(repoRoot, 'dist', 'bloodywasm-optimizer');

const CORPUS = [
  { name: 'bloodpsx.wasm', path: '/Users/ilyasakin/development/bloodpsx/dist/bloodpsx.wasm' },
  { name: 'blooddoom.wasm', path: '/Users/ilyasakin/development/blooddoom/dist/blooddoom.wasm' },
  { name: 'bloodquake.wasm', path: '/Users/ilyasakin/development/bloodquake/dist/bloodquake.wasm' },
  { name: 'bloodywasm.wasm', path: '/Users/ilyasakin/development/bloodywasm/dist/bloodywasm.wasm' },
  { name: 'bloodpdf.wasm', path: '/Users/ilyasakin/development/bloodpdf/dist/bloodpdf.wasm' },
  { name: 'bloodkit.wasm', path: '/Users/ilyasakin/development/bloodkit/dist/bloodkit.wasm' },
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

const sha256 = (b) => createHash('sha256').update(b).digest('hex');
const br11 = (b) =>
  brotliCompressSync(b, { params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 11 } }).length;
const gz9 = (b) => gzipSync(b, { level: 9 }).length;
const fmt = (n) => n.toLocaleString('en-US');
const pct = (a, b) => `${(((a - b) / b) * 100).toFixed(2)}%`;

function median(arr) {
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

const tmp = mkdtempSync(join(tmpdir(), 'bwo-wire-bench-'));
const opt = await createOptimizer(join(repoRoot, 'dist', 'bloodywasm-optimizer.wasm'));

try {
  let totBinBr = 0, totBinGz = 0;
  let totOzBr = 0, totOzGz = 0;
  let totWireBr = 0, totWireGz = 0;
  let totBwasmBr = 0, totBwasmGz = 0;
  let minUnpack = Infinity, maxUnpack = 0;

  console.log('| Binary | Binaryen `-Oz` (Br11 / Gz9) | BWO `-Oz` (Br11 / Gz9) | **Track A `--optimize-for-wire`** (Br11 / Gz9) | **Track B `.bwasm`** (Br11 / Gz9) | `.bwasm` vs Bin (Br11 / Gz9) | JS Unpack | Bit-Exact |');
  console.log('| --- | ---: | ---: | ---: | ---: | ---: | ---: | :---: |');

  for (const item of CORPUS) {
    const binOut = join(tmp, `${item.name}.bin.wasm`);
    const ozOut = join(tmp, `${item.name}.oz.wasm`);
    const wireOut = join(tmp, `${item.name}.wire.wasm`);
    const bwasmOut = join(tmp, `${item.name}.wire.bwasm`);
    const cliUnpackOut = join(tmp, `${item.name}.cli-unpacked.wasm`);

    execFileSync('wasm-opt', [item.path, '-Oz', '--converge', ...BINARYEN_FEATURES, '-o', binOut]);
    execFileSync(cliBin, [item.path, '-Oz', '--converge', '-o', ozOut]);
    execFileSync(cliBin, [item.path, '-Oz', '--converge', '--optimize-for-wire', '-o', wireOut]);
    execFileSync(cliBin, [wireOut, '--pack-wire', '-o', bwasmOut]);
    execFileSync(cliBin, [bwasmOut, '--unpack-wire', '-o', cliUnpackOut]);

    const binBytes = readFileSync(binOut);
    const ozBytes = readFileSync(ozOut);
    const wireBytes = readFileSync(wireOut);
    const bwasmBytes = readFileSync(bwasmOut);
    const cliUnpacked = readFileSync(cliUnpackOut);

    // 3-way SHA-256 bit-exact verification: Native CLI === Wasm SDK === Pure-JS unpackWire
    assert.equal(isWireWasm(bwasmBytes), true);
    const wasmPacked = opt.packWire(wireBytes);
    assert.equal(sha256(wasmPacked), sha256(bwasmBytes), `${item.name} packWire CLI !== Wasm`);
    const wasmUnpacked = opt.unpackWireWasm(bwasmBytes);
    assert.equal(sha256(cliUnpacked), sha256(wireBytes), `${item.name} CLI unpack mismatch`);
    assert.equal(sha256(wasmUnpacked), sha256(wireBytes), `${item.name} Wasm unpack mismatch`);

    // Warmup + median of 5 pure-JS unpack timing
    let jsUnpacked = unpackWire(bwasmBytes);
    assert.equal(sha256(jsUnpacked), sha256(wireBytes), `${item.name} JS unpack mismatch`);
    const times = [];
    for (let r = 0; r < 5; r++) {
      const t0 = performance.now();
      jsUnpacked = unpackWire(bwasmBytes);
      times.push(performance.now() - t0);
    }
    const jsMs = median(times);
    minUnpack = Math.min(minUnpack, jsMs);
    maxUnpack = Math.max(maxUnpack, jsMs);

    const bBr = br11(binBytes), bGz = gz9(binBytes);
    const oBr = br11(ozBytes), oGz = gz9(ozBytes);
    const wBr = br11(wireBytes), wGz = gz9(wireBytes);
    const kBr = br11(bwasmBytes), kGz = gz9(bwasmBytes);

    totBinBr += bBr; totBinGz += bGz;
    totOzBr += oBr; totOzGz += oGz;
    totWireBr += wBr; totWireGz += wGz;
    totBwasmBr += kBr; totBwasmGz += kGz;

    console.log(
      `| \`${item.name}\` | ${fmt(bBr)} / ${fmt(bGz)} B | ${fmt(oBr)} / ${fmt(oGz)} B | **${fmt(wBr)} / ${fmt(wGz)} B** | **${fmt(kBr)} / ${fmt(kGz)} B** | **${pct(kBr, bBr)} / ${pct(kGz, bGz)}** | ${jsMs.toFixed(1)} ms | PASS |`
    );
  }

  const dWireBr = ((totWireBr - totBinBr) / 1000).toFixed(1);
  const dWireGz = ((totWireGz - totBinGz) / 1000).toFixed(1);
  const dBwasmBr = ((totBwasmBr - totBinBr) / 1000).toFixed(1);
  const dBwasmGz = ((totBwasmGz - totBinGz) / 1000).toFixed(1);
  console.log(
    `| **Total (6 binaries)** | **${fmt(totBinBr)} / ${fmt(totBinGz)} B** | **${fmt(totOzBr)} / ${fmt(totOzGz)} B** | **${fmt(totWireBr)} / ${fmt(totWireGz)} B** (\`${dWireBr} / ${dWireGz} KB\`) | **${fmt(totBwasmBr)} / ${fmt(totBwasmGz)} B** (\`${dBwasmBr} / ${dBwasmGz} KB\`) | **${pct(totBwasmBr, totBinBr)} / ${pct(totBwasmGz, totBinGz)}** | **${minUnpack.toFixed(1)}–${maxUnpack.toFixed(1)} ms** | **6/6 PASS** |`
  );

  // Also verify self-hosted bloodywasm-optimizer.wasm .bwasm sizes
  const selfWasm = readFileSync(join(repoRoot, 'dist', 'bloodywasm-optimizer.wasm'));
  const selfPacked = opt.packWire(selfWasm);
  assert.equal(sha256(unpackWire(selfPacked)), sha256(selfWasm));
  console.log(
    `\nSelf-hosted bloodywasm-optimizer.wasm: raw=${fmt(selfWasm.length)} B, br11=${fmt(br11(selfWasm))} B -> .bwasm br11=${fmt(br11(selfPacked))} B (${pct(br11(selfPacked), br11(selfWasm))}), gz9=${fmt(gz9(selfWasm))} B -> ${fmt(gz9(selfPacked))} B (${pct(gz9(selfPacked), gz9(selfWasm))})`
  );

  // W3C Wasm 1.0 Spec .bwasm 3-way SHA-256 bit-exactness check
  const specDir = '/Users/ilyasakin/development/bloodywasm/parity/spec/json';
  if (existsSync(specDir)) {
    const specFiles = readdirSync(specDir).filter((f) => f.endsWith('.wasm')).sort();
    let passed = 0;
    for (const f of specFiles) {
      const raw = readFileSync(join(specDir, f));
      if (!WebAssembly.validate(raw)) continue;
      const p = opt.packWire(raw);
      const u1 = opt.unpackWireWasm(p);
      const u2 = unpackWire(p);
      const h = sha256(raw);
      assert.equal(sha256(u1), h, `W3C spec Wasm unpack mismatch: ${f}`);
      assert.equal(sha256(u2), h, `W3C spec JS unpack mismatch: ${f}`);
      passed++;
    }
    console.log(`W3C Spec .bwasm 3-way bit-exact round-trip: ${passed}/${passed} valid modules PASS`);
  }
} finally {
  opt.dispose();
  rmSync(tmp, { recursive: true, force: true });
}
