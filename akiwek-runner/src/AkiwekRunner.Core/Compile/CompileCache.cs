using System.Security.Cryptography;
using System.Text;
using Newtonsoft.Json;

namespace AkiwekRunner.Core.Compile;

/// <summary>Disk SHA-256 cache for compiled Akiwek assemblies + metadata to make repeated runs instant on PC and Android.</summary>
public sealed class CompileCache(string cacheDir)
{
    private sealed record CachedMeta(
        string? MainTypeName,
        bool DontPreconfigure,
        List<ScriptOptionDescriptor> Options,
        List<ScriptDiagnostic> Diagnostics);

    public static string ComputeKey(ResolvedScript resolved)
    {
        using var sha = SHA256.Create();
        void HashStr(string s)
        {
            byte[] b = Encoding.UTF8.GetBytes(s);
            sha.TransformBlock(b, 0, b.Length, null, 0);
        }
        HashStr("v1:");
        HashStr(resolved.Main.Text);
        foreach (SourceFile inc in resolved.Includes.OrderBy(i => i.Path, StringComparer.OrdinalIgnoreCase))
        {
            HashStr("|INC|");
            HashStr(Path.GetFileName(inc.Path).ToLowerInvariant());
            HashStr(":");
            HashStr(inc.Text);
        }
        sha.TransformFinalBlock(Array.Empty<byte>(), 0, 0);
        return Convert.ToHexString(sha.Hash!).ToLowerInvariant();
    }

    public CompileResult? TryGet(ResolvedScript resolved)
    {
        if (string.IsNullOrWhiteSpace(cacheDir)) return null;
        try
        {
            string key = ComputeKey(resolved);
            string dllPath = Path.Combine(cacheDir, $"{key}.dll");
            string metaPath = Path.Combine(cacheDir, $"{key}.json");
            if (!File.Exists(dllPath) || !File.Exists(metaPath)) return null;
            CachedMeta? meta = JsonConvert.DeserializeObject<CachedMeta>(File.ReadAllText(metaPath, Encoding.UTF8));
            if (meta == null || string.IsNullOrEmpty(meta.MainTypeName)) return null;
            byte[] bytes = File.ReadAllBytes(dllPath);
            if (bytes.Length == 0) return null;
            return new CompileResult(true, bytes, meta.MainTypeName, meta.Diagnostics, meta.Options, meta.DontPreconfigure, resolved);
        }
        catch
        {
            return null;
        }
    }

    public void Put(ResolvedScript resolved, CompileResult result)
    {
        if (!result.Success || result.AssemblyBytes == null || string.IsNullOrWhiteSpace(cacheDir)) return;
        try
        {
            Directory.CreateDirectory(cacheDir);
            string key = ComputeKey(resolved);
            string dllPath = Path.Combine(cacheDir, $"{key}.dll");
            string metaPath = Path.Combine(cacheDir, $"{key}.json");
            File.WriteAllBytes(dllPath, result.AssemblyBytes);
            CachedMeta meta = new(
                result.MainTypeName,
                result.DontPreconfigure,
                result.Options.ToList(),
                result.Diagnostics.ToList());
            File.WriteAllText(metaPath, JsonConvert.SerializeObject(meta), Encoding.UTF8);
        }
        catch { }
    }
}
