using System.Drawing;

namespace Akiwek.Core.Interfaces;

public delegate void ExtensionPacketEventHandler(dynamic packet);
public delegate bool ScriptStoppingHandler(Exception? exception);
public delegate void RunToAreaHandler(string zone);
public delegate void ItemDroppedHandler(ItemBase item, bool addedToInv, int quantityNow);
public delegate void AFKEventHandler();
public delegate void MapChangedEventHandler(string map);
public delegate void CellChangedEventHandler(string map, string cell, string pad);
public delegate void MonsterKilledEventHandler(int mapId);
public delegate void QuestTurnInEventHandler(int questId);
public delegate void FlashCallHandler(string function, params object[] args);
public delegate void LogoutEventHandler();
public delegate void QuestAcceptedEventHandler(int questId);
public delegate void TryBuyItemHandler(int shopId, int itemId, int shopItemId);
public delegate void ItemBoughtHandler(int charItemId);
public delegate void ItemSoldHandler(int charItemId, int sold, int left, int price, bool inAC);
public delegate void ItemAddedToBankHandler(ItemBase item, int quantityNow);
public delegate void CounterAttackHandler(bool faded);

public interface IScriptInterface
{
    static IScriptInterface Instance { get; set; } = null!;
    bool ShouldExit { get; }
    Version Version { get; }
    Random Random { get; }
    IScriptAccounts Accounts { get; }
    IScriptBank Bank { get; }
    IScriptBoost Boosts { get; }
    IScriptCombat Combat { get; }
    IScriptOptionContainer? Config { get; }
    IScriptDrop Drops { get; }
    IScriptEvent Events { get; }
    IFlashUtil Flash { get; }
    IScriptHandlers Handlers { get; }
    IScriptHouseInv House { get; }
    IScriptHunt Hunt { get; }
    IScriptInventory Inventory { get; }
    IScriptKill Kill { get; }
    IScriptLite Lite { get; }
    IScriptStatus Manager { get; }
    IScriptMap Map { get; }
    IScriptMonster Monsters { get; }
    IScriptOption Options { get; }
    IScriptPlayer Player { get; }
    IScriptQuest Quests { get; }
    IScriptFaction Reputation { get; }
    IScriptSelfAuras Self { get; }
    IScriptSend Send { get; }
    IScriptServers Servers { get; }
    IScriptShop Shops { get; }
    IScriptSkill Skills { get; }
    IScriptTargetAuras Target { get; }
    IScriptTempInv TempInv { get; }
    IUltraBossHelper UltraBossHelper { get; }
    IScriptWait Wait { get; }
    void Log(string message);
    void Sleep(int ms);
    void Stop(bool runScriptStoppingEvent = true);
    Task StopAsync(bool runScriptStoppingEvent = true);
    bool? ShowMessageBox(string message, string caption, bool yesAndNo = false);
    DialogResult ShowMessageBox(string message, string caption, params string[] buttons);
    IScriptInventoryHelper InvHelper { get; }
    Task Schedule(int delay, Action<IScriptInterface> action);
}

public interface IItemStore<T> where T : ItemBase
{
    List<T> Items { get; }
    T? GetItem(string name) => Items.Find(item => item.Name.Trim().Equals(name.Trim(), StringComparison.OrdinalIgnoreCase));
    T? GetItem(int id) => Items.Find(item => item.ID == id);
    bool TryGetItem(string name, out T? item) => (item = GetItem(name)) is not null;
    bool TryGetItem(int id, out T? item) => (item = GetItem(id)) is not null;
    int GetQuantity(string name) => GetItem(name)?.Quantity ?? 0;
    int GetQuantity(int id) => GetItem(id)?.Quantity ?? 0;
    bool Contains(string name, int quantity = 1) => quantity <= 0 || Covers(GetItem(name), quantity);
    bool Contains(int id, int quantity = 1) => quantity <= 0 || Covers(GetItem(id), quantity);
    private static bool Covers(T? item, int quantity)
        => item is not null && (item.Category == ItemCategory.Class || item.Quantity >= quantity);
}

