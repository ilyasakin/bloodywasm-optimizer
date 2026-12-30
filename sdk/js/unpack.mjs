/**
 * Standalone zero-dependency, zero-Wasm pure-JS unpacker for `BWASM\x01`
 * columnar split-stream WebAssembly wire containers (`bloodywasm-optimizer`).
 *
 * Guarantees 100% SHA-256 bit-identical reconstruction of the original `.wasm`
 * binary across MVP, Sign-Ext, Bulk-Memory, Sat-Trunc, Multi-Value, Ref-Types,
 * Tail-Call, SIMD128, Multi-Memory, and Custom sections.
 */

const FLAG_HAS_CODE = 0x01;
const FLAG_RAW_BODY_LENS = 0x02;
const FLAG_RAW_SEC_HDR = 0x04;
const NUM_STREAMS = 16;

function toBytes(input) {
  if (input instanceof Uint8Array) return input;
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  if (ArrayBuffer.isView(input)) {
    return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  }
  throw new TypeError('Expected Uint8Array, ArrayBuffer, or ArrayBufferView');
}

/**
 * O(1) check whether a buffer starts with the 6-byte `BWASM\x01` wire header.
 * @param {Uint8Array | ArrayBuffer | ArrayBufferView} input
 * @returns {boolean}
 */
export function isWireWasm(input) {
  const b = toBytes(input);
  return (
    b.byteLength >= 7 &&
    b[0] === 0x42 &&
    b[1] === 0x57 &&
    b[2] === 0x41 &&
    b[3] === 0x53 &&
    b[4] === 0x4d &&
    b[5] === 0x01
  );
}

function makeWriter(initialCap) {
  let buf = new Uint8Array(Math.max(64, initialCap | 0));
  let len = 0;
  function grow(extra) {
    const need = len + extra;
    if (need <= buf.byteLength) return;
    let cap = buf.byteLength;
    while (cap < need) cap *= 2;
    const next = new Uint8Array(cap);
    next.set(buf.subarray(0, len));
    buf = next;
  }
  return {
    get len() {
      return len;
    },
    reset() {
      len = 0;
    },
    push(v) {
      if (len >= buf.byteLength) grow(1);
      buf[len++] = v;
    },
    pushU32Leb(v) {
      let x = v >>> 0;
      grow(5);
      do {
        let byte = x & 0x7f;
        x >>>= 7;
        if (x !== 0) byte |= 0x80;
        buf[len++] = byte;
      } while (x !== 0);
    },
    pushSlice(src, start, end) {
      const count = end - start;
      if (count <= 0) return;
      grow(count);
      buf.set(src.subarray(start, end), len);
      len += count;
    },
    subarray() {
      return buf.subarray(0, len);
    },
  };
}

function readU32Leb(src, posRef, end) {
  let val = 0;
  let shift = 0;
  let p = posRef.p;
  for (let i = 0; i < 5; i++) {
    if (p >= end) throw new Error('BWASM: unexpected end in u32 LEB128');
    const b = src[p++];
    if (i === 4 && ((b & 0x80) !== 0 || (b & 0xf0) !== 0)) {
      throw new Error('BWASM: invalid u32 LEB128');
    }
    val |= (b & 0x7f) << shift;
    if (b < 0x80) {
      posRef.p = p;
      return val >>> 0;
    }
    shift += 7;
  }
  throw new Error('BWASM: invalid u32 LEB128');
}

function copyLeb(src, sPos, sEnd, si, out) {
  let p = sPos[si];
  const end = sEnd[si];
  for (let i = 0; i < 10; i++) {
    if (p >= end) throw new Error('BWASM: unexpected end in LEB128 stream');
    const b = src[p++];
    out.push(b);
    if (b < 0x80) {
      sPos[si] = p;
      return;
    }
  }
  throw new Error('BWASM: overlong LEB128 in stream');
}

function copyLebU32(src, sPos, sEnd, si, out) {
  let p = sPos[si];
  const end = sEnd[si];
  let val = 0;
  let shift = 0;
  for (let i = 0; i < 5; i++) {
    if (p >= end) throw new Error('BWASM: unexpected end in u32 LEB128 stream');
    const b = src[p++];
    out.push(b);
    if (i === 4 && ((b & 0x80) !== 0 || (b & 0xf0) !== 0)) {
      throw new Error('BWASM: invalid u32 LEB128 in stream');
    }
    val |= (b & 0x7f) << shift;
    if (b < 0x80) {
      sPos[si] = p;
      return val >>> 0;
    }
    shift += 7;
  }
  throw new Error('BWASM: invalid u32 LEB128 in stream');
}

