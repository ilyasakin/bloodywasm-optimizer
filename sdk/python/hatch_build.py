"""Hatchling build hook to embed dist/bloodywasm-optimizer.wasm into the wheel at pack time."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from hatchling.builders.hooks.plugin.interface import BuildHookInterface


class BloodyWasmOptimizerHook(BuildHookInterface):
    PLUGIN_NAME = "bloodywasm-optimizer-wasm"

    def initialize(self, version: str, build_data: dict[str, Any]) -> None:
        root = Path(self.root).resolve()
        candidates = [
            root / "bloodywasm_optimizer" / "bloodywasm-optimizer.wasm",
            root.parent.parent / "dist" / "bloodywasm-optimizer.wasm",
            root.parent.parent / "web" / "bloodywasm-optimizer.wasm",
        ]
        wasm_path = next((p for p in candidates if p.is_file()), None)
        if wasm_path is None:
            searched = ", ".join(str(p) for p in candidates)
            raise FileNotFoundError(
                f"bloodywasm-optimizer.wasm not found (searched: {searched}). "
                "Run `./scripts/build.sh` before building the Python wheel."
            )

        data = wasm_path.read_bytes()
        if data[:4] != b"\x00asm":
            raise ValueError(f"Invalid WebAssembly binary at {wasm_path}")

        build_data["force_include"][str(wasm_path)] = (
            "bloodywasm_optimizer/bloodywasm-optimizer.wasm"
        )