public interface IOwnedItems : IItemStore<InventoryItem>
{
    int Slots { get; }
    int UsedSlots { get; }
    int FreeSlots => Slots - UsedSlots;
    bool IsEquipped(string name) => GetItem(name) is { Equipped: true };
    bool IsEquipped(int id) => GetItem(id) is { Equipped: true };
    bool IsMaxStack(string name) => GetItem(name) is { } item && item.Quantity >= item.MaxStack;
    bool IsMaxStack(int id) => GetItem(id) is { } item && item.Quantity >= item.MaxStack;
}

public interface IScriptInventory : IOwnedItems
{
    bool IsFavorited(int itemId);
    void EquipItem(string name) { if (GetItem(name) is { } item) EquipItem(item.ID); }
    void EquipItem(int id);
    void EquipUsableItem(string name) => EquipUsableItem(GetItem(name));
    bool ToBank(string name) => GetItem(name) is { } item && ToBank(item);
    bool ToBank(int id) => GetItem(id) is { } item && ToBank(item);
    bool EnsureToBank(string name);
    bool EnsureToBank(int id);
    void EnsureToBank(params int[] ids) { foreach (int id in ids) EnsureToBank(id); }
    bool ToBank(InventoryItem item);
    void EquipUsableItem(InventoryItem? item);
    bool HasSpaceFor(ItemBase item, int quantity = 1);
}

public interface IScriptInventoryHelper
{
    bool Check(string name, int quantity = 1, bool moveToInventory = true);
    bool Check(int id, int quantity = 1, bool moveToInventory = true);
}

public interface IScriptBank : IOwnedItems
{
    bool Loaded { get; set; }
    void Open();
    void Load(bool waitForLoad = true);
    bool ToInventory(string name) => GetItem(name) is { } item && ToInventory(item);
    bool ToInventory(int id) => GetItem(id) is { } item && ToInventory(item);
    bool EnsureToInventory(string name, bool loadBank = true);
    bool EnsureToInventory(int id, bool loadBank = true);
    bool ToInventory(InventoryItem item);
}

public interface IScriptHouseInv : IOwnedItems
{
    bool EnsureToBank(string name);
    bool EnsureToBank(int id);
}

public interface IScriptTempInv : IItemStore<ItemBase> { }

public interface IScriptPlayer
{
    int ID { get; }
    string Username { get; }
    string Password { get; }
    string ServerIP { get; }
    bool LoggedIn { get; }
    bool Loaded { get; }
    bool Alive { get; }
    bool InCombat { get; }
    bool AFK { get; }
    int State { get; }
    bool IsMember { get; }
    int Level { get; }
    int Gold { get; }
    int Health { get; }
    int MaxHealth { get; }
    int Mana { get; }
    int MaxMana { get; }
    string Cell { get; }
    string Pad { get; }
    int X { get; }
    int Y { get; }
    Point Position { get; }
    InventoryItem? CurrentClass { get; }
    int CurrentClassRank { get; }
    bool HasTarget { get; }
    Monster? Target { get; }
    PlayerStats? Stats { get; }
    void Goto(string name);
    void Rest(bool full = false);
    void SetSpawnPoint() => SetSpawnPoint(Cell, Pad);
    void SetSpawnPoint(string cell, string pad);
    void WalkTo(int x, int y, int speed = 8);
    bool Playing { get; }
}

