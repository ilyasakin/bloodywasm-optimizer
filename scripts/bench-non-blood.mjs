#!/usr/bin/env node
/**
 * Non-Blood 3-Compiler Corpus Verification & Benchmark (`scripts/bench-non-blood.mjs`)
 *
 * Compiles 3 real freestanding Wasm32 workloads on the fly inside a temporary directory
 * (NEVER writes or commits `.wasm` binaries into the repo!):
 *   1. Rust (`rustc --target wasm32-unknown-unknown --crate-type cdylib -C opt-level=3`):
 *      LZ-style compressor/decompressor + CRC32 + token parser + fixed-point physics kernel
 *   2. C (`zig cc -target wasm32-freestanding -O3 -Wl,--no-entry -Wl,--export-all`):
 *      Software Z-buffered triangle rasterizer + 8x8 integer DCT + Sobel edge filter + CRC32
 *   3. Zig (`zig build-exe -target wasm32-freestanding -OReleaseFast -fno-entry --export=bench`):
 *      3D sphere raytracer (f32) + Shell/Insertion sort + ARX stream cipher
 *
 * For EVERY binary, verifies:
 *   - `wasm-tools validate` 100% PASS across `-Oz --converge`, `-O3`, and `-O3 --traps-never-happen`
 *   - 100% bit-exact return checksums in BOTH V8/Node `WebAssembly` AND `wasmtime` v52.0.0
 *   - Head-to-head size (raw + Brotli-11), compile speed, and V8/Wasmtime runtime speed vs Binaryen `wasm-opt 134`
 *
 * Usage:
 *   node scripts/bench-non-blood.mjs
 *   node scripts/bench-non-blood.mjs --markdown-out /tmp/non-blood.md --json-out /tmp/non-blood.json
 */
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, constants as zlibConstants } from 'node:zlib';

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
// 1. Rust Freestanding Wasm32 Workload: LZ/RLE + CRC32 + Tokenizer + Physics
// ============================================================================
const RUST_SRC = `
#![no_std]
#![no_main]

use core::panic::PanicInfo;

#[panic_handler]
fn panic(_info: &PanicInfo) -> ! {
    core::arch::wasm32::unreachable()
}

static mut SRC_BUF: [u8; 16384] = [0; 16384];
static mut CMP_BUF: [u8; 24576] = [0; 24576];
static mut DEC_BUF: [u8; 16384] = [0; 16384];
static mut HASH_TAB: [u16; 2048] = [0; 2048];
static mut BODIES: [[i32; 4]; 64] = [[0; 4]; 64];

#[inline(never)]
fn crc32_slice(data: &[u8]) -> u32 {
    let mut crc: u32 = 0xFFFF_FFFF;
    let mut i = 0;
    while i < data.len() {
        crc ^= data[i] as u32;
        let mut b = 0;
        while b < 8 {
            let mask = (crc & 1).wrapping_neg();
            crc = (crc >> 1) ^ (0xEDB8_8320 & mask);
            b += 1;
        }
        i += 1;
    }
    !crc
}

#[inline(never)]
fn fill_input(buf: &mut [u8], seed: u32) {
    let mut s = seed ^ 0x9E37_79B9;
    let mut i = 0;
    while i < buf.len() {
        if (i & 31) < 12 {
            buf[i] = b"bloodywasm-opt:"[i % 15];
        } else {
            s = s.wrapping_mul(1664525).wrapping_add(1013904223);
            buf[i] = ((s >> 20) & 0x3F) as u8 + 48;
        }
        i += 1;
    }
}

#[inline(never)]
fn lz_compress(src: &[u8], dst: &mut [u8], tab: &mut [u16]) -> usize {
    for e in tab.iter_mut() { *e = 0; }
    let mut ip = 0usize;
    let mut op = 0usize;
    let n = src.len();
    while ip + 4 <= n && op + 4 < dst.len() {
        let h = (((src[ip] as usize) * 257) ^ ((src[ip + 1] as usize) * 17) ^ ((src[ip + 2] as usize) << 3)) & 2047;
        let cand = tab[h] as usize;
        tab[h] = ip as u16;
        if cand > 0 && cand < ip && ip - cand < 250 && src[cand] == src[ip] && src[cand + 1] == src[ip + 1] && src[cand + 2] == src[ip + 2] {
            let mut mlen = 3usize;
            while mlen < 63 && ip + mlen < n && src[cand + mlen] == src[ip + mlen] {
                mlen += 1;
            }
            dst[op] = 0x80 | (mlen as u8);
            dst[op + 1] = (ip - cand) as u8;
            op += 2;
            ip += mlen;
        } else {
            dst[op] = src[ip] & 0x7F;
            op += 1;
            ip += 1;
        }
    }
    while ip < n && op < dst.len() {
        dst[op] = src[ip] & 0x7F;
        op += 1;
        ip += 1;
    }
    op
}

#[inline(never)]
fn lz_decompress(cmp: &[u8], dst: &mut [u8]) -> usize {
    let mut ip = 0usize;
    let mut op = 0usize;
    while ip < cmp.len() && op < dst.len() {
        let tag = cmp[ip];
        ip += 1;
        if (tag & 0x80) != 0 && ip < cmp.len() {
            let mlen = (tag & 0x7F) as usize;
            let dist = cmp[ip] as usize;
            ip += 1;
            if dist > 0 && dist <= op {
                let mut k = 0;
                while k < mlen && op < dst.len() {
                    dst[op] = dst[op - dist];
                    op += 1;
                    k += 1;
                }
            }
        } else {
            dst[op] = tag;
            op += 1;
        }
    }
    op
}

#[inline(never)]
fn step_physics(bodies: &mut [[i32; 4]; 64], steps: u32) -> i64 {
    let mut i = 0;
    while i < 64 {
        bodies[i] = [(i as i32) * 13 - 400, (i as i32) * 7 - 200, (i as i32 & 7) - 3, ((i as i32) % 5) - 2];
        i += 1;
    }
    let mut st = 0;
    while st < steps {
        let mut a = 0;
        while a < 64 {
            let mut fx: i32 = 0;
            let mut fy: i32 = 0;
            let ax = bodies[a][0];
            let ay = bodies[a][1];
            let mut b = 0;
            while b < 64 {
                if a != b {
                    let dx = bodies[b][0] - ax;
                    let dy = bodies[b][1] - ay;
                    let d2 = (dx * dx + dy * dy) | 16;
                    fx = fx.wrapping_add((dx << 8) / d2);
                    fy = fy.wrapping_add((dy << 8) / d2);
                }
                b += 1;
            }
            bodies[a][2] = bodies[a][2].wrapping_add(fx);
            bodies[a][3] = bodies[a][3].wrapping_add(fy);
            bodies[a][0] = ax.wrapping_add(bodies[a][2] >> 2);
            bodies[a][1] = ay.wrapping_add(bodies[a][3] >> 2);
            a += 1;
        }
        st += 1;
    }
    let mut acc: i64 = 0;
    let mut k = 0;
    while k < 64 {
        acc = acc.wrapping_add((bodies[k][0] as i64) ^ ((bodies[k][1] as i64) << 17));
        k += 1;
    }
    acc
}

#[unsafe(no_mangle)]
pub extern "C" fn bench(iters: u32) -> u64 {
    let mut acc: u64 = 0x1234_5678_9ABC_DEF0;
    unsafe {
        let src = &mut *core::ptr::addr_of_mut!(SRC_BUF);
        let cmp = &mut *core::ptr::addr_of_mut!(CMP_BUF);
        let dec = &mut *core::ptr::addr_of_mut!(DEC_BUF);
        let tab = &mut *core::ptr::addr_of_mut!(HASH_TAB);
        let bodies = &mut *core::ptr::addr_of_mut!(BODIES);
        let mut it = 0;
        while it < iters {
            fill_input(src, it.wrapping_mul(2654435761));
            let clen = lz_compress(src, cmp, tab);
            let dlen = lz_decompress(&cmp[..clen], dec);
            let c1 = crc32_slice(&dec[..dlen]);
            let ph = step_physics(bodies, 6) as u64;
            acc = acc.wrapping_mul(1099511628211) ^ (c1 as u64) ^ (clen as u64) ^ ph;
            it += 1;
        }
    }
    acc
}
`;

