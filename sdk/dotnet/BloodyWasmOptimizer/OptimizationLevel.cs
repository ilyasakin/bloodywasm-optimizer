namespace BloodyWasmOptimizer;

/// <summary>
/// Optimization preset level matching Binaryen <c>wasm-opt</c> levels.
/// </summary>
public enum OptimizationLevel
{
    /// <summary>Canonical minimal-LEB128 re-encode only (<c>-O0</c>).</summary>
    O0 = 0,

    /// <summary>Fast local and function-body optimizations (<c>-O1</c>).</summary>
    O1 = 1,

    /// <summary>Default balanced speed and size optimizations (<c>-O2</c>).</summary>
    O2 = 2,

    /// <summary>Aggressive speed and inlining optimizations (<c>-O3</c>).</summary>
    O3 = 3,

    /// <summary>Optimize for size; strips debug and producers sections by default (<c>-Os</c>).</summary>
    Os = 4,

    /// <summary>Optimize aggressively for smallest size; strips debug and producers sections by default (<c>-Oz</c>).</summary>
    Oz = 5,
}