public interface IScriptMap
{
    string Name { get; }
    string FullName { get; }
    string LastMap { get; }
    string FileName { get; }
    string FilePath { get; }
    bool Loaded { get; }
    int RoomID { get; }
    int PlayerCount { get; }
    List<string>? PlayerNames { get; }
    List<PlayerInfo>? CellPlayers { get; }
    List<string> Cells { get; }
    bool PlayerExists(string username)
        => PlayerNames?.Exists(name => name is not null && name.Equals(username, StringComparison.OrdinalIgnoreCase)) == true;
    bool TryGetPlayer(string username, out PlayerInfo? player)
        => (player = GetPlayer(username)) is not null;
    void Jump(string cell, string pad, bool autoCorrect = true, bool clientOnly = false);
    void Join(string map, string cell = "Enter", string pad = "Spawn", bool ignoreCheck = false, bool autoCorrect = true);
    void GetMapItem(int id);
    void Reload();
    PlayerInfo? GetPlayer(string username);
}

public interface IScriptMonster
{
    List<Monster> MapMonsters { get; }
    List<Monster> CurrentMonsters { get; }
    List<Monster> CurrentAvailableMonsters { get; }
    List<Monster> GetMonstersByCell(string cell)
        => MapMonsters.FindAll(monster => monster.Cell.Equals(cell, StringComparison.OrdinalIgnoreCase));
    List<string> GetMonsterCells(string name)
        => MapMonsters.FindAll(monster => monster.Name.Trim().Equals(name.Trim(), StringComparison.OrdinalIgnoreCase))
            .Select(monster => monster.Cell).Distinct().ToList();
    bool TryGetMonster(int id, out Monster? monster)
        => (monster = MapMonsters.Find(m => m.MapID == id) ?? MapMonsters.Find(m => m.ID == id)) is not null;
    bool Exists(string name)
        => CurrentAvailableMonsters.Exists(monster => name == "*" || monster.Name.Trim().Equals(name.Trim(), StringComparison.OrdinalIgnoreCase));
    bool Exists(int id)
        => CurrentAvailableMonsters.Exists(monster => monster.MapID == id || monster.ID == id);
}

public interface IScriptCombat
{
    bool StopAttacking { get; set; }
    bool Attack(string name);
    bool Attack(int id);
    bool Attack(Monster monster) => Attack(monster.MapID);
    bool AttackPlayer(string name);
    void CancelAutoAttack();
    void CancelTarget();
    void Exit();
}

public interface IScriptHunt
{
    void Monster(string name);
    void Monster(int id);
    void ForItem(string name, string item, int quantity, bool tempItem = false);
}

public interface IScriptKill
{
    void Monster(string name);
    void Monster(int id);
    void Monster(Monster monster);
}

public interface IScriptQuest
{
    List<Quest> Tree { get; }
    List<Quest> Active { get; }
    IEnumerable<int> Registered { get; }
    void Load(params int[] ids);
    Quest? EnsureLoad(int id);
    bool TryGetQuest(int id, out Quest? quest);
    bool Accept(int id);
    bool EnsureAccept(int id);
    bool Complete(int id, int itemId = -1, bool special = false);
    bool EnsureComplete(int id, int itemId = -1, bool special = false);
    void EnsureComplete(params int[] ids);
    void UnregisterQuests(params int[] ids);
    bool UpdateQuest(int id);
    void UpdateQuest(int value, int slot);
    bool IsInProgress(int id);
    bool CanComplete(int id);
    bool CanCompleteFullCheck(int id);
    bool IsAvailable(int id);
    bool IsUnlocked(int id);
    bool IsUnlocked(Quest quest);
    bool HasBeenCompleted(int id);
    bool IsDailyComplete(int id);
    bool IsDailyComplete(Quest quest);
}

public interface IScriptShop
{
    int ID { get; }
    string Name { get; }
    bool IsLoaded { get; }
    List<ShopItem> Items { get; }
    List<ShopInfo> LoadedCache { get; }
    void Load(int id);
    void BuyItem(string name, int quantity = -1);
    void BuyItem(int id, int shopItemId = -1, int quantity = -1);
    void SellItem(string name, int quantity = -1);
    void SellItem(int id, int quantity = -1);
}
