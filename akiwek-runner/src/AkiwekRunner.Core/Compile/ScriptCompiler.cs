using System.Collections.Concurrent;
using System.Collections.Immutable;
using System.Globalization;
using System.Reflection;
using System.Reflection.Metadata;
using System.Runtime.Loader;
using System.Text;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;
using Microsoft.CodeAnalysis.Emit;
using Microsoft.CodeAnalysis.Text;
using Newtonsoft.Json;
using Akiwek.Core.Interfaces;
using Akiwek.Core.Options;

namespace AkiwekRunner.Core.Compile;

public sealed record ScriptDiagnostic(
    [property: JsonProperty("severity")] string Severity,
    [property: JsonProperty("id")] string Id,
    [property: JsonProperty("file")] string File,
    [property: JsonProperty("line")] int Line,
    [property: JsonProperty("column")] int Column,
    [property: JsonProperty("message")] string Message);

public sealed record ScriptOptionDescriptor(
    [property: JsonProperty("group")] string Group,
    [property: JsonProperty("name")] string Name,
    [property: JsonProperty("displayName")] string DisplayName,
    [property: JsonProperty("description")] string Description,
    [property: JsonProperty("type")] string Type,
    [property: JsonProperty("enumValues")] string[] EnumValues,
    [property: JsonProperty("defaultValue")] string DefaultValue);

public sealed record CompileResult(
    bool Success,
    byte[]? AssemblyBytes,
    string? MainTypeName,
    IReadOnlyList<ScriptDiagnostic> Diagnostics,
    IReadOnlyList<ScriptOptionDescriptor> Options,
    bool DontPreconfigure,
    ResolvedScript Script)
{
    public IEnumerable<ScriptDiagnostic> Errors => Diagnostics.Where(d => d.Severity == "error");
}

/// <summary>Compiles raw Akiwek C# scripts + //cs_include dependencies using Roslyn into an in-memory assembly.</summary>
public sealed class ScriptCompiler
{
    public static readonly ImmutableArray<string> GlobalNamespaces = ImmutableArray.Create(
        "System",
        "System.Collections",
        "System.Collections.Concurrent",
        "System.Collections.Generic",
        "System.Diagnostics",
        "System.Drawing",
        "System.Dynamic",
        "System.Globalization",
        "System.IO",
        "System.Linq",
        "System.Net",
        "System.Net.Http",
        "System.Reflection",
        "System.Runtime.CompilerServices",
        "System.Text",
        "System.Text.RegularExpressions",
        "System.Threading",
        "System.Threading.Tasks",
        "System.Timers",
        "System.Windows.Forms",
        "Akiwek.Core",
        "Akiwek.Core.Interfaces",
        "Akiwek.Core.Options",
        "Akiwek.Core.Utils",
        "Akiwek.Core.Models",
        "Akiwek.Core.Models.Auras",
        "Akiwek.Core.Models.Factions",
        "Akiwek.Core.Models.Items",
        "Akiwek.Core.Models.Monsters",
        "Akiwek.Core.Models.Players",
        "Akiwek.Core.Models.Quests",
        "Akiwek.Core.Models.Servers",
        "Akiwek.Core.Models.Shops",
        "Akiwek.Core.Models.Skills",
        "CommunityToolkit.Mvvm.DependencyInjection",
        "Newtonsoft.Json",
        "Newtonsoft.Json.Linq");

    private const string SettledNames = """
        global using DialogResult = Akiwek.Core.Models.DialogResult;
        global using MethodInvoker = System.Windows.Forms.MethodInvoker;
        """;

    private static readonly CSharpParseOptions ParseOptions = new(LanguageVersion.Latest, DocumentationMode.None);

    private static readonly CSharpCompilationOptions CompilationOptions = new(
        OutputKind.DynamicallyLinkedLibrary,
        optimizationLevel: OptimizationLevel.Release,
        concurrentBuild: true,
        deterministic: true,
        nullableContextOptions: NullableContextOptions.Disable,
        allowUnsafe: false);

