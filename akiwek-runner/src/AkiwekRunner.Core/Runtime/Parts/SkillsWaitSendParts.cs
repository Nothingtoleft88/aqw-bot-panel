using System.IO.Compression;
using Newtonsoft.Json;
using Akiwek.Core.Interfaces;
using Akiwek.Core.Models;
using Akiwek.Core.Models.Auras;
using Akiwek.Core.Models.Items;
using Akiwek.Core.Models.Quests;
using Akiwek.Core.Models.Servers;
using Akiwek.Core.Models.Skills;
using Akiwek.Core.Options;

namespace AkiwekRunner.Core.Runtime.Parts;

internal sealed class SkillsPart(AkiwekBot bot) : IScriptSkill
{
    private CancellationTokenSource? _cts;
    private volatile bool _paused;
    private int[] _rotation = { 1, 2, 3, 4 };
    private int _cursor;
    public ISkillProvider? OverrideProvider { get; set; }
    public bool TimerRunning => _cts != null && !_cts.IsCancellationRequested && !_paused;
    public bool CanUseSkill(int index) => index >= 0 && index < 6 && bot.State.SkillCooldownReadyAtMs[index] <= DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
    public bool UseSkill(int index) => !bot.ShouldExit && bot.Bridge.CastSkill(index);
    public void SetProvider(ISkillProvider provider) => OverrideProvider = provider;

    public void LoadAdvanced(string skills, int skillTimeout = -1, SkillUseMode skillMode = SkillUseMode.UseIfAvailable)
    {
        List<int> parsed = new();
        foreach (string part in skills.Split(new[] { '|', ',', ' ' }, StringSplitOptions.RemoveEmptyEntries))
        {
            string digits = new(part.TakeWhile(char.IsDigit).ToArray());
            if (int.TryParse(digits, out int idx) && idx >= 1 && idx <= 5) parsed.Add(idx);
        }
        _rotation = parsed.Count > 0 ? parsed.ToArray() : new[] { 1, 2, 3, 4 };
    }

    public void LoadAdvanced(string className, bool autoEquip, ClassUseMode useMode = ClassUseMode.Base)
    {
        if (autoEquip && !string.IsNullOrWhiteSpace(className) && !bot.Inventory.IsEquipped(className))
            bot.Inventory.EquipItem(className);
        _rotation = new[] { 1, 2, 3, 4 };
    }

    public void Start()
    {
        if (_cts != null && !_cts.IsCancellationRequested) { _paused = false; return; }
        _paused = false;
        _cts = new CancellationTokenSource();
        CancellationToken tok = _cts.Token;
        Task.Run(async () =>
        {
            while (!tok.IsCancellationRequested && !bot.ShouldExit)
            {
                try
                {
                    if (!_paused && (bot.Player.InCombat || bot.Options.AttackWithoutTarget) && !bot.Combat.StopAttacking)
                    {
                        int skillIdx;
                        if (OverrideProvider != null)
                        {
                            var (_, s) = OverrideProvider.GetNextSkill();
                            skillIdx = s;
                        }
                        else
                        {
                            skillIdx = _rotation[_cursor % _rotation.Length];
                            _cursor++;
                        }
                        if (skillIdx >= 0 && CanUseSkill(skillIdx))
                            UseSkill(skillIdx);
                    }
                    await Task.Delay(350, tok);
                }
                catch (OperationCanceledException) { break; }
                catch { await Task.Delay(400, tok); }
            }
        }, tok);
    }

    public void Stop() { try { _cts?.Cancel(); } catch { } _cts = null; }
    public void Pause() => _paused = true;
    public void Resume() => _paused = false;
}

internal sealed class BoostsPart(AkiwekBot bot) : IScriptBoost
{
    private CancellationTokenSource? _cts;
    public bool Enabled => _cts != null && !_cts.IsCancellationRequested;
    public bool UseClassBoost { get; set; }
    public bool UseExperienceBoost { get; set; }
    public bool UseGoldBoost { get; set; }
    public bool UseReputationBoost { get; set; }
    public int ClassBoostID { get; set; }
    public int ExperienceBoostID { get; set; }
    public int GoldBoostID { get; set; }
    public int ReputationBoostID { get; set; }

