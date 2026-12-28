using Akiwek.Core.Models.Factions;
using Akiwek.Core.Models.Items;
using Akiwek.Core.Models.Monsters;
using Akiwek.Core.Models.Quests;
using Akiwek.Core.Models.Shops;
using AkiwekRunner.Core.Bridge;
using AkiwekRunner.Core.Compile;
using AkiwekRunner.Core.Runtime;

namespace AkiwekRunner.Tests;

internal sealed class MockHostBridge : IHostBridge
{
    public readonly HostGameState State = new()
    {
        Connected = true,
        Loaded = true,
        LoggedIn = true,
        Username = "TestOperator",
        PlayerId = 1001,
        Level = 100,
        Gold = 5_000_000,
        Acs = 2000,
        MapName = "battleon",
        FullMapName = "battleon-99999",
        Cell = "Enter",
        Pad = "Spawn",
        Inventory =
        {
            new InventoryItem { ID = 10, CharItemID = 101, Name = "Legion Token", Quantity = 50, MaxStack = 50000, CategoryString = "Resource" },
            new InventoryItem { ID = 20, CharItemID = 102, Name = "Legion Revenant", Quantity = 1, MaxStack = 1, CategoryString = "Class", Equipped = true },
        },
        Bank =
        {
            new InventoryItem { ID = 30, CharItemID = 103, Name = "Dark Token", Quantity = 100, MaxStack = 600, CategoryString = "Resource" },
        },
        Factions =
        {
            new Faction { Name = "Evil", Rank = 10, Rep = 0 },
            new Faction { Name = "DoomWood", Rank = 10, Rep = 0 },
        },
        QuestSlotValues = new List<int> { 5, 5, 5, 5, 5 },
        Monsters =
        {
            new Monster { ID = 900, MapID = 1, Name = "Skeletal Viking", Cell = "r2", HP = 500, MaxHP = 500, State = 1 },
        },
    };

    public readonly List<string> Logs = new();
    public readonly List<string> Actions = new();
    public bool ShouldExit { get; set; }

    public HostGameState GetState(CancellationToken ct = default) => State;
    public void Log(string line) => Logs.Add(line);
    public void ReportStage(string stage) => Actions.Add($"stage:{stage}");
    public void RequestStop(string reason = "Script stopped") { ShouldExit = true; Actions.Add($"stop:{reason}"); }
    public bool JoinMap(string map, string cell = "Enter", string pad = "Spawn")
    {
        Actions.Add($"join:{map}:{cell}:{pad}");
        State.MapName = map.Split('-')[0].ToLowerInvariant();
        State.FullMapName = map;
        State.Cell = cell;
        State.Pad = pad;
        return true;
    }
    public bool JumpCell(string cell, string pad = "Spawn")
    {
        Actions.Add($"jump:{cell}:{pad}");
        State.Cell = cell;
        State.Pad = pad;
        return true;
    }
    public void AttackMonster(int monMapId)
    {
        Actions.Add($"attack_id:{monMapId}");
        var m = State.Monsters.FirstOrDefault(x => x.MapID == monMapId);
        if (m != null) { m.HP = 0; m.State = 0; }
    }
    public void AttackMonsterByName(string name)
    {
        Actions.Add($"attack_name:{name}");
        var m = State.Monsters.FirstOrDefault(x => name == "*" || x.Name.Equals(name, StringComparison.OrdinalIgnoreCase));
        if (m != null) { m.HP = 0; m.State = 0; }
    }
    public void CancelTarget() => Actions.Add("cancel_target");
    public bool CastSkill(int index) { Actions.Add($"skill:{index}"); return true; }
    public void Rest(bool full = false) => Actions.Add($"rest:{full}");
    public void GetMapItem(int itemId) => Actions.Add($"map_item:{itemId}");
    public void EquipItem(int itemId) => Actions.Add($"equip:{itemId}");
    public void EquipUsableItem(int itemId) => Actions.Add($"equip_usable:{itemId}");
    public void PickupDrop(string itemName) => Actions.Add($"pickup:{itemName}");
    public void RejectDrop(string itemName) => Actions.Add($"reject:{itemName}");
    public void LoadQuests(int[] questIds)
    {
        foreach (int id in questIds)
        {
            if (State.QuestTree.All(q => q.ID != id))
                State.QuestTree.Add(new Quest { ID = id, Name = $"Quest {id}", Slot = 0, Value = 1, Status = null });
        }
    }
    public bool AcceptQuest(int questId)
    {
        Actions.Add($"accept:{questId}");
        LoadQuests(new[] { questId });
        var q = State.QuestTree.First(x => x.ID == questId);
        q.Status = "p";
        return true;
    }
    public bool CompleteQuest(int questId, int rewardItemId = -1, bool special = false)
    {
        Actions.Add($"complete:{questId}:{rewardItemId}");
        var q = State.QuestTree.FirstOrDefault(x => x.ID == questId);
        if (q != null) q.Status = null;
        return true;
    }
    public void UpdateQuestClient(int value, int slot) => Actions.Add($"update_quest:{slot}={value}");
    public void LoadBank() { State.BankLoaded = true; Actions.Add("load_bank"); }
    public bool ToBank(int itemId, int charItemId) => true;
    public bool ToInventory(int itemId, int charItemId)
    {
        var item = State.Bank.FirstOrDefault(x => x.ID == itemId);
        if (item == null) return false;
        State.Bank.Remove(item);
        State.Inventory.Add(item);
        Actions.Add($"to_inv:{item.Name}");
        return true;
    }
    public bool HouseToBank(int itemId, int charItemId) => true;
    public ShopInfo? LoadShop(int shopId) => new(shopId, "MockShop", new() { new ShopItem { ID = 99, ShopItemID = 999, Name = "Test Armor", Cost = 1200, Coins = true } });
    public (bool Ok, string? Reason) BuyItem(int shopId, int itemId, int shopItemId, int quantity)
    {
        Actions.Add($"buy:{shopId}:{itemId}");
        return (false, "Membutuhkan persetujuan Operator untuk pembelian AC.");
    }
    public (bool Ok, string? Reason) SellItem(int itemId, int charItemId, int quantity) => (false, "Penjualan item ditolak oleh konfigurasi bot.");
    public void SendRawPacket(string packet, string type = "String") => Actions.Add($"raw:{packet}");
    public bool Relogin(string? serverName = null) => true;
    public void Logout() => Actions.Add("logout");
    public void GotoPlayer(string username) => Actions.Add($"goto:{username}");
}

