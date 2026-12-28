using System.Collections.Concurrent;
using Android.App;
using Android.Runtime;
using Java.Interop;
using Newtonsoft.Json;
using AkiwekRunner.Core.Bridge;
using AkiwekRunner.Core.Compile;
using AkiwekRunner.Core.Runtime;

namespace AkiwekRunner.AndroidBridge;

[Application(
    Name = "com.aqwbot.panel.AqwBotApplication",
    AllowBackup = false,
    Icon = "@drawable/ic_launcher",
    Label = "@string/app_name",
    Theme = "@style/AppTheme",
    NetworkSecurityConfig = "@xml/network_security_config")]
public sealed class AqwBotApplication : Application
{
    public AqwBotApplication(IntPtr javaReference, JniHandleOwnership transfer) : base(javaReference, transfer) { }

    public override void OnCreate()
    {
        base.OnCreate();
    }
}

/// <summary>Static entry points invoked via Java reflection from com.aqwbot.panel.AkiwekNativeBridge.</summary>
[Register("com/aqwbot/panel/AkiwekRuntimeEntry")]
public sealed class AkiwekRuntimeEntry : Java.Lang.Object
{
    private static readonly ConcurrentDictionary<string, AkiwekBot> ActiveBots = new(StringComparer.Ordinal);
    private static readonly ConcurrentDictionary<string, HttpHostBridge> ActiveBridges = new(StringComparer.Ordinal);

    [Export("checkScript")]
    public static string CheckScript(string scriptsRoot, string scriptName, string rawCode, string cacheDir)
    {
        try
        {
            IncludeResolver resolver = new(scriptsRoot);
            ResolvedScript resolved = resolver.ResolveText(string.IsNullOrWhiteSpace(scriptName) ? "Uploaded.cs" : scriptName, rawCode ?? "");
            CompileCache? cache = string.IsNullOrWhiteSpace(cacheDir) ? null : new CompileCache(cacheDir);
            CompileResult compiled = cache?.TryGet(resolved) ?? new ScriptCompiler().Compile(resolved, extractOptions: true);
            if (compiled.Success) cache?.Put(resolved, compiled);

            var payload = new
            {
                ok = compiled.Success && compiled.MainTypeName != null,
                rejected = !(compiled.Success && compiled.MainTypeName != null),
                source_format = "akiwek-cs",
                mainType = compiled.MainTypeName,
                dontPreconfigure = compiled.DontPreconfigure,
                includes = compiled.Script.Includes.Select(i => Path.GetFileName(i.Path)).ToArray(),
                options = compiled.Options,
                diagnostics = compiled.Diagnostics,
                reason = !compiled.Success
                    ? compiled.Errors.FirstOrDefault()?.Message ?? "Kompilasi C# gagal."
                    : (compiled.MainTypeName == null ? "Method ScriptMain(IScriptInterface) tidak ditemukan." : null),
            };
            return JsonConvert.SerializeObject(payload);
        }
        catch (Exception ex)
        {
            return JsonConvert.SerializeObject(new
            {
                ok = false,
                rejected = true,
                source_format = "akiwek-cs",
                reason = ex.Message,
                diagnostics = new[] { new { severity = "error", id = "AKIWEK999", file = scriptName, line = 1, column = 1, message = ex.Message } },
            });
        }
    }

    [Export("startScript")]
    public static string StartScript(
        string sessionId,
        string scriptsRoot,
        string scriptName,
        string rawCode,
        string hostUrl,
        string bearerToken,
        string optionsJson,
        string questDataPath,
        string cacheDir)
    {
        try
        {
            StopScript(sessionId);

            IncludeResolver resolver = new(scriptsRoot);
            ResolvedScript resolved = resolver.ResolveText(string.IsNullOrWhiteSpace(scriptName) ? "Script.cs" : scriptName, rawCode ?? "");
            CompileCache? cache = string.IsNullOrWhiteSpace(cacheDir) ? null : new CompileCache(cacheDir);
            CompileResult compiled = cache?.TryGet(resolved) ?? new ScriptCompiler().Compile(resolved, extractOptions: false);
            if (compiled.Success) cache?.Put(resolved, compiled);

            if (!compiled.Success || compiled.MainTypeName == null)
            {
                return compiled.Errors.FirstOrDefault()?.Message ?? "Kompilasi C# Akiwek gagal.";
            }

            var optionValues = string.IsNullOrWhiteSpace(optionsJson)
                ? new Dictionary<string, string>()
                : (JsonConvert.DeserializeObject<Dictionary<string, string>>(optionsJson) ?? new Dictionary<string, string>());

            HttpHostBridge bridge = new(hostUrl, bearerToken);
            AkiwekBot bot = new(
                bridge,
                resolved.Main.Path,
                string.Join("\n", resolved.AllSources.Select(s => s.Text)),
                questDataPath ?? string.Empty,
                optionValues);

            ActiveBots[sessionId] = bot;
            ActiveBridges[sessionId] = bridge;

            Thread worker = new(() =>
            {
                try
                {
                    var (ok, err) = bot.ExecuteCompiled(compiled);
                    if (!ok && !string.IsNullOrEmpty(err))
                    {
                        bridge.Log($"[akiwek] Runtime error: {err}");
                        bridge.RequestStop($"Akiwek runtime error: {err}");
                    }
                    else
                    {
                        bridge.Log("[akiwek] Script selesai.");
                        bridge.RequestStop("Script finished");
                    }
                }
                catch (Exception ex)
                {
                    bridge.Log($"[akiwek] Fatal: {ex.Message}");
                    bridge.RequestStop($"Akiwek error: {ex.Message}");
                }
                finally
                {
                    ActiveBots.TryRemove(sessionId, out _);
                    if (ActiveBridges.TryRemove(sessionId, out var b)) b.Dispose();
                    bot.Dispose();
                }
            })
            {
                IsBackground = true,
                Name = $"Akiwek_{sessionId}",
            };
            worker.Start();
            return string.Empty;
        }
        catch (Exception ex)
        {
            return ex.Message;
        }
    }

    [Export("stopScript")]
    public static void StopScript(string sessionId)
    {
        if (ActiveBots.TryRemove(sessionId, out var bot))
        {
            try { bot.RequestCancel(); } catch { }
        }
        if (ActiveBridges.TryRemove(sessionId, out var bridge))
        {
            try { bridge.RequestStop("Stopped"); bridge.Dispose(); } catch { }
        }
    }
}
