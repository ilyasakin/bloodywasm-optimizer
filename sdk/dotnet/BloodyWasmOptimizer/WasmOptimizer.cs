using System.Diagnostics;
using System.Text;
using Wasmtime;

namespace BloodyWasmOptimizer;

/// <summary>
/// Pure-Blood, zero-import WebAssembly binary optimizer running inside Wasmtime.
/// Guarantees zero WebAssembly host imports, thread-safe execution, automatic trap recovery,
/// and 100% SHA-256 bit-identical parity with the native <c>bloodywasm-optimizer</c> CLI.
/// </summary>
public sealed class WasmOptimizer : IDisposable
{
    private const string EmbeddedWasmResourceName = "BloodyWasmOptimizer.bloodywasm-optimizer.wasm";

    private readonly object _gate = new();
    private readonly Engine _engine;
    private readonly Wasmtime.Module _module;

    private Store _store = null!;
    private Instance _instance = null!;
    private Memory _memory = null!;

    private Func<int, int, int> _bloodAlloc = null!;
    private Action<int, int> _bloodFree = null!;
    private Func<int> _abiVersion = null!;
    private Func<long> _create = null!;
    private Func<long, int> _destroy = null!;
    private Func<long, int, int, int, int> _optimizeWasm = null!;
    private Func<long, int> _lastOutputLen = null!;
    private Func<long, int, int, int> _copyOutput = null!;
    private Func<long, int> _freeOutput = null!;
    private Func<long, int, int, int, int> _inspectWasm = null!;
    private Func<long, int> _lastReportJsonLen = null!;
    private Func<long, int, int, int> _lastReportJson = null!;
    private Func<long, int> _lastWatLen = null!;
    private Func<long, int, int, int> _lastWat = null!;
    private Func<long, int> _lastErrorLen = null!;
    private Func<long, int, int, int> _lastError = null!;

    private long _handle;
    private bool _disposed;

    /// <summary>ABI version reported by <c>abi_version()</c>.</summary>
    public int AbiVersion { get; private set; }

    /// <summary>Number of WebAssembly host imports required by the module (always <c>0</c>).</summary>
    public int HostImportCount { get; }

    /// <summary>Raw byte length of the loaded <c>bloodywasm-optimizer.wasm</c> binary.</summary>
    public int WasmBytesLength { get; }

    /// <summary>Number of automatic trap recoveries performed on this optimizer instance.</summary>
    public int RecoveryCount { get; private set; }

    /// <summary>
    /// Initializes a new <see cref="WasmOptimizer"/> from the embedded zero-import <c>bloodywasm-optimizer.wasm</c> resource.
    /// </summary>
    public WasmOptimizer()
        : this(LoadEmbeddedWasmBytes())
    {
    }

    /// <summary>
    /// Initializes a new <see cref="WasmOptimizer"/> from a <c>bloodywasm-optimizer.wasm</c> file path.
    /// </summary>
    public WasmOptimizer(string wasmPath)
        : this(File.ReadAllBytes(wasmPath ?? throw new ArgumentNullException(nameof(wasmPath))))
    {
    }

    /// <summary>
    /// Initializes a new <see cref="WasmOptimizer"/> from raw <c>bloodywasm-optimizer.wasm</c> bytes.
    /// Verifies that the Wasm module declares zero host imports before instantiation.
    /// </summary>
    public WasmOptimizer(byte[] wasmBytes)
    {
        if (wasmBytes is null)
            throw new ArgumentNullException(nameof(wasmBytes));
        if (wasmBytes.Length == 0)
            throw new OptimizerException("bloodywasm-optimizer.wasm bytes cannot be empty.");

        WasmBytesLength = wasmBytes.Length;
        _engine = new Engine();
        try
        {
            _module = Wasmtime.Module.FromBytes(_engine, "bloodywasm-optimizer.wasm", wasmBytes);

            HostImportCount = _module.Imports.Count;
            if (HostImportCount != 0)
            {
                var names = string.Join(", ", _module.Imports.Select(i => $"{i.ModuleName}.{i.Name}"));
                throw new OptimizerException(
                    $"bloodywasm-optimizer.wasm must have 0 host imports, found {HostImportCount}: {names}");
            }

            InstantiateClean();
        }
        catch
        {
            _store?.Dispose();
            _module?.Dispose();
            _engine.Dispose();
            throw;
        }
    }

