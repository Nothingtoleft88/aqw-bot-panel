namespace Akiwek.Core.Interfaces;

public interface IScriptDrop
{
    IEnumerable<string> CurrentDrops { get; }
    IEnumerable<ItemBase> CurrentDropInfos { get; }
    IEnumerable<string> ToPickup { get; }
    IEnumerable<int> ToPickupIDs { get; }
    bool RejectElse { get; set; }
    void Add(params string[] names);
    void Add(params int[] ids);
    void Remove(params string[] names);
    void Remove(params int[] ids);
    void Clear();
    bool Exists(string name) => CurrentDrops.Any(drop => drop.Equals(name.Trim(), StringComparison.OrdinalIgnoreCase));
    bool Exists(int id) => CurrentDropInfos.Any(drop => drop.ID == id);
    void Pickup(string name);
    void Pickup(int id);
    void Pickup(params string[] names);
    void Pickup(params int[] ids);
    void RejectExcept(params string[] names);
    void RejectExcept(params int[] ids);
    void Start();
    void Stop();
    ValueTask StopAsync();
    int Interval { get; set; }
    bool Enabled { get; }
}

public interface ISkillProvider
{
    int SkillCount { get; }
    bool ResetOnTarget { get; set; }
    (int, int) GetNextSkill();
    bool? ShouldUseSkill(int skillIndex, bool canUse);
    bool OnTargetReset();
    void OnPlayerDeath();
    void Stop();
    void Load(string file);
    void Save(string file);
}

public interface IScriptSkill
{
    ISkillProvider? OverrideProvider { get; set; }
    bool TimerRunning { get; }
    bool CanUseSkill(int index);
    bool UseSkill(int index);
    void SetProvider(ISkillProvider provider);
    void LoadAdvanced(string skills, int skillTimeout = -1, SkillUseMode skillMode = SkillUseMode.UseIfAvailable);
    void StartAdvanced(string skills, int skillTimeout = -1, SkillUseMode skillMode = SkillUseMode.UseIfAvailable)
    {
        LoadAdvanced(skills, skillTimeout, skillMode);
        Start();
    }
    void StartAdvanced(string className, bool autoEquip, ClassUseMode useMode = ClassUseMode.Base)
    {
        LoadAdvanced(className, autoEquip, useMode);
        Start();
    }
    void LoadAdvanced(string className, bool autoEquip, ClassUseMode useMode = ClassUseMode.Base);
    void Start();
    void Stop();
    void Pause();
    void Resume();
}

public interface IScriptBoost
{
    bool Enabled { get; }
    bool UseClassBoost { get; set; }
    bool UseExperienceBoost { get; set; }
    bool UseGoldBoost { get; set; }
    bool UseReputationBoost { get; set; }
    void SetClassBoostID() => ClassBoostID = GetBoostID(BoostType.Class);
    void SetExperienceBoostID() => ExperienceBoostID = GetBoostID(BoostType.Experience);
    void SetGoldBoostID() => GoldBoostID = GetBoostID(BoostType.Gold);
    void SetReputationBoostID() => ReputationBoostID = GetBoostID(BoostType.Reputation);
    int GetBoostID(BoostType boostType, bool searchBank = true);
    void Start();
    void Stop();
    int ClassBoostID { get; set; }
    int ExperienceBoostID { get; set; }
    int GoldBoostID { get; set; }
    int ReputationBoostID { get; set; }
}

public interface IScriptFaction
{
    List<Faction> FactionList { get; }
    int GetRank(string name)
        => FactionList.Find(faction => faction.Name.Equals(name, StringComparison.OrdinalIgnoreCase))?.Rank ?? 0;
    bool HasRank(string name, int rank) => GetRank(name) >= rank;
}

public interface IScriptOption
{
    bool AcceptACDrops { get; set; }
    bool AggroAllMonsters { get; set; }
    bool AggroMonsters { get; set; }
    bool AttackWithoutTarget { get; set; }
    bool AutoRelogin { get; set; }
    bool AutoReloginAny { get; set; }
    string CustomGuild { get; set; }
    string CustomName { get; set; }
    bool DisableCollisions { get; set; }
    bool HidePlayers { get; set; }
    int HuntDelay { get; set; }
    bool InfiniteRange { get; set; }
    int JoinMapTries { get; set; }
    bool LagKiller { get; set; }
    bool PrivateRooms { get; set; }
    int QuestAcceptAndCompleteTries { get; set; }
    bool RejectAllDrops { get; set; }
    string? ReloginServer { get; set; }
    bool RestPackets { get; set; }
    bool RetryRelogin { get; set; }
    bool SafeRelogin { get; set; }
    bool SafeTimings { get; set; }
    int SetFPS { get; set; }
    bool SkipCutscenes { get; set; }
    bool AcceptAllDrops { get; set; }
    int ActionDelay { get; set; }
    int MaximumTries { get; set; }
    int LoadTimeout { get; set; }
    int ReloginTries { get; set; }
    bool Magnetise { get; set; }
    int PrivateNumber { get; set; }
}