    public int GetBoostID(BoostType boostType, bool searchBank = true)
    {
        string keyword = boostType switch
        {
            BoostType.Class => "class",
            BoostType.Experience => "xp",
            BoostType.Gold => "gold",
            BoostType.Reputation => "rep",
            _ => "",
        };
        var item = bot.Inventory.Items.Concat(searchBank ? bot.Bank.Items : Enumerable.Empty<Akiwek.Core.Models.Items.InventoryItem>())
            .FirstOrDefault(i => i.Name.Contains(keyword, StringComparison.OrdinalIgnoreCase) && i.Name.Contains("boost", StringComparison.OrdinalIgnoreCase));
        return item?.ID ?? 0;
    }

    public void Start()
    {
        if (Enabled) return;
        _cts = new CancellationTokenSource();
        CancellationToken tok = _cts.Token;
        Task.Run(async () =>
        {
            while (!tok.IsCancellationRequested && !bot.ShouldExit)
            {
                try
                {
                    if (UseClassBoost && ClassBoostID > 0 && !bot.Self.HasActiveAura("Class Boost")) bot.Send.Packet($"%xt%zm%serverUseItem%{bot.Map.RoomID}%+%{ClassBoostID}%");
                    if (UseExperienceBoost && ExperienceBoostID > 0 && !bot.Self.HasActiveAura("Experience Boost")) bot.Send.Packet($"%xt%zm%serverUseItem%{bot.Map.RoomID}%+%{ExperienceBoostID}%");
                    if (UseGoldBoost && GoldBoostID > 0 && !bot.Self.HasActiveAura("Gold Boost")) bot.Send.Packet($"%xt%zm%serverUseItem%{bot.Map.RoomID}%+%{GoldBoostID}%");
                    if (UseReputationBoost && ReputationBoostID > 0 && !bot.Self.HasActiveAura("Reputation Boost")) bot.Send.Packet($"%xt%zm%serverUseItem%{bot.Map.RoomID}%+%{ReputationBoostID}%");
                    await Task.Delay(15000, tok);
                }
                catch (OperationCanceledException) { break; }
                catch { await Task.Delay(5000, tok); }
            }
        }, tok);
    }

    public void Stop() { try { _cts?.Cancel(); } catch { } _cts = null; }
}

internal sealed class WaitPart(AkiwekBot bot) : IScriptWait
{
    public int WAIT_SLEEP { get; set; } = 100;
    public bool OverrideTimeout { get; set; }
    public int QuestActionTimeout { get; set; } = 15;

    public bool ForTrue(Func<bool> predicate, int timeout, int sleepOverride = -1)
        => ForTrue(predicate, null, timeout, sleepOverride);

    public bool ForTrue(Func<bool> predicate, Action? loopFunction, int timeout, int sleepOverride = -1)
    {
        int step = sleepOverride > 0 ? sleepOverride : Math.Max(25, WAIT_SLEEP);
        int maxTurns = timeout < 0 ? 600 : Math.Max(1, timeout);
        for (int i = 0; i < maxTurns && !bot.ShouldExit; i++)
        {
            if (predicate()) return true;
            loopFunction?.Invoke();
            bot.Sleep(step);
        }
        return !bot.ShouldExit && predicate();
    }

    public async ValueTask<bool> ForTrueAsync(Func<bool> predicate, int timeout, int sleepOverride = -1, CancellationToken token = default)
    {
        int step = sleepOverride > 0 ? sleepOverride : Math.Max(25, WAIT_SLEEP);
        int maxTurns = timeout < 0 ? 600 : Math.Max(1, timeout);
        for (int i = 0; i < maxTurns && !bot.ShouldExit && !token.IsCancellationRequested; i++)
        {
            if (predicate()) return true;
            try { await Task.Delay(step, token); } catch (OperationCanceledException) { return false; }
        }
        return !bot.ShouldExit && predicate();
    }

