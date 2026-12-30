/**
 * O(1) check whether a buffer starts with the 6-byte `BWASM\x01` columnar wire header.
 */
export function isWireWasm(
  bytes: Uint8Array | ArrayBuffer | ArrayBufferView
): boolean;

/**
 * Losslessly unpack a `BWASM\x01` columnar wire container back into the exact
 * bit-identical WebAssembly binary (`.wasm`) in pure JavaScript (zero Wasm, zero deps).
 */
export function unpackWire(
  bwasm: Uint8Array | ArrayBuffer | ArrayBufferView
): Uint8Array;

declare const _default: {
  isWireWasm: typeof isWireWasm;
  unpackWire: typeof unpackWire;
};

export default _default;
