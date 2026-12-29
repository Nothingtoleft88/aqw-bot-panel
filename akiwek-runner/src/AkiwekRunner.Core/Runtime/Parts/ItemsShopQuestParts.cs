using Akiwek.Core.Interfaces;
using Akiwek.Core.Models.Factions;
using Akiwek.Core.Models.Items;
using Akiwek.Core.Models.Quests;
using Akiwek.Core.Models.Shops;

namespace AkiwekRunner.Core.Runtime.Parts;

internal sealed class InventoryPart(AkiwekBot bot) : IScriptInventory
{
    public List<InventoryItem> Items => new(bot.State.Inventory);
    public int Slots => bot.State.BagSlots;
    public int UsedSlots => bot.State.Inventory.Count;
    public bool IsFavorited(int itemId) => false;
    public void EquipItem(int id) { if (!bot.ShouldExit) bot.Bridge.EquipItem(id); }
    public void EquipUsableItem(InventoryItem? item) { if (item != null && !bot.ShouldExit) bot.Bridge.EquipUsableItem(item.ID); }
    public bool ToBank(InventoryItem item) => !bot.ShouldExit && bot.Bridge.ToBank(item.ID, item.CharItemID);

    public bool EnsureToBank(string name)
    {
        for (int i = 0; i < 4 && !bot.ShouldExit; i++)
        {
            var item = Items.Find(x => x.Name.Equals(name.Trim(), StringComparison.OrdinalIgnoreCase));
            if (item == null) return true;
            if (ToBank(item)) return true;
            bot.Sleep(500);
        }
        return !Items.Any(x => x.Name.Equals(name.Trim(), StringComparison.OrdinalIgnoreCase));
    }

    public bool EnsureToBank(int id)
    {
        for (int i = 0; i < 4 && !bot.ShouldExit; i++)
        {
            var item = Items.Find(x => x.ID == id);
            if (item == null) return true;
            if (ToBank(item)) return true;
            bot.Sleep(500);
        }
        return !Items.Any(x => x.ID == id);
    }

    public bool HasSpaceFor(ItemBase item, int quantity = 1)
    {
        var held = Items.Find(i => i.ID == item.ID);
        if (held != null) return held.Quantity + quantity <= Math.Max(held.MaxStack, 1);
        return Slots - UsedSlots > 0;
    }
}

internal sealed class BankPart(AkiwekBot bot) : IScriptBank
{
    public List<InventoryItem> Items => new(bot.State.Bank);
    public int Slots => bot.State.BankSlots;
    public int UsedSlots => bot.State.Bank.Count;
    public bool Loaded { get => bot.State.BankLoaded; set { } }
    public void Open() => Load(true);
    public void Load(bool waitForLoad = true) { if (!bot.ShouldExit) bot.Bridge.LoadBank(); }
    public bool ToInventory(InventoryItem item) => !bot.ShouldExit && bot.Bridge.ToInventory(item.ID, item.CharItemID);

    public bool EnsureToInventory(string name, bool loadBank = true)
    {
        if (loadBank && !Loaded) Load(true);
        for (int i = 0; i < 4 && !bot.ShouldExit; i++)
        {
            var item = Items.Find(x => x.Name.Equals(name.Trim(), StringComparison.OrdinalIgnoreCase));
            if (item == null) return bot.Inventory.Contains(name);
            if (ToInventory(item)) return true;
            bot.Sleep(500);
        }
        return bot.Inventory.Contains(name);
    }

    public bool EnsureToInventory(int id, bool loadBank = true)
    {
        if (loadBank && !Loaded) Load(true);
        for (int i = 0; i < 4 && !bot.ShouldExit; i++)
        {
            var item = Items.Find(x => x.ID == id);
            if (item == null) return bot.Inventory.Contains(id);
            if (ToInventory(item)) return true;
            bot.Sleep(500);
        }
        return bot.Inventory.Contains(id);
    }
}

internal sealed class HousePart(AkiwekBot bot) : IScriptHouseInv
{
    public List<InventoryItem> Items => new(bot.State.House);
    public int Slots => bot.State.HouseSlots;
    public int UsedSlots => bot.State.House.Count;

    public bool EnsureToBank(string name)
    {
        var item = Items.Find(x => x.Name.Equals(name.Trim(), StringComparison.OrdinalIgnoreCase));
        return item != null && bot.Bridge.HouseToBank(item.ID, item.CharItemID);
    }

