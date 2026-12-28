using System.Net.Http.Headers;
using System.Text;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using Akiwek.Core.Models.Shops;

namespace AkiwekRunner.Core.Bridge;

/// <summary>HTTP loopback client talking to the local panel host bridge (PC worker or Android LocalHttpServer).</summary>
public sealed class HttpHostBridge : IHostBridge, IDisposable
{
    private readonly HttpClient _http;
    private readonly string _baseUrl;
    private volatile bool _stopRequested;
    private HostGameState _lastState = new();
    private long _lastFetchTicks;

    public HttpHostBridge(string baseUrl, string bearerToken)
    {
        _baseUrl = baseUrl.TrimEnd('/');
        _http = new HttpClient { Timeout = TimeSpan.FromSeconds(120) };
        if (!string.IsNullOrEmpty(bearerToken))
            _http.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", bearerToken);
    }

    public bool ShouldExit => _stopRequested || _lastState.ShouldStop();

    public HostGameState GetState(CancellationToken ct = default)
    {
        if (Environment.TickCount64 - _lastFetchTicks < 60 && _lastState.LoggedIn)
            return _lastState;
        JObject res = GetJson("/state", ct);
        if (res.Value<bool>("stop"))
            _stopRequested = true;
        HostGameState? parsed = res["state"]?.ToObject<HostGameState>() ?? res.ToObject<HostGameState>();
        if (parsed != null)
        {
            _lastState = parsed;
            _lastFetchTicks = Environment.TickCount64;
        }
        return _lastState;
    }

    private void InvalidateCache() => _lastFetchTicks = 0;

    public void Log(string line) => TryPost("/log", new { message = line });
    public void ReportStage(string stage) => TryPost("/stage", new { stage });
    public void RequestStop(string reason = "Script stopped")
    {
        _stopRequested = true;
        TryPost("/stop", new { reason });
    }

    public bool JoinMap(string map, string cell = "Enter", string pad = "Spawn")
    {
        InvalidateCache();
        return PostJson("/action", new { op = "join", map, cell, pad }).Value<bool>("ok");
    }

    public bool JumpCell(string cell, string pad = "Spawn")
    {
        InvalidateCache();
        return PostJson("/action", new { op = "jump", cell, pad }).Value<bool>("ok");
    }

    public void AttackMonster(int monMapId)
    {
        InvalidateCache();
        PostJson("/action", new { op = "attack_id", monMapId });
    }

    public void AttackMonsterByName(string name)
    {
        InvalidateCache();
        PostJson("/action", new { op = "attack_name", name });
    }

    public void CancelTarget()
    {
        InvalidateCache();
        TryPost("/action", new { op = "cancel_target" });
    }

    public bool CastSkill(int index)
    {
        InvalidateCache();
        return PostJson("/action", new { op = "skill", index }).Value<bool>("ok");
    }

    public void Rest(bool full = false) => TryPost("/action", new { op = "rest", full });

    public void GetMapItem(int itemId)
    {
        InvalidateCache();
        PostJson("/action", new { op = "get_map_item", itemId });
    }

    public void EquipItem(int itemId)
    {
        InvalidateCache();
        PostJson("/action", new { op = "equip", itemId });
    }

    public void EquipUsableItem(int itemId)
    {
        InvalidateCache();
        PostJson("/action", new { op = "equip_usable", itemId });
    }

    public void PickupDrop(string itemName)
    {
        InvalidateCache();
        PostJson("/action", new { op = "pickup", item = itemName });
    }

    public void RejectDrop(string itemName)
    {
        InvalidateCache();
        PostJson("/action", new { op = "reject", item = itemName });
    }

    public void LoadQuests(int[] questIds)
    {
        InvalidateCache();
        PostJson("/action", new { op = "load_quests", ids = questIds });
    }

    public bool AcceptQuest(int questId)
    {
        InvalidateCache();
        return PostJson("/action", new { op = "accept_quest", questId }).Value<bool>("ok");
    }