// ============================================================================
// 2. C Freestanding Wasm32 Workload: Z-Buffered Triangle Rasterizer + 8x8 DCT + Sobel
// ============================================================================
const C_SRC = `
#include <stdint.h>

#define W 160
#define H 120

static uint32_t fb[W * H];
static float zbuf[W * H];
static int32_t dct_block[64];
static int32_t dct_tmp[64];
static uint32_t sobel_out[W * H];

static const int32_t COS8[64] = {
  1024, 1024, 1024, 1024, 1024, 1024, 1024, 1024,
  1004,  851,  569,  200, -200, -569, -851,-1004,
   946,  392, -392, -946, -946, -392,  392,  946,
   851, -200,-1004, -569,  569, 1004,  200, -851,
   724, -724, -724,  724,  724, -724, -724,  724,
   569,-1004,  200,  851, -851, -200, 1004, -569,
   392, -946,  946, -392, -392,  946, -946,  392,
   200, -569,  851,-1004, 1004, -851,  569, -200
};

__attribute__((noinline))
static void clear_buffers(uint32_t col) {
  for (int i = 0; i < W * H; i++) {
    fb[i] = col;
    zbuf[i] = 1e9f;
  }
}

__attribute__((noinline))
static void draw_tri(int x0, int y0, float z0, int x1, int y1, float z1, int x2, int y2, float z2, uint32_t col) {
  int minx = x0 < x1 ? (x0 < x2 ? x0 : x2) : (x1 < x2 ? x1 : x2);
  int maxx = x0 > x1 ? (x0 > x2 ? x0 : x2) : (x1 > x2 ? x1 : x2);
  int miny = y0 < y1 ? (y0 < y2 ? y0 : y2) : (y1 < y2 ? y1 : y2);
  int maxy = y0 > y1 ? (y0 > y2 ? y0 : y2) : (y1 > y2 ? y1 : y2);
  if (minx < 0) minx = 0;
  if (miny < 0) miny = 0;
  if (maxx >= W) maxx = W - 1;
  if (maxy >= H) maxy = H - 1;
  int area = (x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0);
  if (area == 0) return;
  float invA = 1.0f / (float)area;
  for (int y = miny; y <= maxy; y++) {
    for (int x = minx; x <= maxx; x++) {
      int w0 = (x1 - x0) * (y - y0) - (y1 - y0) * (x - x0);
      int w1 = (x2 - x1) * (y - y1) - (y2 - y1) * (x - x1);
      int w2 = (x0 - x2) * (y - y2) - (y0 - y2) * (x - x2);
      if ((area > 0 && w0 >= 0 && w1 >= 0 && w2 >= 0) || (area < 0 && w0 <= 0 && w1 <= 0 && w2 <= 0)) {
        float z = (w0 * z2 + w1 * z0 + w2 * z1) * invA;
        int idx = y * W + x;
        if (z < zbuf[idx]) {
          zbuf[idx] = z;
          fb[idx] = col ^ ((uint32_t)(x * 7 + y * 13) & 0xFFu);
        }
      }
    }
  }
}

__attribute__((noinline))
static void sobel_pass(void) {
  for (int y = 1; y < H - 1; y++) {
    for (int x = 1; x < W - 1; x++) {
      int gx = (int)(fb[(y-1)*W + (x+1)] & 0xFF) - (int)(fb[(y-1)*W + (x-1)] & 0xFF)
             + 2 * ((int)(fb[y*W + (x+1)] & 0xFF) - (int)(fb[y*W + (x-1)] & 0xFF))
             + (int)(fb[(y+1)*W + (x+1)] & 0xFF) - (int)(fb[(y+1)*W + (x-1)] & 0xFF);
      int gy = (int)(fb[(y+1)*W + (x-1)] & 0xFF) - (int)(fb[(y-1)*W + (x-1)] & 0xFF)
             + 2 * ((int)(fb[(y+1)*W + x] & 0xFF) - (int)(fb[(y-1)*W + x] & 0xFF))
             + (int)(fb[(y+1)*W + (x+1)] & 0xFF) - (int)(fb[(y-1)*W + (x+1)] & 0xFF);
      int mag = (gx < 0 ? -gx : gx) + (gy < 0 ? -gy : gy);
      if (mag > 255) mag = 255;
      sobel_out[y * W + x] = (uint32_t)mag;
    }
  }
}

__attribute__((noinline))
static uint32_t dct8x8_checksum(int bx, int by) {
  for (int r = 0; r < 8; r++) {
    for (int c = 0; c < 8; c++) {
      dct_block[r * 8 + c] = (int32_t)(fb[(by + r) * W + (bx + c)] & 0xFF) - 128;
    }
  }
  for (int r = 0; r < 8; r++) {
    for (int k = 0; k < 8; k++) {
      int32_t s = 0;
      for (int n = 0; n < 8; n++) s += dct_block[r * 8 + n] * COS8[k * 8 + n];
      dct_tmp[r * 8 + k] = s >> 10;
    }
  }
  uint32_t h = 2166136261u;
  for (int c = 0; c < 8; c++) {
    for (int k = 0; k < 8; k++) {
      int32_t s = 0;
      for (int n = 0; n < 8; n++) s += dct_tmp[n * 8 + c] * COS8[k * 8 + n];
      h = (h ^ (uint32_t)(s >> 10)) * 16777619u;
    }
  }
  return h;
}

uint32_t bench(uint32_t iters) {
  uint32_t acc = 0x811C9DC5u;
  for (uint32_t it = 0; it < iters; it++) {
    clear_buffers(0xFF101820u + it);
    for (int t = 0; t < 18; t++) {
      int ox = (int)((it * 7 + t * 19) % 110);
      int oy = (int)((it * 5 + t * 13) % 70);
      draw_tri(ox, oy, 1.0f + t * 0.1f, ox + 45, oy + 12, 2.5f, ox + 18, oy + 48, 1.8f, 0xFF204060u + (uint32_t)t * 0x050307u);
    }
    sobel_pass();
    for (int by = 0; by < H - 8; by += 16) {
      for (int bx = 0; bx < W - 8; bx += 16) {
        acc = (acc ^ dct8x8_checksum(bx, by)) * 16777619u;
      }
    }
    for (int i = 0; i < W * H; i += 7) {
      acc = (acc ^ sobel_out[i] ^ fb[i]) * 16777619u;
    }
  }
  return acc;
}
`;

