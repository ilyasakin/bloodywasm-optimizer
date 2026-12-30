#!/usr/bin/env node
/**
 * Zero-install `npx bloodywasm-optimizer` CLI powered by `bloodywasm-optimizer.wasm`
 * (pure Blood, caps: [], 0 unsafe, 0 Wasm host imports).
 *
 * 100% wasm-opt-compatible flags and SHA-256 bit-identical output to the native CLI.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createOptimizer, BloodyWasmOptimizerError, unpackWire } from './index.mjs';

const CLI_VERSION = '2.0.0';

function printUsage() {
  process.stdout.write(
    `bloodywasm-optimizer ${CLI_VERSION} — pure-Blood deterministic WebAssembly binary optimizer (Wasm CLI)\n` +
      `\n` +
      `USAGE:\n` +
      `  bloodywasm-optimizer [OPTIONS] <input.wasm> -o <output.wasm>\n` +
      `  bloodywasm-optimizer --inspect [--json|--wat] <input.wasm>\n` +
      `\n` +
      `OPTIMIZATION LEVELS:\n` +
      `  -O0                         Canonical minimal-LEB128 re-encode only\n` +
      `  -O1                         Fast local & function-body optimizations\n` +
      `  -O, -O2                     Default balanced speed & size optimizations\n` +
      `  -O3                         Aggressive speed & inlining optimizations\n` +
      `  -Os                         Optimize for size (strips debug & producers)\n` +
      `  -Oz                         Optimize aggressively for smallest size\n` +
      `  --converge                  Repeat optimization pipeline until fixed point\n` +
      `\n` +
      `OPTIONS:\n` +
      `  -o, --output <file.wasm>    Output Wasm path (use '-' for stdout)\n` +
      `  --strip-debug               Strip name & DWARF/debug custom sections\n` +
      `  --keep-debug                Preserve debug sections even under -Os/-Oz\n` +
      `  --strip-producers           Strip producers custom section\n` +
      `  --strip-target-features     Strip target_features custom section\n` +
      `  --optimize-for-wire         Aggressive Brotli/gzip wire-size clustering\n` +
      `  --enable-tail-call          Enable Wasm 2.0 tail-call lowering (return_call)\n` +
      `  --enable-relaxed-simd       Opt-in Relaxed SIMD FMA & swizzle lowering\n` +
      `  --traps-never-happen, --assume-no-traps\n` +
      `                              Opt-in aggressive speed mode assuming traps never fire\n` +
      `  --pgo-instrument            Emit zero-import Auto-PGO instrumented .wasm\n` +
      `  --pgo-use <profile.bwo-pgo> Optimize using a collected .bwo-pgo runtime profile\n` +
      `  --pack-wire                 Losslessly pack .wasm into BWASM v1 columnar wire format\n` +
      `  --unpack-wire               Losslessly unpack BWASM v1 wire container back to .wasm\n` +
      `  --enable-simd, --enable-bulk-memory, --enable-sign-ext,\n` +
      `  --enable-nontrapping-float-to-int, --enable-multivalue,\n` +
      `  --enable-reference-types, --enable-mutable-globals, --all-features\n` +
      `                              Accepted for wasm-opt compatibility\n` +
      `  --print-passes              Print pass-by-pass byte deltas\n` +
      `  --stats                     Print concise optimization summary\n` +
      `  --json                      Print structured JSON report\n` +
      `  --inspect                   Inspect module structure without optimizing\n` +
      `  --wat, --emit-wat           Print WAT disassembly preview\n` +
      `  -V, --version               Print version and exit\n` +
      `  -h, --help                  Show this help and exit\n`
  );
}

function parseArgs(argv) {
  const opts = {
    inputPath: null,
    outputPath: null,
    level: 'O2',
    converge: false,
    stripDebug: undefined,
    stripProducers: undefined,
    stripTargetFeatures: false,
    optimizeForWire: false,
    enableTailCall: false,
    enableRelaxedSimd: false,
    trapsNeverHappen: false,
    pgoInstrument: false,
    pgoUsePath: null,
    packWire: false,
    unpackWire: false,
    hasExplicitOpt: false,
    printPasses: false,
    showStats: false,
    jsonOutput: false,
    inspectOnly: false,
    emitWat: false,
    showHelp: false,
    showVersion: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h' || a === '--help') {
      opts.showHelp = true;
      return opts;
    } else if (a === '-V' || a === '--version') {
      opts.showVersion = true;
      return opts;
    } else if (a === '-O0') {
      opts.level = 'O0';
      opts.hasExplicitOpt = true;
    } else if (a === '-O1') {
      opts.level = 'O1';
      opts.hasExplicitOpt = true;
    } else if (a === '-O2' || a === '-O') {
      opts.level = 'O2';
      opts.hasExplicitOpt = true;
    } else if (a === '-O3') {
      opts.level = 'O3';
      opts.hasExplicitOpt = true;
    } else if (a === '-Os') {
      opts.level = 'Os';
      opts.hasExplicitOpt = true;
    } else if (a === '-Oz') {
      opts.level = 'Oz';
      opts.hasExplicitOpt = true;
    } else if (a === '--converge') {
      opts.converge = true;
      opts.hasExplicitOpt = true;
    } else if (a === '--strip-debug' || a === '-g0') {
      opts.stripDebug = true;
      opts.hasExplicitOpt = true;
    } else if (a === '--keep-debug' || a === '-g') {
      opts.stripDebug = false;
      opts.hasExplicitOpt = true;
    } else if (a === '--strip-producers') {
      opts.stripProducers = true;
      opts.hasExplicitOpt = true;
    } else if (a === '--strip-target-features') {
      opts.stripTargetFeatures = true;
      opts.hasExplicitOpt = true;
    } else if (a === '--optimize-for-wire') {
      opts.optimizeForWire = true;
      opts.hasExplicitOpt = true;
    } else if (a === '--enable-tail-call') {
      opts.enableTailCall = true;
      opts.hasExplicitOpt = true;
    } else if (a === '--enable-relaxed-simd') {
      opts.enableRelaxedSimd = true;
      opts.hasExplicitOpt = true;
    } else if (a === '--traps-never-happen' || a === '--assume-no-traps') {
      opts.trapsNeverHappen = true;
      opts.hasExplicitOpt = true;
    } else if (a === '--pgo-instrument') {
      opts.pgoInstrument = true;
      opts.hasExplicitOpt = true;
    } else if (a === '--pgo-use') {
      if (i + 1 >= argv.length) {
        throw new Error(`missing profile path after '${a}'`);
      }
      opts.pgoUsePath = argv[++i];
      opts.hasExplicitOpt = true;
    } else if (a.startsWith('--pgo-use=')) {
      opts.pgoUsePath = a.slice('--pgo-use='.length);
      opts.hasExplicitOpt = true;
    } else if (a === '--pack-wire') {
      opts.packWire = true;
    } else if (a === '--unpack-wire') {
      opts.unpackWire = true;
    } else if (a === '--print-passes') {
      opts.printPasses = true;
    } else if (a === '--stats') {
      opts.showStats = true;
    } else if (a === '--json') {
      opts.jsonOutput = true;
    } else if (a === '--inspect') {
      opts.inspectOnly = true;
    } else if (a === '--wat' || a === '--emit-wat') {
      opts.emitWat = true;
    } else if (a === '-o' || a === '--output') {
      if (i + 1 >= argv.length) {
        throw new Error(`missing path after '${a}'`);
      }
      opts.outputPath = argv[++i];
    } else if (a.startsWith('--output=')) {
      opts.outputPath = a.slice('--output='.length);
    } else if (
      a === '--all-features' ||
      a === '--mvp-features' ||
      a.startsWith('--enable-') ||
      a.startsWith('--disable-')
    ) {
      // Accepted for wasm-opt compatibility
    } else if (a === '-') {
      if (opts.inputPath !== null) {
        throw new Error(`unexpected extra positional argument '${a}'`);
      }
      opts.inputPath = '-';
    } else if (a.startsWith('-')) {
      throw new Error(`unknown option '${a}'`);
    } else {
      if (opts.inputPath !== null) {
        throw new Error(`unexpected extra positional argument '${a}'`);
      }
      opts.inputPath = a;
    }
  }

  return opts;
}

function readInputBytes(inputPath) {
  if (inputPath === '-') {
    const chunks = [];
    const buf = readFileSync(0);
    chunks.push(buf);
    const merged = Buffer.concat(chunks);
    return new Uint8Array(merged.buffer, merged.byteOffset, merged.byteLength);
  }
  const buf = readFileSync(inputPath);
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

function formatPassesTable(report) {
  const lines = [];
  let header = `Passes (level=-${report.level}`;
  if (report.converge) {
    header += `, converge, iters=${report.iterations}`;
  }
  header += '):';
  lines.push(header);
  for (const p of report.passes) {
    const sign = p.deltaBytes > 0 ? `+${p.deltaBytes}` : String(p.deltaBytes);
    lines.push(`  ${p.name}: ${p.beforeBytes} -> ${p.afterBytes} (${sign} B)`);
  }
  return `${lines.join('\n')}\n`;
}

function formatStatsSummary(result) {
  const r = result.report;
  const savedPct =
    result.originalSize > 0
      ? ((result.originalSize - result.optimizedSize) / result.originalSize) * 100
      : 0;
  const pctStr = savedPct >= 0 ? `-${savedPct.toFixed(2)}%` : `+${Math.abs(savedPct).toFixed(2)}%`;
  const funcsPart =
    r.funcsBefore !== undefined && r.funcsAfter !== undefined
      ? `, funcs ${r.funcsBefore} -> ${r.funcsAfter}`
      : '';
  const instrsPart =
    r.instrsBefore !== undefined && r.instrsAfter !== undefined
      ? `, instrs ${r.instrsBefore} -> ${r.instrsAfter}`
      : '';
  const convPart = r.converge ? ' --converge' : '';
  return (
    `bloodywasm-optimizer -${r.level}${convPart}: ` +
    `${result.originalSize} B -> ${result.optimizedSize} B ` +
    `(${pctStr}${funcsPart}${instrsPart}, ${result.elapsedMs.toFixed(2)} ms)\n`
  );
}

async function main() {
  const argv = process.argv.slice(2);
  if (argv.length === 0) {
    printUsage();
    process.exit(2);
  }

  let cli;
  try {
    cli = parseArgs(argv);
  } catch (err) {
    process.stderr.write(`bloodywasm-optimizer: error: ${err.message}\n`);
    process.exit(2);
  }

  if (cli.showVersion) {
    process.stdout.write(`bloodywasm-optimizer ${CLI_VERSION}\n`);
    process.exit(0);
  }
  if (cli.showHelp) {
    printUsage();
    process.exit(0);
  }

  if (cli.packWire && cli.unpackWire) {
    process.stderr.write(
      `bloodywasm-optimizer: error: cannot combine '--pack-wire' and '--unpack-wire'\n`
    );
    process.exit(2);
  }

  if (!cli.inputPath) {
    process.stderr.write(
      `bloodywasm-optimizer: error: missing <input.wasm> (or '-' for stdin)\n`
    );
    process.exit(2);
  }

  let inputBytes;
  try {
    inputBytes = readInputBytes(cli.inputPath);
  } catch (err) {
    process.stderr.write(
      `bloodywasm-optimizer: error: failed to read input '${cli.inputPath}': ${err.message}\n`
    );
    process.exit(1);
  }

  if (inputBytes.byteLength === 0) {
    process.stderr.write(`bloodywasm-optimizer: error: input Wasm is empty\n`);
    process.exit(1);
  }

  if (cli.unpackWire) {
    const unpacked = unpackWire(inputBytes);
    if (cli.outputPath !== null) {
      if (cli.outputPath === '-') {
        process.stdout.write(unpacked);
      } else {
        writeFileSync(cli.outputPath, unpacked);
      }
    }
    if (cli.showStats) {
      const out = cli.outputPath === '-' ? process.stderr : process.stdout;
      out.write(
        `bloodywasm-optimizer --unpack-wire: ${inputBytes.byteLength} B -> ${unpacked.byteLength} B\n`
      );
    }
    return;
  }

  let pgoProfileBytes;
  if (cli.pgoUsePath !== null) {
    try {
      const pbuf = readFileSync(cli.pgoUsePath);
      pgoProfileBytes = new Uint8Array(pbuf.buffer, pbuf.byteOffset, pbuf.byteLength);
    } catch (err) {
      process.stderr.write(
        `bloodywasm-optimizer: error: failed to read PGO profile '${cli.pgoUsePath}': ${err.message}\n`
      );
      process.exit(1);
    }
  }

  const optimizer = await createOptimizer();
  try {
    if (cli.inspectOnly) {
      const info = optimizer.inspect(inputBytes, { emitWat: cli.emitWat });
      if (cli.jsonOutput || !cli.emitWat) {
        process.stdout.write(`${JSON.stringify(info.raw ?? info)}\n`);
      } else {
        process.stdout.write(`${info.wat ?? ''}\n`);
      }
      return;
    }

    if (cli.packWire && !cli.hasExplicitOpt) {
      const packed = optimizer.packWire(inputBytes);
      if (cli.outputPath !== null) {
        if (cli.outputPath === '-') {
          process.stdout.write(packed);
        } else {
          writeFileSync(cli.outputPath, packed);
        }
      }
      if (cli.showStats) {
        const out = cli.outputPath === '-' ? process.stderr : process.stdout;
        out.write(
          `bloodywasm-optimizer --pack-wire: ${inputBytes.byteLength} B -> ${packed.byteLength} B\n`
        );
      }
      return;
    }

    const result = optimizer.optimize(inputBytes, {
      level: cli.level,
      converge: cli.converge,
      ...(cli.stripDebug !== undefined ? { stripDebug: cli.stripDebug } : {}),
      ...(cli.stripProducers !== undefined ? { stripProducers: cli.stripProducers } : {}),
      stripTargetFeatures: cli.stripTargetFeatures,
      optimizeForWire: cli.optimizeForWire,
      enableTailCall: cli.enableTailCall,
      enableRelaxedSimd: cli.enableRelaxedSimd,
      trapsNeverHappen: cli.trapsNeverHappen,
      pgoInstrument: cli.pgoInstrument,
      ...(pgoProfileBytes !== undefined ? { pgoProfile: pgoProfileBytes } : {}),
      emitWat: cli.emitWat,
    });

    const finalBytes = cli.packWire ? optimizer.packWire(result.bytes) : result.bytes;

    let wroteBinaryToStdout = false;
    if (cli.outputPath !== null) {
      if (cli.outputPath === '-') {
        wroteBinaryToStdout = true;
        process.stdout.write(finalBytes);
      } else {
        writeFileSync(cli.outputPath, finalBytes);
      }
    }

    const textOut = wroteBinaryToStdout ? process.stderr : process.stdout;

    if (cli.emitWat && !cli.jsonOutput) {
      textOut.write(`${result.wat ?? ''}\n`);
    }
    if (cli.printPasses && !cli.jsonOutput) {
      textOut.write(formatPassesTable(result.report));
    }
    if (cli.showStats && !cli.jsonOutput) {
      textOut.write(formatStatsSummary(result));
    }
    if (cli.jsonOutput) {
      textOut.write(`${JSON.stringify(result.report.raw ?? result.report)}\n`);
    }
  } finally {
    optimizer.dispose();
  }
}

main().catch((err) => {
  const msg =
    err instanceof BloodyWasmOptimizerError ? err.message : err?.message ?? String(err);
  process.stderr.write(`bloodywasm-optimizer: error: ${msg}\n`);
  process.exit(1);
});