    /// <summary>
    /// Optimizes a WebAssembly binary with the specified options and returns the optimized bytes,
    /// structured JSON telemetry report, and optional WAT disassembly.
    /// </summary>
    public OptimizeResult Optimize(byte[] wasm, OptimizeOptions? options = null)
    {
        if (wasm is null)
            throw new ArgumentNullException(nameof(wasm));

        var opts = options ?? new OptimizeOptions();
        var flags = opts.ToAbiFlags();
        var sw = Stopwatch.StartNew();

        lock (_gate)
        {
            EnsureNotDisposed();

            (int Ptr, int Len) inSlice = (0, 0);
            var trapped = false;
            try
            {
                inSlice = WriteBytes(wasm);
                var rc = _optimizeWasm(_handle, inSlice.Ptr, inSlice.Len, flags);
                if (rc < 0)
                {
                    var errMsg = ReadStringBuffer(_lastErrorLen, _lastError);
                    _freeOutput(_handle);
                    throw new OptimizerException(
                        string.IsNullOrEmpty(errMsg) ? $"optimize_wasm failed with code {rc}" : errMsg,
                        rc);
                }

                var outBytes = ReadOutputBytes(rc);
                var reportJson = ReadStringBuffer(_lastReportJsonLen, _lastReportJson);
                var wat = opts.EmitWat ? ReadStringBuffer(_lastWatLen, _lastWat) : null;
                _freeOutput(_handle);

                if (string.IsNullOrEmpty(wat))
                    wat = null;

                sw.Stop();
                return new OptimizeResult(
                    outBytes,
                    reportJson,
                    wat,
                    wasm.Length,
                    outBytes.Length,
                    sw.Elapsed.TotalMilliseconds);
            }
            catch (WasmtimeException ex)
            {
                trapped = true;
                RecoverFromTrap(ex);
                throw; // unreachable
            }
            finally
            {
                if (!trapped)
                    FreeSlice(inSlice);
            }
        }
    }

    /// <summary>
    /// Inspects a WebAssembly binary and returns the structured JSON inspection report.
    /// </summary>
    /// <param name="wasm">Raw WebAssembly binary bytes.</param>
    /// <param name="emitWat">When <see langword="true"/>, includes WAT disassembly in the returned JSON.</param>
    public string Inspect(byte[] wasm, bool emitWat = false)
    {
        if (wasm is null)
            throw new ArgumentNullException(nameof(wasm));

        var flags = emitWat ? OptimizeOptions.FlagEmitWat : 0;

        lock (_gate)
        {
            EnsureNotDisposed();

            (int Ptr, int Len) inSlice = (0, 0);
            var trapped = false;
            try
            {
                inSlice = WriteBytes(wasm);
                var rc = _inspectWasm(_handle, inSlice.Ptr, inSlice.Len, flags);
                if (rc < 0)
                {
                    var errMsg = ReadStringBuffer(_lastErrorLen, _lastError);
                    _freeOutput(_handle);
                    throw new OptimizerException(
                        string.IsNullOrEmpty(errMsg) ? $"inspect_wasm failed with code {rc}" : errMsg,
                        rc);
                }

                var json = ReadStringBuffer(_lastReportJsonLen, _lastReportJson);
                _freeOutput(_handle);
                return json;
            }
            catch (WasmtimeException ex)
            {
                trapped = true;
                RecoverFromTrap(ex);
                throw; // unreachable
            }
            finally
            {
                if (!trapped)
                    FreeSlice(inSlice);
            }
        }
    }