    public bool CompleteQuest(int questId, int rewardItemId = -1, bool special = false)
    {
        InvalidateCache();
        return PostJson("/action", new { op = "complete_quest", questId, rewardItemId, special }).Value<bool>("ok");
    }

    public void UpdateQuestClient(int value, int slot)
    {
        InvalidateCache();
        TryPost("/action", new { op = "update_quest", value, slot });
    }

    public void LoadBank()
    {
        InvalidateCache();
        PostJson("/action", new { op = "load_bank" });
    }

    public bool ToBank(int itemId, int charItemId)
    {
        InvalidateCache();
        return PostJson("/action", new { op = "to_bank", itemId, charItemId }).Value<bool>("ok");
    }

    public bool ToInventory(int itemId, int charItemId)
    {
        InvalidateCache();
        return PostJson("/action", new { op = "to_inv", itemId, charItemId }).Value<bool>("ok");
    }

    public bool HouseToBank(int itemId, int charItemId)
    {
        InvalidateCache();
        return PostJson("/action", new { op = "house_to_bank", itemId, charItemId }).Value<bool>("ok");
    }

    public ShopInfo? LoadShop(int shopId)
    {
        InvalidateCache();
        JObject res = PostJson("/action", new { op = "load_shop", shopId });
        return res["shop"]?.ToObject<ShopInfo>();
    }

    public (bool Ok, string? Reason) BuyItem(int shopId, int itemId, int shopItemId, int quantity)
    {
        InvalidateCache();
        JObject res = PostJson("/action", new { op = "buy_item", shopId, itemId, shopItemId, quantity });
        return (res.Value<bool>("ok"), res.Value<string>("reason"));
    }

    public (bool Ok, string? Reason) SellItem(int itemId, int charItemId, int quantity)
    {
        InvalidateCache();
        JObject res = PostJson("/action", new { op = "sell_item", itemId, charItemId, quantity });
        return (res.Value<bool>("ok"), res.Value<string>("reason"));
    }

    public void SendRawPacket(string packet, string type = "String")
    {
        InvalidateCache();
        PostJson("/action", new { op = "send_packet", packet, type });
    }

    public bool Relogin(string? serverName = null)
    {
        InvalidateCache();
        return PostJson("/action", new { op = "relogin", server = serverName ?? "" }).Value<bool>("ok");
    }

    public void Logout()
    {
        InvalidateCache();
        TryPost("/action", new { op = "logout" });
    }

    public void GotoPlayer(string username)
    {
        InvalidateCache();
        PostJson("/action", new { op = "goto", username });
    }

    private JObject GetJson(string path, CancellationToken ct)
    {
        using HttpResponseMessage resp = _http.GetAsync(_baseUrl + path, ct).GetAwaiter().GetResult();
        string body = resp.Content.ReadAsStringAsync(ct).GetAwaiter().GetResult();
        if (!resp.IsSuccessStatusCode)
            return new JObject { ["ok"] = false, ["stop"] = resp.StatusCode == System.Net.HttpStatusCode.Gone };
        return string.IsNullOrWhiteSpace(body) ? new JObject() : JObject.Parse(body);
    }

    private JObject PostJson(string path, object payload)
    {
        string json = JsonConvert.SerializeObject(payload);
        using StringContent content = new(json, Encoding.UTF8, "application/json");
        using HttpResponseMessage resp = _http.PostAsync(_baseUrl + path, content).GetAwaiter().GetResult();
        string body = resp.Content.ReadAsStringAsync().GetAwaiter().GetResult();
        if (string.IsNullOrWhiteSpace(body)) return new JObject { ["ok"] = resp.IsSuccessStatusCode };
        try { return JObject.Parse(body); }
        catch { return new JObject { ["ok"] = resp.IsSuccessStatusCode, ["raw"] = body }; }
    }

    private void TryPost(string path, object payload)
    {
        try { PostJson(path, payload); } catch { /* host closing */ }
    }

    public void Dispose() => _http.Dispose();
}

internal static class HostStateExt
{
    internal static bool ShouldStop(this HostGameState s) => false;
}
