using System.Runtime.Serialization;

namespace Akiwek.Core.Models
{
    public sealed class DialogResult(string text, int value)
    {
        public static DialogResult Cancelled { get; } = new("Cancel", -1);
        public string Text { get; } = text;
        public int Value { get; } = value;
    }

    public enum GameActions
    {
        AcceptQuest,
        BuyItem,
        DoIA,
        EquipItem,
        GetMapItem,
        LoadEnhShop,
        LoadHairShop,
        LoadShop,
        Rest,
        SellItem,
        Transfer,
        TryQuestComplete,
        UnequipItem,
        Who,
    }

    public enum LogType
    {
        Debug,
        Flash,
        Script,
    }

    public static class ClientFileSources
    {
        public const string DataDirVariable = "AKIWEK_RUNNER_DATA_DIR";

        public static string AkiwekDIR => Path.Combine(
            Environment.GetEnvironmentVariable(DataDirVariable) is { Length: > 0 } dir
                ? dir
                : Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData, Environment.SpecialFolderOption.DoNotVerify),
            "Akiwek");

        public static string AkiwekScriptsDIR => Path.Combine(AkiwekDIR, "Scripts");
        public static string AkiwekOptionsDIR => Path.Combine(AkiwekDIR, "options");
        public static string AkiwekQuestsFile => Path.Combine(AkiwekDIR, "Quests.txt");
        public static string AkiwekAdvancedSkillsFile => Path.Combine(AkiwekDIR, "AdvancedSkills.json");

        public static void EnsureRuntimeDefaults()
        {
            Directory.CreateDirectory(AkiwekDIR);
            Directory.CreateDirectory(AkiwekScriptsDIR);
            Directory.CreateDirectory(AkiwekOptionsDIR);
            string consentPath = Path.Combine(AkiwekDIR, "DataCollectionSettings.txt");
            if (!File.Exists(consentPath))
            {
                File.WriteAllLines(consentPath, new[]
                {
                    "UserID: local",
                    "genericDataConsent: False",
                    "scriptNameConsent: False",
                    "stopTimeConsent: False",
                });
            }
            string readmePath = Path.Combine(AkiwekDIR, "ReadMeV1.txt");
            if (!File.Exists(readmePath))
            {
                File.WriteAllText(readmePath, "Akiwek C# runtime initialized.\n");
            }
        }
    }

    public class ManagedAccount
    {
        public string Username { get; init; } = string.Empty;
        public string Password { get; init; } = string.Empty;
        public List<string> Tags { get; init; } = new();
    }
}

namespace Akiwek.Core.Models.Items
{
    [JsonObject(MemberSerialization.OptIn, ItemNullValueHandling = NullValueHandling.Ignore)]
    public class ItemBase
    {
        public ItemCategory Category
            => Enum.TryParse(CategoryString.Replace(" ", string.Empty), ignoreCase: true, out ItemCategory category) && Enum.IsDefined(category)
                ? category
                : ItemCategory.Unknown;

        [JsonProperty("sType")]
        public string CategoryString { get; set; } = string.Empty;

        [JsonProperty("bCoins"), JsonConverter(typeof(LooseValue))]
        public bool Coins { get; set; }

        [JsonProperty("sDesc")]
        public string Description { get; set; } = string.Empty;

        [JsonProperty("sFile")]
        public string FileLink { get; set; } = string.Empty;

        [JsonProperty("ItemID"), JsonConverter(typeof(LooseValue))]
        public int ID { get; set; }

        [JsonProperty("sES")]
        public string ItemGroup { get; set; } = string.Empty;

        [JsonProperty("iStk"), JsonConverter(typeof(LooseValue))]
        public int MaxStack { get; set; }

        [JsonProperty("sMeta")]
        public string Meta { get; set; } = string.Empty;

        [JsonProperty("sName")]
        public string Name { get; set; } = string.Empty;

        [JsonProperty("iQty"), JsonConverter(typeof(LooseValue))]
        public int Quantity { get; set; }