internal static class Program
{
    private static int Main(string[] args)
    {
        string repoRoot = Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "..", "..", "..", "..", "..", ".."));
        string scriptsRoot = args.Length > 0 && !string.IsNullOrWhiteSpace(args[0])
            ? Path.GetFullPath(args[0])
            : Path.Combine(repoRoot, "docs", "akiwek-scripts", "Scripts");
        if (!Directory.Exists(scriptsRoot))
        {
            Console.Error.WriteLine($"Scripts root missing: {scriptsRoot}");
            return 1;
        }

        string[] csFiles = Directory.GetFiles(scriptsRoot, "*.cs", SearchOption.AllDirectories)
            .OrderBy(p => p, StringComparer.OrdinalIgnoreCase)
            .ToArray();
        Console.WriteLine($"Found {csFiles.Length} reference Akiwek .cs scripts under {scriptsRoot}");

        IncludeResolver resolver = new(scriptsRoot);
        ScriptCompiler compiler = new();
        int failed = 0;
        var failures = new System.Collections.Concurrent.ConcurrentBag<string>();
        bool extractOpts = csFiles.Length <= 25;

        // Pre-warm base references & CoreBots syntax tree once on main thread before parallel sweep
        if (csFiles.Length > 0)
        {
            compiler.Compile(resolver.ResolveFile(csFiles[0]), extractOptions: false);
        }

        int done = 0;
        Parallel.ForEach(
            csFiles,
            new ParallelOptions { MaxDegreeOfParallelism = 4 },
            file =>
            {
                ResolvedScript resolved = resolver.ResolveFile(file);
                CompileResult res = compiler.Compile(resolved, extractOptions: extractOpts, emitAssembly: csFiles.Length <= 25);
                string rel = Path.GetRelativePath(scriptsRoot, file);
                if (!res.Success || string.IsNullOrEmpty(res.MainTypeName) || resolved.Missing.Count > 0)
                {
                    Interlocked.Increment(ref failed);
                    var lines = new List<string> { $"[FAIL] {rel}:" };
                    foreach (var m in resolved.Missing)
                        lines.Add($"  MISSING INCLUDE: {m.Directive} ({m.FromFile}:{m.Line})");
                    foreach (var err in res.Errors.Take(4))
                        lines.Add($"  {err.File}({err.Line},{err.Column}): {err.Id} {err.Message}");
                    failures.Add(string.Join(Environment.NewLine, lines));
                }
                int n = Interlocked.Increment(ref done);
                if (n % 50 == 0) Console.WriteLine($"  progress: {n}/{csFiles.Length}");
            });

        foreach (var line in failures.OrderBy(x => x))
            Console.Error.WriteLine(line);
        Console.WriteLine($"Compile sweep summary: {csFiles.Length - failed}/{csFiles.Length} passed, {failed} failed.");

        if (failed > 0)
        {
            Console.Error.WriteLine($"Compile sweep failed on {failed}/{csFiles.Length} scripts.");
            return 1;
        }

        // Also test case-mismatched //cs_include paths (critical for Android ext4/Linux case-sensitive FS)
        ResolvedScript caseTestResolved = resolver.ResolveText(
            "CaseIncludeTest.cs",
            """
            //cs_include Scripts/Story/FireIsland/CoreFireIsland.cs
            //cs_include Scripts/Story/QueenofMonsters/CoreQoM.cs
            using Akiwek.Core.Interfaces;
            public class CaseIncludeTest
            {
                public void ScriptMain(IScriptInterface bot)
                {
                    var f = new CoreFireIsland();
                    var q = new CoreQOM();
                }
            }
            """);
        CompileResult caseTestCompiled = compiler.Compile(caseTestResolved, extractOptions: false, emitAssembly: true);
        if (!caseTestCompiled.Success || caseTestResolved.Missing.Count > 0)
        {
            Console.Error.WriteLine($"Case-insensitive include test failed: missing={caseTestResolved.Missing.Count}");
            return 1;
        }

        // Also verify in-memory metadata path (Android APK mode without disk frameworkDir) exposes System.ComponentModel.Primitives and System.Diagnostics.Process
        var androidRefs = ScriptCompiler.BuildBaseReferences(allowDiskScan: false);
        bool hasCompPrimitives = androidRefs.Any(r => (r.Display ?? "").Contains("System.ComponentModel.Primitives", StringComparison.OrdinalIgnoreCase));
        if (!hasCompPrimitives)
        {
            Console.Error.WriteLine("Android in-memory BCL references missing System.ComponentModel.Primitives");
            return 1;
        }

        // Now test runtime execution with Options + Bank + Quest + Monster kill + AC Shop Guard
        string sampleCode = """
            //cs_include Scripts/Legion/Revenant/CoreLR.cs
            using Akiwek.Core.Interfaces;
            using Akiwek.Core.Options;

            public class SampleRunScript
            {
                public string OptionsStorage = "SampleRun";
                public List<IOption> Options = new()
                {
                    new Option<bool>("pickDarkToken", "Ambil Dark Token", "Tarik dari bank dulu", true),
                    new Option<string>("targetMonster", "Target Monster", "Monster target", "Skeletal Viking"),
                };

                public void ScriptMain(IScriptInterface bot)
                {
                    bool pickBank = bot.Config!.Get<bool>("pickDarkToken");
                    string mobName = bot.Config!.Get<string>("targetMonster") ?? "*";
                    bot.Log($"Starting SampleRun pickBank={pickBank} mob={mobName}");
                    if (pickBank) bot.InvHelper.Check("Dark Token", 50, moveToInventory: true);
                    bot.Map.Join("battleon-99999");
                    bot.Quests.EnsureAccept(2857);
                    bot.Hunt.Monster(mobName);
                    bot.Quests.EnsureComplete(2857);
                    bot.Shops.Load(100);
                    bot.Shops.BuyItem(99, 999, 1);
                    bot.Log("Done SampleRun");
                }
            }
            """;

        ResolvedScript sampleResolved = resolver.ResolveText("SampleRunScript.cs", sampleCode);
        CompileResult sampleCompiled = compiler.Compile(sampleResolved, extractOptions: true);
        if (!sampleCompiled.Success || sampleCompiled.Options.Count != 2)
        {
            Console.Error.WriteLine($"Sample compile/options failed: success={sampleCompiled.Success}, opts={sampleCompiled.Options.Count}");
            foreach (var e in sampleCompiled.Errors) Console.Error.WriteLine(e);
            return 1;
        }

        MockHostBridge bridge = new();
        using AkiwekBot akiwekBot = new(
            bridge,
            sampleResolved.Main.Path,
            sampleResolved.Main.Text,
            "",
            new Dictionary<string, string> { ["pickDarkToken"] = "true", ["targetMonster"] = "Skeletal Viking" });

        var (runOk, runErr) = akiwekBot.ExecuteCompiled(sampleCompiled);
        if (!runOk)
        {
            Console.Error.WriteLine($"Sample execution failed: {runErr}");
            return 1;
        }

        bool movedFromBank = bridge.Actions.Contains("to_inv:Dark Token");
        bool jumpedAndAttacked = bridge.Actions.Any(a => a.StartsWith("attack_id:1"));
        bool completedQuest = bridge.Actions.Any(a => a.StartsWith("complete:2857"));
        bool blockedAcLogged = bridge.Logs.Any(l => l.Contains("persetujuan Operator"));
        if (!movedFromBank || !jumpedAndAttacked || !completedQuest || !blockedAcLogged)
        {
            Console.Error.WriteLine($"Missing expected mock assertions: bank={movedFromBank}, atk={jumpedAndAttacked}, quest={completedQuest}, acLog={blockedAcLogged}");
            Console.Error.WriteLine("Actions: " + string.Join(", ", bridge.Actions));
            Console.Error.WriteLine("Logs: " + string.Join(" | ", bridge.Logs));
            return 1;
        }

        Console.WriteLine("AKIWEK_RUNNER_TESTS_PASSED");
        return 0;
    }
}
