# Security Policy

## Scope & Architecture

`bloodywasm-optimizer` compiles its WebAssembly binary decoder, flat-arena IR, optimization passes, `.bwasm` wire codec, WAT disassembler, and binary encoder (`core/` and `wasm/`) in pure Blood with:

- **`caps: []` (Zero Capabilities):** Compile-time verified zero host syscalls in `core/` and `wasm/`. The optimizer has no network, filesystem, process, clock, or environment capabilities.
- **Zero `unsafe`:** No `unsafe` blocks and no `std.Unsafe` usage anywhere in `core/` or `wasm/`.
- **Zero-Import WebAssembly:** `bloodywasm-optimizer.wasm` compiles with `WebAssembly.Module.imports(mod).length === 0` — it cannot access browser DOM, `fetch`, `fs`, or any host API, making it safe to run on untrusted `.wasm` inputs in browsers, edge workers, and server sandboxes.
- **Iterative Execution:** Decoding, passes, and encoding use explicit heap stacks rather than deep call-stack recursion, preventing stack overflows on deeply nested WebAssembly control flow within a 4 MiB Wasm stack.
- **Deterministic Output:** Optimizing identical input with identical options produces byte-for-byte identical output across the Native CLI, WebAssembly build, and all language SDKs, with no timestamps, random IDs, or host metadata leaks.

## Soundness & Opt-In Flags

- **Default modes (`-O0`–`-Oz`, `--converge`, `--optimize-for-wire`, `--pack-wire`, `--pgo-use`)** preserve WebAssembly trap behavior (out-of-bounds memory access, integer division by zero/overflow, `unreachable`) and IEEE-754 floating-point semantics.
- **`--traps-never-happen` (`--assume-no-traps`)** is strictly opt-in and assumes the input module never triggers runtime traps on reachable paths. Enabling it may remove bounds checks or other trapping guards; do not enable it on untrusted code or modules that rely on traps for safety.
- **`--enable-relaxed-simd`** is strictly opt-in and lowers eligible vector operations to WebAssembly Relaxed SIMD instructions (`relaxed_madd`, `relaxed_min`/`max`, `relaxed_swizzle`), whose rounding and edge-case behavior can vary across CPU architectures.

> **Pre-alpha notice:** Blood (`blood-lang.org`) is an early pre-alpha compiler whose ownership checker and toolchain are still evolving. Review upstream [Blood security notes](https://github.com/anomalyco/blood/blob/dev/.github/SECURITY.md).

## Reporting a Vulnerability

1. **Preferred:** Open a private report via GitHub Security Advisories on [`ilyasakin/bloodywasm-optimizer`](https://github.com/ilyasakin/bloodywasm-optimizer/security/advisories/new).
2. **Email:** Send details and a minimal reproduction (including input `.wasm` and flags) to `me@ilyasakin.dev`.
