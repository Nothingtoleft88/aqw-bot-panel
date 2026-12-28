using System.Text;
using Newtonsoft.Json;
using AkiwekRunner.Core.Bridge;
using AkiwekRunner.Core.Compile;
using AkiwekRunner.Core.Runtime;

namespace AkiwekRunner.Host;

internal static class Program
{
    private static int Main(string[] args)
    {
        if (args.Length == 0)
        {
            Console.Error.WriteLine("Usage: AkiwekRunner.Host <check|run> [options]");
            return 2;
        }

        string cmd = args[0].ToLowerInvariant();
        Dictionary<string, string> flags = ParseFlags(args.Skip(1).ToArray());

        string scriptsRoot = flags.GetValueOrDefault("scripts-root", Directory.GetCurrentDirectory());
        string scriptPath = flags.GetValueOrDefault("script", string.Empty);
        string cacheDir = flags.GetValueOrDefault("cache-dir", Path.Combine(scriptsRoot, ".cache"));

        try
        {
            if (cmd == "check")
                return HandleCheck(scriptsRoot, scriptPath, cacheDir, flags.ContainsKey("stdin"));
            if (cmd == "run")
                return HandleRun(scriptsRoot, scriptPath, cacheDir, flags);
            Console.Error.WriteLine($"Unknown subcommand: {cmd}");
            return 2;
        }
        catch (Exception ex)
        {
            Console.Out.WriteLine(JsonConvert.SerializeObject(new
            {
                ok = false,
                error = ex.Message,
                diagnostics = new[] { new { severity = "error", id = "AKIWEK999", file = scriptPath, line = 1, column = 1, message = ex.Message } },
            }));
            return 1;
        }
    }

    private static int HandleCheck(string scriptsRoot, string scriptPath, string cacheDir, bool readStdin)
    {
        IncludeResolver resolver = new(scriptsRoot);
        ResolvedScript resolved;
        if (readStdin)
        {
            string code = Console.In.ReadToEnd();
            string name = string.IsNullOrWhiteSpace(scriptPath) ? "Uploaded.cs" : scriptPath;
            resolved = resolver.ResolveText(name, code);
        }
        else
        {
            resolved = resolver.ResolveFile(scriptPath);
        }

        CompileCache cache = new(cacheDir);
        CompileResult compiled = cache.TryGet(resolved) ?? new ScriptCompiler().Compile(resolved, extractOptions: true);
        if (compiled.Success) cache.Put(resolved, compiled);
        var payload = new
        {
            ok = compiled.Success && compiled.MainTypeName != null,
            mainType = compiled.MainTypeName,
            dontPreconfigure = compiled.DontPreconfigure,
            includes = compiled.Script.Includes.Select(i => Path.GetFileName(i.Path)).ToArray(),
            options = compiled.Options,
            diagnostics = compiled.Diagnostics,
            error = !compiled.Success
                ? compiled.Errors.FirstOrDefault()?.Message ?? "Kompilasi C# gagal."
                : (compiled.MainTypeName == null ? "Method ScriptMain(IScriptInterface) tidak ditemukan." : null),
        };
        Console.Out.WriteLine(JsonConvert.SerializeObject(payload));
        return payload.ok ? 0 : 1;
    }

    private static int HandleRun(string scriptsRoot, string scriptPath, string cacheDir, Dictionary<string, string> flags)
    {
        string hostUrl = flags.GetValueOrDefault("host-url", string.Empty);
        string token = flags.GetValueOrDefault("token", string.Empty);
        string questData = flags.GetValueOrDefault("quest-data", string.Empty);
        string optionsRaw = flags.GetValueOrDefault("options-json", "{}");
        if (flags.TryGetValue("options-file", out string? optFile) && File.Exists(optFile))
            optionsRaw = File.ReadAllText(optFile, Encoding.UTF8);

        if (string.IsNullOrWhiteSpace(hostUrl))
        {
            Console.Error.WriteLine("--host-url wajib diisi.");
            return 2;
        }

        var optionValues = JsonConvert.DeserializeObject<Dictionary<string, string>>(optionsRaw) ?? new();
        IncludeResolver resolver = new(scriptsRoot);
        ResolvedScript resolved = flags.ContainsKey("stdin")
            ? resolver.ResolveText(string.IsNullOrWhiteSpace(scriptPath) ? "Script.cs" : scriptPath, Console.In.ReadToEnd())
            : resolver.ResolveFile(scriptPath);

        CompileCache cache = new(cacheDir);
        CompileResult compiled = cache.TryGet(resolved) ?? new ScriptCompiler().Compile(resolved, extractOptions: false);
        if (compiled.Success) cache.Put(resolved, compiled);
        if (!compiled.Success || compiled.MainTypeName == null)
        {
            string msg = compiled.Errors.FirstOrDefault()?.ToString() ?? "Kompilasi .cs gagal.";
            using var errBridge = new HttpHostBridge(hostUrl, token);
            errBridge.Log($"[akiwek] Compile error: {msg}");
            errBridge.RequestStop($"Compile error: {msg}");
            return 1;
        }

        using var bridge = new HttpHostBridge(hostUrl, token);
        using var bot = new AkiwekBot(
            bridge,
            resolved.Main.Path,
            string.Join("\n", resolved.AllSources.Select(s => s.Text)),
            questData,
            optionValues);

        Console.CancelKeyPress += (_, e) => { e.Cancel = true; bot.RequestCancel(); };

        Thread pollStop = new(() =>
        {
            while (!bot.ShouldExit)
            {
                try { _ = bridge.GetState(); } catch { }
                Thread.Sleep(500);
            }
            bot.RequestCancel();
        }) { IsBackground = true };
        pollStop.Start();

        var (ok, err) = bot.ExecuteCompiled(compiled);
        if (!ok && !string.IsNullOrEmpty(err))
        {
            bridge.Log($"[akiwek] Runtime error: {err}");
            bridge.RequestStop($"Akiwek runtime error: {err}");
            return 1;
        }
        bridge.Log("[akiwek] Script selesai.");
        bridge.RequestStop("Script finished");
        return 0;
    }

    private static Dictionary<string, string> ParseFlags(string[] args)
    {
        Dictionary<string, string> map = new(StringComparer.OrdinalIgnoreCase);
        for (int i = 0; i < args.Length; i++)
        {
            string a = args[i];
            if (!a.StartsWith("--")) continue;
            string key = a[2..];
            if (i + 1 < args.Length && !args[i + 1].StartsWith("--"))
            {
                map[key] = args[++i];
            }
            else
            {
                map[key] = "true";
            }
        }
        return map;
    }
}
