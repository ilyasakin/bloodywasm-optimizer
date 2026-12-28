namespace BloodyWasmOptimizer;

/// <summary>
/// Result returned by <see cref="WasmOptimizer.Optimize"/>.
/// </summary>
public sealed class OptimizeResult
{
    /// <summary>
    /// Creates a new <see cref="OptimizeResult"/>.
    /// </summary>
    public OptimizeResult(
        byte[] wasm,
        string reportJson,
        string? wat,
        int originalBytes,
        int optimizedBytes,
        double elapsedMs)
    {
        Wasm = wasm;
        ReportJson = reportJson;
        Wat = wat;
        OriginalBytes = originalBytes;
        OptimizedBytes = optimizedBytes;
        ElapsedMs = elapsedMs;
    }

    /// <summary>Optimized WebAssembly binary bytes.</summary>
    public byte[] Wasm { get; }

    /// <summary>Structured JSON pass-by-pass telemetry report emitted by the optimizer.</summary>
    public string ReportJson { get; }

    /// <summary>Optional WAT disassembly of the optimized module (populated when <c>EmitWat = true</c>).</summary>
    public string? Wat { get; }

    /// <summary>Input binary size in bytes.</summary>
    public int OriginalBytes { get; }

    /// <summary>Output binary size in bytes.</summary>
    public int OptimizedBytes { get; }

    /// <summary>Net bytes saved (<c>OriginalBytes - OptimizedBytes</c>).</summary>
    public int SavedBytes => OriginalBytes - OptimizedBytes;

    /// <summary>Percentage of bytes saved (<c>SavedBytes / OriginalBytes * 100</c>).</summary>
    public double SavedPercent => OriginalBytes > 0 ? (SavedBytes / (double)OriginalBytes) * 100.0 : 0.0;

    /// <summary>Wall-clock optimization time in milliseconds.</summary>
    public double ElapsedMs { get; }
}