    private static readonly Lazy<ImmutableArray<MetadataReference>> BaseReferences = new(LoadBaseReferences);
    private static readonly ConcurrentDictionary<string, (string Text, SyntaxTree Tree)> TreeCache = new(StringComparer.Ordinal);

    public CompileResult Compile(ResolvedScript resolved, bool extractOptions = true, bool emitAssembly = true)
    {
        List<ScriptDiagnostic> diagnostics = new();
        foreach (MissingInclude miss in resolved.Missing)
        {
            diagnostics.Add(miss.NotSource
                ? new ScriptDiagnostic("warning", "AKIWEK002", miss.FromFile, miss.Line, 1, $"include ditolak (hanya .cs): {miss.Directive}")
                : miss.Refused
                    ? new ScriptDiagnostic("warning", "AKIWEK002", miss.FromFile, miss.Line, 1, $"include ditolak (keluar root): {miss.Directive}")
                    : new ScriptDiagnostic("warning", "AKIWEK001", miss.FromFile, miss.Line, 1, $"include tidak ditemukan: {miss.Directive}"));
        }

        string globalText = string.Concat(GlobalNamespaces.Select(n => $"global using {n};\n")) + SettledNames;
        SyntaxTree usingsTree = CSharpSyntaxTree.ParseText(SourceText.From(globalText, Encoding.UTF8), ParseOptions, "<akiwek global usings>");
        SyntaxTree mainTree = Parse(resolved.Main);

        List<SyntaxTree> trees = new() { usingsTree, mainTree };
        foreach (SourceFile inc in resolved.Includes)
            trees.Add(Parse(inc));

        List<MetadataReference> refs = new(BaseReferences.Value);
        foreach (string extraRef in resolved.References)
        {
            if (File.Exists(extraRef))
                refs.Add(MetadataReference.CreateFromFile(extraRef));
        }

        CSharpCompilation compilation = CSharpCompilation.Create(
            $"AkiwekScript_{Guid.NewGuid():N}",
            trees,
            refs,
            CompilationOptions);

        string? mainType = FindMainTypeName(compilation, mainTree);
        if (!emitAssembly)
        {
            var found = compilation.GetDiagnostics();
            diagnostics.AddRange(found
                .Where(d => d.Severity == DiagnosticSeverity.Error || (d.Severity == DiagnosticSeverity.Warning && d.WarningLevel <= 1))
                .Select(MapDiag));
            bool okDiag = !found.Any(d => d.Severity == DiagnosticSeverity.Error);
            return new CompileResult(okDiag, null, mainType, diagnostics, Array.Empty<ScriptOptionDescriptor>(), false, resolved);
        }

        using MemoryStream ms = new();
        EmitResult emitResult = compilation.Emit(ms, options: new EmitOptions(debugInformationFormat: DebugInformationFormat.Embedded));
        diagnostics.AddRange(emitResult.Diagnostics
            .Where(d => d.Severity == DiagnosticSeverity.Error || (d.Severity == DiagnosticSeverity.Warning && d.WarningLevel <= 1))
            .Select(MapDiag));

        if (!emitResult.Success)
            return new CompileResult(false, null, null, diagnostics, Array.Empty<ScriptOptionDescriptor>(), false, resolved);

        byte[] bytes = ms.ToArray();
        List<ScriptOptionDescriptor> options = new();
        bool dontPreconfigure = false;

        if (extractOptions && mainType != null)
        {
            (options, dontPreconfigure) = InspectCompiledOptions(bytes, mainType);
        }

        return new CompileResult(true, bytes, mainType, diagnostics, options, dontPreconfigure, resolved);
    }

    private static string? FindMainTypeName(CSharpCompilation compilation, SyntaxTree mainTree)
    {
        SemanticModel model = compilation.GetSemanticModel(mainTree);
        var root = mainTree.GetRoot();
        foreach (MethodDeclarationSyntax method in root.DescendantNodes().OfType<MethodDeclarationSyntax>())
        {
            if (method.Identifier.ValueText != "ScriptMain") continue;
            if (method.ParameterList.Parameters.Count != 1) continue;
            if (model.GetDeclaredSymbol(method)?.ContainingType is { } sym)
                return sym.ToDisplayString(SymbolDisplayFormat.FullyQualifiedFormat).Replace("global::", "");
        }
        // Fallback: first non-static class declared in Main
        foreach (ClassDeclarationSyntax cls in root.DescendantNodes().OfType<ClassDeclarationSyntax>())
        {
            if (model.GetDeclaredSymbol(cls) is { } sym)
                return sym.ToDisplayString(SymbolDisplayFormat.FullyQualifiedFormat).Replace("global::", "");
        }
        return null;
    }

