namespace BloodyWasmOptimizer;

/// <summary>
/// Configuration options for <see cref="WasmOptimizer.Optimize"/>.
/// </summary>
public sealed class OptimizeOptions
{
    internal const int FlagConverge = 1 << 3;
    internal const int FlagStripDebug = 1 << 4;
    internal const int FlagStripProducers = 1 << 5;
    internal const int FlagStripTargetFeatures = 1 << 6;
    internal const int FlagEmitWat = 1 << 7;
    internal const int FlagKeepDebug = 1 << 8;
    internal const int FlagOptimizeForWire = 1 << 9;
    internal const int FlagEnableTailCall = 1 << 10;
    internal const int FlagTrapsNeverHappen = 1 << 11;
    internal const int FlagEnableRelaxedSimd = 1 << 13;

    /// <summary>
    /// Optimization preset level. Defaults to <see cref="OptimizationLevel.O2"/>.
    /// </summary>
    public OptimizationLevel Level { get; init; } = OptimizationLevel.O2;

    /// <summary>
    /// Repeat the optimization pipeline until output byte size stops shrinking (fixed-point).
    /// </summary>
    public bool Converge { get; init; }

    /// <summary>
    /// Strip debug custom sections (<c>name</c>, <c>.debug_*</c>, <c>sourceMappingURL</c>).
    /// When <see langword="null"/>, defaults to <see langword="true"/> for <c>-Os</c>/<c>-Oz</c> and <see langword="false"/> otherwise.
    /// </summary>
    public bool? StripDebug { get; init; }

    /// <summary>
    /// Strip the <c>producers</c> custom section.
    /// When <see langword="null"/>, defaults to <see langword="true"/> for <c>-Os</c>/<c>-Oz</c> and <see langword="false"/> otherwise.
    /// </summary>
    public bool? StripProducers { get; init; }

    /// <summary>
    /// Strip the <c>target_features</c> custom section.
    /// </summary>
    public bool StripTargetFeatures { get; init; }

    /// <summary>
    /// Include WAT disassembly text in <see cref="OptimizeResult.Wat"/>.
    /// </summary>
    public bool EmitWat { get; init; }

    /// <summary>
    /// Enable wire-size-aware layout (whole-module 4-gram Jaccard TSP, adjacent local alignment, and <c>memarg.align=0</c>).
    /// </summary>
    public bool OptimizeForWire { get; init; }

    /// <summary>
    /// Enable Wasm 2.0 tail-call lowering (<c>return_call</c> / <c>return_call_indirect</c>).
    /// </summary>
    public bool EnableTailCall { get; init; }

    /// <summary>
    /// Opt-in aggressive mode assuming traps are unobservable (<c>--traps-never-happen</c>).
    /// </summary>
    public bool TrapsNeverHappen { get; init; }

    /// <summary>
    /// Opt-in Wasm Relaxed SIMD FMA and swizzle fusion (<c>--enable-relaxed-simd</c>).
    /// </summary>
    public bool EnableRelaxedSimd { get; init; }

    internal int ToAbiFlags()
    {
        var levelCode = (int)Level;
        if (levelCode < 0 || levelCode > 5)
            throw new ArgumentOutOfRangeException(nameof(Level), $"Unsupported optimization level: {Level}");

        var sizeDefaultStrip = Level is OptimizationLevel.Os or OptimizationLevel.Oz;
        var stripDebug = StripDebug ?? sizeDefaultStrip;
        var stripProducers = StripProducers ?? sizeDefaultStrip;

        var flags = levelCode;
        if (Converge) flags |= FlagConverge;
        if (stripDebug)
            flags |= FlagStripDebug;
        else if (sizeDefaultStrip && StripDebug == false)
            flags |= FlagKeepDebug;
        if (stripProducers) flags |= FlagStripProducers;
        if (StripTargetFeatures) flags |= FlagStripTargetFeatures;
        if (EmitWat) flags |= FlagEmitWat;
        if (OptimizeForWire) flags |= FlagOptimizeForWire;
        if (EnableTailCall) flags |= FlagEnableTailCall;
        if (TrapsNeverHappen) flags |= FlagTrapsNeverHappen;
        if (EnableRelaxedSimd) flags |= FlagEnableRelaxedSimd;
        return flags;
    }
}
