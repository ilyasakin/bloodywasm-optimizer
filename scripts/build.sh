#!/usr/bin/env sh
set -eu

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
export PATH="$HOME/.blood/bin:$PATH"

RELEASE=1
SKIP_CLI=0
SKIP_WASM=0
SELF_OPT=1
MAX_WASM_BYTES=650000

usage() {
  cat <<'EOF'
Usage: ./scripts/build.sh [options]

Options:
  --release      Build optimized release artifacts + dogfood self-opt Wasm (default)
  --dev          Build fast unoptimized debug artifacts (skips self-opt & <650 KB size gate)
  --no-self-opt  Skip dogfood self-optimization of dist/bloodywasm-optimizer.wasm
  --wasm-only    Build only zero-import Wasm module (skip native CLI)
  --cli-only     Build only native CLI binary (skip Wasm)
  -h, --help     Show this help
EOF
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --release)
      RELEASE=1
      ;;
    --dev|--debug)
      RELEASE=0
      SELF_OPT=0
      ;;
    --no-self-opt)
      SELF_OPT=0
      ;;
    --wasm-only)
      SKIP_CLI=1
      ;;
    --cli-only)
      SKIP_WASM=1
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      usage >&2
      exit 2
      ;;
  esac
  shift
done

mkdir -p "$ROOT/dist" "$ROOT/web"
cd "$ROOT"

format_size_pair() {
  bytes="$1"
  awk -v b="$bytes" 'BEGIN { printf "%8d B (%6.1f KiB)", b, b / 1024.0 }'
}

report_artifact_sizes() {
  file="$1"
  raw="$(wc -c < "$file" | tr -d '[:space:]')"
  gz="$(gzip -9 -c "$file" | wc -c | tr -d '[:space:]')"
  raw_fmt="$(format_size_pair "$raw")"
  gz_fmt="$(format_size_pair "$gz")"
  if command -v brotli >/dev/null 2>&1; then
    br="$(brotli -Z -c "$file" | wc -c | tr -d '[:space:]')"
    br_fmt="$(format_size_pair "$br")"
  elif command -v node >/dev/null 2>&1; then
    br="$(node -e 'const fs=require("node:fs"),z=require("node:zlib");console.log(z.brotliCompressSync(fs.readFileSync(process.argv[1]),{params:{[z.constants.BROTLI_PARAM_QUALITY]:11}}).length);' "$file")"
    br_fmt="$(format_size_pair "$br")"
  else
    br_fmt="        n/a (no brotli)"
  fi
  printf "  %-32s  %s  %s  %s\n" "$file" "$raw_fmt" "$gz_fmt" "$br_fmt"
}

if [ "$SKIP_CLI" -eq 0 ]; then
  if [ "$RELEASE" -eq 1 ]; then
    echo "Building native CLI (release, --opt 3 --lto full) -> dist/bloodywasm-optimizer"
    blood build bloodywasm_opt.cli.main --release --opt 3 --lto full -o dist/bloodywasm-optimizer
  else
    echo "Building native CLI (dev) -> dist/bloodywasm-optimizer"
    blood build bloodywasm_opt.cli.main -o dist/bloodywasm-optimizer
  fi
fi