    private static (List<ScriptOptionDescriptor> Options, bool DontPreconfigure) InspectCompiledOptions(byte[] assemblyBytes, string mainTypeName)
    {
        List<ScriptOptionDescriptor> results = new();
        bool dontPreconfig = false;
        AssemblyLoadContext alc = new("AkiwekInspect", isCollectible: true);
        try
        {
            using MemoryStream ms = new(assemblyBytes);
            Assembly asm = alc.LoadFromStream(ms);
            Type? type = asm.GetType(mainTypeName) ?? asm.GetTypes().FirstOrDefault(t => t.GetMethod("ScriptMain", new[] { typeof(IScriptInterface) }) != null);
            if (type == null) return (results, dontPreconfig);

            object? instance = Activator.CreateInstance(type);
            if (instance == null) return (results, dontPreconfig);

            if (type.GetField("DontPreconfigure")?.GetValue(instance) is bool dp && dp)
                dontPreconfig = true;

            void Collect(string group, object? rawList)
            {
                if (rawList is not IEnumerable<IOption> list) return;
                foreach (IOption opt in list)
                {
                    if (opt == null || opt.Transient || string.IsNullOrWhiteSpace(opt.Name)) continue;
                    string kind = opt.Type.IsEnum ? "enum"
                        : opt.Type == typeof(bool) ? "bool"
                        : opt.Type == typeof(int) ? "int"
                        : "string";
                    string[] enums = opt.Type.IsEnum ? Enum.GetNames(opt.Type) : Array.Empty<string>();
                    string def = opt.DefaultValue?.ToString() ?? string.Empty;
                    if (results.Any(r => r.Group == group && r.Name == opt.Name)) continue;
                    results.Add(new ScriptOptionDescriptor(group, opt.Name, opt.DisplayName ?? opt.Name, opt.Description ?? string.Empty, kind, enums, def));
                }
            }

            Collect("Options", type.GetField("Options")?.GetValue(instance) ?? type.GetProperty("Options")?.GetValue(instance));
            object? multiObj = type.GetField("MultiOptions")?.GetValue(instance) ?? type.GetProperty("MultiOptions")?.GetValue(instance);
            if (multiObj is string[] groups)
            {
                foreach (string g in groups)
                    Collect(g, type.GetField(g)?.GetValue(instance) ?? type.GetProperty(g)?.GetValue(instance));
            }
        }
        catch
        {
            // Options inspection must never crash validation
        }
        finally
        {
            alc.Unload();
        }
        return (results, dontPreconfig);
    }

    private static SyntaxTree Parse(SourceFile source)
    {
        if (!source.IsMain && TreeCache.TryGetValue(source.Path, out var hit) && string.Equals(hit.Text, source.Text, StringComparison.Ordinal))
            return hit.Tree;
        SyntaxTree tree = CSharpSyntaxTree.ParseText(SourceText.From(source.Text, Encoding.UTF8), ParseOptions, source.Path);
        if (!source.IsMain)
        {
            if (TreeCache.Count > 2048) TreeCache.Clear();
            TreeCache[source.Path] = (source.Text, tree);
        }
        return tree;
    }

    private static ScriptDiagnostic MapDiag(Diagnostic d)
    {
        FileLinePositionSpan span = d.Location.GetMappedLineSpan();
        string file = d.Location.IsInSource ? span.Path : "<no file>";
        return new ScriptDiagnostic(
            d.Severity == DiagnosticSeverity.Error ? "error" : "warning",
            d.Id,
            file,
            span.StartLinePosition.Line + 1,
            span.StartLinePosition.Character + 1,
            d.GetMessage(CultureInfo.InvariantCulture));
    }