    public bool EnsureToBank(int id)
    {
        var item = Items.Find(x => x.ID == id);
        return item != null && bot.Bridge.HouseToBank(item.ID, item.CharItemID);
    }
}

internal sealed class TempInvPart(AkiwekBot bot) : IScriptTempInv
{
    public List<ItemBase> Items => new(bot.State.TempInv);
}

internal sealed class InvHelperPart(AkiwekBot bot) : IScriptInventoryHelper
{
    public bool Check(string name, int quantity = 1, bool moveToInventory = true)
    {
        if (bot.TempInv.Contains(name, quantity)) return true;
        if (bot.Inventory.Contains(name, quantity)) return true;
        if (bot.Bank.Contains(name, quantity))
        {
            if (moveToInventory) return bot.Bank.EnsureToInventory(name);
            return true;
        }
        return bot.House.Contains(name, 1);
    }

    public bool Check(int id, int quantity = 1, bool moveToInventory = true)
    {
        if (bot.TempInv.Contains(id, quantity)) return true;
        if (bot.Inventory.Contains(id, quantity)) return true;
        if (bot.Bank.Contains(id, quantity))
        {
            if (moveToInventory) return bot.Bank.EnsureToInventory(id);
            return true;
        }
        return bot.House.Contains(id, 1);
    }
}

internal sealed class QuestsPart(AkiwekBot bot) : IScriptQuest
{
    private readonly HashSet<int> _registered = new();
    private readonly Dictionary<int, Quest> _fallbackQuests = new();
    private readonly Dictionary<int, long> _lastLoadRequestMs = new();
    public List<Quest> Tree
    {
        get
        {
            List<Quest> tree = new(bot.State.QuestTree);
            HashSet<int> seen = new(tree.Select(q => q.ID));
            foreach (var kv in _fallbackQuests)
                if (seen.Add(kv.Key)) tree.Add(kv.Value);
            return tree;
        }
    }
    public List<Quest> Active => Tree.Where(q => q.Active).ToList();
    public IEnumerable<int> Registered => _registered.ToArray();

    public void Load(params int[] ids)
    {
        if (ids.Length == 0 || bot.ShouldExit) return;
        long now = Environment.TickCount64;
        var toSend = ids.Where(id => id > 0 && (!_lastLoadRequestMs.TryGetValue(id, out long last) || now - last >= 1500)).ToArray();
        if (toSend.Length == 0) return;
        foreach (int id in toSend) _lastLoadRequestMs[id] = now;
        bot.Bridge.LoadQuests(toSend);
    }

    public Quest? EnsureLoad(int id)
    {
        if (TryGetQuest(id, out var existing) && existing != null) return existing;
        Load(id);
        bot.Wait.ForQuestLoad(id, 20);
        if (TryGetQuest(id, out existing) && existing != null) return existing;
        Quest? cached = bot.QuestLoader.FindQuest(id);
        if (cached != null)
        {
            _fallbackQuests[id] = cached;
            return cached;
        }
        return null;
    }

    public bool TryGetQuest(int id, out Quest? quest)
    {
        quest = bot.State.QuestTree.FirstOrDefault(q => q.ID == id);
        if (quest != null) return true;
        return _fallbackQuests.TryGetValue(id, out quest);
    }

    public bool Accept(int id)
    {
        if (bot.ShouldExit) return false;
        _registered.Add(id);
        bool ok = bot.Bridge.AcceptQuest(id);
        if (ok) bot.RaiseQuestAccepted(id);
        return ok;
    }

    public bool EnsureAccept(int id)
    {
        int tries = Math.Max(1, bot.Options.QuestAcceptAndCompleteTries);
        for (int i = 0; i < tries && !bot.ShouldExit; i++)
        {
            if (IsInProgress(id)) return true;
            if (Accept(id) || bot.Wait.ForQuestAccept(id, 10)) return true;
            bot.Sleep(400);
        }
        return IsInProgress(id);
    }

    public bool Complete(int id, int itemId = -1, bool special = false)
    {
        if (bot.ShouldExit) return false;
        bool ok = bot.Bridge.CompleteQuest(id, itemId, special);
        if (ok) bot.RaiseQuestTurnedIn(id);
        return ok;
    }