    public bool ForPickup(string name, int timeout = 10) => ForTrue(() => !bot.Drops.Exists(name), timeout);
    public bool ForPickup(int id, int timeout = 10) => ForTrue(() => !bot.Drops.Exists(id), timeout);
    public bool ForDrop(string name, int timeout = 10) => ForTrue(() => bot.Drops.Exists(name), timeout);
    public bool ForDrop(int id, int timeout = 10) => ForTrue(() => bot.Drops.Exists(id), timeout);
    public bool ForCellChange(string name) => ForTrue(() => bot.Player.Cell.Equals(name, StringComparison.OrdinalIgnoreCase), 20);
    public bool ForMapLoad(string name, int timeout = 20) => ForTrue(() => bot.Map.Loaded && bot.Map.Name.Equals(name.Split('-')[0], StringComparison.OrdinalIgnoreCase), timeout);
    public bool ForQuestAccept(int id, int timeout = 14) => ForTrue(() => bot.Quests.IsInProgress(id), timeout);
    public bool ForQuestComplete(int id, int timeout = 10) => ForTrue(() => !bot.Quests.IsInProgress(id), timeout);
    public bool ForActionCooldown(GameActions action, int timeout = 40) { bot.Sleep(Math.Max(100, Math.Min(timeout * 10, 600))); return true; }
    public bool ForItemBuy(int timeout = 10) { bot.Sleep(250); return true; }
    public bool ForItemSell(int timeout = 10) { bot.Sleep(250); return true; }
    public bool ForItemEquip(string name, int timeout = 10) => ForTrue(() => bot.Inventory.IsEquipped(name), timeout);
    public bool ForItemEquip(int id, int timeout = 10) => ForTrue(() => bot.Inventory.IsEquipped(id), timeout);
    public bool ForBankToInventory(string name, int timeout = 14) => ForTrue(() => bot.Inventory.Contains(name), timeout);
    public bool ForBankToInventory(int id, int timeout = 14) => ForTrue(() => bot.Inventory.Contains(id), timeout);
    public bool ForInventoryToBank(string name, int timeout = 14) => ForTrue(() => !bot.Inventory.Contains(name), timeout);
    public bool ForInventoryToBank(int id, int timeout = 14) => ForTrue(() => !bot.Inventory.Contains(id), timeout);
    public bool ForCombatExit(int timeout = 10) => ForTrue(() => !bot.Player.InCombat, timeout);
    public bool ForMonsterDeath(int timeout = -1) => ForTrue(() => !bot.Player.HasTarget, timeout);
    public bool ForMonsterSpawn(string name, int timeout = 10) => ForTrue(() => bot.Monsters.Exists(name), timeout);
    public bool ForMonsterSpawn(int id, int timeout = 10) => ForTrue(() => bot.Monsters.Exists(id), timeout);
    public bool ForPlayerPosition(int x, int y, int timeout = 10) => true;
    public bool ForFullyRested(int timeout = -1) => ForTrue(() => bot.Player.Health >= bot.Player.MaxHealth && bot.Player.Mana >= bot.Player.MaxMana, timeout);
    public bool ForBankLoad(int timeout = 20) => ForTrue(() => bot.Bank.Loaded, timeout);
    public bool ForQuestLoad(int id, int timeout = 20) => ForTrue(() => bot.Quests.TryGetQuest(id, out _), timeout);
    public bool ForSkillCooldown(int index, int timeout = 50) => ForTrue(() => bot.Skills.CanUseSkill(index), timeout);
}

internal sealed class SendPart(AkiwekBot bot) : IScriptSend
{
    public void Packet(string packet, string type = "String") { if (!bot.ShouldExit) bot.Bridge.SendRawPacket(packet, type); }
    public void ClientPacket(string packet, string type = "str") { }
    public void ClientServer(string message, string sentBy = "Akiwek") => bot.Log($"[{sentBy}] {message}");
    public void ClientModerator(string message, string sentBy = "Akiwek") => bot.Log($"[{sentBy}] {message}");
}

internal sealed class ServersPart(AkiwekBot bot) : IScriptServers
{
    public List<Server> CachedServers => new(bot.State.Servers);
    public List<Server> ServerList => CachedServers;
    public string LastName { get; set; } = string.Empty;
    public bool IsConnected => bot.State.Connected;
    public ValueTask<List<Server>> GetServers(bool forceUpdate = false) => ValueTask.FromResult(CachedServers);
    public void SetLoginInfo(string username, string password) { }
    public void Login(string username, string password) { }
    public bool Connect(Server server) => bot.Bridge.Relogin(server.Name);
    public bool Relogin(string? serverName = null) => bot.Bridge.Relogin(serverName);
    public bool EnsureRelogin(string serverName) => bot.Bridge.Relogin(serverName);
    public Task<bool> EnsureRelogin(CancellationToken token) => Task.FromResult(bot.Bridge.Relogin(bot.Options.ReloginServer));
    public void Logout() => bot.Bridge.Logout();
}