    private static void ForceLoadBclAssemblies()
    {
        string[] names =
        {
            "System.Runtime",
            "System.Private.CoreLib",
            "System.Collections",
            "System.Collections.Concurrent",
            "System.Console",
            "System.Data.Common",
            "System.Diagnostics.Process",
            "System.Drawing.Primitives",
            "System.Drawing",
            "System.Dynamic.Runtime",
            "System.Linq",
            "System.Linq.Expressions",
            "System.Net.Http",
            "System.Net.Primitives",
            "System.Net.Requests",
            "System.Net.Sockets",
            "System.ObjectModel",
            "System.Runtime.Extensions",
            "System.Runtime.InteropServices",
            "System.Text.RegularExpressions",
            "System.Threading",
            "System.Threading.Thread",
            "Microsoft.CSharp",
            "netstandard",
        };
        foreach (string name in names)
        {
            try { Assembly.Load(name); } catch { /* optional per target runtime */ }
        }
    }

    private static unsafe ImmutableArray<MetadataReference> LoadBaseReferences()
    {
        ForceLoadBclAssemblies();
        List<MetadataReference> refs = new();
        HashSet<string> addedNames = new(StringComparer.OrdinalIgnoreCase);

        string? frameworkDir = null;
        try
        {
            string loc = typeof(object).Assembly.Location;
            if (!string.IsNullOrEmpty(loc))
                frameworkDir = Path.GetDirectoryName(loc);
        }
        catch { }

        if (!string.IsNullOrEmpty(frameworkDir) && Directory.Exists(frameworkDir))
        {
            foreach (string dll in Directory.EnumerateFiles(frameworkDir, "*.dll"))
            {
                try
                {
                    AssemblyName an = AssemblyName.GetAssemblyName(dll);
                    refs.Add(MetadataReference.CreateFromFile(dll));
                    if (an.Name != null) addedNames.Add(an.Name);
                }
                catch { }
            }
        }

        // Also cover loaded assemblies in memory (critical on Android APK where Assembly.Location can be empty)
        Assembly[] pinned =
        {
            typeof(IScriptInterface).Assembly,
            typeof(Newtonsoft.Json.JsonConvert).Assembly,
            typeof(CommunityToolkit.Mvvm.DependencyInjection.Ioc).Assembly,
            typeof(Microsoft.Extensions.DependencyInjection.ServiceCollection).Assembly,
            typeof(System.Dynamic.ExpandoObject).Assembly,
            typeof(Microsoft.CSharp.RuntimeBinder.Binder).Assembly,
            typeof(System.Net.Http.HttpClient).Assembly,
            typeof(System.Text.RegularExpressions.Regex).Assembly,
        };
        foreach (Assembly asm in pinned.Concat(AppDomain.CurrentDomain.GetAssemblies()))
        {
            if (asm.IsDynamic) continue;
            string? simple = asm.GetName().Name;
            if (string.IsNullOrEmpty(simple) || addedNames.Contains(simple)) continue;

            // Skip runner & compiler internals so script code only binds to Akiwek.Core + BCL
            if (simple.StartsWith("AkiwekRunner", StringComparison.OrdinalIgnoreCase)
                || simple.StartsWith("Microsoft.CodeAnalysis", StringComparison.OrdinalIgnoreCase))
                continue;

            try
            {
                if (!string.IsNullOrEmpty(asm.Location) && File.Exists(asm.Location))
                {
                    refs.Add(MetadataReference.CreateFromFile(asm.Location));
                    addedNames.Add(simple);
                    continue;
                }
            }
            catch { }

            try
            {
                if (asm.TryGetRawMetadata(out byte* blob, out int length))
                {
                    ModuleMetadata mod = ModuleMetadata.CreateFromMetadata((IntPtr)blob, length);
                    AssemblyMetadata amd = AssemblyMetadata.Create(mod);
                    refs.Add(amd.GetReference(display: simple));
                    addedNames.Add(simple);
                }
            }
            catch { }
        }

        return refs.ToImmutableArray();
    }
}
