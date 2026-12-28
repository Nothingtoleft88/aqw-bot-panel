using System.Text;

namespace AkiwekRunner.Core.Compile;

public sealed record SourceFile(string Path, string Text, bool IsMain);

public sealed record MissingInclude(string FromFile, int Line, string Directive, bool Refused = false, bool NotSource = false);

public sealed record ResolvedScript(
    SourceFile Main,
    IReadOnlyList<SourceFile> Includes,
    IReadOnlyList<string> References,
    IReadOnlyList<MissingInclude> Missing,
    string ScriptsRoot)
{
    public IEnumerable<SourceFile> AllSources => new[] { Main }.Concat(Includes);
}

/// <summary>Resolves //cs_include and //cs_ref directives safely inside a scripts root directory (and optional virtual map).</summary>
public sealed class IncludeResolver
{
    private readonly string _scriptsRoot;
    private readonly Dictionary<string, string> _virtualFiles;
    private readonly Dictionary<string, string> _diskFiles;

    public IncludeResolver(string scriptsRoot, IReadOnlyDictionary<string, string>? virtualFiles = null)
    {
        Directory.CreateDirectory(scriptsRoot);
        _scriptsRoot = NormalizePath(Path.GetFullPath(scriptsRoot));
        _virtualFiles = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        _diskFiles = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        try
        {
            string rootPrefix = _scriptsRoot.TrimEnd('/') + "/";
            foreach (string file in Directory.EnumerateFiles(_scriptsRoot, "*.cs", SearchOption.AllDirectories))
            {
                string norm = NormalizePath(Path.GetFullPath(file));
                if (norm.StartsWith(rootPrefix, StringComparison.OrdinalIgnoreCase))
                {
                    string rel = norm.Substring(rootPrefix.Length);
                    _diskFiles.TryAdd(rel, norm);
                }
            }
        }
        catch { }
        if (virtualFiles != null)
        {
            foreach (var kv in virtualFiles)
            {
                string? rel = RelativeUnderRoot(kv.Key);
                if (rel != null) _virtualFiles[rel] = kv.Value;
            }
        }
    }

    public ResolvedScript ResolveFile(string scriptPath)
    {
        string full = Path.GetFullPath(scriptPath);
        if (!File.Exists(full))
            throw new FileNotFoundException($"Script tidak ditemukan: {full}", full);
        return ResolveText(full, File.ReadAllText(full, Encoding.UTF8));
    }

    public ResolvedScript ResolveText(string virtualOrFullMainPath, string mainText)
    {
        string mainDisplayPath = virtualOrFullMainPath.Contains(Path.DirectorySeparatorChar) || virtualOrFullMainPath.Contains('/')
            ? virtualOrFullMainPath
            : Path.Combine(_scriptsRoot, virtualOrFullMainPath);

        List<MissingInclude> missing = new();
        List<string> references = new();
        List<SourceFile> includes = new();
        HashSet<string> seenRel = new(StringComparer.OrdinalIgnoreCase);
        Queue<(string RelPath, string DisplayPath, string Text)> pending = new();

        seenRel.Add(RelativeUnderRoot(mainDisplayPath) ?? Path.GetFileName(mainDisplayPath));
        string mainStripped = Strip(mainDisplayPath, mainText, wholeFile: true, pending, references, missing, seenRel);
        SourceFile main = new(mainDisplayPath, mainStripped, IsMain: true);

        while (pending.Count > 0)
        {
            var (rel, disp, raw) = pending.Dequeue();
            string stripped = Strip(disp, raw, wholeFile: false, pending, references, missing, seenRel);
            includes.Add(new SourceFile(disp, stripped, IsMain: false));
        }

        return new ResolvedScript(main, includes, references.Distinct(StringComparer.OrdinalIgnoreCase).ToList(), missing, _scriptsRoot);
    }