internal sealed class OptionsPart : IScriptOption
{
    public bool AcceptACDrops { get; set; }
    public bool AggroAllMonsters { get; set; }
    public bool AggroMonsters { get; set; }
    public bool AttackWithoutTarget { get; set; }
    public bool AutoRelogin { get; set; } = true;
    public bool AutoReloginAny { get; set; }
    public string CustomGuild { get; set; } = string.Empty;
    public string CustomName { get; set; } = string.Empty;
    public bool DisableCollisions { get; set; }
    public bool HidePlayers { get; set; }
    public int HuntDelay { get; set; } = 1000;
    public bool InfiniteRange { get; set; } = true;
    public int JoinMapTries { get; set; } = 3;
    public bool LagKiller { get; set; }
    public bool PrivateRooms { get; set; } = true;
    public int QuestAcceptAndCompleteTries { get; set; } = 20;
    public bool RejectAllDrops { get; set; }
    public string? ReloginServer { get; set; }
    public bool RestPackets { get; set; }
    public bool RetryRelogin { get; set; } = true;
    public bool SafeRelogin { get; set; }
    public bool SafeTimings { get; set; } = true;
    public int SetFPS { get; set; } = 60;
    public bool SkipCutscenes { get; set; } = true;
    public bool AcceptAllDrops { get; set; }
    public int ActionDelay { get; set; } = 700;
    public int MaximumTries { get; set; } = 10;
    public int LoadTimeout { get; set; } = 30;
    public int ReloginTries { get; set; } = 5;
    public bool Magnetise { get; set; }
    public int PrivateNumber { get; set; } = 99999;
}

internal sealed class ConfigPart : IScriptOptionContainer
{
    private readonly Dictionary<string, object> _values = new(StringComparer.OrdinalIgnoreCase);
    public List<IOption> Options { get; } = new();
    public Dictionary<string, List<IOption>> MultipleOptions { get; } = new();

    public void ApplyUserValues(IReadOnlyDictionary<string, string>? values)
    {
        if (values == null) return;
        foreach (var kv in values) _values[kv.Key] = kv.Value;
    }

    public void LoadFromScript(object script)
    {
        Options.Clear();
        MultipleOptions.Clear();
        Type t = script.GetType();
        if ((t.GetField("Options")?.GetValue(script) ?? t.GetProperty("Options")?.GetValue(script)) is IEnumerable<IOption> list)
            Options.AddRange(list.Where(o => o != null));
        if ((t.GetField("MultiOptions")?.GetValue(script) ?? t.GetProperty("MultiOptions")?.GetValue(script)) is string[] groups)
        {
            foreach (string g in groups)
            {
                if ((t.GetField(g)?.GetValue(script) ?? t.GetProperty(g)?.GetValue(script)) is IEnumerable<IOption> sub)
                    MultipleOptions[g] = sub.Where(o => o != null).ToList();
            }
        }
    }

    public T? Get<T>(string name) => ConvertVal<T>(_values.TryGetValue(name, out var v) ? v : null, default);

    public T? Get<T>(string category, string name)
    {
        if (_values.TryGetValue($"{category}:{name}", out var v)) return ConvertVal<T>(v, default);
        if (_values.TryGetValue(name, out v)) return ConvertVal<T>(v, default);
        if (MultipleOptions.TryGetValue(category, out var list))
        {
            var opt = list.Find(o => o.Name.Equals(name, StringComparison.OrdinalIgnoreCase));
            if (opt != null) return ConvertVal<T>(opt.DefaultValue, default);
        }
        return default;
    }

    public T? Get<T>(IOption option)
    {
        string key = $"{option.Category}:{option.Name}";
        if (_values.TryGetValue(key, out var v)) return ConvertVal<T>(v, option.DefaultValue);
        if (_values.TryGetValue(option.Name, out v)) return ConvertVal<T>(v, option.DefaultValue);
        return ConvertVal<T>(option.DefaultValue, default);
    }