function copyFixed(src, sPos, sEnd, si, count, out) {
  const p = sPos[si];
  if (count > sEnd[si] - p) throw new Error('BWASM: unexpected end in byte stream');
  out.pushSlice(src, p, p + count);
  sPos[si] = p + count;
}

function unpackBody(src, sPos, sEnd, body) {
  const declCnt = copyLebU32(src, sPos, sEnd, 0, body);
  for (let i = 0; i < declCnt; i++) {
    copyLeb(src, sPos, sEnd, 0, body);
    copyFixed(src, sPos, sEnd, 0, 1, body);
  }

  let depth = 0;
  const opEnd = sEnd[1];
  while (sPos[1] < opEnd) {
    const op = src[sPos[1]++];
    body.push(op);
    if (op === 0x0b) {
      if (depth === 0) return;
      depth--;
      continue;
    }
    if (op >= 0x45 && op <= 0xc4) continue;
    if (op >= 0x28 && op <= 0x3e) {
      const align = copyLebU32(src, sPos, sEnd, 8, body);
      if ((align & 0x40) !== 0) copyLeb(src, sPos, sEnd, 8, body);
      copyLeb(src, sPos, sEnd, 9, body);
      continue;
    }
    switch (op) {
      case 0x00:
      case 0x01:
      case 0x05:
      case 0x0f:
      case 0x1a:
      case 0x1b:
      case 0xd1:
        break;
      case 0x02:
      case 0x03:
      case 0x04:
        depth++;
        copyLeb(src, sPos, sEnd, 3, body);
        break;
      case 0x0c:
      case 0x0d:
        copyLeb(src, sPos, sEnd, 4, body);
        break;
      case 0x0e: {
        const count = copyLebU32(src, sPos, sEnd, 4, body);
        for (let i = 0; i <= count; i++) copyLeb(src, sPos, sEnd, 4, body);
        break;
      }
      case 0x10:
      case 0x12:
        copyLeb(src, sPos, sEnd, 5, body);
        break;
      case 0x11:
      case 0x13:
        copyLeb(src, sPos, sEnd, 5, body);
        copyLeb(src, sPos, sEnd, 5, body);
        break;
      case 0x1c: {
        const count = copyLebU32(src, sPos, sEnd, 14, body);
        copyFixed(src, sPos, sEnd, 14, count, body);
        break;
      }
      case 0x20:
      case 0x21:
      case 0x22:
        copyLeb(src, sPos, sEnd, 6, body);
        break;
      case 0x23:
      case 0x24:
        copyLeb(src, sPos, sEnd, 7, body);
        break;
      case 0x25:
      case 0x26:
      case 0x3f:
      case 0x40:
      case 0xd0:
      case 0xd2:
        copyLeb(src, sPos, sEnd, 14, body);
        break;
      case 0x41:
        copyLeb(src, sPos, sEnd, 10, body);
        break;
      case 0x42:
        copyLeb(src, sPos, sEnd, 11, body);
        break;
      case 0x43:
        copyFixed(src, sPos, sEnd, 12, 4, body);
        break;
      case 0x44:
        copyFixed(src, sPos, sEnd, 12, 8, body);
        break;
      case 0xfc: {
        const sub = copyLebU32(src, sPos, sEnd, 2, body);
        if (sub > 17) throw new Error(`BWASM: unsupported 0xFC sub-opcode ${sub}`);
        if (sub >= 8) {
          copyLeb(src, sPos, sEnd, 14, body);
          if (sub === 8 || sub === 10 || sub === 12 || sub === 14) {
            copyLeb(src, sPos, sEnd, 14, body);
          }
        }
        break;
      }
      case 0xfd: {
        const sub = copyLebU32(src, sPos, sEnd, 2, body);
        const isMemLane = sub >= 84 && sub <= 91;
        if (sub <= 11 || sub === 92 || sub === 93 || isMemLane) {
          const align = copyLebU32(src, sPos, sEnd, 8, body);
          if ((align & 0x40) !== 0) copyLeb(src, sPos, sEnd, 8, body);
          copyLeb(src, sPos, sEnd, 9, body);
          if (isMemLane) copyFixed(src, sPos, sEnd, 13, 1, body);
        } else if (sub === 12 || sub === 13) {
          copyFixed(src, sPos, sEnd, 13, 16, body);
        } else if (sub >= 21 && sub <= 34) {
          copyFixed(src, sPos, sEnd, 13, 1, body);
        }
        break;
      }
      default:
        throw new Error(`BWASM: unsupported opcode 0x${op.toString(16)}`);
    }
  }
  throw new Error('BWASM: unexpected end of opcode stream');
}