    public bool EnsureComplete(int id, int itemId = -1, bool special = false)
    {
        int tries = Math.Max(1, bot.Options.QuestAcceptAndCompleteTries);
        for (int i = 0; i < tries && !bot.ShouldExit; i++)
        {
            if (Complete(id, itemId, special)) return true;
            bot.Sleep(400);
        }
        return false;
    }

    public void EnsureComplete(params int[] ids)
    {
        foreach (int id in ids) EnsureComplete(id);
    }

    public void UnregisterQuests(params int[] ids)
    {
        foreach (int id in ids) _registered.Remove(id);
    }

    public bool UpdateQuest(int id)
    {
        var q = EnsureLoad(id);
        if (q == null || q.Slot < 0) return false;
        UpdateQuest(q.Value, q.Slot);
        return true;
    }

    public void UpdateQuest(int value, int slot) => bot.Bridge.UpdateQuestClient(value, slot);
    public bool IsInProgress(int id) => TryGetQuest(id, out var q) && q != null && q.Active;

    public bool CanComplete(int id) => CanCompleteFullCheck(id);

    public bool CanCompleteFullCheck(int id)
    {
        var q = EnsureLoad(id);
        if (q == null || !q.Active) return false;
        if (string.Equals(q.Status, "c", StringComparison.OrdinalIgnoreCase)) return true;
        return q.Requirements.All(r => r == null || (r.Temp
            ? bot.TempInv.Contains(r.ID, r.Quantity) || bot.TempInv.Contains(r.Name, r.Quantity)
            : bot.Inventory.Contains(r.ID, r.Quantity) || bot.Inventory.Contains(r.Name, r.Quantity)));
    }

    public bool IsAvailable(int id)
    {
        var q = EnsureLoad(id);
        if (q == null) return false;
        if (q.Upgrade && !bot.Player.IsMember) return false;
        if (q.Level > bot.Player.Level) return false;
        if (IsDailyComplete(q)) return false;
        return IsUnlocked(q);
    }

    public bool IsUnlocked(int id) => EnsureLoad(id) is { } q && IsUnlocked(q);

    public bool IsUnlocked(Quest quest)
    {
        if (quest.Slot < 0) return true;
        int cur = bot.GetQuestSlotValue(quest.Slot);
        return cur >= Math.Max(0, quest.Value - 1);
    }

    public bool HasBeenCompleted(int id)
    {
        var q = EnsureLoad(id);
        if (q == null) return false;
        if (!string.IsNullOrEmpty(q.Field)) return IsDailyComplete(q);
        if (q.Slot < 0) return false;
        return bot.GetQuestSlotValue(q.Slot) >= q.Value;
    }

    public bool IsDailyComplete(int id) => EnsureLoad(id) is { } q && IsDailyComplete(q);

    public bool IsDailyComplete(Quest quest)
    {
        if (string.IsNullOrWhiteSpace(quest.Field) || quest.Index < 0) return false;
        return bot.GetAchievementBit(quest.Field, quest.Index) == 1;
    }
}

internal sealed class ShopsPart(AkiwekBot bot) : IScriptShop
{
    private readonly List<ShopInfo> _cache = new();
    public int ID => bot.State.CurrentShop?.ID ?? 0;
    public string Name => bot.State.CurrentShop?.Name ?? string.Empty;
    public bool IsLoaded => bot.State.CurrentShop != null;
    public List<ShopItem> Items => bot.State.CurrentShop?.Items ?? new List<ShopItem>();
    public List<ShopInfo> LoadedCache => _cache;

    public void Load(int id)
    {
        if (bot.ShouldExit) return;
        ShopInfo? info = bot.Bridge.LoadShop(id);
        if (info != null && _cache.All(s => s.ID != info.ID))
            _cache.Add(info);
    }

    public void BuyItem(string name, int quantity = -1)
    {
        var item = Items.FirstOrDefault(i => i.Name.Equals(name.Trim(), StringComparison.OrdinalIgnoreCase));
        if (item == null)
        {
            bot.Log($"[shop] Item '{name}' tidak ditemukan di shop #{ID}");
            return;
        }
        BuyItem(item.ID, item.ShopItemID, quantity);
    }