// ============================================================================
// 3. Zig Freestanding Wasm32 Workload: 3D Sphere Raytracer + ShellSort + ARX Cipher
// ============================================================================
const ZIG_SRC = `
const Vec3 = struct {
    x: f32,
    y: f32,
    z: f32,
    inline fn add(a: Vec3, b: Vec3) Vec3 { return .{ .x = a.x + b.x, .y = a.y + b.y, .z = a.z + b.z }; }
    inline fn sub(a: Vec3, b: Vec3) Vec3 { return .{ .x = a.x - b.x, .y = a.y - b.y, .z = a.z - b.z }; }
    inline fn mul(a: Vec3, s: f32) Vec3 { return .{ .x = a.x * s, .y = a.y * s, .z = a.z * s }; }
    inline fn dot(a: Vec3, b: Vec3) f32 { return a.x * b.x + a.y * b.y + a.z * b.z; }
    inline fn norm(a: Vec3) Vec3 {
        const l = @sqrt(a.dot(a));
        return if (l > 0.0) a.mul(1.0 / l) else a;
    }
};

const Sphere = struct { c: Vec3, r: f32, col: u32 };

const SPHERES = [_]Sphere{
    .{ .c = .{ .x = -1.1, .y = 0.2, .z = 3.5 }, .r = 0.85, .col = 0xE05030 },
    .{ .c = .{ .x = 1.0, .y = -0.1, .z = 4.2 }, .r = 1.05, .col = 0x30A0E0 },
    .{ .c = .{ .x = 0.1, .y = 1.1, .z = 5.0 }, .r = 0.75, .col = 0x60D060 },
    .{ .c = .{ .x = 0.0, .y = -101.0, .z = 4.0 }, .r = 100.0, .col = 0x909098 },
};

var sort_buf: [2048]u32 = undefined;
var cipher_state: [16]u32 = undefined;

noinline fn traceScene(frame: u32) u64 {
    const light = (Vec3{ .x = -1.5, .y = 2.5, .z = -1.0 }).norm();
    const ox = @as(f32, @floatFromInt(frame & 15)) * 0.04 - 0.3;
    const ro = Vec3{ .x = ox, .y = 0.3, .z = 0.0 };
    var hash: u64 = 14695981039346656037;
    var py: u32 = 0;
    while (py < 64) : (py += 1) {
        const fy = 1.0 - (@as(f32, @floatFromInt(py)) + 0.5) / 32.0;
        var px: u32 = 0;
        while (px < 64) : (px += 1) {
            const fx = (@as(f32, @floatFromInt(px)) + 0.5) / 32.0 - 1.0;
            const rd = (Vec3{ .x = fx, .y = fy, .z = 1.6 }).norm();
            var best_t: f32 = 1e9;
            var hit_idx: i32 = -1;
            var si: usize = 0;
            while (si < SPHERES.len) : (si += 1) {
                const oc = ro.sub(SPHERES[si].c);
                const b = oc.dot(rd);
                const c = oc.dot(oc) - SPHERES[si].r * SPHERES[si].r;
                const disc = b * b - c;
                if (disc > 0.0) {
                    const t = -b - @sqrt(disc);
                    if (t > 0.01 and t < best_t) {
                        best_t = t;
                        hit_idx = @intCast(si);
                    }
                }
            }
            var pix: u32 = 0x101824;
            if (hit_idx >= 0) {
                const sp = SPHERES[@intCast(hit_idx)];
                const hit = ro.add(rd.mul(best_t));
                const n = hit.sub(sp.c).norm();
                const diff = @max(0.12, n.dot(light));
                const r: u32 = @intFromFloat(@min(255.0, @as(f32, @floatFromInt((sp.col >> 16) & 0xFF)) * diff));
                const g: u32 = @intFromFloat(@min(255.0, @as(f32, @floatFromInt((sp.col >> 8) & 0xFF)) * diff));
                const bl: u32 = @intFromFloat(@min(255.0, @as(f32, @floatFromInt(sp.col & 0xFF)) * diff));
                pix = (r << 16) | (g << 8) | bl;
            }
            hash = (hash ^ @as(u64, pix)) *% 1099511628211;
        }
    }
    return hash;
}

noinline fn shellSort(seed: u32) u64 {
    var s = seed ^ 0xA5A5A5A5;
    for (&sort_buf) |*v| {
        s = s *% 1664525 +% 1013904223;
        v.* = s;
    }
    var gap: usize = sort_buf.len / 2;
    while (gap > 0) : (gap /= 2) {
        var i: usize = gap;
        while (i < sort_buf.len) : (i += 1) {
            const tmp = sort_buf[i];
            var j = i;
            while (j >= gap and sort_buf[j - gap] > tmp) : (j -= gap) {
                sort_buf[j] = sort_buf[j - gap];
            }
            sort_buf[j] = tmp;
        }
    }
    var h: u64 = 0;
    for (sort_buf, 0..) |v, idx| {
        h = (h ^ (@as(u64, v) +% @as(u64, idx))) *% 1099511628211;
    }
    return h;
}

inline fn rotl32(x: u32, n: u5) u32 {
    return (x << n) | (x >> (@as(u5, 0) -% n));
}

inline fn qround(st: *[16]u32, a: usize, b: usize, c: usize, d: usize) void {
    st[a] +%= st[b]; st[d] = rotl32(st[d] ^ st[a], 16);
    st[c] +%= st[d]; st[b] = rotl32(st[b] ^ st[c], 12);
    st[a] +%= st[b]; st[d] = rotl32(st[d] ^ st[a], 8);
    st[c] +%= st[d]; st[b] = rotl32(st[b] ^ st[c], 7);
}

noinline fn arxCipher(seed: u32, blocks: u32) u64 {
    for (&cipher_state, 0..) |*v, i| v.* = seed ^ (@as(u32, @intCast(i)) *% 0x9E3779B9);
    var blk: u32 = 0;
    var acc: u64 = 0;
    while (blk < blocks) : (blk += 1) {
        cipher_state[12] +%= 1;
        var st = cipher_state;
        var r: u32 = 0;
        while (r < 10) : (r += 1) {
            qround(&st, 0, 4, 8, 12); qround(&st, 1, 5, 9, 13);
            qround(&st, 2, 6, 10, 14); qround(&st, 3, 7, 11, 15);
            qround(&st, 0, 5, 10, 15); qround(&st, 1, 6, 11, 12);
            qround(&st, 2, 7, 8, 13); qround(&st, 3, 4, 9, 14);
        }
        for (st, 0..) |v, i| acc = (acc ^ @as(u64, v +% cipher_state[i])) *% 1099511628211;
    }
    return acc;
}

export fn bench(iters: u32) u64 {
    var acc: u64 = 0xCAFEBABE_12345678;
    var i: u32 = 0;
    while (i < iters) : (i += 1) {
        const a = traceScene(i);
        const b = shellSort(i *% 2654435761);
        const c = arxCipher(i ^ 0x55AA55AA, 64);
        acc = (acc ^ a ^ b ^ c) *% 1099511628211;
    }
    return acc;
}
`;