    public void Set(string name, object value) => _values[name] = value;
    public void Configure() { }

    private static T? ConvertVal<T>(object? val, object? fallback)
    {
        object? raw = val ?? fallback;
        if (raw == null) return default;
        if (raw is T typed) return typed;
        string s = raw.ToString() ?? string.Empty;
        Type target = typeof(T);
        if (target.IsEnum && Enum.TryParse(target, s, true, out var e)) return (T)e;
        if (target == typeof(bool) && bool.TryParse(s, out bool b)) return (T)(object)b;
        if (target == typeof(int) && int.TryParse(s, out int n)) return (T)(object)n;
        if (target == typeof(string)) return (T)(object)s;
        return default;
    }
}

internal sealed class FlashPart(AkiwekBot bot) : IFlashUtil
{
    public event FlashCallHandler? FlashCall { add { } remove { } }

    public string? GetGameObject(string path)
    {
        var s = bot.State;
        return path switch
        {
            "ui.mcPopup.currentLabel" => "\"\"",
            "world.strFrame" => JsonConvert.SerializeObject(s.Cell),
            "world.strAreaName" => JsonConvert.SerializeObject(s.FullMapName),
            "world.questTree" => JsonConvert.SerializeObject(s.QuestTree),
            "world.myAvatar.objData.intGold" => s.Gold.ToString(),
            "world.myAvatar.objData.intCoins" => s.Acs.ToString(),
            "world.myAvatar.objData.intLevel" => s.Level.ToString(),
            "world.myAvatar.items" => JsonConvert.SerializeObject(s.Inventory),
            _ => null,
        };
    }

    public T? GetGameObject<T>(string path, T? def)
    {
        string? raw = GetGameObject(path);
        if (string.IsNullOrEmpty(raw)) return def;
        try { return JsonConvert.DeserializeObject<T>(raw); } catch { return def; }
    }

    public T? GetArrayObject<T>(string path, int index, T? def) => def;
    public void SetGameObject(string path, object value) { }

    public string? CallGameFunction(string path, params object[] args)
    {
        if (path == "world.getQuestValue" && args.Length >= 1 && int.TryParse(args[0]?.ToString(), out int slot))
            return bot.GetQuestSlotValue(slot).ToString();
        if (path == "world.getAchievement" && args.Length >= 2 && int.TryParse(args[1]?.ToString(), out int bit))
            return bot.GetAchievementBit(args[0]?.ToString() ?? string.Empty, bit).ToString();
        if (path == "world.tryQuestComplete" && args.Length >= 1 && int.TryParse(args[0]?.ToString(), out int qid))
        {
            int reward = args.Length >= 2 && int.TryParse(args[1]?.ToString(), out int r) ? r : -1;
            return JsonConvert.SerializeObject(bot.Quests.Complete(qid, reward));
        }
        return null;
    }

    public T? CallGameFunction<T>(string path, params object[] args)
    {
        string? raw = CallGameFunction(path, args);
        if (string.IsNullOrEmpty(raw)) return default;
        try { return JsonConvert.DeserializeObject<T>(raw); } catch { return default; }
    }

    public string? Call(string function, params object[] args) => null;
}

internal sealed class LitePart : IScriptLite
{
    public bool AurasUI { get; set; }
    public bool CharacterSelectScreen { get; set; }
    public bool ChatUI { get; set; }
    public bool CustomDropsUI { get; set; }
    public bool DisableAuraAnimations { get; set; }
    public bool DisableDamageStrobe { get; set; }
    public bool DisableMonsterAnimation { get; set; }
    public bool DisableRedWarning { get; set; }
    public bool DisableSelfAnimation { get; set; }
    public bool DisableSkillAnimation { get; set; }
    public bool DisableSoundFx { get; set; }
    public bool DisableWeaponAnimation { get; set; }
    public bool FreezeMonsterPosition { get; set; }
    public bool HidePlayers { get; set; }
    public bool QuantityWarnings { get; set; }
    public bool QuestLogTurnIns { get; set; }
    public bool ReacceptQuest { get; set; }
    public bool ShowMonsterType { get; set; }
    public bool SmoothBackground { get; set; }
    public bool UntargetDead { get; set; }
    public bool UntargetSelf { get; set; }
    public bool VisualSkillCooldowns { get; set; }
}