    public void BuyItem(int id, int shopItemId = -1, int quantity = -1)
    {
        if (bot.ShouldExit) return;
        var (ok, reason) = bot.Bridge.BuyItem(ID, id, shopItemId, quantity);
        if (!ok && !string.IsNullOrEmpty(reason))
            bot.Log($"[shop] Gagal beli item #{id}: {reason}");
    }

    public void SellItem(string name, int quantity = -1)
    {
        var item = bot.Inventory.GetItem(name);
        if (item != null) SellItem(item.ID, quantity);
    }

    public void SellItem(int id, int quantity = -1)
    {
        if (bot.ShouldExit) return;
        var item = bot.Inventory.GetItem(id);
        if (item == null) return;
        var (ok, reason) = bot.Bridge.SellItem(id, item.CharItemID, quantity);
        if (!ok && !string.IsNullOrEmpty(reason))
            bot.Log($"[shop] Penjualan item #{id} ditolak: {reason}");
    }
}

internal sealed class DropsPart(AkiwekBot bot) : IScriptDrop
{
    private readonly HashSet<string> _names = new(StringComparer.OrdinalIgnoreCase);
    private readonly HashSet<int> _ids = new();
    private CancellationTokenSource? _cts;
    public IEnumerable<string> CurrentDrops => bot.State.Drops.Select(d => d.Name);
    public IEnumerable<ItemBase> CurrentDropInfos => new List<ItemBase>(bot.State.Drops);
    public IEnumerable<string> ToPickup => _names.ToArray();
    public IEnumerable<int> ToPickupIDs => _ids.ToArray();
    public bool RejectElse { get; set; }
    public int Interval { get; set; } = 1000;
    public bool Enabled => _cts != null && !_cts.IsCancellationRequested;

    public void Add(params string[] names) { lock (_names) foreach (string n in names) if (!string.IsNullOrWhiteSpace(n)) _names.Add(n.Trim()); }
    public void Add(params int[] ids) { lock (_ids) foreach (int id in ids) if (id > 0) _ids.Add(id); }
    public void Remove(params string[] names) { lock (_names) foreach (string n in names) _names.Remove(n.Trim()); }
    public void Remove(params int[] ids) { lock (_ids) foreach (int id in ids) _ids.Remove(id); }
    public void Clear() { lock (_names) _names.Clear(); lock (_ids) _ids.Clear(); }
    public void Pickup(string name) { if (!bot.ShouldExit) bot.Bridge.PickupDrop(name); }
    public void Pickup(int id) { var d = bot.State.Drops.FirstOrDefault(x => x.ID == id); if (d != null) Pickup(d.Name); }
    public void Pickup(params string[] names) { foreach (string n in names) Pickup(n); }
    public void Pickup(params int[] ids) { foreach (int id in ids) Pickup(id); }

    public void RejectExcept(params string[] names)
    {
        HashSet<string> keep = new(names.Select(x => x.Trim()), StringComparer.OrdinalIgnoreCase);
        foreach (var d in CurrentDropInfos)
            if (!keep.Contains(d.Name)) bot.Bridge.RejectDrop(d.Name);
    }

    public void RejectExcept(params int[] ids)
    {
        HashSet<int> keep = new(ids);
        foreach (var d in CurrentDropInfos)
            if (!keep.Contains(d.ID)) bot.Bridge.RejectDrop(d.Name);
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
                    foreach (var d in CurrentDropInfos)
                    {
                        if (tok.IsCancellationRequested || bot.ShouldExit) break;
                        bool want;
                        lock (_names) lock (_ids)
                            want = _names.Contains(d.Name) || _ids.Contains(d.ID) || bot.Options.AcceptAllDrops || (bot.Options.AcceptACDrops && d.Coins);
                        if (want) Pickup(d.Name);
                        else if (RejectElse || bot.Options.RejectAllDrops) bot.Bridge.RejectDrop(d.Name);
                    }
                    await Task.Delay(Math.Max(250, Interval), tok);
                }
                catch (OperationCanceledException) { break; }
                catch { await Task.Delay(500, tok); }
            }
        }, tok);
    }

    public void Stop() { try { _cts?.Cancel(); } catch { } _cts = null; }
    public ValueTask StopAsync() { Stop(); return ValueTask.CompletedTask; }
}

internal sealed class ReputationPart(AkiwekBot bot) : IScriptFaction
{
    public List<Faction> FactionList => new(bot.State.Factions);
}