public interface IScriptOptionContainer
{
    List<IOption> Options { get; }
    Dictionary<string, List<IOption>> MultipleOptions { get; }
    T? Get<T>(string name);
    T? Get<T>(string category, string name);
    T? Get<T>(IOption option);
    void Set(string name, object value);
    void Configure();
}

public interface IScriptWait
{
    int WAIT_SLEEP { get; set; }
    bool ForTrue(Func<bool> predicate, int timeout, int sleepOverride = -1);
    bool ForTrue(Func<bool> predicate, Action? loopFunction, int timeout, int sleepOverride = -1);
    bool ForPickup(string name, int timeout = 10);
    bool ForPickup(int id, int timeout = 10);
    bool ForDrop(string name, int timeout = 10);
    bool ForDrop(int id, int timeout = 10);
    bool ForCellChange(string name);
    bool ForMapLoad(string name, int timeout = 20);
    bool ForQuestAccept(int id, int timeout = 14);
    bool ForQuestComplete(int id, int timeout = 10);
    bool ForActionCooldown(GameActions action, int timeout = 40);
    bool ForItemBuy(int timeout = 10);
    bool ForItemSell(int timeout = 10);
    bool ForItemEquip(string name, int timeout = 10);
    bool ForItemEquip(int id, int timeout = 10);
    bool ForBankToInventory(string name, int timeout = 14);
    bool ForBankToInventory(int id, int timeout = 14);
    bool ForInventoryToBank(string name, int timeout = 14);
    bool ForInventoryToBank(int id, int timeout = 14);
    bool ForCombatExit(int timeout = 10);
    bool ForMonsterDeath(int timeout = -1);
    bool ForMonsterSpawn(string name, int timeout = 10);
    bool ForMonsterSpawn(int id, int timeout = 10);
    bool OverrideTimeout { get; set; }
    int QuestActionTimeout { get; set; }
    bool ForPlayerPosition(int x, int y, int timeout = 10);
    bool ForFullyRested(int timeout = -1);
    bool ForBankLoad(int timeout = 20);
    bool ForQuestLoad(int id, int timeout = 20);
    bool ForSkillCooldown(int index, int timeout = 50);
    ValueTask<bool> ForTrueAsync(Func<bool> predicate, int timeout, int sleepOverride = -1, CancellationToken token = default);
}

public interface IScriptSend
{
    void Packet(string packet, string type = "String");
    void ClientPacket(string packet, string type = "str");
    void ClientServer(string message, string sentBy = "Akiwek");
    void ClientModerator(string message, string sentBy = "Akiwek");
}

public interface IScriptServers
{
    List<Server> CachedServers { get; }
    List<Server> ServerList { get; }
    string LastName { get; set; }
    bool IsConnected { get; }
    ValueTask<List<Server>> GetServers(bool forceUpdate = false);
    void SetLoginInfo(string username, string password);
    void Login(string username, string password);
    bool Connect(Server server);
    bool Relogin(string? serverName = null);
    bool EnsureRelogin(string serverName);
    Task<bool> EnsureRelogin(CancellationToken token);
    void Logout();
}

public interface IScriptStatus
{
    string LoadedScript { get; }
    string CompiledScript { get; }
    Task RestartScriptAsync();
}

public interface IScriptLite
{
    bool AurasUI { get; set; }
    bool CharacterSelectScreen { get; set; }
    bool ChatUI { get; set; }
    bool CustomDropsUI { get; set; }
    bool DisableAuraAnimations { get; set; }
    bool DisableDamageStrobe { get; set; }
    bool DisableMonsterAnimation { get; set; }
    bool DisableRedWarning { get; set; }
    bool DisableSelfAnimation { get; set; }
    bool DisableSkillAnimation { get; set; }
    bool DisableSkillAnimations { get => DisableSkillAnimation; set => DisableSkillAnimation = value; }
    bool DisableSoundFx { get; set; }
    bool DisableWeaponAnimation { get; set; }
    bool FreezeMonsterPosition { get; set; }
    bool HidePlayers { get; set; }
    bool QuantityWarnings { get; set; }
    bool QuestLogTurnIns { get; set; }
    bool ReacceptQuest { get; set; }
    bool ShowMonsterType { get; set; }
    bool SmoothBackground { get; set; }
    bool UntargetDead { get; set; }
    bool UntargetSelf { get; set; }
    bool VisualSkillCooldowns { get; set; }
}