    /// <summary>
    /// Replaces the underlying Wasm instance with a brand-new clean instance from the cached compiled module.
    /// </summary>
    public void Reset()
    {
        lock (_gate)
        {
            EnsureNotDisposed();

            if (_handle != 0)
            {
                try
                {
                    _destroy(_handle);
                }
                catch
                {
                    // Ignore traps while tearing down previous instance.
                }
                _handle = 0;
            }

            _store.Dispose();
            InstantiateClean();
        }
    }

    /// <summary>
    /// Releases the underlying Wasm handle and Wasmtime runtime resources.
    /// </summary>
    public void Dispose()
    {
        lock (_gate)
        {
            if (_disposed)
                return;

            _disposed = true;
            if (_handle != 0)
            {
                try
                {
                    _destroy(_handle);
                }
                catch
                {
                    // Ignore traps during disposal.
                }
                _handle = 0;
            }

            _store?.Dispose();
            _module.Dispose();
            _engine.Dispose();
        }
    }

    private void InstantiateClean()
    {
        _store = new Store(_engine);
        using var linker = new Linker(_engine);
        _instance = linker.Instantiate(_store, _module);

        _memory = _instance.GetMemory("memory")
            ?? throw new OptimizerException("bloodywasm-optimizer.wasm is missing exported memory.");

        _bloodAlloc = RequireFunc<int, int, int>("blood_alloc");
        _bloodFree = RequireAction<int, int>("blood_free");
        _abiVersion = RequireFunc<int>("abi_version");
        _create = RequireFunc<long>("create");
        _destroy = RequireFunc<long, int>("destroy");
        _optimizeWasm = RequireFunc<long, int, int, int, int>("optimize_wasm");
        _lastOutputLen = RequireFunc<long, int>("last_output_len");
        _copyOutput = RequireFunc<long, int, int, int>("copy_output");
        _freeOutput = RequireFunc<long, int>("free_output");
        _inspectWasm = RequireFunc<long, int, int, int, int>("inspect_wasm");
        _lastReportJsonLen = RequireFunc<long, int>("last_report_json_len");
        _lastReportJson = RequireFunc<long, int, int, int>("last_report_json");
        _lastWatLen = RequireFunc<long, int>("last_wat_len");
        _lastWat = RequireFunc<long, int, int, int>("last_wat");
        _lastErrorLen = RequireFunc<long, int>("last_error_len");
        _lastError = RequireFunc<long, int, int, int>("last_error");

        var ctors = _instance.GetAction("__wasm_call_ctors");
        ctors?.Invoke();

        AbiVersion = _abiVersion();
        _handle = _create();
        if (_handle == 0)
            throw new OptimizerException("create() failed to allocate optimizer handle.");
    }

    private void RecoverFromTrap(WasmtimeException trapEx)
    {
        _handle = 0;
        try
        {
            _store?.Dispose();
            InstantiateClean();
            RecoveryCount += 1;
        }
        catch (Exception reinitEx)
        {
            _disposed = true;
            throw new OptimizerException(
                "Wasm runtime trap; failed to re-instantiate clean optimizer instance.",
                -1,
                reinitEx);
        }

        throw new OptimizerException(
            "Wasm runtime trap; optimizer instance recovered cleanly.",
            -1,
            trapEx);
    }

    private void EnsureNotDisposed()
    {
        if (_disposed || _handle == 0)
            throw new ObjectDisposedException(nameof(WasmOptimizer));
    }

    private (int Ptr, int Len) WriteBytes(byte[] bytes)
    {
        if (bytes.Length == 0)
            return (0, 0);

        var ptr = _bloodAlloc(bytes.Length, 16);
        if (ptr == 0)
            throw new OptimizerException($"Wasm blood_alloc({bytes.Length}) failed.");

        bytes.AsSpan().CopyTo(_memory.GetSpan((long)(uint)ptr, bytes.Length));
        return (ptr, bytes.Length);
    }

