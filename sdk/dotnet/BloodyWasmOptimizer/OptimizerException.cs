namespace BloodyWasmOptimizer;

/// <summary>
/// Exception thrown when <see cref="WasmOptimizer"/> fails to load the Wasm module,
/// rejects invalid input, or recovers from a WebAssembly runtime trap.
/// </summary>
public sealed class OptimizerException : Exception
{
    /// <summary>
    /// Native ABI error code returned by the Wasm module (or <c>-1</c> for host-side errors).
    /// </summary>
    public int ErrorCode { get; }

    /// <summary>
    /// Initializes a new <see cref="OptimizerException"/>.
    /// </summary>
    public OptimizerException(string message, int errorCode = -1, Exception? innerException = null)
        : base(message, innerException)
    {
        ErrorCode = errorCode;
    }
}