        [JsonProperty("bTemp"), JsonConverter(typeof(LooseValue))]
        public bool Temp { get; set; }

        [JsonProperty("bUpg"), JsonConverter(typeof(LooseValue))]
        public bool Upgrade { get; set; }

        public override string ToString() => $"{Name} [{ID}] x{Quantity}";
    }

    public class InventoryItem : ItemBase
    {
        [JsonProperty("CharItemID"), JsonConverter(typeof(LooseValue))]
        public int CharItemID { get; set; }

        [JsonProperty("bEquip"), JsonConverter(typeof(LooseValue))]
        public bool Equipped { get; set; }

        [JsonProperty("bWear"), JsonConverter(typeof(LooseValue))]
        public bool Wearing { get; set; }

        [JsonProperty("EnhLvl"), JsonConverter(typeof(LooseValue))]
        public int EnhancementLevel { get; set; }

        [JsonProperty("EnhPatternID"), JsonConverter(typeof(LooseValue))]
        public int EnhancementPatternID { get; set; }

        [JsonProperty("ProcID")]
        private object? RawProc
        {
            get => ProcID;
            set => ProcID = int.TryParse(value?.ToString(), out int id) ? id : 1;
        }

        public int ProcID { get; set; } = 1;
    }

    public enum ItemCategory
    {
        Unknown, Amulet, Armor, Axe, Bow, Cape, Class, Dagger, Enhancement, FloorItem,
        Gauntlet, Gun, HandGun, Helm, House, Item, Mace, Misc, Necklace, Note,
        Pet, Polearm, QuestItem, Resource, Rifle, ServerUse, Staff, Sword, WallItem, Wand, Whip,
    }

    public enum BoostType
    {
        Gold, Class, Reputation, Experience,
    }
}

namespace Akiwek.Core.Models.Quests
{
    [JsonObject(MemberSerialization.OptIn, ItemNullValueHandling = NullValueHandling.Ignore)]
    public class Quest
    {
        private List<ItemBase>? _reqCache;

        [JsonProperty("oItems"), JsonConverter(typeof(ItemGroups))]
        private List<ItemBase>? TurnInItems { get; set; }

        [JsonProperty("turnin"), JsonConverter(typeof(ItemGroups))]
        private List<ItemBase>? TurnInAmounts { get; set; }

        [JsonProperty("oReqd"), JsonConverter(typeof(ItemGroups))]
        public List<ItemBase> AcceptRequirements { get; set; } = new();

        public bool Active => !string.IsNullOrEmpty(Status);

        [JsonProperty("sDesc")]
        public string Description { get; set; } = string.Empty;

        [JsonProperty("sEndText")]
        public string EndText { get; set; } = string.Empty;

        [JsonProperty("sField")]
        public string Field { get; set; } = string.Empty;

        [JsonProperty("iGold"), JsonConverter(typeof(LooseValue))]
        public int Gold { get; set; }

        [JsonProperty("QuestID"), JsonConverter(typeof(LooseValue))]
        public int ID { get; set; }

        [JsonProperty("iIndex"), JsonConverter(typeof(LooseValue))]
        public int Index { get; set; }

        [JsonProperty("iLvl"), JsonConverter(typeof(LooseValue))]
        public int Level { get; set; }

        [JsonProperty("sName")]
        public string Name { get; set; } = string.Empty;

        [JsonProperty("bOnce"), JsonConverter(typeof(LooseValue))]
        public bool Once { get; set; }

        [JsonProperty("iClass"), JsonConverter(typeof(LooseValue))]
        public int RequiredClassID { get; set; }

        [JsonProperty("iReqCP"), JsonConverter(typeof(LooseValue))]
        public int RequiredClassPoints { get; set; }

        [JsonProperty("FactionID"), JsonConverter(typeof(LooseValue))]
        public int RequiredFactionId { get; set; }

        [JsonProperty("iReqRep"), JsonConverter(typeof(LooseValue))]
        public int RequiredFactionRep { get; set; }