// ============================================================================
// Helpers
// ============================================================================

function brotliSize(buf) {
  return brotliCompressSync(buf, {
    params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 11 },
  }).length;
}

function validateWasm(path) {
  const r = spawnSync('wasm-tools', ['validate', path], { encoding: 'utf8' });
  return { ok: r.status === 0, error: (r.stderr || r.stdout || '').trim() };
}

function median(arr) {
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

function timeCmd(cmd, args, runs = 3) {
  const times = [];
  for (let i = 0; i < runs; i++) {
    const t0 = performance.now();
    const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: 120_000 });
    const dt = performance.now() - t0;
    if (r.status !== 0) {
      throw new Error(`Command failed: ${cmd} ${args.join(' ')}\n${r.stderr || r.stdout}`);
    }
    times.push(dt);
  }
  return median(times);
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
      out = bench(${iters});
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
  // 1 untimed warmup to avoid macOS cold-process spawn jitter, then median of 5 timed runs
  for (let r = 0; r < 6; r++) {
    const t0 = performance.now();
    const res = spawnSync('wasmtime', ['run', '--invoke', 'bench', wasmPath, String(iters)], {
      encoding: 'utf8',
      timeout: 60_000,
    });
    const dt = performance.now() - t0;
    if (res.status !== 0) return { ok: false, error: (res.stderr || res.stdout).trim() };
    checksum = res.stdout.trim().split('\n').pop().trim();
    if (r > 0) times.push(dt);
  }
  return { ok: true, ms: median(times), checksum };
}