internal sealed class EventsPart : IScriptEvent
{
    public event ExtensionPacketEventHandler? ExtensionPacketReceived { add { } remove { } }
    public event ScriptStoppingHandler? ScriptStopping;
    public event RunToAreaHandler? RunToArea { add { } remove { } }
    public event ItemDroppedHandler? ItemDropped { add { } remove { } }
    public event AFKEventHandler? PlayerAFK { add { } remove { } }
    public event MapChangedEventHandler? MapChanged;
    public event CellChangedEventHandler? CellChanged;
    public event MonsterKilledEventHandler? MonsterKilled;
    public event QuestTurnInEventHandler? QuestTurnedIn;
    public event LogoutEventHandler? Logout { add { } remove { } }
    public event QuestAcceptedEventHandler? QuestAccepted;
    public event TryBuyItemHandler? TryBuyItem { add { } remove { } }
    public event ItemBoughtHandler? ItemBought { add { } remove { } }
    public event ItemSoldHandler? ItemSold { add { } remove { } }
    public event ItemAddedToBankHandler? ItemAddedToBank { add { } remove { } }
    public event CounterAttackHandler? CounterAttack { add { } remove { } }

    public void OnMapChanged(string map) { try { MapChanged?.Invoke(map); } catch { } }
    public void OnCellChanged(string map, string cell, string pad) { try { CellChanged?.Invoke(map, cell, pad); } catch { } }
    public void OnMonsterKilled(int mapId) { try { MonsterKilled?.Invoke(mapId); } catch { } }
    public void OnQuestAccepted(int id) { try { QuestAccepted?.Invoke(id); } catch { } }
    public void OnQuestTurnedIn(int id) { try { QuestTurnedIn?.Invoke(id); } catch { } }
    public void OnStopping(Exception? ex) { try { ScriptStopping?.Invoke(ex); } catch { } }
}

internal sealed class HandlersPart(AkiwekBot bot) : IScriptHandlers
{
    private sealed record Entry(string Name, int Ticks, Func<IScriptInterface, bool> Function) : IHandler
    {
        public long NextDueTick { get; set; }
    }

    private readonly List<Entry> _handlers = new();
    private CancellationTokenSource? _cts;

    public IHandler RegisterHandler(int ticks, Func<IScriptInterface, bool> function, string? name = null)
    {
        Entry e = new(name ?? Guid.NewGuid().ToString("N"), Math.Max(1, ticks), function)
        {
            NextDueTick = Environment.TickCount64 + Math.Max(1, ticks) * IScriptHandlers.TickMs,
        };
        lock (_handlers)
        {
            if (name != null) _handlers.RemoveAll(h => h.Name.Equals(name, StringComparison.OrdinalIgnoreCase));
            _handlers.Add(e);
            EnsureLoop();
        }
        return e;
    }

    public bool Remove(string name) { lock (_handlers) return _handlers.RemoveAll(h => h.Name.Equals(name, StringComparison.OrdinalIgnoreCase)) > 0; }
    public void Clear() { lock (_handlers) _handlers.Clear(); }
    public void Dispose() { try { _cts?.Cancel(); } catch { } _cts = null; Clear(); }

    private void EnsureLoop()
    {
        if (_cts != null && !_cts.IsCancellationRequested) return;
        _cts = new CancellationTokenSource();
        CancellationToken tok = _cts.Token;
        Task.Run(async () =>
        {
            while (!tok.IsCancellationRequested && !bot.ShouldExit)
            {
                List<Entry> due;
                long now = Environment.TickCount64;
                lock (_handlers) due = _handlers.Where(h => h.NextDueTick <= now).ToList();
                foreach (var h in due)
                {
                    bool keep = false;
                    try { keep = h.Function(bot); } catch { keep = false; }
                    if (!keep) Remove(h.Name);
                    else h.NextDueTick = Environment.TickCount64 + h.Ticks * IScriptHandlers.TickMs;
                }
                try { await Task.Delay(50, tok); } catch (OperationCanceledException) { break; }
            }
        }, tok);
    }
}

