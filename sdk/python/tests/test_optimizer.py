"""Comprehensive unit and Native CLI SHA-256 parity test suite for bloodywasm-optimizer Python SDK."""

from __future__ import annotations

import hashlib
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

import wasmtime

SDK_ROOT = Path(__file__).resolve().parents[1]
REPO_ROOT = Path(__file__).resolve().parents[3]
if str(SDK_ROOT) not in sys.path:
    sys.path.insert(0, str(SDK_ROOT))

import bloodywasm_optimizer as bwo  # noqa: E402


def _u32_leb(val: int) -> bytes:
    out = bytearray()
    v = val & 0xFFFFFFFF
    while True:
        b = v & 0x7F
        v >>= 7
        if v != 0:
            b |= 0x80
        out.append(b)
        if v == 0:
            break
    return bytes(out)


def _s32_leb(val: int) -> bytes:
    out = bytearray()
    v = val
    while True:
        b = v & 0x7F
        v >>= 7
        if (v == 0 and (b & 0x40) == 0) or (v == -1 and (b & 0x40) != 0):
            out.append(b)
            break
        out.append(b | 0x80)
    return bytes(out)


def _section(sec_id: int, payload: bytes) -> bytes:
    return bytes([sec_id]) + _u32_leb(len(payload)) + payload


def _custom_section(name: str, body: bytes) -> bytes:
    nb = name.encode("utf-8")
    return _section(0, _u32_leb(len(nb)) + nb + body)


def build_sample_unoptimized_wasm() -> bytes:
    type_sec = _section(
        1,
        bytes([
            3,
            0x60, 1, 0x7F, 1, 0x7F,
            0x60, 1, 0x7F, 1, 0x7F,
            0x60, 0, 1, 0x7F,
        ]),
    )
    func_sec = _section(3, bytes([3, 0, 1, 2]))
    mem_sec = _section(5, bytes([1, 0x00, 1]))
    exp_compute = b"compute"
    exp_answer = b"answer"
    export_sec = _section(
        7,
        bytes([2, len(exp_compute)])
        + exp_compute
        + bytes([0x00, 0, len(exp_answer)])
        + exp_answer
        + bytes([0x00, 2]),
    )

    body0 = (
        bytes([1, 2, 0x7F, 0x01, 0x20, 0, 0x41])
        + _s32_leb(0)
        + bytes([0x6A, 0x21, 1, 0x20, 1, 0x41])
        + _s32_leb(20)
        + bytes([0x41])
        + _s32_leb(22)
        + bytes([0x6A, 0x6A, 0x01, 0x0B])
    )
    body1 = bytes([0, 0x20, 0, 0x41]) + _s32_leb(999) + bytes([0x6C, 0x0B])
    body2 = bytes([0, 0x41]) + _s32_leb(6) + bytes([0x41]) + _s32_leb(7) + bytes([0x6C, 0x0B])
    code_sec = _section(
        10,
        bytes([3])
        + _u32_leb(len(body0))
        + body0
        + _u32_leb(len(body1))
        + body1
        + _u32_leb(len(body2))
        + body2,
    )
    name_custom = _custom_section("name", bytes([1, 2, 3, 4, 5, 6, 7, 8]))
    producers_custom = _custom_section("producers", b"\x01\x04test")
    return (
        b"\x00asm\x01\x00\x00\x00"
        + type_sec
        + func_sec
        + mem_sec
        + export_sec
        + code_sec
        + name_custom
        + producers_custom
    )


def build_wasm_with_one_import() -> bytes:
    return bytes([
        0x00, 0x61, 0x73, 0x6D, 0x01, 0x00, 0x00, 0x00,
        0x01, 0x04, 0x01, 0x60, 0x00, 0x00,
        0x02, 0x0C, 0x01,
        0x03, ord("e"), ord("n"), ord("v"),
        0x04, ord("h"), ord("o"), ord("o"), ord("k"),
        0x00, 0x00,
    ])


