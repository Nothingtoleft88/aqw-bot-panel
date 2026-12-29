using System.Reflection;
using System.Runtime.Loader;
using CommunityToolkit.Mvvm.DependencyInjection;
using Microsoft.Extensions.DependencyInjection;
using Akiwek.Core.Interfaces;
using Akiwek.Core.Models;
using AkiwekRunner.Core.Bridge;
using AkiwekRunner.Core.Compile;
using AkiwekRunner.Core.Runtime.Parts;

namespace AkiwekRunner.Core.Runtime;

internal sealed class ScriptStopException : Exception
{
    public ScriptStopException() : base("Script stopped by operator.") { }
}

/// <summary>Live IScriptInterface runtime executing a compiled Akiwek script against an IHostBridge.</summary>
public sealed class AkiwekBot : IScriptInterface, IDisposable
{
    private static readonly object IocLock = new();
    private static PanelLogService? _sharedLogService;
    private static PanelQuestDataLoader? _sharedQuestLoader;
    private static bool _iocInitialized;

    private readonly CancellationTokenSource _cts = new();
    private readonly EventsPart _events = new();
    private readonly HandlersPart _handlers;
    private readonly ConfigPart _config = new();
    private readonly PanelQuestDataLoader _questLoader;
    private int _threadId;

    internal IHostBridge Bridge { get; }
    internal PanelQuestDataLoader QuestLoader => _questLoader;
    internal HostGameState State => Bridge.GetState(_cts.Token);

    public bool ShouldExit => _cts.IsCancellationRequested || Bridge.ShouldExit;
    public Version Version { get; } = new(1, 4, 4, 4);
    public Random Random { get; } = new();
    public IScriptAccounts Accounts { get; }
    public IScriptBank Bank { get; }
    public IScriptBoost Boosts { get; }
    public IScriptCombat Combat { get; }
    public IScriptOptionContainer? Config => _config;
    public IScriptDrop Drops { get; }
    public IScriptEvent Events => _events;
    public IFlashUtil Flash { get; }
    public IScriptHandlers Handlers => _handlers;
    public IScriptHouseInv House { get; }
    public IScriptHunt Hunt { get; }
    public IScriptInventory Inventory { get; }
    public IScriptKill Kill { get; }
    public IScriptLite Lite { get; } = new LitePart();
    public IScriptStatus Manager { get; }
    public IScriptMap Map { get; }
    public IScriptMonster Monsters { get; }
    public IScriptOption Options { get; } = new OptionsPart();
    public IScriptPlayer Player { get; }
    public IScriptQuest Quests { get; }
    public IScriptFaction Reputation { get; }
    public IScriptSelfAuras Self { get; }
    public IScriptSend Send { get; }
    public IScriptServers Servers { get; }
    public IScriptShop Shops { get; }
    public IScriptSkill Skills { get; }
    public IScriptTargetAuras Target { get; }
    public IScriptTempInv TempInv { get; }
    public IUltraBossHelper UltraBossHelper { get; } = new UltraBossHelperPart();
    public IScriptWait Wait { get; }
    public IScriptInventoryHelper InvHelper { get; }

    public AkiwekBot(
        IHostBridge bridge,
        string scriptPath,
        string compiledSource,
        string questDataPath = "",
        IReadOnlyDictionary<string, string>? optionValues = null)
    {
        Bridge = bridge;
        ClientFileSources.EnsureRuntimeDefaults();
        _questLoader = EnsureServices(questDataPath);
        _config.ApplyUserValues(optionValues);

        Accounts = new AccountsPart(this);
        Bank = new BankPart(this);
        Boosts = new BoostsPart(this);
        Combat = new CombatPart(this);
        Drops = new DropsPart(this);
        Flash = new FlashPart(this);
        _handlers = new HandlersPart(this);
        House = new HousePart(this);
        Hunt = new HuntPart(this);
        Inventory = new InventoryPart(this);
        InvHelper = new InvHelperPart(this);
        Kill = new KillPart(this);
        Manager = new StatusPart(scriptPath, compiledSource, () => Task.CompletedTask);
        Map = new MapPart(this);
        Monsters = new MonstersPart(this);
        Player = new PlayerPart(this);
        Quests = new QuestsPart(this);
        Reputation = new ReputationPart(this);
        Self = new SelfAurasPart(this);
        Send = new SendPart(this);
        Servers = new ServersPart(this);
        Shops = new ShopsPart(this);
        Skills = new SkillsPart(this);
        Target = new TargetAurasPart(this);
        TempInv = new TempInvPart(this);
        Wait = new WaitPart(this);
    }

    private static PanelQuestDataLoader EnsureServices(string questDataPath)
    {
        lock (IocLock)
        {
            if (!_iocInitialized)
            {
                _sharedLogService = new PanelLogService();
                _sharedQuestLoader = new PanelQuestDataLoader(questDataPath);
                ServiceCollection sc = new();
                sc.AddSingleton<ILogService>(_sharedLogService);
                sc.AddSingleton<IQuestDataLoaderService>(_sharedQuestLoader);
                sc.AddSingleton<IThemeService>(new NoOpThemeService());
                sc.AddSingleton<IDialogService>(new NoOpDialogService());
                sc.AddSingleton<IFileDialogService>(new NoOpFileDialogService());
                Ioc.Default.ConfigureServices(sc.BuildServiceProvider());
                _iocInitialized = true;
            }
            else if (!string.IsNullOrWhiteSpace(questDataPath))
            {
                _sharedQuestLoader!.SetPath(questDataPath);
            }
            return _sharedQuestLoader!;
        }
    }

