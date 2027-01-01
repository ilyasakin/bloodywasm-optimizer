using System.Diagnostics;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Xunit;

namespace BloodyWasmOptimizer.Tests;

public sealed class WasmOptimizerTests
{
    private static string FindRepoRoot()
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir is not null)
        {
            if (File.Exists(Path.Combine(dir.FullName, "workspace.blood")))
                return dir.FullName;
            dir = dir.Parent;
        }
        throw new InvalidOperationException("Could not locate bloodywasm-optimizer repo root.");
    }

    private static string Sha256Hex(byte[] data) =>
        Convert.ToHexString(SHA256.HashData(data)).ToLowerInvariant();

    private static byte[] BuildSampleUnoptimizedWasm()
    {
        static List<byte> U32Leb(uint v)
        {
            var res = new List<byte>();
            do
            {
                byte b = (byte)(v & 0x7f);
                v >>= 7;
                if (v != 0) b |= 0x80;
                res.Add(b);
            } while (v != 0);
            return res;
        }

        static List<byte> S32Leb(int v)
        {
            var res = new List<byte>();
            bool more = true;
            while (more)
            {
                byte b = (byte)(v & 0x7f);
                v >>= 7;
                if ((v == 0 && (b & 0x40) == 0) || (v == -1 && (b & 0x40) != 0))
                    more = false;
                else
                    b |= 0x80;
                res.Add(b);
            }
            return res;
        }

        static List<byte> Section(byte id, IReadOnlyList<byte> payload)
        {
            var res = new List<byte> { id };
            res.AddRange(U32Leb((uint)payload.Count));
            res.AddRange(payload);
            return res;
        }

        static List<byte> CustomSection(string name, byte[] body)
        {
            var nameBytes = Encoding.UTF8.GetBytes(name);
            var payload = new List<byte>();
            payload.AddRange(U32Leb((uint)nameBytes.Length));
            payload.AddRange(nameBytes);
            payload.AddRange(body);
            return Section(0, payload);
        }

        var typeSec = Section(1, new byte[]
        {
            3,
            0x60, 1, 0x7f, 1, 0x7f,
            0x60, 1, 0x7f, 1, 0x7f,
            0x60, 0, 1, 0x7f,
        });

        var funcSec = Section(3, new byte[] { 3, 0, 1, 2 });
        var memSec = Section(5, new byte[] { 1, 0x00, 1 });

        var expCompute = Encoding.UTF8.GetBytes("compute");
        var expAnswer = Encoding.UTF8.GetBytes("answer");
        var expPayload = new List<byte> { 2, (byte)expCompute.Length };
        expPayload.AddRange(expCompute);
        expPayload.AddRange(new byte[] { 0x00, 0, (byte)expAnswer.Length });
        expPayload.AddRange(expAnswer);
        expPayload.AddRange(new byte[] { 0x00, 2 });
        var exportSec = Section(7, expPayload);

        var body0 = new List<byte> { 1, 2, 0x7f, 0x01, 0x20, 0, 0x41 };
        body0.AddRange(S32Leb(0));
        body0.AddRange(new byte[] { 0x6a, 0x21, 1, 0x20, 1, 0x41 });
        body0.AddRange(S32Leb(20));
        body0.Add(0x41);
        body0.AddRange(S32Leb(22));
        body0.AddRange(new byte[] { 0x6a, 0x6a, 0x01, 0x0b });

        var body1 = new List<byte> { 0, 0x20, 0, 0x41 };
        body1.AddRange(S32Leb(999));
        body1.AddRange(new byte[] { 0x6c, 0x0b });

        var body2 = new List<byte> { 0, 0x41 };
        body2.AddRange(S32Leb(6));
        body2.Add(0x41);
        body2.AddRange(S32Leb(7));
        body2.AddRange(new byte[] { 0x6c, 0x0b });

        var codePayload = new List<byte> { 3 };
        codePayload.AddRange(U32Leb((uint)body0.Count));
        codePayload.AddRange(body0);
        codePayload.AddRange(U32Leb((uint)body1.Count));
        codePayload.AddRange(body1);
        codePayload.AddRange(U32Leb((uint)body2.Count));
        codePayload.AddRange(body2);
        var codeSec = Section(10, codePayload);

        var nameCustom = CustomSection("name", new byte[] { 1, 2, 3, 4, 5, 6, 7, 8 });
        var producersCustom = CustomSection("producers", new byte[] { 1, 4, (byte)'t', (byte)'e', (byte)'s', (byte)'t' });

        var bytes = new List<byte> { 0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00 };
        bytes.AddRange(typeSec);
        bytes.AddRange(funcSec);
        bytes.AddRange(memSec);
        bytes.AddRange(exportSec);
        bytes.AddRange(codeSec);
        bytes.AddRange(nameCustom);
        bytes.AddRange(producersCustom);
        return bytes.ToArray();
    }

    private static byte[] BuildWasmWithOneImport() => new byte[]
    {
        0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
        0x01, 0x04, 0x01, 0x60, 0x00, 0x00,
        0x02, 0x0c, 0x01,
        0x03, (byte)'e', (byte)'n', (byte)'v',
        0x04, (byte)'h', (byte)'o', (byte)'o', (byte)'k',
        0x00, 0x00,
    };

    [Fact]
    public void EmbeddedModuleHasZeroHostImportsAndAbiVersion1()
    {
        using var opt = new WasmOptimizer();
        Assert.Equal(0, opt.HostImportCount);
        Assert.Equal(1, opt.AbiVersion);
        Assert.InRange(opt.WasmBytesLength, 1024, 1024 * 1024);
    }

    [Fact]
    public void RejectsModuleWithHostImports()
    {
        var ex = Assert.Throws<OptimizerException>(() => new WasmOptimizer(BuildWasmWithOneImport()));
        Assert.Contains("0 host imports", ex.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public void InspectReturnsValidStructuredJsonAndOptionalWat()
    {
        using var opt = new WasmOptimizer();
        var sample = BuildSampleUnoptimizedWasm();

        var json = opt.Inspect(sample, emitWat: true);
        using var doc = JsonDocument.Parse(json);
        var root = doc.RootElement;

        Assert.True(root.GetProperty("ok").GetBoolean());
        Assert.Equal(sample.Length, root.GetProperty("total_bytes").GetInt32());
        Assert.Equal(3, root.GetProperty("type_count").GetInt32());
        Assert.Equal(3, root.GetProperty("func_count").GetInt32());
        Assert.Equal(2, root.GetProperty("export_count").GetInt32());
        Assert.Contains("(module", root.GetProperty("wat").GetString());
    }

    [Theory]
    [InlineData(OptimizationLevel.O0, false)]
    [InlineData(OptimizationLevel.O1, false)]
    [InlineData(OptimizationLevel.O2, false)]
    [InlineData(OptimizationLevel.O3, false)]
    [InlineData(OptimizationLevel.Os, false)]
    [InlineData(OptimizationLevel.Oz, false)]
    [InlineData(OptimizationLevel.Oz, true)]
    public void OptimizeAcrossLevelsAndConvergeProducesValidWasm(OptimizationLevel level, bool converge)
    {
        using var opt = new WasmOptimizer();
        var sample = BuildSampleUnoptimizedWasm();

        var result = opt.Optimize(sample, new OptimizeOptions
        {
            Level = level,
            Converge = converge,
            EmitWat = level == OptimizationLevel.Oz,
        });

        Assert.Equal(sample.Length, result.OriginalBytes);
        Assert.Equal(result.Wasm.Length, result.OptimizedBytes);
        Assert.True(result.Wasm.Length >= 8);
        Assert.Equal(new byte[] { 0x00, 0x61, 0x73, 0x6d }, result.Wasm[..4]);
        Assert.False(string.IsNullOrWhiteSpace(result.ReportJson));

        if (level == OptimizationLevel.Oz)
        {
            Assert.True(result.OptimizedBytes < result.OriginalBytes);
            Assert.NotNull(result.Wat);
            Assert.Contains("(module", result.Wat);
        }

        // Validate output via Wasmtime itself and verify compute(100) == 142 and answer() == 42
        using var engine = new Wasmtime.Engine();
        using var mod = Wasmtime.Module.FromBytes(engine, "opt.wasm", result.Wasm);
        using var store = new Wasmtime.Store(engine);
        using var linker = new Wasmtime.Linker(engine);
        var inst = linker.Instantiate(store, mod);
        Assert.Equal(142, inst.GetFunction<int, int>("compute")!(100));
        Assert.Equal(42, inst.GetFunction<int>("answer")!());
    }

    [Fact]
    public void HandlesInvalidInputWithoutPoisoningOptimizer()
    {
        using var opt = new WasmOptimizer();

        Assert.Throws<OptimizerException>(() => opt.Optimize(Array.Empty<byte>()));
        Assert.Throws<OptimizerException>(() => opt.Optimize(new byte[] { 0xDE, 0xAD, 0xBE, 0xEF }));
        Assert.Throws<OptimizerException>(() => opt.Inspect(new byte[] { 0x00, 0x61, 0x73 }));

        var ok = opt.Optimize(BuildSampleUnoptimizedWasm(), new OptimizeOptions { Level = OptimizationLevel.Oz });
        Assert.True(ok.OptimizedBytes < ok.OriginalBytes);
    }

    [Fact]
    public void ResetAndDisposeLifecycleWorkCleanly()
    {
        var opt = new WasmOptimizer();
        var sample = BuildSampleUnoptimizedWasm();

        var r1 = opt.Optimize(sample, new OptimizeOptions { Level = OptimizationLevel.Oz, Converge = true });
        opt.Reset();
        var r2 = opt.Optimize(sample, new OptimizeOptions { Level = OptimizationLevel.Oz, Converge = true });
        Assert.Equal(Sha256Hex(r1.Wasm), Sha256Hex(r2.Wasm));

        opt.Dispose();
        Assert.Throws<ObjectDisposedException>(() => opt.Optimize(sample));
    }

    [Theory]
    [InlineData(OptimizationLevel.O2, false, "-O2")]
    [InlineData(OptimizationLevel.O3, false, "-O3")]
    [InlineData(OptimizationLevel.Oz, false, "-Oz")]
    [InlineData(OptimizationLevel.Oz, true, "-Oz --converge")]
    public void MatchesNativeCliSha256BitIdenticallyOnRealWasmBinary(
        OptimizationLevel level,
        bool converge,
        string cliFlags)
    {
        var repoRoot = FindRepoRoot();
        var cliPath = Path.Combine(repoRoot, "dist", "bloodywasm-optimizer");
        var targetWasmPath = Path.Combine(repoRoot, "dist", "bloodywasm-optimizer.wasm");
        Assert.True(File.Exists(cliPath), $"Missing native CLI at {cliPath}");
        Assert.True(File.Exists(targetWasmPath), $"Missing target Wasm at {targetWasmPath}");

        var inputBytes = File.ReadAllBytes(targetWasmPath);
        using var opt = new WasmOptimizer();
        var sdkResult = opt.Optimize(inputBytes, new OptimizeOptions
        {
            Level = level,
            Converge = converge,
        });

        var cliOutPath = Path.Combine(Path.GetTempPath(), $"bwo-dotnet-parity-{Guid.NewGuid():N}.wasm");
        try
        {
            var psi = new ProcessStartInfo(cliPath)
            {
                RedirectStandardError = true,
                RedirectStandardOutput = true,
                UseShellExecute = false,
            };
            foreach (var arg in cliFlags.Split(' ', StringSplitOptions.RemoveEmptyEntries))
                psi.ArgumentList.Add(arg);
            psi.ArgumentList.Add(targetWasmPath);
            psi.ArgumentList.Add("-o");
            psi.ArgumentList.Add(cliOutPath);

            using var proc = Process.Start(psi) ?? throw new InvalidOperationException("Failed to start CLI");
            var stderr = proc.StandardError.ReadToEnd();
            proc.WaitForExit();
            Assert.True(proc.ExitCode == 0, $"CLI exited with {proc.ExitCode}: {stderr}");

            var cliBytes = File.ReadAllBytes(cliOutPath);
            Assert.Equal(cliBytes.Length, sdkResult.OptimizedBytes);
            Assert.Equal(Sha256Hex(cliBytes), Sha256Hex(sdkResult.Wasm));
            if (level is OptimizationLevel.Os or OptimizationLevel.Oz)
                Assert.True(sdkResult.OptimizedBytes <= sdkResult.OriginalBytes);
            else
                Assert.True(sdkResult.OptimizedBytes > 0);
        }
        finally
        {
            if (File.Exists(cliOutPath))
                File.Delete(cliOutPath);
        }
    }
}