if [ "$SKIP_WASM" -eq 0 ]; then
  WASM_OUT="dist/bloodywasm-optimizer.wasm"
  if [ "$RELEASE" -eq 1 ]; then
    echo "Building zero-import Wasm (release, --opt z --lto full) -> $WASM_OUT"
    BLOOD_WASM_LD="$ROOT/scripts/wasm-ld" blood build bloodywasm_opt.wasm \
      --target wasm32-unknown-unknown --emit cdylib --release --opt z --lto full \
      -o "$WASM_OUT"
  else
    echo "Building zero-import Wasm (dev) -> $WASM_OUT"
    BLOOD_WASM_LD="$ROOT/scripts/wasm-ld" blood build bloodywasm_opt.wasm \
      --target wasm32-unknown-unknown --emit cdylib \
      -o "$WASM_OUT"
  fi

  if ! command -v node >/dev/null 2>&1; then
    echo "FAIL: node is required to verify zero host imports on $WASM_OUT" >&2
    exit 1
  fi

  RAW_WASM_BYTES="$(wc -c < "$WASM_OUT" | tr -d '[:space:]')"
  echo "Raw un-self-hosted Wasm size: $(format_size_pair "$RAW_WASM_BYTES")"

  # Dogfood Self-Optimization Step (-Oz --converge)
  if [ "$RELEASE" -eq 1 ] && [ "$SELF_OPT" -eq 1 ]; then
    SELFOPT_TMP="${WASM_OUT}.selfopt"
    rm -f "$SELFOPT_TMP"
    if [ -x "$ROOT/dist/bloodywasm-optimizer" ]; then
      echo "Dogfood self-optimizing $WASM_OUT via native CLI (-Oz --converge)..."
      "$ROOT/dist/bloodywasm-optimizer" "$WASM_OUT" -Oz --converge -o "$SELFOPT_TMP"
    else
      echo "Dogfood self-optimizing $WASM_OUT via Wasm self-hosting (-Oz --converge)..."
      node -e '
        const fs = require("node:fs");
        const raw = fs.readFileSync(process.argv[1]);
        const mod = new WebAssembly.Module(raw);
        if (WebAssembly.Module.imports(mod).length !== 0) {
          console.error("FAIL: raw Wasm has host imports");
          process.exit(1);
        }
        const inst = new WebAssembly.Instance(mod, {});
        const e = inst.exports;
        if (typeof e.__wasm_call_ctors === "function") e.__wasm_call_ctors();
        const h = e.create();
        const ptr = e.blood_alloc(raw.length, 16) >>> 0;
        new Uint8Array(e.memory.buffer, ptr, raw.length).set(raw);
        const rc = e.optimize_wasm(h, ptr, raw.length, 5 | 0x08);
        e.blood_free(ptr, raw.length);
        if (rc <= 0) { console.error("FAIL: self-opt returned", rc); process.exit(1); }
        const outPtr = e.blood_alloc(rc, 16) >>> 0;
        const n = e.copy_output(h, outPtr, rc);
        const out = new Uint8Array(e.memory.buffer, outPtr, n).slice();
        e.blood_free(outPtr, rc);
        e.free_output(h);
        e.destroy(h);
        fs.writeFileSync(process.argv[2], out);
      ' "$WASM_OUT" "$SELFOPT_TMP"
    fi

    if command -v wasm-tools >/dev/null 2>&1; then
      wasm-tools validate "$SELFOPT_TMP"
    fi

    # Verify 0 host imports + SHA-256 bit-identical determinism vs native CLI on self-check
    node -e '
      const fs = require("node:fs");
      const crypto = require("node:crypto");
      const { execFileSync } = require("node:child_process");
      const selfPath = process.argv[1];
      const cliPath = process.argv[2];
      const selfBytes = fs.readFileSync(selfPath);
      const mod = new WebAssembly.Module(selfBytes);
      const imports = WebAssembly.Module.imports(mod);
      if (imports.length !== 0) {
        console.error("FAIL: self-optimized Wasm has non-zero host imports:", imports);
        process.exit(1);
      }
      const inst = new WebAssembly.Instance(mod, {});
      const e = inst.exports;
      if (typeof e.__wasm_call_ctors === "function") e.__wasm_call_ctors();
      const h = e.create();
      if (h === 0n) { console.error("FAIL: self-optimized Wasm create() returned 0"); process.exit(1); }
      const ptr = e.blood_alloc(selfBytes.length, 16) >>> 0;
      new Uint8Array(e.memory.buffer, ptr, selfBytes.length).set(selfBytes);
      const rc = e.optimize_wasm(h, ptr, selfBytes.length, 5);
      e.blood_free(ptr, selfBytes.length);
      if (rc <= 0) { console.error("FAIL: self-check optimize_wasm returned", rc); process.exit(1); }
      const outPtr = e.blood_alloc(rc, 16) >>> 0;
      const n = e.copy_output(h, outPtr, rc);
      const wasmOut = new Uint8Array(e.memory.buffer, outPtr, n).slice();
      e.blood_free(outPtr, rc);
      e.free_output(h);
      e.destroy(h);
      if (!WebAssembly.validate(wasmOut)) {
        console.error("FAIL: self-check output failed WebAssembly.validate");
        process.exit(1);
      }
      if (cliPath && fs.existsSync(cliPath)) {
        const tmpCli = selfPath + ".clicheck";
        execFileSync(cliPath, [selfPath, "-Oz", "-o", tmpCli]);
        const cliOut = fs.readFileSync(tmpCli);
        fs.rmSync(tmpCli, { force: true });
        const shaWasm = crypto.createHash("sha256").update(wasmOut).digest("hex");
        const shaCli = crypto.createHash("sha256").update(cliOut).digest("hex");
        if (shaWasm !== shaCli) {
          console.error(`FAIL: self-check SHA-256 mismatch (CLI ${shaCli} !== Wasm ${shaWasm})`);
          process.exit(1);
        }
        console.log(`OK: dogfood self-check verified (0 host imports, CLI===Wasm SHA-256 ${shaWasm.slice(0, 12)}...)`);
      } else {
        console.log("OK: dogfood self-check verified (0 host imports, Gen-2 WebAssembly.validate PASS)");
      }
    ' "$SELFOPT_TMP" "$ROOT/dist/bloodywasm-optimizer"

    mv "$SELFOPT_TMP" "$WASM_OUT"
    SELFOPT_BYTES="$(wc -c < "$WASM_OUT" | tr -d '[:space:]')"
    SAVED_BYTES=$((RAW_WASM_BYTES - SELFOPT_BYTES))
    echo "Dogfood self-opt: ${RAW_WASM_BYTES} B -> ${SELFOPT_BYTES} B (-${SAVED_BYTES} B saved)"
  fi

  # Verify Wasm binary validity, 0 host imports, and <650 KB size gate (in release mode)
  node -e '
    const fs = require("node:fs");
    const release = process.argv[1] === "1";
    const maxBytes = Number(process.argv[2]);
    const bytes = fs.readFileSync("dist/bloodywasm-optimizer.wasm");
    const mod = new WebAssembly.Module(bytes);
    const imports = WebAssembly.Module.imports(mod);
    const exports = WebAssembly.Module.exports(mod);
    if (imports.length !== 0) {
      console.error("FAIL: dist/bloodywasm-optimizer.wasm has non-zero host imports:", imports);
      process.exit(1);
    }
    if (release && bytes.length >= maxBytes) {
      console.error(`FAIL: dist/bloodywasm-optimizer.wasm is ${bytes.length} bytes (>= ${maxBytes} byte 650 KB budget)`);
      process.exit(1);
    }
    console.log(`OK: dist/bloodywasm-optimizer.wasm verified (0 host imports, ${exports.length} exports, ${bytes.length} bytes / ${(bytes.length / 1024).toFixed(1)} KiB)`);
  ' "$RELEASE" "$MAX_WASM_BYTES"

  if command -v wasm-tools >/dev/null 2>&1; then
    wasm-tools validate "$WASM_OUT"
    echo "OK: wasm-tools validate $WASM_OUT passed"
  fi

  cp "$WASM_OUT" web/bloodywasm-optimizer.wasm
fi

echo ""
if [ "$RELEASE" -eq 1 ]; then
  echo "Release artifact sizes:"
  printf "  %-32s  %-23s  %-23s  %-23s\n" "Artifact" "Raw" "gzip -9" "brotli -11"
  printf "  %-32s  %-23s  %-23s  %-23s\n" "--------------------------------" "-----------------------" "-----------------------" "-----------------------"
  if [ "$SKIP_CLI" -eq 0 ] && [ -f dist/bloodywasm-optimizer ]; then
    report_artifact_sizes "dist/bloodywasm-optimizer"
  fi
  if [ "$SKIP_WASM" -eq 0 ] && [ -f dist/bloodywasm-optimizer.wasm ]; then
    report_artifact_sizes "dist/bloodywasm-optimizer.wasm"
  fi
else
  if [ "$SKIP_CLI" -eq 0 ] && [ -f dist/bloodywasm-optimizer ]; then
    ls -lh dist/bloodywasm-optimizer
  fi
  if [ "$SKIP_WASM" -eq 0 ] && [ -f dist/bloodywasm-optimizer.wasm ]; then
    ls -lh dist/bloodywasm-optimizer.wasm web/bloodywasm-optimizer.wasm
  fi
fi