    public int GetQuestSlotValue(int slot)
    {
        if (slot < 0) return 0;
        var vals = State.QuestSlotValues;
        return slot < vals.Count ? vals[slot] : 0;
    }

    public int GetAchievementBit(string field, int bit)
    {
        if (string.IsNullOrWhiteSpace(field) || bit < 0) return 0;
        if (!State.Achievements.TryGetValue(field, out int mask)) return 0;
        return (mask & (1 << bit)) != 0 ? 1 : 0;
    }

    public void Log(string message)
    {
        _sharedLogService?.Add(message);
        Bridge.Log(message);
    }

    public void Sleep(int ms)
    {
        if (ms <= 0) return;
        try { _cts.Token.WaitHandle.WaitOne(ms); } catch { }
        if (ShouldExit && Environment.CurrentManagedThreadId == _threadId)
            throw new ScriptStopException();
    }

    public void Stop(bool runScriptStoppingEvent = true)
    {
        _cts.Cancel();
        if (runScriptStoppingEvent) _events.OnStopping(null);
        Bridge.RequestStop("Script finished");
        if (Environment.CurrentManagedThreadId == _threadId)
            throw new ScriptStopException();
    }

    public Task StopAsync(bool runScriptStoppingEvent = true)
    {
        _cts.Cancel();
        if (runScriptStoppingEvent) _events.OnStopping(null);
        Bridge.RequestStop("Script stopped async");
        return Task.CompletedTask;
    }

    public void RequestCancel() => _cts.Cancel();

    public bool? ShowMessageBox(string message, string caption, bool yesAndNo = false)
    {
        Log($"[dialog:{caption}] {message}");
        return yesAndNo ? false : true;
    }

    public DialogResult ShowMessageBox(string message, string caption, params string[] buttons)
    {
        Log($"[dialog:{caption}] {message}");
        return buttons.Length > 0 ? new DialogResult(buttons[0], 0) : DialogResult.Cancelled;
    }

    public Task Schedule(int delay, Action<IScriptInterface> action)
    {
        return Task.Run(async () =>
        {
            await Task.Delay(Math.Max(0, delay));
            try { action(this); } catch (Exception ex) { Log($"[schedule error] {ex.Message}"); }
        });
    }

    internal void RaiseMapChanged(string m) => _events.OnMapChanged(m);
    internal void RaiseCellChanged(string m, string c, string p) => _events.OnCellChanged(m, c, p);
    internal void RaiseMonsterKilled(int id) => _events.OnMonsterKilled(id);
    internal void RaiseQuestAccepted(int id) => _events.OnQuestAccepted(id);
    internal void RaiseQuestTurnedIn(int id) => _events.OnQuestTurnedIn(id);

    /// <summary>Executes a compiled Akiwek script synchronously on a dedicated thread.</summary>
    public (bool Ok, string? Error) ExecuteCompiled(CompileResult compiled)
    {
        if (!compiled.Success || compiled.AssemblyBytes == null)
            return (false, string.Join("; ", compiled.Errors.Select(e => e.Message)));

        AssemblyLoadContext alc = new($"AkiwekRun_{Guid.NewGuid():N}", isCollectible: true);
        try
        {
            IScriptInterface.Instance = this;
            using MemoryStream ms = new(compiled.AssemblyBytes);
            Assembly asm = alc.LoadFromStream(ms);
            Type? entryType = (!string.IsNullOrEmpty(compiled.MainTypeName) ? asm.GetType(compiled.MainTypeName) : null)
                ?? asm.GetTypes().FirstOrDefault(t => t.GetMethod("ScriptMain", new[] { typeof(IScriptInterface) }) != null);
            if (entryType == null) return (false, "Class dengan method ScriptMain(IScriptInterface bot) tidak ditemukan.");

            MethodInfo? mainMethod = entryType.GetMethod("ScriptMain", new[] { typeof(IScriptInterface) });
            if (mainMethod == null) return (false, $"Method ScriptMain(IScriptInterface) tidak ditemukan pada {entryType.Name}.");

            object? scriptInstance = Activator.CreateInstance(entryType);
            if (scriptInstance == null) return (false, $"Gagal membuat instance {entryType.Name}.");

            _config.LoadFromScript(scriptInstance);
            _threadId = Environment.CurrentManagedThreadId;
            try
            {
                mainMethod.Invoke(scriptInstance, new object[] { this });
                return (true, null);
            }
            catch (TargetInvocationException tie) when (tie.InnerException is ScriptStopException || ShouldExit)
            {
                return (true, null);
            }
            catch (TargetInvocationException tie)
            {
                _events.OnStopping(tie.InnerException);
                return (false, tie.InnerException?.Message ?? tie.Message);
            }
        }
        catch (ScriptStopException)
        {
            return (true, null);
        }
        catch (Exception ex)
        {
            _events.OnStopping(ex);
            return (false, ex.Message);
        }
        finally
        {
            Dispose();
            try { alc.Unload(); } catch { }
        }
    }

    public void Dispose()
    {
        try { _cts.Cancel(); } catch { }
        try { ((DropsPart)Drops).Stop(); } catch { }
        try { ((SkillsPart)Skills).Stop(); } catch { }
        try { ((BoostsPart)Boosts).Stop(); } catch { }
        try { _handlers.Dispose(); } catch { }
        try { _cts.Dispose(); } catch { }
    }
}