internal sealed class StatusPart(string loadedPath, string compiledText, Func<Task> onRestart) : IScriptStatus
{
    public string LoadedScript => loadedPath;
    public string CompiledScript => compiledText;
    public Task RestartScriptAsync() => onRestart();
}

internal sealed class AccountsPart(AkiwekBot bot) : IScriptAccounts
{
    public List<ManagedAccount> GetAllAccounts() => new() { new ManagedAccount { Username = bot.State.Username } };
    public bool AddTag(string tag) => true;
    public bool AddTags(string username, params string[] tags) => true;
    public bool RemoveTag(string tag) => true;
    public void RemoveTags(params string[] tags) { }
    public bool RemoveTags(string username, params string[] tags) => true;
    public void ClearTags() { }
    public bool HasTag(string tag) => false;
    public List<string> GetTags(string username) => new();
}

internal sealed class SelfAurasPart(AkiwekBot bot) : IScriptSelfAuras
{
    public List<Aura> Auras => new(bot.State.SelfAuras);
    public Aura? GetAura(string auraName) => Auras.FirstOrDefault(a => a.Name.Equals(auraName, StringComparison.OrdinalIgnoreCase));
    public bool HasActiveAura(string auraName) => GetAura(auraName) != null;
    public float GetAuraValue(string auraName) => GetAura(auraName)?.Value ?? 0f;
}

internal sealed class TargetAurasPart(AkiwekBot bot) : IScriptTargetAuras
{
    public List<Aura> Auras
    {
        get
        {
            int tid = bot.State.TargetMapId;
            return tid > 0 && bot.State.MonsterAuras.TryGetValue(tid, out var list) ? new(list) : new();
        }
    }
    public Aura? GetAura(string auraName) => Auras.FirstOrDefault(a => a.Name.Equals(auraName, StringComparison.OrdinalIgnoreCase));
    public bool HasActiveAura(string auraName) => GetAura(auraName) != null;
    public float GetAuraValue(string auraName) => GetAura(auraName)?.Value ?? 0f;
    public string GetMonsterAura(int monID) => bot.State.MonsterAuras.TryGetValue(monID, out var list)
        ? JsonConvert.SerializeObject(list) : "[]";
}

internal sealed class PanelLogService : ILogService
{
    private readonly List<string> _lines = new();
    public void Add(string line) { lock (_lines) { if (_lines.Count > 500) _lines.RemoveAt(0); _lines.Add(line); } }
    public List<string> GetLogs(LogType logType) { lock (_lines) return new(_lines); }
}

internal sealed class PanelQuestDataLoader : IQuestDataLoaderService
{
    private readonly object _lock = new();
    private string _questDataPath;
    private List<QuestData>? _cache;
    private Dictionary<int, QuestData>? _byId;

    public PanelQuestDataLoader(string questDataPath)
    {
        _questDataPath = questDataPath ?? string.Empty;
    }

    public void SetPath(string questDataPath)
    {
        if (string.IsNullOrWhiteSpace(questDataPath)) return;
        lock (_lock)
        {
            if (!string.Equals(_questDataPath, questDataPath, StringComparison.Ordinal))
            {
                _questDataPath = questDataPath;
                if (_cache == null || _cache.Count == 0)
                {
                    _cache = null;
                    _byId = null;
                }
            }
        }
    }

    private string? ResolveReadablePath()
    {
        if (!string.IsNullOrWhiteSpace(_questDataPath) && File.Exists(_questDataPath))
            return _questDataPath;

        string[] candidates =
        {
            ClientFileSources.AkiwekQuestsFile,
            Path.Combine(ClientFileSources.AkiwekDIR, "QuestData.json"),
            Path.Combine(ClientFileSources.AkiwekDIR, "QuestData.json.gz"),
            Path.Combine(Path.GetDirectoryName(ClientFileSources.AkiwekScriptsDIR) ?? string.Empty, "QuestData.json.gz"),
            Path.Combine(ClientFileSources.AkiwekScriptsDIR, "QuestData.json.gz"),
        };
        return candidates.FirstOrDefault(p => !string.IsNullOrWhiteSpace(p) && File.Exists(p));
    }