        public List<ItemBase> Requirements => _reqCache ??= TurnIn();

        [JsonProperty("oRewards"), JsonConverter(typeof(ItemGroups))]
        public List<ItemBase> Rewards { get; set; } = new();

        [JsonProperty("reward")]
        public List<SimpleReward> SimpleRewards { get; set; } = new();

        [JsonProperty("iSlot"), JsonConverter(typeof(LooseValue))]
        public int Slot { get; set; }

        [JsonProperty("status")]
        public string? Status { get; set; }

        [JsonProperty("bUpg"), JsonConverter(typeof(LooseValue))]
        public bool Upgrade { get; set; }

        [JsonProperty("iValue"), JsonConverter(typeof(LooseValue))]
        public int Value { get; set; }

        [JsonProperty("iExp"), JsonConverter(typeof(LooseValue))]
        public int XP { get; set; }

        private List<ItemBase> TurnIn()
        {
            List<ItemBase> items = TurnInItems ?? new List<ItemBase>();
            var byId = FirstById(items);
            foreach (ItemBase amount in TurnInAmounts ?? new List<ItemBase>())
                if (amount is not null && byId.TryGetValue(amount.ID, out var item))
                    item.Quantity = amount.Quantity;
            return items;
        }

        private static Dictionary<int, ItemBase> FirstById(List<ItemBase> items)
        {
            Dictionary<int, ItemBase> byId = new();
            foreach (var item in items)
                if (item is not null) byId.TryAdd(item.ID, item);
            return byId;
        }

        [OnDeserialized]
        private void NameRewards(StreamingContext context)
        {
            SimpleRewards.RemoveAll(r => r is null);
            var byId = FirstById(Rewards);
            foreach (SimpleReward reward in SimpleRewards)
            {
                if (!byId.TryGetValue(reward.ID, out var item))
                    continue;
                if (string.IsNullOrEmpty(reward.Name))
                    reward.Name = item.Name;
                if (reward.MaxStack == 0)
                    reward.MaxStack = item.MaxStack;
            }
        }

        public override string ToString() => $"{Name} [{ID}]";
    }

    public class QuestData
    {
        public List<ItemBase> AcceptRequirements { get; set; } = new();
        public string Field { get; set; } = string.Empty;
        public int Gold { get; set; }
        public int ID { get; set; }
        public int Index { get; set; }
        public int Level { get; set; }
        public string Name { get; set; } = string.Empty;
        public bool Once { get; set; }
        public int RequiredClassID { get; set; }
        public int RequiredClassPoints { get; set; }
        public int RequiredFactionId { get; set; }
        public int RequiredFactionRep { get; set; }
        public List<ItemBase> Requirements { get; set; } = new();
        public List<ItemBase> Rewards { get; set; } = new();
        public List<SimpleReward> SimpleRewards { get; set; } = new();
        public int Slot { get; set; }
        public bool Upgrade { get; set; }
        public int Value { get; set; }
        public int XP { get; set; }
        public override string ToString() => $"{Name} [{ID}]";
    }

    [JsonObject(ItemNullValueHandling = NullValueHandling.Ignore)]
    public class SimpleReward
    {
        [JsonProperty("ItemID"), JsonConverter(typeof(LooseValue))]
        public int ID { get; set; }
        [JsonProperty("sName")]
        public string Name { get; set; } = string.Empty;
        [JsonProperty("iType"), JsonConverter(typeof(LooseValue))]
        public int Type { get; set; }
        [JsonProperty("iRate"), JsonConverter(typeof(LooseValue))]
        public float Rate { get; set; }
        [JsonProperty("iQty"), JsonConverter(typeof(LooseValue))]
        public int Quantity { get; set; }
        [JsonProperty("iStk"), JsonConverter(typeof(LooseValue))]
        public int MaxStack { get; set; }
    }
}

namespace Akiwek.Core.Models.Shops
{
    public class ShopItem : ItemBase
    {
        [JsonProperty("ShopItemID"), JsonConverter(typeof(LooseValue))]
        public int ShopItemID { get; set; }