/**
 * Losslessly unpack a `BWASM\x01` columnar wire container back into the exact
 * bit-identical WebAssembly binary (`.wasm`) in pure JavaScript (zero Wasm, zero deps).
 *
 * @param {Uint8Array | ArrayBuffer | ArrayBufferView} input
 * @returns {Uint8Array}
 */
export function unpackWire(input) {
  const src = toBytes(input);
  const n = src.byteLength;
  if (!isWireWasm(src)) {
    throw new Error('BWASM: invalid BWASM v1 header');
  }
  const flags = src[6];
  if ((flags & 0xf8) !== 0) {
    throw new Error(`BWASM: unsupported flags 0x${flags.toString(16)}`);
  }

  const pos = { p: 7 };
  const prefixLen = readU32Leb(src, pos, n);
  if (prefixLen > n - pos.p) throw new Error('BWASM: truncated prefix');
  const prefixStart = pos.p;
  pos.p += prefixLen;

  const suffixLen = readU32Leb(src, pos, n);
  if (suffixLen > n - pos.p) throw new Error('BWASM: truncated suffix');
  const suffixStart = pos.p;
  pos.p += suffixLen;

  if ((flags & FLAG_HAS_CODE) === 0) {
    if (pos.p !== n) throw new Error('BWASM: trailing bytes in container');
    return src.slice(prefixStart, prefixStart + prefixLen);
  }

  const numFuncs = readU32Leb(src, pos, n);
  const hasRawHdr = (flags & FLAG_RAW_SEC_HDR) !== 0;
  let rawSecSizeStart = 0;
  let rawSecSizeEnd = 0;
  let rawFcntStart = 0;
  let rawFcntEnd = 0;
  if (hasRawHdr) {
    rawSecSizeStart = pos.p;
    readU32Leb(src, pos, n);
    rawSecSizeEnd = pos.p;
    rawFcntStart = pos.p;
    readU32Leb(src, pos, n);
    rawFcntEnd = pos.p;
  }

  const sLens = new Uint32Array(NUM_STREAMS);
  for (let i = 0; i < NUM_STREAMS; i++) {
    sLens[i] = readU32Leb(src, pos, n);
  }
  const sPos = new Uint32Array(NUM_STREAMS);
  const sEnd = new Uint32Array(NUM_STREAMS);
  for (let i = 0; i < NUM_STREAMS; i++) {
    const sl = sLens[i];
    if (sl > n - pos.p) throw new Error(`BWASM: truncated stream ${i}`);
    sPos[i] = pos.p;
    pos.p += sl;
    sEnd[i] = pos.p;
  }
  if (pos.p !== n) throw new Error('BWASM: trailing bytes in container');

  const codePayload = makeWriter(n - prefixLen - suffixLen + numFuncs * 2 + 32);
  if (hasRawHdr) {
    codePayload.pushSlice(src, rawFcntStart, rawFcntEnd);
  } else {
    codePayload.pushU32Leb(numFuncs);
  }

  const body = makeWriter(256);
  const hasRawBl = (flags & FLAG_RAW_BODY_LENS) !== 0;
  for (let f = 0; f < numFuncs; f++) {
    body.reset();
    unpackBody(src, sPos, sEnd, body);
    if (hasRawBl) {
      const bl = copyLebU32(src, sPos, sEnd, 15, codePayload);
      if (bl !== body.len) throw new Error('BWASM: body length mismatch');
    } else {
      codePayload.pushU32Leb(body.len);
    }
    const bodyBytes = body.subarray();
    codePayload.pushSlice(bodyBytes, 0, bodyBytes.byteLength);
  }

  for (let i = 0; i < NUM_STREAMS; i++) {
    if (sPos[i] !== sEnd[i]) {
      throw new Error(`BWASM: unconsumed bytes in stream ${i}`);
    }
  }

  const payloadBytes = codePayload.subarray();
  const out = makeWriter(prefixLen + 8 + payloadBytes.byteLength + suffixLen);
  out.pushSlice(src, prefixStart, prefixStart + prefixLen);
  out.push(0x0a);
  if (hasRawHdr) {
    out.pushSlice(src, rawSecSizeStart, rawSecSizeEnd);
  } else {
    out.pushU32Leb(payloadBytes.byteLength);
  }
  out.pushSlice(payloadBytes, 0, payloadBytes.byteLength);
  out.pushSlice(src, suffixStart, suffixStart + suffixLen);
  return out.subarray().slice();
}

export default { isWireWasm, unpackWire };
