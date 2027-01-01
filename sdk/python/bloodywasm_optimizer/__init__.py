"""bloodywasm-optimizer — Pure-Blood, zero-import WebAssembly binary optimizer for Python."""

from __future__ import annotations

import json
import os
import threading
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import wasmtime

__all__ = [
    "OPTIMIZATION_LEVELS",
    "OptimizeResult",
    "Optimizer",
    "OptimizerError",
    "inspect",
    "optimize",
]

__version__ = "2.0.0"

OPTIMIZATION_LEVELS: tuple[str, ...] = ("O0", "O1", "O2", "O3", "Os", "Oz")

_LEVEL_TO_CODE: dict[str, int] = {
    "O0": 0,
    "O1": 1,
    "O2": 2,
    "O3": 3,
    "Os": 4,
    "Oz": 5,
}

_FLAG_CONVERGE = 1 << 3
_FLAG_STRIP_DEBUG = 1 << 4
_FLAG_STRIP_PRODUCERS = 1 << 5
_FLAG_STRIP_TARGET_FEATURES = 1 << 6
_FLAG_EMIT_WAT = 1 << 7
_FLAG_KEEP_DEBUG = 1 << 8
_FLAG_OPTIMIZE_FOR_WIRE = 1 << 9
_FLAG_ENABLE_TAIL_CALL = 1 << 10
_FLAG_TRAPS_NEVER_HAPPEN = 1 << 11
_FLAG_ENABLE_RELAXED_SIMD = 1 << 13

_REQUIRED_EXPORTS = (
    "blood_alloc",
    "blood_free",
    "abi_version",
    "create",
    "destroy",
    "optimize_wasm",
    "last_output_len",
    "copy_output",
    "free_output",
    "inspect_wasm",
    "last_report_json_len",
    "last_report_json",
    "last_wat_len",
    "last_wat",
    "last_error_len",
    "last_error",
)


class OptimizerError(Exception):
    """Raised when bloodywasm-optimizer fails to load Wasm, rejects invalid input, or traps."""

    def __init__(self, message: str, *, code: int = -1) -> None:
        super().__init__(message)
        self.code = code


@dataclass(frozen=True)
class OptimizeResult:
    """Result returned by :meth:`Optimizer.optimize` and :func:`optimize`."""

    wasm: bytes
    report_json: str
    report: dict[str, Any] | None
    wat: str | None
    original_bytes: int
    optimized_bytes: int
    elapsed_ms: float

    @property
    def saved_bytes(self) -> int:
        """Net bytes saved (`original_bytes - optimized_bytes`)."""
        return self.original_bytes - self.optimized_bytes

    @property
    def saved_percent(self) -> float:
        """Percentage of bytes saved (`saved_bytes / original_bytes * 100`)."""
        if self.original_bytes <= 0:
            return 0.0
        return (self.saved_bytes / self.original_bytes) * 100.0


def _compute_flags(
    *,
    level: str,
    converge: bool,
    strip_debug: bool | None,
    strip_producers: bool | None,
    strip_target_features: bool,
    emit_wat: bool,
    optimize_for_wire: bool = False,
    enable_tail_call: bool = False,
    traps_never_happen: bool = False,
    enable_relaxed_simd: bool = False,
) -> int:
    if not isinstance(level, str) or level not in _LEVEL_TO_CODE:
        raise ValueError(
            f'Invalid optimization level: "{level}" '
            f"(expected one of {', '.join(OPTIMIZATION_LEVELS)})"
        )

    size_default_strip = level in ("Os", "Oz")
    effective_strip_debug = size_default_strip if strip_debug is None else bool(strip_debug)
    effective_strip_producers = (
        size_default_strip if strip_producers is None else bool(strip_producers)
    )

    flags = _LEVEL_TO_CODE[level]
    if converge:
        flags |= _FLAG_CONVERGE
    if effective_strip_debug:
        flags |= _FLAG_STRIP_DEBUG
    elif size_default_strip and strip_debug is False:
        flags |= _FLAG_KEEP_DEBUG
    if effective_strip_producers:
        flags |= _FLAG_STRIP_PRODUCERS
    if strip_target_features:
        flags |= _FLAG_STRIP_TARGET_FEATURES
    if emit_wat:
        flags |= _FLAG_EMIT_WAT
    if optimize_for_wire:
        flags |= _FLAG_OPTIMIZE_FOR_WIRE
    if enable_tail_call:
        flags |= _FLAG_ENABLE_TAIL_CALL
    if traps_never_happen:
        flags |= _FLAG_TRAPS_NEVER_HAPPEN
    if enable_relaxed_simd:
        flags |= _FLAG_ENABLE_RELAXED_SIMD
    return flags