public interface IScriptEvent
{
    event ExtensionPacketEventHandler? ExtensionPacketReceived;
    event ScriptStoppingHandler? ScriptStopping;
    event RunToAreaHandler? RunToArea;
    event ItemDroppedHandler? ItemDropped;
    event AFKEventHandler? PlayerAFK;
    event MapChangedEventHandler? MapChanged;
    event CellChangedEventHandler? CellChanged;
    event MonsterKilledEventHandler? MonsterKilled;
    event QuestTurnInEventHandler? QuestTurnedIn;
    event LogoutEventHandler? Logout;
    event QuestAcceptedEventHandler? QuestAccepted;
    event TryBuyItemHandler? TryBuyItem;
    event ItemBoughtHandler? ItemBought;
    event ItemSoldHandler? ItemSold;
    event ItemAddedToBankHandler? ItemAddedToBank;
    event CounterAttackHandler? CounterAttack;
}

public interface IHandler
{
    string Name { get; }
    int Ticks { get; }
    Func<IScriptInterface, bool> Function { get; }
}

public interface IScriptHandlers
{
    const int TickMs = 20;
    IHandler RegisterHandler(int ticks, Action<IScriptInterface> function, string? name = null)
        => RegisterHandler(ticks, bot => { function(bot); return true; }, name);
    IHandler RegisterOnce(int ticks, Action<IScriptInterface> function, string? name = null)
    {
        long due = Environment.TickCount64 + ticks * TickMs;
        return RegisterHandler(1, bot =>
        {
            if (Environment.TickCount64 < due) return true;
            function(bot);
            return false;
        }, name);
    }
    bool Remove(string name);
    void Clear();
    IHandler RegisterHandler(int ticks, Func<IScriptInterface, bool> function, string? name = null);
}

public interface IFlashUtil
{
    event FlashCallHandler? FlashCall;
    string? GetGameObject(string path);
    T? GetGameObject<T>(string path) => GetGameObject<T>(path, default);
    T? GetGameObject<T>(string path, T? def);
    T? GetArrayObject<T>(string path, int index) => GetArrayObject<T>(path, index, default);
    T? GetArrayObject<T>(string path, int index, T? def);
    void SetGameObject(string path, object value);
    string? CallGameFunction(string path, params object[] args);
    T? CallGameFunction<T>(string path, params object[] args);
    string? Call(string function, params object[] args);
}

public interface IUltraBossHelper
{
    void EnableCounterAttack();
    void DisableCounterAttack();
}

public interface IScriptAccounts
{
    List<ManagedAccount> GetAllAccounts();
    bool AddTag(string tag);
    bool AddTags(string username, params string[] tags);
    bool RemoveTag(string tag);
    void RemoveTags(params string[] tags);
    bool RemoveTags(string username, params string[] tags);
    void ClearTags();
    bool HasTag(string tag);
    List<string> GetTags(string username);
}

public interface IScriptAuras
{
    List<Aura> Auras { get; }
    Aura? GetAura(string auraName);
    bool HasActiveAura(string auraName);
    float GetAuraValue(string auraName);
}

public interface IScriptSelfAuras : IScriptAuras { }

public interface IScriptTargetAuras : IScriptAuras
{
    string GetMonsterAura(int monID);
}

public interface IQuestDataLoaderService
{
    Task<List<QuestData>> GetFromFileAsync(string fileName);
    Task<List<QuestData>> UpdateAsync(string fileName, bool all, IProgress<string>? progress, CancellationToken token);
    Task<List<QuestData>> UpdateRangeAsync(string fileName, int start, int end, IProgress<string>? progress, CancellationToken token);
}

public interface IThemeService { void ApplyBaseTheme(bool dark); }
public interface IDialogService { bool? ShowDialog<T>(T viewModel) where T : class; }
public interface IFileDialogService { string? OpenFile(string initialDirectory, string filters); string? OpenFolder(string initialDirectory); }
public interface ILogService { List<string> GetLogs(LogType logType); }
