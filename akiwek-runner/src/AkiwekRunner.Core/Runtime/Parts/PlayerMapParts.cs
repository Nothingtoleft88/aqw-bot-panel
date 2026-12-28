using System.Drawing;
using Akiwek.Core.Interfaces;
using Akiwek.Core.Models.Items;
using Akiwek.Core.Models.Monsters;
using Akiwek.Core.Models.Players;
using AkiwekRunner.Core.Bridge;

namespace AkiwekRunner.Core.Runtime.Parts;

internal sealed class PlayerPart(AkiwekBot bot) : IScriptPlayer
{
    private HostGameState S => bot.State;
    public int ID => S.PlayerId;
    public string Username => S.Username;
    public string Password => string.Empty;
    public string ServerIP => S.ServerIp;
    public bool LoggedIn => S.LoggedIn;
    public bool Loaded => S.Loaded;
    public bool Alive => S.State > 0 && S.Health > 0;
    public bool InCombat => S.State == 2;
    public bool AFK => S.Afk;
    public int State => S.State;
    public bool IsMember => S.IsMember;
    public int Level => S.Level;
    public int Gold => S.Gold;
    public int Health => S.Health;
    public int MaxHealth => S.MaxHealth;
    public int Mana => S.Mana;
    public int MaxMana => S.MaxMana;
    public string Cell => S.Cell;
    public string Pad => S.Pad;
    public int X => S.X;
    public int Y => S.Y;
    public Point Position => new(S.X, S.Y);
    public InventoryItem? CurrentClass => S.Inventory.FirstOrDefault(i => i.Equipped && i.Category == ItemCategory.Class);
    public int CurrentClassRank => RankFromPoints(CurrentClass?.Quantity ?? 0);
    public bool HasTarget => Target is { Alive: true };
    public Monster? Target => S.TargetMapId > 0 ? S.Monsters.FirstOrDefault(m => m.MapID == S.TargetMapId && m.Alive) : null;
    public PlayerStats? Stats { get; } = new();
    public bool Playing => LoggedIn && Loaded && Alive;
    public void Goto(string name) => bot.Bridge.GotoPlayer(name);
    public void Rest(bool full = false) => bot.Bridge.Rest(full);
    public void SetSpawnPoint(string cell, string pad) { }
    public void WalkTo(int x, int y, int speed = 8) { }

    private static int RankFromPoints(int cp)
    {
        int[] th = { 0, 900, 3600, 10000, 22500, 44100, 78400, 129600, 202500, 302500 };
        int r = 1;
        for (int i = 1; i < th.Length; i++) if (cp >= th[i]) r = i + 1;
        return r;
    }
}

internal sealed class MapPart(AkiwekBot bot) : IScriptMap
{
    private HostGameState S => bot.State;
    public string Name => S.MapName;
    public string FullName => S.FullMapName;
    public string LastMap => S.LastMap;
    public string FileName => $"{S.MapName}.swf";
    public string FilePath => S.MapName;
    public bool Loaded => S.Loaded;
    public int RoomID => S.RoomId;
    public int PlayerCount => Math.Max(1, S.PlayerNames.Count);
    public List<string>? PlayerNames => new(S.PlayerNames);
    public List<PlayerInfo>? CellPlayers => S.Players.Values.Where(p => p.Cell.Equals(S.Cell, StringComparison.OrdinalIgnoreCase)).ToList();
    public List<string> Cells => new(S.Cells);

    public void Jump(string cell, string pad, bool autoCorrect = true, bool clientOnly = false)
    {
        if (bot.ShouldExit) return;
        bot.Bridge.JumpCell(cell, pad);
        bot.RaiseCellChanged(Name, cell, pad);
    }

    public void Join(string map, string cell = "Enter", string pad = "Spawn", bool ignoreCheck = false, bool autoCorrect = true)
    {
        if (bot.ShouldExit || string.IsNullOrWhiteSpace(map)) return;
        string target = map.Trim();
        if (!target.Contains('-') && bot.Options.PrivateRooms)
        {
            int num = bot.Options.PrivateNumber > 0 ? bot.Options.PrivateNumber : 99999;
            target = $"{target}-{num}";
        }
        string baseTarget = target.Split('-')[0].ToLowerInvariant();
        if (!ignoreCheck && string.Equals(Name, baseTarget, StringComparison.OrdinalIgnoreCase))
        {
            if (!string.Equals(S.Cell, cell, StringComparison.OrdinalIgnoreCase))
                Jump(cell, pad, autoCorrect);
            return;
        }
        if (bot.Bridge.JoinMap(target, cell, pad))
            bot.RaiseMapChanged(baseTarget);
    }

    public void GetMapItem(int id)
    {
        if (!bot.ShouldExit) bot.Bridge.GetMapItem(id);
    }

    public void Reload() => Join(FullName, S.Cell, S.Pad, ignoreCheck: true);
    public PlayerInfo? GetPlayer(string username) => S.Players.TryGetValue(username, out var p) ? p : null;
}