        [JsonProperty("iCost"), JsonConverter(typeof(LooseValue))]
        public int Cost { get; set; }

        [JsonProperty("iLvl"), JsonConverter(typeof(LooseValue))]
        public int Level { get; set; }

        [JsonProperty("sFaction")]
        public string Faction { get; set; } = string.Empty;

        [JsonProperty("iReqRep"), JsonConverter(typeof(LooseValue))]
        public int RequiredReputation { get; set; }

        [JsonProperty("turnin"), JsonConverter(typeof(ItemGroups))]
        public List<ItemBase> Requirements { get; set; } = new();
    }

    public sealed class ShopInfo(int id, string name, List<ShopItem> items) : IEquatable<ShopInfo>
    {
        public int ID { get; } = id;
        public string Name { get; } = name;
        public List<ShopItem> Items { get; } = items;
        public bool Equals(ShopInfo? other) => other?.ID == ID;
        public override bool Equals(object? obj) => Equals(obj as ShopInfo);
        public override int GetHashCode() => ID;
    }
}

namespace Akiwek.Core.Models.Monsters
{
    [JsonObject(MemberSerialization.OptIn, ItemNullValueHandling = NullValueHandling.Ignore)]
    public class Monster
    {
        [JsonProperty("MonID"), JsonConverter(typeof(LooseValue))]
        public int ID { get; set; }

        [JsonProperty("MonMapID"), JsonConverter(typeof(LooseValue))]
        public int MapID { get; set; }

        [JsonProperty("strMonName")]
        public string Name { get; set; } = string.Empty;

        [JsonProperty("strMonFileName")]
        public string FileName { get; set; } = string.Empty;

        [JsonProperty("sRace")]
        public string Race { get; set; } = string.Empty;

        [JsonProperty("strFrame")]
        public string Cell { get; set; } = string.Empty;

        [JsonProperty("intHP"), JsonConverter(typeof(LooseValue))]
        public int HP { get; set; }

        [JsonProperty("intHPMax"), JsonConverter(typeof(LooseValue))]
        public int MaxHP { get; set; }

        [JsonProperty("intState"), JsonConverter(typeof(LooseValue))]
        public int State { get; set; }

        public bool Alive => HP > 0 && State > 0;

        public override string ToString() => $"{Name} [{ID}] #{MapID} in {Cell}";
    }
}

namespace Akiwek.Core.Models.Players
{
    [JsonObject(MemberSerialization.OptIn, ItemNullValueHandling = NullValueHandling.Ignore)]
    public class PlayerInfo
    {
        [JsonProperty("strFrame")]
        public string Cell { get; set; } = string.Empty;
        [JsonProperty("strPad")]
        public string Pad { get; set; } = string.Empty;
        [JsonProperty("intHP"), JsonConverter(typeof(LooseValue))]
        public int HP { get; set; }
    }

    [JsonObject(MemberSerialization.OptIn, ItemNullValueHandling = NullValueHandling.Ignore)]
    public class PlayerStats
    {
        [JsonProperty("$tha"), JsonConverter(typeof(LooseValue))]
        public float Haste { get; set; }
        [JsonProperty("$tcr"), JsonConverter(typeof(LooseValue))]
        public float CriticalChance { get; set; }
        [JsonProperty("$scm"), JsonConverter(typeof(LooseValue))]
        public float CriticalMultiplier { get; set; }
        [JsonProperty("$tdo"), JsonConverter(typeof(LooseValue))]
        public float EvasionChance { get; set; }
        [JsonProperty("$STR"), JsonConverter(typeof(LooseValue))]
        public int Strength { get; set; }
        [JsonProperty("$INT"), JsonConverter(typeof(LooseValue))]
        public int Intellect { get; set; }
        [JsonProperty("$END"), JsonConverter(typeof(LooseValue))]
        public int Endurance { get; set; }
        [JsonProperty("$DEX"), JsonConverter(typeof(LooseValue))]
        public int Dexterity { get; set; }
        [JsonProperty("$WIS"), JsonConverter(typeof(LooseValue))]
        public int Wisdom { get; set; }
        [JsonProperty("$LCK"), JsonConverter(typeof(LooseValue))]
        public int Luck { get; set; }
        [JsonProperty("$ap"), JsonConverter(typeof(LooseValue))]
        public int AttackPower { get; set; }
        [JsonProperty("$sp"), JsonConverter(typeof(LooseValue))]
        public int SpellPower { get; set; }
    }
}

