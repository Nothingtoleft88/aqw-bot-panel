using Akiwek.Core.Models.Auras;
using Akiwek.Core.Models.Factions;
using Akiwek.Core.Models.Items;
using Akiwek.Core.Models.Monsters;
using Akiwek.Core.Models.Players;
using Akiwek.Core.Models.Quests;
using Akiwek.Core.Models.Servers;
using Akiwek.Core.Models.Shops;

namespace AkiwekRunner.Core.Bridge;

public sealed class HostGameState
{
    public bool Connected { get; set; }
    public bool Loaded { get; set; }
    public bool LoggedIn { get; set; }
    public string Username { get; set; } = string.Empty;
    public int PlayerId { get; set; }
    public string ServerName { get; set; } = string.Empty;
    public string ServerIp { get; set; } = string.Empty;
    public bool IsMember { get; set; }
    public int Level { get; set; } = 1;
    public int Gold { get; set; }
    public int Acs { get; set; }
    public int Health { get; set; } = 100;
    public int MaxHealth { get; set; } = 100;
    public int Mana { get; set; } = 100;
    public int MaxMana { get; set; } = 100;
    public int State { get; set; } = 1;
    public bool Afk { get; set; }
    public string MapName { get; set; } = "battleon";
    public string FullMapName { get; set; } = "battleon-1";
    public string LastMap { get; set; } = string.Empty;
    public int RoomId { get; set; }
    public string Cell { get; set; } = "Enter";
    public string Pad { get; set; } = "Spawn";
    public int X { get; set; } = 500;
    public int Y { get; set; } = 375;
    public List<string> Cells { get; set; } = new();
    public List<string> PlayerNames { get; set; } = new();
    public Dictionary<string, PlayerInfo> Players { get; set; } = new(StringComparer.OrdinalIgnoreCase);
    public List<InventoryItem> Inventory { get; set; } = new();
    public int BagSlots { get; set; } = 60;
    public List<InventoryItem> Bank { get; set; } = new();
    public int BankSlots { get; set; } = 100;
    public bool BankLoaded { get; set; }
    public List<InventoryItem> House { get; set; } = new();
    public int HouseSlots { get; set; } = 100;
    public List<ItemBase> TempInv { get; set; } = new();
    public List<Faction> Factions { get; set; } = new();
    public List<Monster> Monsters { get; set; } = new();
    public int TargetMapId { get; set; }
    public List<Quest> QuestTree { get; set; } = new();
    public List<ItemBase> Drops { get; set; } = new();
    public List<Aura> SelfAuras { get; set; } = new();
    public Dictionary<int, List<Aura>> MonsterAuras { get; set; } = new();
    public ShopInfo? CurrentShop { get; set; }
    public List<Server> Servers { get; set; } = new();
    public List<int> QuestSlotValues { get; set; } = new();
    public Dictionary<string, int> Achievements { get; set; } = new(StringComparer.OrdinalIgnoreCase);
    public long[] SkillCooldownReadyAtMs { get; set; } = new long[6];
}

/// <summary>Transport contract between AkiwekRunner (C# script executor) and Host BotSession (Node PC or Java Android).</summary>
public interface IHostBridge
{
    HostGameState GetState(CancellationToken ct = default);
    void Log(string line);
    void ReportStage(string stage);
    bool ShouldExit { get; }
    void RequestStop(string reason = "Script stopped");

    bool JoinMap(string map, string cell = "Enter", string pad = "Spawn");
    bool JumpCell(string cell, string pad = "Spawn");
    void AttackMonster(int monMapId);
    void AttackMonsterByName(string name);
    void CancelTarget();
    bool CastSkill(int index);
    void Rest(bool full = false);
    void GetMapItem(int itemId);
    void EquipItem(int itemId);
    void EquipUsableItem(int itemId);
    void PickupDrop(string itemName);
    void RejectDrop(string itemName);
    void LoadQuests(int[] questIds);
    bool AcceptQuest(int questId);
    bool CompleteQuest(int questId, int rewardItemId = -1, bool special = false);
    void UpdateQuestClient(int value, int slot);
    void LoadBank();
    bool ToBank(int itemId, int charItemId);
    bool ToInventory(int itemId, int charItemId);
    bool HouseToBank(int itemId, int charItemId);
    ShopInfo? LoadShop(int shopId);
    (bool Ok, string? Reason) BuyItem(int shopId, int itemId, int shopItemId, int quantity);
    (bool Ok, string? Reason) SellItem(int itemId, int charItemId, int quantity);
    void SendRawPacket(string packet, string type = "String");
    bool Relogin(string? serverName = null);
    void Logout();
    void GotoPlayer(string username);
}
