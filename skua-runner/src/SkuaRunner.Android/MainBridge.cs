using System.Collections.Concurrent;
using Android.App;
using Android.Runtime;
using Java.Interop;
using Newtonsoft.Json;
using SkuaRunner.Core.Bridge;
using SkuaRunner.Core.Compile;
using SkuaRunner.Core.Runtime;

namespace SkuaRunner.AndroidBridge;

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

/// <summary>Static entry points invoked via Java reflection from com.aqwbot.panel.SkuaNativeBridge.</summary>
[Register("com/aqwbot/panel/SkuaRuntimeEntry")]
public sealed class SkuaRuntimeEntry : Java.Lang.Object
{
    private static readonly ConcurrentDictionary<string, SkuaBot> ActiveBots = new(StringComparer.Ordinal);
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
                source_format = "skua-cs",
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
                source_format = "skua-cs",
                reason = ex.Message,
                diagnostics = new[] { new { severity = "error", id = "SKUA999", file = scriptName, line = 1, column = 1, message = ex.Message } },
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
                return compiled.Errors.FirstOrDefault()?.Message ?? "Kompilasi C# Skua gagal.";
            }

            var optionValues = string.IsNullOrWhiteSpace(optionsJson)
                ? new Dictionary<string, string>()
                : (JsonConvert.DeserializeObject<Dictionary<string, string>>(optionsJson) ?? new Dictionary<string, string>());

            HttpHostBridge bridge = new(hostUrl, bearerToken);
            SkuaBot bot = new(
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
                        bridge.Log($"[skua] Runtime error: {err}");
                        bridge.RequestStop($"Skua runtime error: {err}");
                    }
                    else
                    {
                        bridge.Log("[skua] Script selesai.");
                        bridge.RequestStop("Script finished");
                    }
                }
                catch (Exception ex)
                {
                    bridge.Log($"[skua] Fatal: {ex.Message}");
                    bridge.RequestStop($"Skua error: {ex.Message}");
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
                Name = $"Skua_{sessionId}",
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