    private string Strip(
        string filePath,
        string text,
        bool wholeFile,
        Queue<(string RelPath, string DisplayPath, string Text)> pending,
        List<string> references,
        List<MissingInclude> missing,
        HashSet<string> seen)
    {
        string[] lines = text.Replace("\r\n", "\n").Split('\n');
        for (int i = 0; i < lines.Length; i++)
        {
            string line = lines[i].Trim();
            if (!wholeFile && line.StartsWith("using ", StringComparison.Ordinal))
                break;

            string[] parts = line.Split((char[]?)null, 2, StringSplitOptions.RemoveEmptyEntries);
            if (parts.Length != 2)
                continue;
            bool isInc = parts[0].Equals("//cs_include", StringComparison.OrdinalIgnoreCase);
            bool isRef = parts[0].Equals("//cs_ref", StringComparison.OrdinalIgnoreCase);
            if (!isInc && !isRef)
                continue;

            lines[i] = string.Empty;
            string arg = parts[1].Trim().Trim('"');
            if (isInc && !arg.EndsWith(".cs", StringComparison.OrdinalIgnoreCase))
            {
                missing.Add(new(filePath, i + 1, line, Refused: true, NotSource: true));
                continue;
            }

            (string? rel, string? disp, string? content, bool refused) = Locate(filePath, arg);
            if (rel == null || disp == null)
            {
                missing.Add(new(filePath, i + 1, line, Refused: refused));
                continue;
            }

            if (isRef)
            {
                references.Add(disp);
            }
            else if (content != null && seen.Add(rel))
            {
                if (seen.Count > 2001) throw new InvalidOperationException("Terlalu banyak file //cs_include (>2000).");
                pending.Enqueue((rel, disp, content));
            }
        }
        return string.Join('\n', lines);
    }

    private (string? Rel, string? DisplayPath, string? Content, bool Refused) Locate(string callerPath, string argument)
    {
        string? rel = RelativeUnderRoot(argument);
        if (rel == null)
            return (null, null, null, true);

        if (_virtualFiles.TryGetValue(rel, out string? vText))
            return (rel, Path.Combine(_scriptsRoot, rel.Replace('/', Path.DirectorySeparatorChar)), vText, false);

        string candidate = NormalizePath(Path.GetFullPath(Path.Combine(_scriptsRoot, rel.Replace('/', Path.DirectorySeparatorChar))));
        if (IsUnder(candidate, _scriptsRoot) && File.Exists(candidate))
            return (rel, candidate, File.ReadAllText(candidate, Encoding.UTF8), false);

        // Case-insensitive lookup for case-sensitive filesystems (Android ext4/f2fs, Linux)
        if (_diskFiles.TryGetValue(rel, out string? indexedFull) && File.Exists(indexedFull))
        {
            string canonicalRel = indexedFull.Substring(_scriptsRoot.TrimEnd('/').Length + 1);
            return (canonicalRel, indexedFull, File.ReadAllText(indexedFull, Encoding.UTF8), false);
        }

        // Fallback: relative to caller directory if caller sits under _scriptsRoot (still strictly jailed inside _scriptsRoot)
        string? callerDir = Path.GetDirectoryName(NormalizePath(Path.GetFullPath(callerPath)));
        if (!string.IsNullOrEmpty(callerDir) && IsUnder(callerDir + "/", _scriptsRoot))
        {
            string localCand = NormalizePath(Path.GetFullPath(Path.Combine(callerDir, argument.Replace('\\', Path.DirectorySeparatorChar))));
            if (IsUnder(localCand, _scriptsRoot))
            {
                string localRel = localCand.Substring(_scriptsRoot.TrimEnd('/').Length + 1);
                if (File.Exists(localCand))
                    return (localRel, localCand, File.ReadAllText(localCand, Encoding.UTF8), false);
                if (_diskFiles.TryGetValue(localRel, out string? localIndexed) && File.Exists(localIndexed))
                {
                    string canonicalLocalRel = localIndexed.Substring(_scriptsRoot.TrimEnd('/').Length + 1);
                    return (canonicalLocalRel, localIndexed, File.ReadAllText(localIndexed, Encoding.UTF8), false);
                }
            }
        }

        return (null, null, null, false);
    }

    private static string NormalizePath(string p) => p.Replace('\\', '/');

    private static bool IsUnder(string path, string root)
        => path.StartsWith(root.TrimEnd('/') + "/", StringComparison.OrdinalIgnoreCase);

    internal static string? RelativeUnderRoot(string written)
    {
        string p = written.Trim().Replace('\\', '/');
        if (p.Length >= 8 && p[..8].Equals("scripts/", StringComparison.OrdinalIgnoreCase))
            p = p[8..];
        string[] parts = p.Split('/').Where(c => c.Length > 0 && c != ".").ToArray();
        if (parts.Length == 0 || p.StartsWith('/') || parts.Any(c => c == ".." || c.Contains(':')))
            return null;
        return string.Join('/', parts);
    }
}