def _coerce_bytes(data: bytes | bytearray | memoryview) -> bytes:
    if isinstance(data, bytes):
        return data
    if isinstance(data, (bytearray, memoryview)):
        return bytes(data)
    raise TypeError(f"Expected bytes, bytearray, or memoryview, got {type(data).__name__}")


def _load_default_wasm_bytes() -> bytes:
    here = Path(__file__).resolve()
    candidates = [here.with_name("bloodywasm-optimizer.wasm")]
    if len(here.parents) > 3:
        candidates.append(here.parents[3] / "dist" / "bloodywasm-optimizer.wasm")
        candidates.append(here.parents[3] / "web" / "bloodywasm-optimizer.wasm")
    for path in candidates:
        if path.is_file():
            return path.read_bytes()
    searched = ", ".join(str(p) for p in candidates)
    raise OptimizerError(
        f"Unable to locate bloodywasm-optimizer.wasm (searched: {searched}). "
        "Pass wasm_path or wasm_bytes to Optimizer(), or build via `./scripts/build.sh`."
    )


class Optimizer:
    """Pure-Blood, zero-import WebAssembly binary optimizer running inside Wasmtime."""

    def __init__(
        self,
        wasm_path: str | os.PathLike[str] | None = None,
        *,
        wasm_bytes: bytes | bytearray | memoryview | None = None,
    ) -> None:
        if wasm_bytes is not None and wasm_path is not None:
            raise ValueError("Specify at most one of wasm_path or wasm_bytes")

        if wasm_bytes is not None:
            raw = _coerce_bytes(wasm_bytes)
        elif wasm_path is not None:
            raw = Path(wasm_path).read_bytes()
        else:
            raw = _load_default_wasm_bytes()

        if not raw:
            raise OptimizerError("bloodywasm-optimizer.wasm bytes cannot be empty")

        self._lock = threading.RLock()
        self._closed = False
        self._wasm_bytes_length = len(raw)
        self._recovery_count = 0
        self._handle = 0

        self._engine = wasmtime.Engine()
        self._module = wasmtime.Module(self._engine, raw)

        imports = list(self._module.imports)
        if imports:
            names = ", ".join(f"{i.module}.{i.name}" for i in imports)
            raise OptimizerError(
                f"bloodywasm-optimizer.wasm must have 0 host imports, found {len(imports)}: {names}"
            )
        self._imports = imports

        self._instantiate_clean()

    def _instantiate_clean(self) -> None:
        self._store = wasmtime.Store(self._engine)
        self._instance = wasmtime.Instance(self._store, self._module, [])
        exports = self._instance.exports(self._store)

        memory = exports.get("memory")
        if not isinstance(memory, wasmtime.Memory):
            raise OptimizerError("bloodywasm-optimizer.wasm is missing exported memory")
        self._memory: wasmtime.Memory = memory

        self._funcs: dict[str, wasmtime.Func] = {}
        for name in _REQUIRED_EXPORTS:
            fn = exports.get(name)
            if not isinstance(fn, wasmtime.Func):
                raise OptimizerError(f"bloodywasm-optimizer.wasm is missing required export: {name}")
            self._funcs[name] = fn

        ctors = exports.get("__wasm_call_ctors")
        if isinstance(ctors, wasmtime.Func):
            ctors(self._store)

        self._abi_version = int(self._funcs["abi_version"](self._store)) & 0xFFFFFFFF
        self._handle = int(self._funcs["create"](self._store))
        if self._handle == 0:
            raise OptimizerError("create() failed to allocate optimizer handle")

    @property
    def abi_version(self) -> int:
        """ABI version reported by `abi_version()`."""
        return self._abi_version

    @property
    def imports(self) -> list[wasmtime.ImportType]:
        """Host imports required by the Wasm module (always empty `[]`)."""
        return list(self._imports)

    @property
    def wasm_bytes_length(self) -> int:
        """Raw byte length of the loaded `bloodywasm-optimizer.wasm` binary."""
        return self._wasm_bytes_length

    @property
    def recovery_count(self) -> int:
        """Number of automatic trap recoveries performed on this optimizer instance."""
        return self._recovery_count

    def __enter__(self) -> Optimizer:
        self._ensure_open()
        return self

    def __exit__(self, exc_type: Any, exc: Any, tb: Any) -> None:
        self.close()

    def __del__(self) -> None:
        try:
            self.close()
        except Exception:
            pass

    def close(self) -> None:
        """Destroy the underlying Wasm optimizer handle (idempotent)."""
        with self._lock:
            if self._closed:
                return
            self._closed = True
            if getattr(self, "_handle", 0) != 0:
                try:
                    self._funcs["destroy"](self._store, self._handle)
                except Exception:
                    pass
                self._handle = 0

    def reset(self) -> None:
        """Replace the underlying Wasm instance with a brand-new clean instance from the cached module."""
        with self._lock:
            self._ensure_open()
            if self._handle != 0:
                try:
                    self._funcs["destroy"](self._store, self._handle)
                except Exception:
                    pass
                self._handle = 0
            self._instantiate_clean()

    def _ensure_open(self) -> None:
        if self._closed or self._handle == 0:
            raise OptimizerError("Optimizer has already been closed")

    def _recover_from_trap(self, trap_err: BaseException) -> None:
        self._handle = 0
        try:
            self._instantiate_clean()
            self._recovery_count += 1
        except Exception as reinit_err:
            self._closed = True
            raise OptimizerError(
                "Wasm runtime trap; failed to re-instantiate clean optimizer instance"
            ) from reinit_err
        raise OptimizerError(
            "Wasm runtime trap; optimizer instance recovered cleanly"
        ) from trap_err

    def _write_bytes(self, data: bytes) -> tuple[int, int]:
        n = len(data)
        if n == 0:
            return (0, 0)
        ptr = int(self._funcs["blood_alloc"](self._store, n, 16)) & 0xFFFFFFFF
        if ptr == 0:
            raise OptimizerError(f"Wasm blood_alloc({n}) failed")
        self._memory.write(self._store, data, ptr)
        return (ptr, n)

    def _free_slice(self, ptr: int, length: int) -> None:
        if ptr != 0 and length > 0:
            self._funcs["blood_free"](self._store, ptr, length)

    def _read_string_buffer(self, len_fn: str, copy_fn: str) -> str:
        n = int(self._funcs[len_fn](self._store, self._handle)) & 0xFFFFFFFF
        if n == 0:
            return ""
        ptr = int(self._funcs["blood_alloc"](self._store, n, 16)) & 0xFFFFFFFF
        if ptr == 0:
            return ""
        try:
            copied = int(self._funcs[copy_fn](self._store, self._handle, ptr, n))
            if copied <= 0:
                return ""
            return bytes(self._memory.read(self._store, ptr, ptr + copied)).decode(
                "utf-8", errors="replace"
            )
        finally:
            self._funcs["blood_free"](self._store, ptr, n)

    def _read_output_bytes(self, fallback_len: int) -> bytes:
        n = int(self._funcs["last_output_len"](self._store, self._handle)) & 0xFFFFFFFF
        if n == 0 and fallback_len > 0:
            n = fallback_len
        if n == 0:
            return b""
        ptr = int(self._funcs["blood_alloc"](self._store, n, 16)) & 0xFFFFFFFF
        if ptr == 0:
            raise OptimizerError(f"Wasm blood_alloc({n}) failed for output buffer")
        try:
            copied = int(self._funcs["copy_output"](self._store, self._handle, ptr, n))
            if copied < 0:
                raise OptimizerError(f"copy_output failed with code {copied}", code=copied)
            return bytes(self._memory.read(self._store, ptr, ptr + copied))
        finally:
            self._funcs["blood_free"](self._store, ptr, n)

    def optimize(
        self,
        wasm_bytes: bytes | bytearray | memoryview,
        level: str = "Oz",
        *,
        converge: bool = False,
        strip_debug: bool | None = None,
        strip_producers: bool | None = None,
        strip_target_features: bool = False,
        emit_wat: bool = False,
        optimize_for_wire: bool = False,
        enable_tail_call: bool = False,
        traps_never_happen: bool = False,
        enable_relaxed_simd: bool = False,
    ) -> OptimizeResult:
        """Optimize a WebAssembly binary and return an :class:`OptimizeResult`."""
        raw = _coerce_bytes(wasm_bytes)
        flags = _compute_flags(
            level=level,
            converge=converge,
            strip_debug=strip_debug,
            strip_producers=strip_producers,
            strip_target_features=strip_target_features,
            emit_wat=emit_wat,
            optimize_for_wire=optimize_for_wire,
            enable_tail_call=enable_tail_call,
            traps_never_happen=traps_never_happen,
            enable_relaxed_simd=enable_relaxed_simd,
        )
        t0 = time.perf_counter()

        with self._lock:
            self._ensure_open()
            in_ptr = in_len = 0
            trapped = False
            try:
                in_ptr, in_len = self._write_bytes(raw)
                rc = int(
                    self._funcs["optimize_wasm"](self._store, self._handle, in_ptr, in_len, flags)
                )
                if rc < 0:
                    msg = self._read_string_buffer("last_error_len", "last_error")
                    self._funcs["free_output"](self._store, self._handle)
                    raise OptimizerError(msg or f"optimize_wasm failed with code {rc}", code=rc)

                out_bytes = self._read_output_bytes(rc)
                report_json = self._read_string_buffer("last_report_json_len", "last_report_json")
                wat = self._read_string_buffer("last_wat_len", "last_wat") if emit_wat else None
                self._funcs["free_output"](self._store, self._handle)

                report: dict[str, Any] | None = None
                if report_json:
                    try:
                        parsed = json.loads(report_json)
                        if isinstance(parsed, dict):
                            report = parsed
                    except json.JSONDecodeError:
                        report = None

                elapsed_ms = max(0.0, (time.perf_counter() - t0) * 1000.0)
                return OptimizeResult(
                    wasm=out_bytes,
                    report_json=report_json,
                    report=report,
                    wat=wat if wat else None,
                    original_bytes=len(raw),
                    optimized_bytes=len(out_bytes),
                    elapsed_ms=elapsed_ms,
                )
            except wasmtime.WasmtimeError as exc:
                trapped = True
                self._recover_from_trap(exc)
                raise  # unreachable
            finally:
                if not trapped:
                    self._free_slice(in_ptr, in_len)

    def inspect(
        self,
        wasm_bytes: bytes | bytearray | memoryview,
        *,
        emit_wat: bool = False,
    ) -> dict[str, Any]:
        """Inspect a WebAssembly binary and return its structured JSON telemetry as a dictionary."""
        raw = _coerce_bytes(wasm_bytes)
        flags = _FLAG_EMIT_WAT if emit_wat else 0

        with self._lock:
            self._ensure_open()
            in_ptr = in_len = 0
            trapped = False
            try:
                in_ptr, in_len = self._write_bytes(raw)
                rc = int(
                    self._funcs["inspect_wasm"](self._store, self._handle, in_ptr, in_len, flags)
                )
                if rc < 0:
                    msg = self._read_string_buffer("last_error_len", "last_error")
                    self._funcs["free_output"](self._store, self._handle)
                    raise OptimizerError(msg or f"inspect_wasm failed with code {rc}", code=rc)

                report_json = self._read_string_buffer("last_report_json_len", "last_report_json")
                self._funcs["free_output"](self._store, self._handle)
                result = json.loads(report_json)
                if not isinstance(result, dict):
                    raise OptimizerError("inspect_wasm returned non-object JSON report")
                return result
            except wasmtime.WasmtimeError as exc:
                trapped = True
                self._recover_from_trap(exc)
                raise  # unreachable
            finally:
                if not trapped:
                    self._free_slice(in_ptr, in_len)