function fmtBytes(n) {
  return n.toLocaleString('en-US');
}

function fmtPct(after, before) {
  const pct = ((after - before) / before) * 100;
  return `${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%`;
}

function parseArgs(argv) {
  const opts = { markdownOut: null, jsonOut: null };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--markdown-out' && i + 1 < argv.length) opts.markdownOut = resolve(argv[++i]);
    else if (argv[i] === '--json-out' && i + 1 < argv.length) opts.jsonOut = resolve(argv[++i]);
  }
  return opts;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  assert.ok(existsSync(cliBin), `Missing CLI binary: ${cliBin}`);

  const rustVer = spawnSync('rustc', ['--version'], { encoding: 'utf8' }).stdout.trim();
  const zigVer = `zig ${spawnSync('zig', ['version'], { encoding: 'utf8' }).stdout.trim()}`;
  const binVer = spawnSync('wasm-opt', ['--version'], { encoding: 'utf8' }).stdout.trim();
  const wtVer = spawnSync('wasmtime', ['--version'], { encoding: 'utf8' }).stdout.trim();
  const cliHelp = spawnSync(cliBin, ['--help'], { encoding: 'utf8' });
  const hasTnh = `${cliHelp.stdout || ''}\n${cliHelp.stderr || ''}`.includes('--traps-never-happen');

  const workDir = mkdtempSync(join(tmpdir(), 'bwo-non-blood-'));
  try {
    // Compile 3 real freestanding non-Blood Wasm32 release binaries (stripped debuginfo for fair apples-to-apples code comparison)
    const rustFile = join(workDir, 'rust_lz_crc.rs');
    const rustWasm = join(workDir, 'rust_lz_crc.wasm');
    writeFileSync(rustFile, RUST_SRC);
    execFileSync('rustc', ['--target', 'wasm32-unknown-unknown', '--crate-type', 'cdylib', '-C', 'opt-level=3', '-C', 'strip=debuginfo', rustFile, '-o', rustWasm]);

    const cFile = join(workDir, 'c_raster_dct.c');
    const cWasm = join(workDir, 'c_raster_dct.wasm');
    writeFileSync(cFile, C_SRC);
    execFileSync('zig', ['cc', '-target', 'wasm32-freestanding', '-O3', '-Wl,--no-entry', '-Wl,--export=bench', '-Wl,--strip-debug', cFile, '-o', cWasm]);

    const zigFile = join(workDir, 'zig_raytrace_sort.zig');
    const zigWasm = join(workDir, 'zig_raytrace_sort.wasm');
    writeFileSync(zigFile, ZIG_SRC);
    execFileSync('zig', ['build-exe', '-target', 'wasm32-freestanding', '-OReleaseFast', '-fstrip', '-fno-entry', '--export=bench', zigFile, `-femit-bin=${zigWasm}`]);

    const targets = [
      { name: 'rust-lz-crc.wasm', compiler: rustVer.split(' ').slice(0, 2).join(' '), path: rustWasm, iters: 120 },
      { name: 'c-raster-dct.wasm', compiler: `C (${zigVer} cc)`, path: cWasm, iters: 160 },
      { name: 'zig-raytrace-sort.wasm', compiler: zigVer, path: zigWasm, iters: 60 },
    ];

    console.log(`=== Non-Blood 3-Compiler Corpus Benchmark vs Binaryen (${binVer}) ===\n`);

    const sizeRows = [];
    const rtRows = [];
    const tnhRows = [];

    for (const t of targets) {
      const origBuf = readFileSync(t.path);
      const origVal = validateWasm(t.path);
      assert.ok(origVal.ok, `Compiled ${t.name} failed wasm-tools validate: ${origVal.error}`);

      const binOz = join(workDir, `${t.name}.bin_oz.wasm`);
      const bwoOz = join(workDir, `${t.name}.bwo_oz.wasm`);
      const binO3 = join(workDir, `${t.name}.bin_o3.wasm`);
      const bwoO3 = join(workDir, `${t.name}.bwo_o3.wasm`);

      const binOzMs = timeCmd('wasm-opt', ['-Oz', '--converge', ...BINARYEN_FEATURES, t.path, '-o', binOz], 1);
      const bwoOzMs = timeCmd(cliBin, ['-Oz', '--converge', t.path, '-o', bwoOz], 3);
      timeCmd('wasm-opt', ['-O3', ...BINARYEN_FEATURES, t.path, '-o', binO3], 1);
      timeCmd(cliBin, ['-O3', t.path, '-o', bwoO3], 1);

      for (const p of [binOz, bwoOz, binO3, bwoO3]) {
        const v = validateWasm(p);
        assert.ok(v.ok, `Validate failed for ${p}: ${v.error}`);
      }

      const binOzBuf = readFileSync(binOz);
      const bwoOzBuf = readFileSync(bwoOz);
      const binOzBr = brotliSize(binOzBuf);
      const bwoOzBr = brotliSize(bwoOzBuf);

      const v8Orig = runIsolatedV8(t.path, t.iters);
      const v8BinOz = runIsolatedV8(binOz, t.iters);
      const v8BwoOz = runIsolatedV8(bwoOz, t.iters);
      const v8BinO3 = runIsolatedV8(binO3, t.iters);
      const v8BwoO3 = runIsolatedV8(bwoO3, t.iters);
      const v8Exact =
        v8Orig.checksum === v8BinOz.checksum &&
        v8Orig.checksum === v8BwoOz.checksum &&
        v8Orig.checksum === v8BinO3.checksum &&
        v8Orig.checksum === v8BwoO3.checksum;
      assert.ok(v8Exact, `V8 checksum mismatch on ${t.name}!`);

      const wtOrig = runWasmtime(t.path, Math.max(5, Math.floor(t.iters / 2)));
      const wtBinO3 = runWasmtime(binO3, Math.max(5, Math.floor(t.iters / 2)));
      const wtBwoO3 = runWasmtime(bwoO3, Math.max(5, Math.floor(t.iters / 2)));
      assert.ok(wtOrig.ok && wtBinO3.ok && wtBwoO3.ok, `Wasmtime failed on ${t.name}`);
      assert.equal(wtOrig.checksum, wtBwoO3.checksum, `Wasmtime checksum mismatch on ${t.name}`);

      sizeRows.push({
        name: t.name,
        compiler: t.compiler,
        origSize: origBuf.length,
        binSize: binOzBuf.length,
        bwoSize: bwoOzBuf.length,
        binBr: binOzBr,
        bwoBr: bwoOzBr,
        binMs: binOzMs,
        bwoMs: bwoOzMs,
        speedup: binOzMs / bwoOzMs,
      });

      rtRows.push({
        name: t.name,
        compiler: t.compiler,
        v8Orig: v8Orig.ms,
        v8BinO3: v8BinO3.ms,
        v8BwoO3: v8BwoO3.ms,
        wtOrig: wtOrig.ms,
        wtBinO3: wtBinO3.ms,
        wtBwoO3: wtBwoO3.ms,
        bitExact: v8Exact && wtOrig.checksum === wtBwoO3.checksum,
      });

      if (hasTnh) {
        const binTnh = join(workDir, `${t.name}.bin_tnh.wasm`);
        const bwoTnh = join(workDir, `${t.name}.bwo_tnh.wasm`);
        timeCmd('wasm-opt', ['-O3', '--traps-never-happen', ...BINARYEN_FEATURES, t.path, '-o', binTnh], 1);
        timeCmd(cliBin, ['-O3', '--traps-never-happen', t.path, '-o', bwoTnh], 1);
        assert.ok(validateWasm(bwoTnh).ok, `Validate failed for ${bwoTnh}`);
        const v8BinTnh = runIsolatedV8(binTnh, t.iters);
        const v8BwoTnh = runIsolatedV8(bwoTnh, t.iters);
        assert.equal(v8Orig.checksum, v8BwoTnh.checksum, `V8 TNH checksum mismatch on ${t.name}`);
        const wtBwoTnh = runWasmtime(bwoTnh, Math.max(5, Math.floor(t.iters / 2)));
        assert.ok(wtBwoTnh.ok && wtOrig.checksum === wtBwoTnh.checksum, `Wasmtime TNH mismatch on ${t.name}`);
        tnhRows.push({
          name: t.name,
          origMs: v8Orig.ms,
          binTnhMs: v8BinTnh.ms,
          bwoTnhMs: v8BwoTnh.ms,
          binSize: readFileSync(binTnh).length,
          bwoSize: readFileSync(bwoTnh).length,
          wtOrig: wtOrig.ms,
          wtBwoTnh: wtBwoTnh.ms,
          bitExact: true,
        });
      }

      console.log(
        `  ${t.name.padEnd(23)} [${t.compiler.padEnd(18)}] | orig ${fmtBytes(origBuf.length).padStart(7)} B | Bin ${fmtBytes(binOzBuf.length).padStart(7)} B (br ${fmtBytes(binOzBr)}) | BWO ${fmtBytes(bwoOzBuf.length).padStart(7)} B (br ${fmtBytes(bwoOzBr)}) | ${(binOzMs / bwoOzMs).toFixed(1)}x | V8 -O3: ${v8Orig.ms.toFixed(1)} -> ${v8BwoO3.ms.toFixed(1)}ms (Bin ${v8BinO3.ms.toFixed(1)}ms) | PASS`,
      );
    }

    const md = [];
    md.push(`### Non-Blood 3-Compiler Corpus Benchmark (Rust + C + Zig vs Binaryen \`${binVer} -Oz --converge\`)`);
    md.push('');
    md.push('| Binary | Compiler | Original | Binaryen `-Oz --converge` | BWO `-Oz --converge` | Brotli-11 (Bin vs BWO) | Speedup | Validate |');
    md.push('| --- | --- | ---: | ---: | ---: | ---: | ---: | :---: |');
    for (const r of sizeRows) {
      md.push(
        `| \`${r.name}\` | ${r.compiler} | ${fmtBytes(r.origSize)} B | ${fmtBytes(r.binSize)} B (${fmtPct(r.binSize, r.origSize)}) | **${fmtBytes(r.bwoSize)} B (${fmtPct(r.bwoSize, r.origSize)})** | ${fmtBytes(r.binBr)} vs **${fmtBytes(r.bwoBr)} B** | **${r.speedup.toFixed(1)}x** | PASS |`,
      );
    }
    md.push('');
    md.push(`### Non-Blood 3-Compiler Runtime Speed (V8 & ${wtVer} — 100% Sound \`-O3\`)`);
    md.push('');
    md.push('| Binary | V8 Orig | V8 Bin `-O3` | V8 BWO `-O3` | vs Orig | Wasmtime Orig | Wasmtime BWO `-O3` | Bit-Exact |');
    md.push('| --- | ---: | ---: | ---: | ---: | ---: | ---: | :---: |');
    for (const r of rtRows) {
      md.push(
        `| \`${r.name}\` | ${r.v8Orig.toFixed(1)} ms | ${r.v8BinO3.toFixed(1)} ms | **${r.v8BwoO3.toFixed(1)} ms** | **${(r.v8Orig / r.v8BwoO3).toFixed(2)}x** | ${r.wtOrig.toFixed(1)} ms | **${r.wtBwoO3.toFixed(1)} ms** | ${r.bitExact ? 'PASS' : 'FAIL'} |`,
      );
    }
    if (tnhRows.length > 0) {
      md.push('');
      md.push('### Non-Blood 3-Compiler Opt-In `-O3 --traps-never-happen`');
      md.push('');
      md.push('| Binary | V8 Orig | V8 Bin `-O3 -tnh` | V8 BWO `-O3 -tnh` | vs Orig | Size (Bin vs BWO) | Bit-Exact |');
      md.push('| --- | ---: | ---: | ---: | ---: | ---: | :---: |');
      for (const r of tnhRows) {
        md.push(
          `| \`${r.name}\` | ${r.origMs.toFixed(1)} ms | ${r.binTnhMs.toFixed(1)} ms | **${r.bwoTnhMs.toFixed(1)} ms** | **${(r.origMs / r.bwoTnhMs).toFixed(2)}x** | ${fmtBytes(r.binSize)} vs **${fmtBytes(r.bwoSize)} B** | ${r.bitExact ? 'PASS' : 'FAIL'} |`,
        );
      }
    }

    const markdown = md.join('\n');
    console.log('\n' + markdown + '\n');
    if (opts.markdownOut) writeFileSync(opts.markdownOut, markdown + '\n');
    if (opts.jsonOut) writeFileSync(opts.jsonOut, JSON.stringify({ rustVer, zigVer, binVer, wtVer, sizeRows, rtRows, tnhRows }, null, 2));
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
