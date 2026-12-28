#!/usr/bin/env sh
set -eu

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
export PATH="$HOME/.blood/bin:$PATH"

RELEASE=1
SKIP_CLI=0
SKIP_WASM=0
MAX_WASM_BYTES=1048576

usage() {
  cat <<'EOF'
Usage: ./scripts/build.sh [options]

Options:
  --release    Build optimized release artifacts (default: native --opt 3 --lto full, Wasm --opt z --lto full)
  --dev        Build fast unoptimized debug artifacts (skips sub-1MB size gate)
  --wasm-only  Build only zero-import Wasm module (skip native CLI)
  --cli-only   Build only native CLI binary (skip Wasm)
  -h, --help   Show this help
EOF
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --release)
      RELEASE=1
      ;;
    --dev|--debug)
      RELEASE=0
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
  if [ "$RELEASE" -eq 1 ]; then
    echo "Building zero-import Wasm (release, --opt z --lto full) -> dist/bloodywasm-optimizer.wasm"
    BLOOD_WASM_LD="$ROOT/scripts/wasm-ld" blood build bloodywasm_opt.wasm \
      --target wasm32-unknown-unknown --emit cdylib --release --opt z --lto full \
      -o dist/bloodywasm-optimizer.wasm
  else
    echo "Building zero-import Wasm (dev) -> dist/bloodywasm-optimizer.wasm"
    BLOOD_WASM_LD="$ROOT/scripts/wasm-ld" blood build bloodywasm_opt.wasm \
      --target wasm32-unknown-unknown --emit cdylib \
      -o dist/bloodywasm-optimizer.wasm
  fi

  # Verify Wasm binary validity, 0 host imports, and sub-1MB size gate (in release mode)
  if ! command -v node >/dev/null 2>&1; then
    echo "FAIL: node is required to verify zero host imports on dist/bloodywasm-optimizer.wasm" >&2
    exit 1
  fi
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
      console.error(`FAIL: dist/bloodywasm-optimizer.wasm is ${bytes.length} bytes (>= ${maxBytes} byte sub-1MB limit)`);
      process.exit(1);
    }
    console.log(`OK: dist/bloodywasm-optimizer.wasm verified (0 host imports, ${exports.length} exports, ${bytes.length} bytes / ${(bytes.length / 1024).toFixed(1)} KiB)`);
  ' "$RELEASE" "$MAX_WASM_BYTES"

  if command -v wasm-tools >/dev/null 2>&1; then
    wasm-tools validate dist/bloodywasm-optimizer.wasm
    echo "OK: wasm-tools validate dist/bloodywasm-optimizer.wasm passed"
  fi

  cp dist/bloodywasm-optimizer.wasm web/bloodywasm-optimizer.wasm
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