namespace Akiwek.Core.Models.Auras
{
    [JsonObject(MemberSerialization.OptIn, ItemNullValueHandling = NullValueHandling.Ignore)]
    public class Aura
    {
        [JsonProperty("nam")]
        public string Name { get; set; } = string.Empty;
        [JsonProperty("val"), JsonConverter(typeof(LooseValue))]
        public float Value { get; set; } = 1;
        [JsonProperty("dur"), JsonConverter(typeof(LooseValue))]
        public int Duration { get; set; }
        [JsonProperty("ts"), JsonConverter(typeof(LooseValue))]
        public long UnixTimeStamp { get; set; }

        public int SecondsRemaining() => RemainingTime;

        public int RemainingTime
        {
            get
            {
                if (UnixTimeStamp <= 0) return Duration;
                long passed = (DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - UnixTimeStamp) / 1000;
                return (int)Math.Clamp(Duration - passed, 0, Math.Max(0, Duration));
            }
        }
    }
}

namespace Akiwek.Core.Models.Factions
{
    [JsonObject(MemberSerialization.OptIn, ItemNullValueHandling = NullValueHandling.Ignore)]
    public class Faction
    {
        [JsonProperty("sName")]
        public string Name { get; set; } = string.Empty;
        [JsonProperty("iRank"), JsonConverter(typeof(LooseValue))]
        public int Rank { get; set; }
        [JsonProperty("iSpillRep"), JsonConverter(typeof(LooseValue))]
        public int Rep { get; set; }
        [JsonProperty("iRepToRank"), JsonConverter(typeof(LooseValue))]
        public int RankSize { get; set; }

        public int RemainingRep => Math.Max(0, RankSize - Rep);
    }
}

namespace Akiwek.Core.Models.Servers
{
    [JsonObject(MemberSerialization.OptIn, ItemNullValueHandling = NullValueHandling.Ignore)]
    public class Server : IEquatable<Server>
    {
        [JsonProperty("sIP")]
        public string IP { get; set; } = string.Empty;
        [JsonProperty("iMax"), JsonConverter(typeof(LooseValue))]
        public int MaxPlayers { get; set; }
        [JsonProperty("sName")]
        public string Name { get; set; } = string.Empty;
        [JsonProperty("bOnline"), JsonConverter(typeof(LooseValue))]
        public bool Online { get; set; }
        [JsonProperty("iCount"), JsonConverter(typeof(LooseValue))]
        public int PlayerCount { get; set; }
        [JsonProperty("iPort"), JsonConverter(typeof(LooseValue))]
        public int Port { get; set; }
        [JsonProperty("bUpg"), JsonConverter(typeof(LooseValue))]
        public bool Upgrade { get; set; }

        public bool Equals(Server? other) => other?.Name == Name;
        public override bool Equals(object? obj) => Equals(obj as Server);
        public override int GetHashCode() => Name.GetHashCode();
        public override string ToString() => Name;
    }
}

namespace Akiwek.Core.Models.Skills
{
    public enum SkillUseMode
    {
        UseIfAvailable,
        WaitForCooldown,
    }

    public enum ClassUseMode
    {
        Base, Atk, Def, Dodge, Farm, Solo, Supp, Ultra,
    }
}

namespace Akiwek.Core.Scripts
{
    internal static class Marker { }
}

namespace Akiwek.Core.Interfaces.Auras
{
    internal static class Marker { }
}

namespace Akiwek.Core.Threading
{
    internal static class Marker { }
}