    private static string ReadJsonMaybeGzip(string path)
    {
        if (path.EndsWith(".gz", StringComparison.OrdinalIgnoreCase))
        {
            using FileStream fs = File.OpenRead(path);
            using GZipStream gz = new(fs, CompressionMode.Decompress);
            using StreamReader sr = new(gz);
            return sr.ReadToEnd();
        }
        return File.ReadAllText(path);
    }

    private static void EnsureQuestsFileMaterialized(string json)
    {
        try
        {
            if (string.IsNullOrWhiteSpace(json)) return;
            string dst = ClientFileSources.AkiwekQuestsFile;
            if (File.Exists(dst) && new FileInfo(dst).Length >= 1024) return;
            string? dir = Path.GetDirectoryName(dst);
            if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
            string tmp = dst + $".tmp{Guid.NewGuid():N}";
            File.WriteAllText(tmp, json);
            File.Move(tmp, dst, overwrite: true);
        }
        catch { }
    }

    public List<QuestData> LoadCached()
    {
        lock (_lock)
        {
            if (_cache is { Count: > 0 }) return _cache;
            string? path = ResolveReadablePath();
            if (!string.IsNullOrEmpty(path))
            {
                try
                {
                    string json = ReadJsonMaybeGzip(path);
                    List<QuestData> parsed = JsonConvert.DeserializeObject<List<QuestData>>(json) ?? new();
                    if (parsed.Count > 0)
                    {
                        EnsureQuestsFileMaterialized(json);
                        _cache = parsed;
                        _byId = null;
                        return _cache;
                    }
                }
                catch { }
            }
            _cache ??= new();
            return _cache;
        }
    }

    public Quest? FindQuest(int id)
    {
        if (id <= 0) return null;
        lock (_lock)
        {
            List<QuestData> list = LoadCached();
            if (list.Count == 0) return null;
            if (_byId == null)
            {
                Dictionary<int, QuestData> map = new(list.Count);
                foreach (QuestData qd in list)
                    map.TryAdd(qd.ID, qd);
                _byId = map;
            }
            if (!_byId.TryGetValue(id, out QuestData? data)) return null;
            Quest q = new()
            {
                ID = data.ID,
                Slot = data.Slot,
                Value = data.Value,
                Name = string.IsNullOrWhiteSpace(data.Name) ? $"Quest {data.ID}" : data.Name,
                Once = data.Once,
                Field = data.Field,
                Index = data.Index,
                Upgrade = data.Upgrade,
                Level = data.Level,
                RequiredClassID = data.RequiredClassID,
                RequiredClassPoints = data.RequiredClassPoints,
                RequiredFactionId = data.RequiredFactionId,
                RequiredFactionRep = data.RequiredFactionRep,
                Gold = data.Gold,
                XP = data.XP,
                Rewards = data.Rewards ?? new(),
                SimpleRewards = data.SimpleRewards ?? new(),
            };
            if (data.AcceptRequirements is { Count: > 0 }) q.AcceptRequirements = new List<ItemBase>(data.AcceptRequirements);
            if (data.Requirements is { Count: > 0 })
            {
                typeof(Quest).GetField("_reqCache", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance)
                    ?.SetValue(q, new List<ItemBase>(data.Requirements));
            }
            return q;
        }
    }

    public Task<List<QuestData>> GetFromFileAsync(string fileName) => Task.FromResult(LoadCached());
    public Task<List<QuestData>> UpdateAsync(string fileName, bool all, IProgress<string>? progress, CancellationToken token) => Task.FromResult(LoadCached());
    public Task<List<QuestData>> UpdateRangeAsync(string fileName, int start, int end, IProgress<string>? progress, CancellationToken token) => Task.FromResult(LoadCached());
}

internal sealed class NoOpThemeService : IThemeService { public void ApplyBaseTheme(bool dark) { } }
internal sealed class NoOpDialogService : IDialogService { public bool? ShowDialog<T>(T viewModel) where T : class => true; }
internal sealed class NoOpFileDialogService : IFileDialogService
{
    public string? OpenFile(string initialDirectory, string filters) => null;
    public string? OpenFolder(string initialDirectory) => null;
}