def sha256_hex(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


class TestBloodyWasmOptimizer(unittest.TestCase):
    def test_zero_host_imports_and_abi_version(self) -> None:
        with bwo.Optimizer() as opt:
            self.assertEqual(len(opt.imports), 0)
            self.assertEqual(opt.abi_version, 1)
            self.assertGreater(opt.wasm_bytes_length, 1024)
            self.assertLess(opt.wasm_bytes_length, 1024 * 1024)

    def test_rejects_wasm_with_host_imports(self) -> None:
        with self.assertRaises(bwo.OptimizerError) as ctx:
            bwo.Optimizer(wasm_bytes=build_wasm_with_one_import())
        self.assertIn("0 host imports", str(ctx.exception).lower())

    def test_inspect_returns_structured_telemetry_and_wat(self) -> None:
        sample = build_sample_unoptimized_wasm()
        info = bwo.inspect(sample, emit_wat=True)
        self.assertTrue(info["ok"])
        self.assertEqual(info["total_bytes"], len(sample))
        self.assertEqual(info["type_count"], 3)
        self.assertEqual(info["func_count"], 3)
        self.assertEqual(info["export_count"], 2)
        self.assertIn("(module", info["wat"])

    def test_optimize_all_levels_and_semantics(self) -> None:
        sample = build_sample_unoptimized_wasm()
        for level in bwo.OPTIMIZATION_LEVELS:
            res = bwo.optimize(
                sample,
                level=level,
                converge=(level == "Oz"),
                emit_wat=(level == "Oz"),
            )
            self.assertEqual(res.original_bytes, len(sample))
            self.assertEqual(res.optimized_bytes, len(res.wasm))
            self.assertEqual(res.wasm[:4], b"\x00asm")
            self.assertIsNotNone(res.report)
            if level == "Oz":
                self.assertLess(res.optimized_bytes, res.original_bytes)
                self.assertIsNotNone(res.wat)
                assert res.wat is not None
                self.assertIn("(module", res.wat)

            # Execute optimized Wasm inside Wasmtime to confirm semantics
            eng = wasmtime.Engine()
            mod = wasmtime.Module(eng, res.wasm)
            store = wasmtime.Store(eng)
            inst = wasmtime.Instance(store, mod, [])
            exports = inst.exports(store)
            self.assertEqual(exports["compute"](store, 100), 142)
            self.assertEqual(exports["answer"](store), 42)

    def test_invalid_inputs_do_not_poison_optimizer(self) -> None:
        with bwo.Optimizer() as opt:
            with self.assertRaises(bwo.OptimizerError):
                opt.optimize(b"")
            with self.assertRaises(bwo.OptimizerError):
                opt.optimize(b"\xde\xad\xbe\xef")
            with self.assertRaises(bwo.OptimizerError):
                opt.inspect(b"\x00as")
            with self.assertRaises(ValueError):
                opt.optimize(build_sample_unoptimized_wasm(), level="O9")

            ok = opt.optimize(build_sample_unoptimized_wasm(), level="Oz")
            self.assertLess(ok.optimized_bytes, ok.original_bytes)

    def test_reset_and_close_lifecycle(self) -> None:
        sample = build_sample_unoptimized_wasm()
        opt = bwo.Optimizer()
        r1 = opt.optimize(sample, level="Oz", converge=True)
        opt.reset()
        r2 = opt.optimize(sample, level="Oz", converge=True)
        self.assertEqual(sha256_hex(r1.wasm), sha256_hex(r2.wasm))

        opt.close()
        with self.assertRaises(bwo.OptimizerError):
            opt.optimize(sample)

    def test_exact_sha256_parity_with_native_cli(self) -> None:
        cli_path = REPO_ROOT / "dist" / "bloodywasm-optimizer"
        target_wasm = REPO_ROOT / "dist" / "bloodywasm-optimizer.wasm"
        self.assertTrue(cli_path.is_file(), f"Missing native CLI at {cli_path}")
        self.assertTrue(target_wasm.is_file(), f"Missing target Wasm at {target_wasm}")

        input_bytes = target_wasm.read_bytes()
        cases = [
            ("O2", False, ["-O2"]),
            ("O3", False, ["-O3"]),
            ("Oz", False, ["-Oz"]),
            ("Oz", True, ["-Oz", "--converge"]),
        ]

        with bwo.Optimizer() as opt, tempfile.TemporaryDirectory() as tmpdir:
            for level, converge, cli_flags in cases:
                with self.subTest(level=level, converge=converge):
                    sdk_res = opt.optimize(input_bytes, level=level, converge=converge)
                    out_file = Path(tmpdir) / f"cli-{level}-{int(converge)}.wasm"
                    proc = subprocess.run(
                        [str(cli_path), *cli_flags, str(target_wasm), "-o", str(out_file)],
                        capture_output=True,
                        text=True,
                        check=False,
                    )
                    self.assertEqual(proc.returncode, 0, msg=proc.stderr)
                    cli_bytes = out_file.read_bytes()
                    self.assertEqual(sdk_res.optimized_bytes, len(cli_bytes))
                    self.assertEqual(sha256_hex(sdk_res.wasm), sha256_hex(cli_bytes))
                    if level in ("Os", "Oz"):
                        self.assertLessEqual(sdk_res.optimized_bytes, sdk_res.original_bytes)
                    else:
                        self.assertGreater(sdk_res.optimized_bytes, 0)


if __name__ == "__main__":
    unittest.main()