    private void FreeSlice((int Ptr, int Len) slice)
    {
        if (slice.Ptr != 0 && slice.Len > 0)
            _bloodFree(slice.Ptr, slice.Len);
    }

    private byte[] ReadOutputBytes(int fallbackLen)
    {
        var len = _lastOutputLen(_handle);
        if (len <= 0 && fallbackLen > 0)
            len = fallbackLen;
        if (len <= 0)
            return Array.Empty<byte>();

        var ptr = _bloodAlloc(len, 16);
        if (ptr == 0)
            throw new OptimizerException($"Wasm blood_alloc({len}) failed for output buffer.");

        try
        {
            var copied = _copyOutput(_handle, ptr, len);
            if (copied < 0)
                throw new OptimizerException($"copy_output failed with code {copied}", copied);

            var result = new byte[copied];
            _memory.GetSpan((long)(uint)ptr, copied).CopyTo(result);
            return result;
        }
        finally
        {
            _bloodFree(ptr, len);
        }
    }

    private string ReadStringBuffer(Func<long, int> lenFn, Func<long, int, int, int> copyFn)
    {
        var len = lenFn(_handle);
        if (len <= 0)
            return string.Empty;

        var ptr = _bloodAlloc(len, 16);
        if (ptr == 0)
            return string.Empty;

        try
        {
            var copied = copyFn(_handle, ptr, len);
            if (copied <= 0)
                return string.Empty;

            return Encoding.UTF8.GetString(_memory.GetSpan((long)(uint)ptr, copied));
        }
        finally
        {
            _bloodFree(ptr, len);
        }
    }

    private Func<TResult> RequireFunc<TResult>(string name) where TResult : struct =>
        _instance.GetFunction<TResult>(name)
            ?? throw new OptimizerException($"bloodywasm-optimizer.wasm is missing required export: {name}");

    private Func<T1, TResult> RequireFunc<T1, TResult>(string name) where TResult : struct =>
        _instance.GetFunction<T1, TResult>(name)
            ?? throw new OptimizerException($"bloodywasm-optimizer.wasm is missing required export: {name}");

    private Func<T1, T2, TResult> RequireFunc<T1, T2, TResult>(string name) where TResult : struct =>
        _instance.GetFunction<T1, T2, TResult>(name)
            ?? throw new OptimizerException($"bloodywasm-optimizer.wasm is missing required export: {name}");

    private Func<T1, T2, T3, TResult> RequireFunc<T1, T2, T3, TResult>(string name) where TResult : struct =>
        _instance.GetFunction<T1, T2, T3, TResult>(name)
            ?? throw new OptimizerException($"bloodywasm-optimizer.wasm is missing required export: {name}");

    private Func<T1, T2, T3, T4, TResult> RequireFunc<T1, T2, T3, T4, TResult>(string name) where TResult : struct =>
        _instance.GetFunction<T1, T2, T3, T4, TResult>(name)
            ?? throw new OptimizerException($"bloodywasm-optimizer.wasm is missing required export: {name}");

    private Action<T1, T2> RequireAction<T1, T2>(string name) =>
        _instance.GetAction<T1, T2>(name)
            ?? throw new OptimizerException($"bloodywasm-optimizer.wasm is missing required export: {name}");

    private static byte[] LoadEmbeddedWasmBytes()
    {
        var asm = typeof(WasmOptimizer).Assembly;
        using var stream = asm.GetManifestResourceStream(EmbeddedWasmResourceName)
            ?? throw new OptimizerException(
                $"Embedded resource \"{EmbeddedWasmResourceName}\" not found in {asm.GetName().Name}.");

        using var ms = new MemoryStream((int)stream.Length);
        stream.CopyTo(ms);
        return ms.ToArray();
    }
}