internal sealed class MonstersPart(AkiwekBot bot) : IScriptMonster
{
    public List<Monster> MapMonsters => new(bot.State.Monsters);
    public List<Monster> CurrentMonsters => bot.State.Monsters.Where(m => m.Cell.Equals(bot.State.Cell, StringComparison.OrdinalIgnoreCase)).ToList();
    public List<Monster> CurrentAvailableMonsters => CurrentMonsters.Where(m => m.Alive).ToList();
}

internal sealed class CombatPart(AkiwekBot bot) : IScriptCombat
{
    public bool StopAttacking { get; set; }

    public bool Attack(string name)
    {
        if (bot.ShouldExit || StopAttacking) return false;
        bot.Bridge.AttackMonsterByName(name);
        return true;
    }

    public bool Attack(int id)
    {
        if (bot.ShouldExit || StopAttacking) return false;
        bot.Bridge.AttackMonster(id);
        return true;
    }

    public bool AttackPlayer(string name) => false;
    public void CancelAutoAttack() => bot.Bridge.CancelTarget();
    public void CancelTarget() => bot.Bridge.CancelTarget();
    public void Exit()
    {
        CancelTarget();
        bot.Bridge.Rest(false);
    }
}

internal sealed class KillPart(AkiwekBot bot) : IScriptKill
{
    public void Monster(string name)
    {
        if (bot.ShouldExit || bot.Combat.StopAttacking) return;
        string targetName = name.Trim();
        var deadline = DateTime.UtcNow.AddSeconds(45);
        while (!bot.ShouldExit && !bot.Combat.StopAttacking && DateTime.UtcNow < deadline)
        {
            if (!bot.Player.Alive)
            {
                bot.Wait.ForTrue(() => bot.Player.Alive, 40);
                continue;
            }
            var mob = bot.Monsters.CurrentAvailableMonsters.FirstOrDefault(m =>
                targetName == "*" || m.Name.Equals(targetName, StringComparison.OrdinalIgnoreCase));
            if (mob == null)
            {
                if (!bot.Wait.ForMonsterSpawn(targetName, 30)) return;
                continue;
            }
            KillOneMob(mob.MapID);
            return;
        }
    }

    public void Monster(int id)
    {
        if (bot.ShouldExit || bot.Combat.StopAttacking) return;
        if (bot.Monsters.TryGetMonster(id, out var m) && m != null)
            KillOneMob(m.MapID);
    }

    public void Monster(Monster monster) => KillOneMob(monster.MapID);

    private void KillOneMob(int mapId)
    {
        bot.Bridge.AttackMonster(mapId);
        DateTime end = DateTime.UtcNow.AddSeconds(45);
        int skillCursor = 1;
        while (!bot.ShouldExit && !bot.Combat.StopAttacking && DateTime.UtcNow < end)
        {
            var alive = bot.Monsters.MapMonsters.FirstOrDefault(m => m.MapID == mapId);
            if (alive == null || !alive.Alive)
            {
                bot.RaiseMonsterKilled(mapId);
                return;
            }
            if (!bot.Skills.TimerRunning)
            {
                bot.Bridge.CastSkill(skillCursor);
                skillCursor = skillCursor >= 4 ? 1 : skillCursor + 1;
            }
            bot.Sleep(Math.Max(200, Math.Min(650, bot.Options.ActionDelay)));
        }
    }
}

internal sealed class HuntPart(AkiwekBot bot) : IScriptHunt
{
    public void Monster(string name)
    {
        if (bot.ShouldExit) return;
        string[] names = name.Split('|', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
        foreach (string candidate in names.Length > 0 ? names : new[] { name })
        {
            if (bot.Monsters.Exists(candidate))
            {
                bot.Kill.Monster(candidate);
                return;
            }
            List<string> cells = bot.Monsters.GetMonsterCells(candidate);
            if (cells.Count > 0)
            {
                bot.Map.Jump(cells[0], "Left");
                bot.Kill.Monster(candidate);
                return;
            }
        }
        bot.Sleep(Math.Max(150, bot.Options.HuntDelay));
    }

    public void Monster(int id)
    {
        if (bot.ShouldExit) return;
        if (bot.Monsters.TryGetMonster(id, out var m) && m != null)
        {
            if (!m.Cell.Equals(bot.Player.Cell, StringComparison.OrdinalIgnoreCase))
                bot.Map.Jump(m.Cell, "Left");
            bot.Kill.Monster(m.MapID);
        }
    }

    public void ForItem(string name, string item, int quantity, bool tempItem = false)
    {
        while (!bot.ShouldExit)
        {
            bool has = tempItem
                ? bot.TempInv.Contains(item, quantity)
                : bot.Inventory.Contains(item, quantity);
            if (has) return;
            Monster(name);
            if (!tempItem && bot.Drops.Exists(item))
                bot.Drops.Pickup(item);
        }
    }
}

internal sealed class UltraBossHelperPart : IUltraBossHelper
{
    public void EnableCounterAttack() { }
    public void DisableCounterAttack() { }
}