_default_optimizer_lock = threading.Lock()
_default_optimizer: Optimizer | None = None


def _get_default_optimizer() -> Optimizer:
    global _default_optimizer
    with _default_optimizer_lock:
        if _default_optimizer is None:
            _default_optimizer = Optimizer()
        return _default_optimizer


def optimize(
    wasm_bytes: bytes | bytearray | memoryview,
    level: str = "Oz",
    *,
    converge: bool = False,
    strip_debug: bool | None = None,
    strip_producers: bool | None = None,
    strip_target_features: bool = False,
    emit_wat: bool = False,
    optimize_for_wire: bool = False,
    enable_tail_call: bool = False,
    traps_never_happen: bool = False,
    enable_relaxed_simd: bool = False,
    wasm_path: str | os.PathLike[str] | None = None,
) -> OptimizeResult:
    """Convenience helper: optimize WebAssembly bytes using a cached default :class:`Optimizer`."""
    if wasm_path is not None:
        with Optimizer(wasm_path=wasm_path) as opt:
            return opt.optimize(
                wasm_bytes,
                level=level,
                converge=converge,
                strip_debug=strip_debug,
                strip_producers=strip_producers,
                strip_target_features=strip_target_features,
                emit_wat=emit_wat,
                optimize_for_wire=optimize_for_wire,
                enable_tail_call=enable_tail_call,
                traps_never_happen=traps_never_happen,
                enable_relaxed_simd=enable_relaxed_simd,
            )
    return _get_default_optimizer().optimize(
        wasm_bytes,
        level=level,
        converge=converge,
        strip_debug=strip_debug,
        strip_producers=strip_producers,
        strip_target_features=strip_target_features,
        emit_wat=emit_wat,
        optimize_for_wire=optimize_for_wire,
        enable_tail_call=enable_tail_call,
        traps_never_happen=traps_never_happen,
        enable_relaxed_simd=enable_relaxed_simd,
    )


def inspect(
    wasm_bytes: bytes | bytearray | memoryview,
    *,
    emit_wat: bool = False,
    wasm_path: str | os.PathLike[str] | None = None,
) -> dict[str, Any]:
    """Convenience helper: inspect WebAssembly bytes using a cached default :class:`Optimizer`."""
    if wasm_path is not None:
        with Optimizer(wasm_path=wasm_path) as opt:
            return opt.inspect(wasm_bytes, emit_wat=emit_wat)
    return _get_default_optimizer().inspect(wasm_bytes, emit_wat=emit_wat)
