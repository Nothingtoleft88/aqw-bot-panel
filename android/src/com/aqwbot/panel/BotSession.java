package com.aqwbot.panel;

import android.content.ContentValues;
import android.database.sqlite.SQLiteDatabase;
import android.os.SystemClock;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Random;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONObject;

public final class BotSession {
    private static final int[] RANK_TABLE = {0, 900, 3600, 10000, 22500, 44100, 78400, 129600, 202500, 302500};

    private static final class Mob {
        String monId = "0";
        String monMapId;
        String name;
        String frame;
        volatile int hp;
        volatile int hpMax;
        volatile int state;
    }

    private static final class PendingDrop {
        final JSONObject offer;
        final long requestedAt;
        final long afterBatch;

        PendingDrop(JSONObject offer, long requestedAt, long afterBatch) {
            this.offer = offer;
            this.requestedAt = requestedAt;
            this.afterBatch = afterBatch;
        }
    }

    private final PanelDb db;
    private final long userId;
    private final long botId;
    private final String botLabel;
    private final long runId;
    private final Long characterId;
    private final String usernameInit;
    private final String password;
    private volatile String preferredServer;
    private volatile boolean reloginRequested = false;
    private volatile int akiwekStagesDone = 0;
    private volatile int akiwekActionsCount = 0;
    private final String scriptName;
    private final String scriptCategory;
    private final JSONArray commands;
    private final String sourceFormat;
    private final String akiwekRawContent;
    private final String akiwekOptionsJson;
    private final String akiwekSessionId;
    private final String akiwekBridgeToken;
    private final boolean allowSell;
    private volatile JSONObject lastShopInfo = null;
    private final java.util.concurrent.CountDownLatch akiwekFinishedSignal = new java.util.concurrent.CountDownLatch(1);
    private final boolean isRepScript;
    private final boolean isClassScript;
    private final String targetFaction;
    private final String targetClassUnlock;
    private final boolean loopScript;
    private final boolean autoReconnect;
    private final String selectedClass;
    private final String combatMode;
    private final boolean autoEnhance;
    private final String enhanceType;
    private final String stopItem;
    private final int stopQty;
    private final String dropMode;
    private final String dropWhitelist;
    private final String dropBlacklist;
    private final boolean autoBankAc;
    private final int watchdogTimeoutSec;
    private final boolean autoServerHop;
    private final boolean autoBoostXp;
    private final boolean autoBoostGold;
    private final boolean autoBoostRep;
    private final boolean autoBoostCp;
    private final boolean pullBoostFromBank;
    private final boolean autoPotion;
    private final String potionName;
    private final int potionHpPercent;
    private final long potionCooldownMs;
    private final boolean reactiveCombat;
    private final int healHpPercent;
    private final boolean pauseOnReflect;
    private final JSONArray combatRules;
    private volatile boolean packetSniffer;
    private final String roomMode;
    private final String privateRoomNumber;
    private final int pacingJitterMs;
    private final boolean antiAfk;
    private final boolean safeRoomEvade;
    private final int safeRoomThreshold;
    private final int targetLevel;
    private final boolean stopOnTargetLevel;
    private final boolean resumeFromCheckpoint;
    private volatile int lastCheckpointIdx = 0;
    private volatile String lastCheckpointLabel = "";
    private final String startStageLabel;
    private volatile boolean checkpointUsedOnInitialStart = false;
    private volatile boolean paused = false;
    private final Set<String> scriptNeededItems;
    private final Map<String, Integer> labelIndex = new HashMap<>();

    private volatile boolean stopping = false;
    private volatile String stopReason;
    private final Object lifecycle = new Object();
    private final AtomicBoolean finished = new AtomicBoolean();
    private final CountDownLatch finishedSignal = new CountDownLatch(1);
    private volatile AqwApi.LoginRequest loginRequest;
    private volatile SmartFoxClient client = null;
    private volatile Thread runnerThread;
    private final long startedAt = System.currentTimeMillis();
    private volatile long lastProgressAt = SystemClock.elapsedRealtime();
    private volatile int logoutWarnings = 0;
    private final Set<String> triedServers = new HashSet<>();
    private volatile String activeServerName;
    private volatile String username;
    private volatile String userIdAqw = "";
    private volatile int roomId = 1;
    private volatile String currentMap = "";
    private volatile String currentCell = "Enter";
    private int actionId = 0;
    private volatile int playerLevel;
    private volatile boolean playerLevelKnown = false;
    private volatile int playerHp = 0;
    private volatile int playerMaxHp = 0;
    private volatile int playerMp = 0;
    private volatile int playerMaxMp = 0;
    private volatile long boostXpSec = 0;
    private volatile long boostGoldSec = 0;
    private volatile long boostRepSec = 0;
    private volatile long boostCpSec = 0;
    private volatile long boostXpUntil = 0;
    private volatile long boostGoldUntil = 0;
    private volatile long boostRepUntil = 0;
    private volatile long boostCpUntil = 0;
    private final Map<String, Long> lastBoostAttempt = new ConcurrentHashMap<>();
    private volatile long lastPotionAt = 0;
    private final Map<String, Long> selfAuras = new ConcurrentHashMap<>();
    private final Map<String, Long> targetAuras = new ConcurrentHashMap<>();
    private volatile String holdingReason = "";
    private volatile long lastHoldLogAt = 0;
    private volatile long lastNotifAt = 0;
    private volatile long lastLiveSummaryEmitAt = 0;
    private final Set<String> roomPlayers = Collections.synchronizedSet(new HashSet<>());
    private volatile long lastSafeEvadeAt = 0;
    private final Random rng = new Random();
    private volatile boolean playerDead = false;
    private volatile boolean inCombat = false;
    private long lastTferAt = 0;
    private volatile int bagSlots = 60;
    private volatile int bankSlots = 100;
    private volatile int houseSlots = 20;
    private volatile long gold = 0;
    private boolean goldKnown;
    private boolean acsKnown;
    private volatile long acs = 0;
    private boolean goldCapWarned = false;
    private boolean bagFullWarned = false;
    private volatile JSONArray inventory = new JSONArray();
    private volatile JSONArray bank = new JSONArray();
    private volatile JSONArray house = new JSONArray();
    private volatile JSONArray soldItems = new JSONArray();
    private volatile JSONArray reputation = new JSONArray();
    private final Map<String, Integer> tempInventory = new ConcurrentHashMap<>();
    private final Map<String, Integer> sessionItems = new ConcurrentHashMap<>();
    private final Map<String, PendingDrop> pendingDrops = new HashMap<>();
    private final Map<String, Integer> confirmedInventoryQty = new ConcurrentHashMap<>();
    private final Map<String, Long> skillLastUsed = new HashMap<>();
    private final Map<String, String> questStrings = new ConcurrentHashMap<>();
    private final Map<String, JSONObject> questMeta = new ConcurrentHashMap<>();
    private final Map<String, Long> achievements = new ConcurrentHashMap<>();
    private final List<JSONObject> capturedPackets = Collections.synchronizedList(new ArrayList<>());
    private volatile JSONObject pendingSoldItem = null;
    private volatile String directApprovedShopKey = "";
    private volatile boolean userDataLoaded = false;
    private volatile Long playerExp = null;
    private volatile Long playerExpToLevel = null;
    private volatile String activeClassName = "";
    private volatile long activeClassCp = 0L;
    private final Map<String, Long> classGainedCp = new ConcurrentHashMap<>();
    private final List<Mob> roomMonsters = new ArrayList<>();
    private ClassProfiles.Profile classProfile;

    private final Object bankIo = new Object();
    private volatile long inventoryAfterBatch;
    private volatile long bankAfterBatch;
    private volatile long moveAfterBatch;
    private volatile long shopAfterBatch;
    private final AtomicReference<CompletableFuture<Void>> invRequest = new AtomicReference<>();
    private final AtomicReference<CompletableFuture<Void>> bankRequest = new AtomicReference<>();
    private final AtomicReference<CompletableFuture<Void>> houseRequest = new AtomicReference<>();
    private volatile long houseAfterBatch;
    private final AtomicReference<CompletableFuture<JSONObject>> shopRequest = new AtomicReference<>();
    private final AtomicReference<CompletableFuture<JSONObject>> buyRequest = new AtomicReference<>();
    private final AtomicReference<CompletableFuture<Void>> userDataRequest = new AtomicReference<>();
    private final AtomicReference<CompletableFuture<Void>> questMetaRequest = new AtomicReference<>();
    private final AtomicReference<CompletableFuture<JSONObject>> turnInRequest = new AtomicReference<>();
    private volatile CompletableFuture<Boolean> purchaseDecisionFuture = null;
    private volatile JSONObject pendingPurchase = null;
    private volatile String activeTurnInQuestId = null;
    private volatile CompletableFuture<Void> moveRequest;
    private volatile String requestedMap;
    private volatile int requestedShop;
    private volatile boolean bankLoaded;
    private volatile boolean sessionReady;
    private volatile String currentArea = "";

    private final JSONObject summary = new JSONObject();
    private volatile int kills = 0, deaths = 0, questsDone = 0, reconnects = 0, restarts = 0, stuckRestarts = 0, serverHops = 0, skippedSteps = 0, dropsOk = 0, dropsNo = 0;
    private volatile long sessionGold = 0, sessionExp = 0;
    private final JSONArray sessionDrops = new JSONArray();
    private final JSONArray sessionReps = new JSONArray();
    private volatile JSONObject activeTarget = null;
    private final Runnable onFinished;
    private final Runnable onPurchaseChanged;

    JSONObject getPendingPurchase() { return pendingPurchase; }

    public BotSession(PanelDb db, JSONObject botCfg, long runId, String scriptName, String scriptCategory, JSONArray commands, String username, String password, Runnable onFinished, Runnable onPurchaseChanged) {
        this.db = db;
        this.userId = botCfg.optLong("user_id");
        this.botId = botCfg.optLong("id");
        this.botLabel = botCfg.optString("label", "Bot");
        this.runId = runId;
        this.characterId = botCfg.isNull("character_id") ? null : botCfg.optLong("character_id");
        this.usernameInit = username;
        this.username = username;
        this.password = password;
        this.preferredServer = botCfg.optString("server", "Artix");
        this.activeServerName = this.preferredServer;
        this.scriptName = scriptName == null ? "Script" : scriptName;
        this.scriptCategory = scriptCategory == null ? "" : scriptCategory;
        this.commands = commands == null ? new JSONArray() : commands;
        this.sourceFormat = botCfg.optString("source_format", "json");
        this.akiwekRawContent = botCfg.optString("akiwek_raw_content", "");
        this.akiwekOptionsJson = botCfg.optString("akiwek_options_json", "{}");
        this.allowSell = botCfg.optBoolean("allow_sell", false);
        this.akiwekSessionId = botId + "-" + runId;
        this.akiwekBridgeToken = CryptoUtil.createSessionToken();
        this.onFinished = onFinished;
        this.onPurchaseChanged = onPurchaseChanged;

        String sl = this.scriptName.toLowerCase(Locale.ROOT);
        this.isRepScript = "Reputation".equals(this.scriptCategory) || sl.startsWith("rep ") || sl.contains("rep —");
        this.isClassScript = "Class".equals(this.scriptCategory) || sl.startsWith("class ") || sl.contains("class —");
        Matcher rm = Pattern.compile("^Rep\\s+—\\s+(.+)$", Pattern.CASE_INSENSITIVE).matcher(this.scriptName);
        this.targetFaction = rm.find() ? rm.group(1).trim() : "";
        Matcher cm = Pattern.compile("^Class\\s+—\\s+([^(]+)", Pattern.CASE_INSENSITIVE).matcher(this.scriptName);
        this.targetClassUnlock = cm.find() ? cm.group(1).trim() : "";

        this.loopScript = (this.isRepScript || this.isClassScript) || botCfg.optBoolean("loop_script", true);
        this.autoReconnect = (this.isRepScript || this.isClassScript) || botCfg.optBoolean("auto_reconnect", true);
        this.selectedClass = botCfg.optString("selected_class", "");
        this.combatMode = botCfg.optString("combat_mode", "auto");
        this.autoEnhance = botCfg.optBoolean("auto_enhance", false);
        this.enhanceType = botCfg.optString("enhance_type", "auto");
        this.stopItem = botCfg.optString("stop_item", "").trim();
        this.stopQty = Math.max(1, botCfg.optInt("stop_qty", 1));
        this.dropMode = "whitelist".equals(botCfg.optString("drop_mode")) ? "whitelist" : "all";
        this.dropWhitelist = botCfg.optString("drop_whitelist", "");
        this.dropBlacklist = botCfg.optString("drop_blacklist", "");
        this.autoBankAc = botCfg.optBoolean("auto_bank_ac", false);
        this.watchdogTimeoutSec = Math.max(30, botCfg.optInt("watchdog_timeout_sec", 180));
        this.autoServerHop = botCfg.optBoolean("auto_server_hop", true);
        this.autoBoostXp = botCfg.optBoolean("auto_boost_xp", false);
        this.autoBoostGold = botCfg.optBoolean("auto_boost_gold", false);
        this.autoBoostRep = botCfg.optBoolean("auto_boost_rep", false);
        this.autoBoostCp = botCfg.optBoolean("auto_boost_cp", false);
        this.pullBoostFromBank = botCfg.optBoolean("pull_boost_from_bank", true);
        this.autoPotion = botCfg.optBoolean("auto_potion", false);
        this.potionName = botCfg.optString("potion_name", "").trim();
        this.potionHpPercent = Math.max(10, Math.min(95, botCfg.optInt("potion_hp_percent", 55)));
        long cdSec = Math.max(3L, Math.min(120L, botCfg.optLong("potion_cooldown_sec", 15L)));
        this.potionCooldownMs = cdSec * 1000L;
        this.reactiveCombat = botCfg.optBoolean("reactive_combat", true);
        this.healHpPercent = Math.max(10, Math.min(95, botCfg.optInt("heal_hp_percent", 60)));
        this.pauseOnReflect = botCfg.optBoolean("pause_on_reflect", true);
        JSONArray parsedRules = new JSONArray();
        try {
            String rawRules = botCfg.optString("combat_rules_json", "[]");
            if (rawRules != null && rawRules.trim().startsWith("[")) parsedRules = new JSONArray(rawRules);
        } catch (Exception ignored) {}
        this.combatRules = parsedRules;
        this.packetSniffer = botCfg.optBoolean("packet_sniffer", false);
        String rmMode = botCfg.optString("room_mode", "private").toLowerCase(Locale.ROOT);
        this.roomMode = ("public".equals(rmMode) || "auto".equals(rmMode)) ? rmMode : "private";
        String privNum = botCfg.optString("private_room_number", "99999").replaceAll("[^0-9]", "");
        this.privateRoomNumber = privNum.isEmpty() ? "99999" : privNum;
        this.pacingJitterMs = Math.max(0, Math.min(2500, botCfg.optInt("pacing_jitter_ms", 0)));
        this.antiAfk = botCfg.optBoolean("anti_afk", true);
        this.safeRoomEvade = botCfg.optBoolean("safe_room_evade", false);
        this.safeRoomThreshold = Math.max(1, botCfg.optInt("safe_room_threshold", 3));
        this.targetLevel = Math.min(100, Math.max(0, botCfg.optInt("target_level", 0)));
        this.stopOnTargetLevel = botCfg.optBoolean("stop_on_target_level", false);
        this.resumeFromCheckpoint = botCfg.optBoolean("resume_from_checkpoint", true);
        this.lastCheckpointIdx = Math.max(0, botCfg.optInt("resume_checkpoint_idx", 0));
        this.startStageLabel = botCfg.optString("start_stage_label", "").trim();
        this.scriptNeededItems = ConditionEngine.extractScriptItemNames(this.commands);
        this.activeClassName = this.selectedClass;
        this.classProfile = ClassProfiles.getClassProfile(this.selectedClass);

        for (int i = 0; i < this.commands.length(); i++) {
            JSONObject c = this.commands.optJSONObject(i);
            if (c != null && "label".equals(c.optString("type"))) {
                String nm = c.optString("name", "");
                if (!nm.isEmpty()) labelIndex.put(nm, i);
            }
        }
        updateSummary(1, "Menghubungkan ke server login AQW...", "running");
    }

    public synchronized void start() {
        if (runnerThread != null) return;
        runnerThread = new Thread(this::runOuterLoop, "aqw-bot-" + botId);
        runnerThread.setDaemon(true);
        runnerThread.start();
    }

    public boolean isStopping() { return stopping || finished.get(); }
    public boolean isPaused() { return paused; }
    public String getBotLabel() { return botLabel; }
    public synchronized JSONObject getSummarySnapshot() {
        try { return new JSONObject(summary.toString()); } catch (Exception e) { return new JSONObject(); }
    }

    public synchronized boolean pause() {
        if (stopping || paused) return false;
        paused = true;
        log("[pause] Bot dijeda — socket tetap terjaga.");
        updateSummary(summary.optInt("step", 1), "Dijeda oleh operator", "running");
        if (onPurchaseChanged != null) onPurchaseChanged.run();
        return true;
    }

    public synchronized boolean resume() {
        if (stopping || !paused) return false;
        paused = false;
        lastProgressAt = SystemClock.elapsedRealtime();
        log("[resume] Bot dilanjutkan kembali.");
        updateSummary(summary.optInt("step", 1), lastCheckpointLabel.isEmpty() ? "Berjalan" : lastCheckpointLabel, "running");
        if (onPurchaseChanged != null) onPurchaseChanged.run();
        return true;
    }

    public void stop(String reason) {
        synchronized (lifecycle) {
            if (isStopping()) return;
            stopReason = reason;
            stopping = true;
        }
        resolvePurchaseDecision("", false);
        if (isAkiwekScript()) AkiwekNativeBridge.stopScript(akiwekSessionId);
        AqwApi.LoginRequest auth = loginRequest;
        if (auth != null) auth.cancel();
        SmartFoxClient active = client;
        if (active != null) active.destroy();
        Thread runner = runnerThread;
        if (runner != null && runner != Thread.currentThread()) runner.interrupt();
    }

    public JSONObject resolvePurchaseDecision(String purchaseId, boolean approve) {
        JSONObject out = new JSONObject();
        try {
            JSONObject pending;
            CompletableFuture<Boolean> future;
            synchronized (this) {
                pending = this.pendingPurchase;
                if (pending == null) {
                    return out.put("ok", false).put("error", "Tidak ada permintaan pembelian AC yang menunggu.");
                }
                if (purchaseId != null && !purchaseId.isEmpty() && !purchaseId.equals(pending.optString("purchase_id"))) {
                    return out.put("ok", false).put("error", "ID permintaan pembelian tidak cocok atau sudah kedaluwarsa.");
                }
                this.pendingPurchase = null;
                future = this.purchaseDecisionFuture;
                this.purchaseDecisionFuture = null;
            }
            if (future != null) future.complete(approve);
            if (onPurchaseChanged != null) onPurchaseChanged.run();
            lastProgressAt = SystemClock.elapsedRealtime();
            updateSummary(summary.optInt("step", 1), pending.optString("item"), "running");
            return out.put("ok", true).put("approved", approve).put("purchase_id", pending.optString("purchase_id"));
        } catch (Exception e) {
            return out;
        }
    }

    public boolean awaitFinished(long timeoutMillis) throws InterruptedException {
        return finishedSignal.await(Math.max(0, timeoutMillis), TimeUnit.MILLISECONDS);
    }

    public boolean refreshInventory() {
        SmartFoxClient active = client;
        if (active == null || !sessionReady) return false;
        CompletableFuture<Void> request = beginInventoryRequest(active);
        return waitForSnapshot(active, request, "inventory");
    }

    public boolean requestBankLoad() {
        synchronized (bankIo) {
            SmartFoxClient active = client;
            return active != null && sessionReady && loadBankSnapshot(active);
        }
    }

    public synchronized void setSniffer(boolean enabled) {
        this.packetSniffer = enabled;
        log("[sniffer] Packet Sniffer " + (enabled ? "DIAKTIFKAN" : "DIMATIKAN"));
        updateSummary(summary.optInt("step", 1), summary.optString("stage", "running"), "running");
    }

    private void capturePacket(String dir, String kind, String cmd, String raw) {
        if (!packetSniffer || raw == null) return;
        try {
            JSONObject pkt = new JSONObject();
            pkt.put("ts", System.currentTimeMillis());
            pkt.put("dir", dir);
            pkt.put("kind", kind);
            pkt.put("cmd", cmd == null ? "" : cmd);
            pkt.put("raw", raw.length() > 600 ? raw.substring(0, 600) : raw);
            synchronized (capturedPackets) {
                capturedPackets.add(pkt);
                while (capturedPackets.size() > 200) capturedPackets.remove(0);
            }
        } catch (Exception ignored) {}
    }

    public JSONObject loadShopLive(int shopId) {
        SmartFoxClient active = client;
        if (active == null || stopping || !sessionReady || !active.isConnected()) return null;
        try {
            return loadShopInfo(active, shopId);
        } catch (Exception e) {
            return null;
        }
    }

    public JSONObject craftOrBuyLive(int shopId, String itemName, boolean approveAc) {
        JSONObject out = new JSONObject();
        SmartFoxClient active = client;
        if (active == null || stopping || !sessionReady || !active.isConnected()) {
            try { return out.put("ok", false).put("error", "Bot tidak sedang tersambung."); } catch (Exception e) { return out; }
        }
        try {
            JSONObject info = loadShopInfo(active, shopId);
            JSONArray sItems = info == null ? null : info.optJSONArray("items");
            JSONObject shopItem = findShopItem(sItems, itemName);
            if (shopItem == null) return out.put("ok", false).put("error", "Item \"" + itemName + "\" tidak ada di Shop #" + shopId);
            long cost = shopItem.optLong("iCost", 0);
            boolean isAc = shopItem.optInt("bCoins", 0) != 0;
            if (isAc && cost > 0 && !approveAc) {
                return out.put("ok", false).put("needs_ac_approval", true)
                    .put("error", "Butuh persetujuan eksplisit AC untuk \"" + shopItem.optString("sName", itemName) + "\" (" + cost + " AC).");
            }
            CompletableFuture<JSONObject> buyFut = new CompletableFuture<>();
            buyRequest.set(buyFut);
            JSONObject buyResult;
            try {
                if (!active.sendXtChecked("buyItem", roomId, shopItem.optString("ItemID"), shopId, shopItem.optString("ShopItemID"))) {
                    return out.put("ok", false).put("error", "Gagal mengirim perintah buyItem.");
                }
                buyResult = SmartFoxClient.await(buyFut, 6, "buyItem " + shopItem.optString("sName"));
            } finally {
                buyRequest.compareAndSet(buyFut, null);
            }
            if (buyResult.optInt("bitSuccess", 0) == 0) {
                return out.put("ok", false).put("error", buyResult.optString("strMessage", "Pembelian/craft ditolak server."));
            }
            log("[shop] craft/beli berhasil: " + shopItem.optString("sName", itemName) + " (Shop #" + shopId + ")");
            refreshInventory();
            return out.put("ok", true).put("item", shopItem.optString("sName", itemName)).put("cost", cost).put("ac", isAc);
        } catch (Exception e) {
            try { return out.put("ok", false).put("error", e.getMessage()); } catch (Exception ignored) { return out; }
        }
    }

    public boolean requestHouseLoad() {
        synchronized (bankIo) {
            SmartFoxClient active = client;
            return active != null && sessionReady && loadHouseSnapshot(active);
        }
    }

    public boolean moveToBank(String itemId, String charItemId) {
        return moveBankItem(itemId, charItemId, true);
    }

    public boolean moveHouseToBank(String itemId, String charItemId) {
        return moveHouseOrBank(itemId, charItemId, true, false);
    }

    public boolean moveBankToHouse(String itemId, String charItemId) {
        return moveHouseOrBank(itemId, charItemId, false, true);
    }

    private boolean moveHouseOrBank(String itemId, String charItemId, boolean fromHouse, boolean toHouse) {
        if (itemId == null || !itemId.matches("[1-9][0-9]*") || charItemId == null || !charItemId.matches("[1-9][0-9]*")) return false;
        synchronized (bankIo) {
            SmartFoxClient active = client;
            if (active == null || stopping || !sessionReady || !active.loggedIn) return false;
            if (!refreshSnapshots(active)) return false;
            loadHouseSnapshot(active);
            JSONArray src = fromHouse ? house : bank;
            JSONObject item = findInstance(src, itemId, charItemId);
            if (item == null) return false;
            String xtCmd = toHouse ? "bankToInv" : "bankFromInv";
            if (!active.sendXtChecked(xtCmd, roomId, itemId, charItemId)) return false;
            sleepSafe(350);
            refreshSnapshots(active);
            loadHouseSnapshot(active);
            log("[house] " + (toHouse ? "tarik dari Bank ke House/Inv: " : "pindah dari House ke Bank: ") + item.optString("name"));
            return true;
        }
    }

    private boolean loadHouseSnapshot(SmartFoxClient active) {
        if (stopping || client != active || !active.loggedIn) return false;
        CompletableFuture<Void> request = new CompletableFuture<>();
        houseAfterBatch = active.receivedBatch();
        houseRequest.set(request);
        if (!active.sendXtChecked("loadHouseInventory", roomId)) {
            houseRequest.compareAndSet(request, null);
            return false;
        }
        return waitForSnapshot(active, request, "house");
    }

    public boolean moveToInv(String itemId, String charItemId) {
        return moveBankItem(itemId, charItemId, false);
    }

    private boolean moveBankItem(String itemId, String charItemId, boolean deposit) {
        if (itemId == null || !itemId.matches("[1-9][0-9]*") || charItemId == null || !charItemId.matches("[1-9][0-9]*")) return false;
        synchronized (bankIo) {
            SmartFoxClient active = client;
            if (active == null || stopping || !sessionReady || !active.loggedIn) return false;
            if (!refreshSnapshots(active)) return false;
            JSONObject item = findInstance(deposit ? inventory : bank, itemId, charItemId);
            if (item == null || findInstance(deposit ? bank : inventory, itemId, charItemId) != null) return false;
            if (!active.sendXtChecked(deposit ? "bankFromInv" : "bankToInv", roomId, itemId, charItemId)) return false;
            for (int attempt = 0; attempt < 2; attempt++) {
                if (!refreshSnapshots(active)) break;
                if (findInstance(deposit ? inventory : bank, itemId, charItemId) == null
                    && findInstance(deposit ? bank : inventory, itemId, charItemId) != null) {
                    synchronized (this) {
                        if (stopping || client != active) return false;
                        log("[bank] " + (deposit ? "pindah ke Bank: " : "tarik ke Inventory: ") + item.optString("name"));
                        return true;
                    }
                }
                if (attempt == 0) sleepSafe(250);
            }
            return false;
        }
    }

    private static JSONObject findInstance(JSONArray items, String itemId, String charItemId) {
        for (int i = 0; i < items.length(); i++) {
            JSONObject item = items.optJSONObject(i);
            if (item != null && itemId.equals(item.optString("item_id")) && charItemId.equals(item.optString("char_item_id"))) return item;
        }
        return null;
    }

    private boolean refreshSnapshots(SmartFoxClient active) {
        // Drain any earlier manual refresh before asking for a post-mutation snapshot.
        CompletableFuture<Void> pending = invRequest.get();
        if (pending != null && !waitForSnapshot(active, pending, "inventory")) return false;
        return waitForSnapshot(active, beginInventoryRequest(active), "inventory") && loadBankSnapshot(active);
    }

    private synchronized CompletableFuture<Void> beginInventoryRequest(SmartFoxClient active) {
        if (active == null || stopping || client != active || !active.loggedIn) return null;
        CompletableFuture<Void> request = new CompletableFuture<>();
        CompletableFuture<Void> inFlight = invRequest.get();
        if (inFlight != null) return inFlight;
        inventoryAfterBatch = active.receivedBatch();
        invRequest.set(request);
        active.sendXtChecked("retrieveUserData", roomId, userIdAqw);
        if (!active.sendXtChecked("retrieveInventory", roomId, userIdAqw)) {
            invRequest.compareAndSet(request, null);
            request.completeExceptionally(new java.io.IOException("Gagal meminta inventory."));
        }
        return request;
    }

    private boolean loadBankSnapshot(SmartFoxClient active) {
        return loadBankSnapshot(active, false);
    }

    private boolean loadBankSnapshot(SmartFoxClient active, boolean quiet) {
        if (stopping || client != active || !active.loggedIn) return false;
        CompletableFuture<Void> request = new CompletableFuture<>();
        bankAfterBatch = active.receivedBatch();
        bankRequest.set(request);
        if (!active.sendXtChecked("loadBank", roomId, "All")) {
            bankRequest.compareAndSet(request, null);
            return false;
        }
        return waitForSnapshot(active, request, "bank", 5, quiet);
    }

    private boolean waitForSnapshot(SmartFoxClient active, CompletableFuture<Void> request, String type) {
        return waitForSnapshot(active, request, type, 5, false);
    }

    private boolean waitForSnapshot(SmartFoxClient active, CompletableFuture<Void> request, String type, int timeoutSec, boolean quiet) {
        if (request == null) return false;
        try {
            SmartFoxClient.await(request, timeoutSec, type);
            return client == active && active.isConnected() && !stopping;
        } catch (Exception e) {
            if (e instanceof InterruptedException) Thread.currentThread().interrupt();
            if ("bank".equals(type)) bankRequest.compareAndSet(request, null);
            else invRequest.compareAndSet(request, null);
            if (!quiet && active.isConnected() && client == active && !stopping) log("[sync] Respons " + type + " belum diterima.");
            return false;
        }
    }

    private void requireBankSnapshot(SmartFoxClient c) throws Exception {
        if (requestBankLoad()) return;
        if (!stopping && c.isConnected() && client == c) {
            sleepSafe(1000);
            if (requestBankLoad()) return;
        }
        if (stopping || !c.isConnected()) throw new java.io.IOException("Socket terputus saat meminta Bank.");
        throw new ScriptControlError("Bank belum merespons. Langkah yang membutuhkan Bank dihentikan.");
    }

    public int autoBankAcItems() {
        List<String[]> toMove = new ArrayList<>();
        synchronized (this) {
            for (int i = 0; i < inventory.length(); i++) {
                JSONObject it = inventory.optJSONObject(i);
                if (it == null || !it.optBoolean("ac") || it.optBoolean("equipped")) continue;
                if ("Class".equals(it.optString("type"))) continue;
                String nm = it.optString("name", "").toLowerCase(Locale.ROOT);
                if (!stopItem.isEmpty() && nm.equals(ConditionEngine.itemKey(stopItem))) continue;
                if (!targetClassUnlock.isEmpty() && ConditionEngine.classNameMatches(nm, targetClassUnlock)) continue;
                boolean req = false;
                for (String s : scriptNeededItems) if (nm.equals(s)) { req = true; break; }
                if (!req) toMove.add(new String[]{it.optString("item_id"), it.optString("char_item_id")});
            }
        }
        int moved = 0;
        for (String[] pair : toMove) {
            if (stopping || moved >= 15 || client == null || !client.isConnected()) break;
            if (!moveToBank(pair[0], pair[1])) {
                if (!bankLoaded) {
                    log("[bank] auto-bank dilewati sementara (server tidak merespons loadBank)");
                    break;
                }
                continue;
            }
            moved++;
            sleepSafe(400);
        }
        if (moved > 0) log("[bank] auto-bank selesai: " + moved + " item AC disimpan");
        return moved;
    }

    private static final class ScriptControlError extends Exception {
        ScriptControlError(String message) { super(message); }
    }

    private void runOuterLoop() {
        int attempt = 0;
        String error = null;
        String reason = "Script selesai (mode non-loop)";
        try {
            if (!isAkiwekScript()) GbotParser.validate(commands);
            int handshakeFails = 0;
            while (!stopping) {
                try {
                    reloginRequested = false;
                    connectAndExecute();
                    if (stopping) break;
                    if (reloginRequested) {
                        log("[net] relogin diminta script, menyambung ulang...");
                        sleepSafe(1200);
                        continue;
                    }
                    if (!loopScript) break;
                    throw new java.io.IOException("Socket terputus.");
                } catch (Exception failure) {
                    if (stopping) break;
                    if (reloginRequested) {
                        sleepSafe(1200);
                        continue;
                    }
                    String message = failure.getMessage() == null ? "Koneksi gagal." : failure.getMessage();
                    log((failure instanceof ScriptControlError ? "[script] dihentikan: " : "[net] terputus: ") + message);
                    if (!autoReconnect || failure instanceof ScriptControlError) throw failure;
                    reconnects = ++attempt;
                    if (!sessionReady) {
                        handshakeFails++;
                        if (autoServerHop && handshakeFails >= 2 && activeServerName != null && !activeServerName.isEmpty()) {
                            triedServers.add(activeServerName.toLowerCase(Locale.ROOT));
                            serverHops++;
                        }
                    } else {
                        handshakeFails = 0;
                    }
                    long waitMs = Math.min(30_000L, 2000L * attempt);
                    updateSummary(summary.optInt("step", 1), "Reconnect dalam " + (waitMs / 1000) + "s...", "running");
                    sleepSafe(waitMs);
                }
            }
        } catch (Exception failure) {
            if (!stopping) {
                error = failure.getMessage() == null ? "Sesi AQW gagal." : failure.getMessage();
                reason = error;
            }
        } finally {
            synchronized (lifecycle) {
                if (stopReason != null) reason = stopReason;
                stopping = true;
            }
            finishRun(reason, error);
        }
    }

    private void connectAndExecute() throws Exception {
        log("[auth] login HTTP ke API AQW untuk " + usernameInit + "...");
        AqwApi.LoginRequest request = new AqwApi.LoginRequest(usernameInit, password);
        loginRequest = request;
        AqwApi.AuthResult auth;
        try {
            if (stopping) return;
            auth = request.execute();
        } finally {
            loginRequest = null;
        }
        if (stopping) return;
        username = auth.username;

        AqwApi.ServerInfo chosen = null;
        if (autoServerHop && !triedServers.isEmpty()) {
            int bestCount = Integer.MAX_VALUE;
            for (AqwApi.ServerInfo s : auth.servers) {
                if (s.online && !s.member && !s.muted && s.count < s.max
                        && !triedServers.contains(s.name.toLowerCase(Locale.ROOT)) && s.count < bestCount) {
                    bestCount = s.count;
                    chosen = s;
                }
            }
            if (chosen == null) {
                for (AqwApi.ServerInfo s : auth.servers) {
                    if (s.online && !s.member && s.count < s.max
                            && !triedServers.contains(s.name.toLowerCase(Locale.ROOT)) && s.count < bestCount) {
                        bestCount = s.count;
                        chosen = s;
                    }
                }
            }
            if (chosen == null) triedServers.clear();
            else log("[watchdog] server-hop → " + chosen.name + " (" + chosen.count + " online)");
        }
        if (chosen == null) {
            for (AqwApi.ServerInfo s : auth.servers) {
                if (s.name.equalsIgnoreCase(preferredServer)) { chosen = s; break; }
            }
        }
        if (chosen == null) {
            for (AqwApi.ServerInfo s : auth.servers) { if (s.online) { chosen = s; break; } }
        }
        if (chosen == null) chosen = new AqwApi.ServerInfo("Artix", "sock7.aq.com", 5588, 0, 1500, true);
        activeServerName = chosen.name;
        lastProgressAt = SystemClock.elapsedRealtime();

        final SmartFoxClient[] ref = new SmartFoxClient[1];
        SmartFoxClient c = new SmartFoxClient(chosen.ip, chosen.port, new SmartFoxClient.Listener() {
            @Override public void onApiOk() {}
            @Override public void onRndK() {}
            @Override public void onApiKo() {}
            @Override public void onTx(String packet) {
                if (client == ref[0] && !stopping && packetSniffer) {
                    String cmdName = "sys";
                    if (packet != null && packet.startsWith("%xt%")) {
                        String[] parts = packet.split("%");
                        if (parts.length > 3) cmdName = parts[3];
                    }
                    capturePacket("TX", "xt", cmdName, packet);
                }
            }
            @Override public void onJoinOk(int rid) {
                synchronized (BotSession.this) {
                    if (client == ref[0] && !stopping && currentArea.isEmpty()) roomId = rid;
                }
            }
            @Override public void onXt(String cmd, String rid, String[] args, String raw) {
                synchronized (BotSession.this) {
                    if (client == ref[0] && !stopping && packetSniffer) capturePacket("RX", "xt", cmd, raw);
                    if (client == ref[0] && !stopping && sessionReady && validRoom(rid)) handleXt(cmd, args);
                }
            }
            @Override public void onJson(JSONObject json) {
                synchronized (BotSession.this) {
                    if (client == ref[0] && !stopping && packetSniffer) {
                        JSONObject pl = SmartFoxClient.payload(json);
                        String jCmd = pl != null ? pl.optString("cmd", "json") : "json";
                        capturePacket("RX", "json", jCmd, json.toString());
                    }
                    if (client == ref[0] && !stopping) handleJson(json);
                }
            }
            @Override public void onError(Exception e) {
                synchronized (BotSession.this) {
                    if (client == ref[0] && !stopping) log("[socket-err] " + e.getMessage());
                }
            }
            @Override public void onClose(boolean byCaller) {
                synchronized (BotSession.this) {
                    if (client == ref[0]) clearRequests();
                }
            }
        });
        ref[0] = c;
        synchronized (this) {
            if (stopping) { c.destroy(); return; }
            this.client = c;
            sessionReady = false;
            bankLoaded = false;
            bank = new JSONArray();
            currentMap = "";
            currentArea = "";
            currentCell = "Enter";
            roomId = 1;
            confirmedInventoryQty.clear();
            pendingDrops.clear();
            questStrings.clear();
            userDataLoaded = false;
            activeTurnInQuestId = null;
            logoutWarnings = 0;
            inCombat = false;
            playerDead = false;
            lastTferAt = 0;
            skillLastUsed.clear();
            selfAuras.clear();
            targetAuras.clear();
            holdingReason = "";
            roomPlayers.clear();
            lastPotionAt = 0;
            lastBoostAttempt.clear();
            synchronized (roomMonsters) { roomMonsters.clear(); }
        }

        try {
            log("[net] connecting " + chosen.name + " (" + chosen.ip + ":" + chosen.port + ")...");
            c.connect();
            userIdAqw = c.authenticate(auth.username, auth.token, auth.userId);
            int joinedRoom = c.firstJoin();
            synchronized (this) {
                if (currentArea.isEmpty()) roomId = joinedRoom;
            }
            CompletableFuture<Void> initialInventory = beginInventoryRequest(c);
            if (!waitForSnapshot(c, initialInventory, "inventory awal", 10, false)) throw new java.io.IOException("Inventory awal belum diterima.");
            if (stopping) return;
            sessionReady = true;
            c.sendXt("getQuests", roomId);

            // Class equip & auto-enhance
            String activeCls = selectedClass;
            JSONObject equippedEntry = null;
            JSONObject targetEntry = null;
            for (int i = 0; i < inventory.length(); i++) {
                JSONObject it = inventory.optJSONObject(i);
                if (it == null) continue;
                boolean isCls = "Class".equals(it.optString("type")) || "ar".equalsIgnoreCase(it.optString("slot"));
                if (!isCls) continue;
                if (it.optBoolean("equipped")) equippedEntry = it;
                if (!selectedClass.isEmpty() && it.optString("name").equalsIgnoreCase(selectedClass)) {
                    targetEntry = it;
                }
            }
            JSONObject chosenCls = targetEntry != null ? targetEntry : equippedEntry;
            if (chosenCls != null) {
                activeCls = chosenCls.optString("name", activeCls);
                activeClassCp = chosenCls.optLong("quantity", 0L);
                if (targetEntry != null && !targetEntry.optBoolean("equipped")) {
                    c.sendXt("equipItem", roomId, targetEntry.optString("item_id"));
                    log("[class] equip " + activeCls);
                    for (int i = 0; i < inventory.length(); i++) {
                        JSONObject it = inventory.optJSONObject(i);
                        if (it != null && ("Class".equals(it.optString("type")) || "ar".equalsIgnoreCase(it.optString("slot")))) {
                            try { it.put("equipped", it == targetEntry); } catch (Exception ignored) {}
                        }
                    }
                    persistCharacter();
                    sleepSafe(500);
                }
            }
            activeClassName = activeCls;
            classProfile = ClassProfiles.getClassProfile(activeCls);
            updateSummary(1, "Memulai script...", "running");
            log("[class] profile=" + classProfile.label + " | mode=" + combatMode);
            if (autoEnhance && !stopping) runAutoEnhance(c);
            if (autoBankAc && !stopping) autoBankAcItems();
            if (!stopping) c.sendXtChecked("loadHouseInventory", roomId);
            if (!stopping) ensureActiveBoosts(c, null, null);

            if (isAkiwekScript()) {
                executeAkiwekScript(c);
            } else {
                executeCommands(c);
            }
        } finally {
            c.destroy();
            synchronized (this) {
                if (client == c) {
                    client = null;
                    sessionReady = false;
                    clearRequests();
                }
            }
        }
    }

    private boolean validRoom(String rid) {
        return "-1".equals(rid) || "0".equals(rid) || String.valueOf(roomId).equals(rid);
    }

    private void clearRequests() {
        java.io.IOException closed = new java.io.IOException("Socket terputus.");
        CompletableFuture<Void> inv = invRequest.getAndSet(null);
        if (inv != null) inv.completeExceptionally(closed);
        CompletableFuture<Void> bank = bankRequest.getAndSet(null);
        if (bank != null) bank.completeExceptionally(closed);
        CompletableFuture<Void> houseReq = houseRequest.getAndSet(null);
        if (houseReq != null) houseReq.completeExceptionally(closed);
        CompletableFuture<JSONObject> shop = shopRequest.getAndSet(null);
        if (shop != null) shop.completeExceptionally(closed);
        CompletableFuture<JSONObject> buy = buyRequest.getAndSet(null);
        if (buy != null) buy.completeExceptionally(closed);
        CompletableFuture<Void> ud = userDataRequest.getAndSet(null);
        if (ud != null) ud.completeExceptionally(closed);
        CompletableFuture<Void> qm = questMetaRequest.getAndSet(null);
        if (qm != null) qm.completeExceptionally(closed);
        CompletableFuture<JSONObject> ti = turnInRequest.getAndSet(null);
        if (ti != null) ti.completeExceptionally(closed);
        resolvePurchaseDecision("", false);
        CompletableFuture<Void> move = moveRequest;
        moveRequest = null;
        if (move != null) move.completeExceptionally(closed);
    }

    private void handleXt(String cmd, String[] args) {
        if ("server".equals(cmd)) {
            String msg = joinArgs(args);
            log("[srv] " + msg);
            String lower = msg.toLowerCase(Locale.ROOT);
            long now = System.currentTimeMillis();
            if (lower.contains("boost") && (lower.contains("received") || lower.contains("activated") || lower.contains("now active"))) {
                long durMs = parseBoostDurationMs(lower);
                if (lower.contains("xp") || lower.contains("exp") || lower.contains("experience")) {
                    boostXpUntil = Math.max(boostXpUntil, now) + durMs;
                } else if (lower.contains("gold")) {
                    boostGoldUntil = Math.max(boostGoldUntil, now) + durMs;
                } else if (lower.contains("rep")) {
                    boostRepUntil = Math.max(boostRepUntil, now) + durMs;
                } else if (lower.contains("class") || lower.contains("cp")) {
                    boostCpUntil = Math.max(boostCpUntil, now) + durMs;
                }
            } else if (lower.contains("boost") && (lower.contains("faded") || lower.contains("expired") || lower.contains("worn off"))) {
                if (lower.contains("xp") || lower.contains("exp") || lower.contains("experience")) boostXpUntil = 0;
                else if (lower.contains("gold")) boostGoldUntil = 0;
                else if (lower.contains("rep")) boostRepUntil = 0;
                else if (lower.contains("class") || lower.contains("cp")) boostCpUntil = 0;
            }
            return;
        }
        if ("uotls".equals(cmd) && args.length >= 2) {
            String pName = args[0] == null ? "" : args[0].trim();
            String props = args[1] == null ? "" : args[1];
            if (!pName.isEmpty() && username != null && pName.equalsIgnoreCase(username)) {
                if (antiAfk && props.contains("afk:true")) {
                    SmartFoxClient active = client;
                    if (active != null && active.isConnected()) active.sendXtChecked("afk", 1, "false");
                    log("[anti-afk] status AFK dibatalkan otomatis");
                }
            } else if (!pName.isEmpty()) {
                if (props.contains("strFrame:") || props.contains("tx:") || props.contains("afk:")) {
                    roomPlayers.add(pName.toLowerCase(Locale.ROOT));
                    checkSafeRoomEvade(client);
                }
            }
            return;
        }
        if ("exitArea".equals(cmd)) {
            if (args.length >= 2 && args[1] != null && !args[1].trim().isEmpty()) {
                roomPlayers.remove(args[1].trim().toLowerCase(Locale.ROOT));
            }
            return;
        }
        if ("warning".equals(cmd) || "notify".equals(cmd)) {
            String msg = joinArgs(args);
            log("[warn] " + msg);
            if (activeTurnInQuestId != null && msg.toLowerCase(Locale.ROOT).matches(".*(quest|turn-?in|complete|requirement|one.?time|inventory full|failed).*")) {
                CompletableFuture<JSONObject> ti = turnInRequest.getAndSet(null);
                if (ti != null) {
                    try {
                        ti.complete(new JSONObject().put("ok", false).put("questId", activeTurnInQuestId).put("message", msg));
                    } catch (Exception ignored) {}
                }
            }
            return;
        }
        if ("logoutWarning".equals(cmd)) {
            logoutWarnings++;
            String detail = joinArgs(args);
            log("[warn] logoutWarning #" + logoutWarnings + (detail.isEmpty() ? "" : " (" + detail + ")"));
            return;
        }
        if ("ccqr".equals(cmd)) {
            questsDone++;
            lastProgressAt = SystemClock.elapsedRealtime();
            String qid = args.length > 1 ? args[1] : (args.length > 0 ? args[0] : "");
            if (!qid.isEmpty()) {
                JSONObject qm = questMeta.get(qid);
                if (qm != null) { try { qm.remove("status"); } catch (Exception ignored) {} }
            }
            log("[quest] quest selesai (total=" + questsDone + ")");
            CompletableFuture<JSONObject> ti = turnInRequest.getAndSet(null);
            if (ti != null) {
                try { ti.complete(new JSONObject().put("ok", true).put("questId", qid)); } catch (Exception ignored) {}
            }
            return;
        }
        if ("dropItem".equals(cmd) && args.length > 0 && args[0].matches("[1-9][0-9]*")) {
            if ("all".equals(dropMode) && ConditionEngine.parseDropList(dropBlacklist).isEmpty()) requestDrop(args[0], null);
            return;
        }
        if ("addGoldExp".equals(cmd) && args.length >= 2) {
            long g = parseLong(args[0]), e = parseLong(args[1]);
            long r = args.length > 2 ? parseLong(args[2]) : 0;
            String f = args.length > 3 ? args[3] : targetFaction;
            long cp = args.length > 4 ? parseLong(args[4]) : 0;
            applyGoldExpReward(g, e, cp, r, f);
        }
    }

    private void applyGoldExpReward(long g, long e, long cp, long r, String factionName) {
        if (g > 0) {
            sessionGold += g;
            if (goldKnown) gold += g;
        }
        if (e > 0) {
            sessionExp += e;
            if (playerExp != null) playerExp += e;
        }
        boolean classChanged = false;
        if (cp > 0) {
            JSONObject eq = null;
            JSONObject named = null;
            synchronized (this) {
                for (int i = 0; i < inventory.length(); i++) {
                    JSONObject it = inventory.optJSONObject(i);
                    if (it == null) continue;
                    boolean isCls = "Class".equalsIgnoreCase(it.optString("type")) || "ar".equalsIgnoreCase(it.optString("slot"));
                    if (!isCls) continue;
                    if (it.optBoolean("equipped") && eq == null) eq = it;
                    if (!activeClassName.isEmpty() && it.optString("name").equalsIgnoreCase(activeClassName) && named == null) named = it;
                }
                JSONObject targetCls = eq != null ? eq : named;
                String clsName = targetCls != null ? targetCls.optString("name", activeClassName) : (activeClassName.isEmpty() ? "Class" : activeClassName);
                long curCp = targetCls != null ? targetCls.optLong("quantity", activeClassCp) : activeClassCp;
                int prevRank = ConditionEngine.normalizeClassProgress(clsName, curCp, true, 0L).optInt("rank", 1);
                long nextCp = Math.min(ConditionEngine.CLASS_MAX_CP, curCp + cp);
                if (targetCls != null) {
                    try { targetCls.put("quantity", nextCp); } catch (Exception ignored) {}
                }
                activeClassCp = nextCp;
                String clsKey = ConditionEngine.itemKey(clsName);
                classGainedCp.put(clsKey, classGainedCp.getOrDefault(clsKey, 0L) + cp);
                classChanged = true;
                int newRank = ConditionEngine.normalizeClassProgress(clsName, nextCp, true, 0L).optInt("rank", 1);
                if (newRank > prevRank) log("[class] " + clsName + " naik ke Rank " + newRank + "!");
            }
        }
        boolean repChanged = false;
        if (r > 0 && factionName != null && !factionName.isEmpty()) {
            recordRepGain(factionName, r);
            repChanged = true;
        }
        if ((g > 0 && goldKnown) || (e > 0 && playerExp != null) || classChanged || repChanged) {
            if (sessionReady) persistCharacter();
        }
        if (g > 0 || e > 0 || cp > 0 || r > 0) {
            lastProgressAt = SystemClock.elapsedRealtime();
            emitLiveSummaryThrottled(true);
            StringBuilder sb = new StringBuilder("[reward]");
            if (g > 0) sb.append(" +").append(g).append(" gold");
            if (e > 0) sb.append(" +").append(e).append(" exp");
            if (cp > 0) sb.append(" +").append(cp).append(" cp");
            if (r > 0 && factionName != null && !factionName.isEmpty()) sb.append(" +").append(r).append(" rep (").append(factionName).append(")");
            log(sb.toString());
        }
    }

    private void emitLiveSummaryThrottled(boolean force) {
        if (stopping) return;
        long now = SystemClock.elapsedRealtime();
        if (!force && now - lastLiveSummaryEmitAt < 250L) return;
        lastLiveSummaryEmitAt = now;
        updateSummary(summary.optInt("step", 1), summary.optString("stage", "running"), "running");
    }

    private void handleJson(JSONObject json) {
        JSONObject obj = SmartFoxClient.payload(json);
        if (obj == null) return;
        String cmd = obj.optString("cmd", "");
        boolean inventorySnapshot = AqwApi.isInventorySnapshot(obj, userIdAqw);
        JSONArray bankSnapshot = AqwApi.bankItems(obj);
        boolean userData = "initUserData".equals(cmd) || "retrieveUserData".equals(cmd);
        JSONObject envelope = json.optJSONObject("b");
        if (!inventorySnapshot && bankSnapshot == null && !userData && envelope != null && envelope.has("r")
                && !"moveToArea".equals(cmd) && !validRoom(envelope.optString("r"))) return;
        if (userData) {
            JSONObject data = obj.optJSONObject("data");
            if (data == null) data = obj;
            boolean own = AqwApi.isOwnUserData(data, username, userIdAqw) || AqwApi.isOwnUserData(obj, username, userIdAqw)
                || (!data.has("strUsername") && !data.has("UserID") && !data.has("userId"));
            if (own) {
                boolean hasQ = false;
                for (Iterator<String> keys = data.keys(); keys.hasNext();) {
                    String k = keys.next();
                    if (k.matches("strQuests\\d*") && data.opt(k) instanceof String) {
                        questStrings.put(k, data.optString(k));
                        hasQ = true;
                    } else if (k.matches("i[dwmaq]\\d+")) {
                        achievements.put(k, data.optLong(k, 0L) & 0xFFFFFFFFL);
                    }
                }
                if (hasQ) userDataLoaded = true;
                long nowMs = System.currentTimeMillis();
                if (data.has("iBoostXP")) { boostXpSec = Math.max(0L, data.optLong("iBoostXP", 0L)); boostXpUntil = boostXpSec > 0 ? nowMs + boostXpSec * 1000L : 0L; }
                if (data.has("iBoostG")) { boostGoldSec = Math.max(0L, data.optLong("iBoostG", 0L)); boostGoldUntil = boostGoldSec > 0 ? nowMs + boostGoldSec * 1000L : 0L; }
                if (data.has("iBoostRep")) { boostRepSec = Math.max(0L, data.optLong("iBoostRep", 0L)); boostRepUntil = boostRepSec > 0 ? nowMs + boostRepSec * 1000L : 0L; }
                if (data.has("iBoostCP")) { boostCpSec = Math.max(0L, data.optLong("iBoostCP", 0L)); boostCpUntil = boostCpSec > 0 ? nowMs + boostCpSec * 1000L : 0L; }
                if (data.has("iHouseSlots")) houseSlots = Math.max(5, data.optInt("iHouseSlots", houseSlots));
                applyLevelExp(data);
                boolean balChanged = updateBalances(data);
                if (balChanged && sessionReady) persistCharacter();
                CompletableFuture<Void> ud = userDataRequest.getAndSet(null);
                if (ud != null) ud.complete(null);
            }
            return;
        }
        if ("updateQuest".equals(cmd)) {
            int slot = obj.optInt("iIndex", -1);
            int val = obj.optInt("iValue", -1);
            if (slot >= 0 && val >= 0) {
                ConditionEngine.updateQuestSlotValue(questStrings, slot, val);
                userDataLoaded = true;
                log("[quest] progres update slot=" + slot + " nilai=" + val);
            }
            return;
        }
        if ("addGoldExp".equals(cmd)) {
            long g = obj.optLong("intGold", obj.optLong("iGold", 0));
            long e = obj.optLong("intExp", obj.optLong("iExp", 0));
            long cp = obj.optLong("iCP", 0);
            long r = obj.optLong("iRep", 0);
            String facName = obj.optString("sFaction", "").trim();
            if (facName.isEmpty() && obj.has("FactionID")) {
                String fid = obj.optString("FactionID", "");
                for (int i = 0; i < reputation.length(); i++) {
                    JSONObject f = reputation.optJSONObject(i);
                    if (f != null && fid.equals(f.optString("faction_id", ""))) {
                        facName = f.optString("name", "");
                        break;
                    }
                }
            }
            if (facName.isEmpty() && r > 0) facName = targetFaction;
            applyGoldExpReward(g, e, cp, r, facName);
            return;
        }
        if ("levelUp".equals(cmd) || "balance".equals(cmd)) {
            applyLevelExp(obj);
            if (sessionReady) persistCharacter();
            emitLiveSummaryThrottled(true);
            return;
        }
        if ("equipItem".equals(cmd) || "updateClass".equals(cmd)) {
            String uid = obj.optString("uid", "");
            String itemId = obj.optString("ItemID", "");
            boolean isSelf = uid.isEmpty() || userIdAqw.isEmpty() || uid.equals(userIdAqw);
            if (isSelf && !itemId.isEmpty()) {
                synchronized (this) {
                    JSONObject matched = null;
                    for (int i = 0; i < inventory.length(); i++) {
                        JSONObject it = inventory.optJSONObject(i);
                        if (it != null && ("Class".equalsIgnoreCase(it.optString("type")) || "ar".equalsIgnoreCase(it.optString("slot")))
                                && itemId.equals(it.optString("item_id"))) {
                            matched = it;
                            break;
                        }
                    }
                    if (matched != null) {
                        for (int i = 0; i < inventory.length(); i++) {
                            JSONObject it = inventory.optJSONObject(i);
                            if (it != null && ("Class".equalsIgnoreCase(it.optString("type")) || "ar".equalsIgnoreCase(it.optString("slot")))) {
                                try { it.put("equipped", it == matched); } catch (Exception ignored) {}
                            }
                        }
                        activeClassName = matched.optString("name", activeClassName);
                        activeClassCp = matched.optLong("quantity", 0L);
                        classProfile = ClassProfiles.getClassProfile(activeClassName);
                    }
                }
                if (sessionReady) persistCharacter();
                emitLiveSummaryThrottled(true);
            }
            return;
        }
        if ("getQuests".equals(cmd) && obj.opt("quests") != null) {
            Object qp = obj.opt("quests");
            if (qp instanceof JSONArray) {
                JSONArray qa = (JSONArray) qp;
                for (int i = 0; i < qa.length(); i++) saveQuestMeta(qa.optJSONObject(i), "");
            } else if (qp instanceof JSONObject) {
                JSONObject qm = (JSONObject) qp;
                for (Iterator<String> keys = qm.keys(); keys.hasNext();) {
                    String k = keys.next();
                    saveQuestMeta(qm.optJSONObject(k), k);
                }
            }
            CompletableFuture<Void> qr = questMetaRequest.getAndSet(null);
            if (qr != null) qr.complete(null);
            return;
        }
        if ("buyItem".equals(cmd)) {
            CompletableFuture<JSONObject> br = buyRequest.getAndSet(null);
            if (br != null) br.complete(obj);
            return;
        }
        if ("sellItem".equals(cmd)) {
            boolean ok = obj.optInt("bitSuccess", 1) != 0;
            JSONObject pending = pendingSoldItem;
            pendingSoldItem = null;
            if (ok && pending != null) {
                try {
                    long amt = obj.optLong("intAmount", pending.optLong("gold", 0L));
                    pending.put("gold", amt).put("sold_at", PanelDb.nowIso());
                    JSONArray nextSold = new JSONArray();
                    nextSold.put(pending);
                    for (int i = 0; i < Math.min(soldItems.length(), 199); i++) nextSold.put(soldItems.opt(i));
                    soldItems = nextSold;
                    persistCharacter();
                    log("[sell] terjual: " + pending.optString("name") + " (+" + amt + " Gold)");
                } catch (Exception ignored) {}
            }
            return;
        }
        if ("loadHouseInventory".equals(cmd)) {
            JSONArray rawHouse = obj.optJSONArray("items");
            JSONArray normHouse = new JSONArray();
            if (rawHouse != null) {
                for (int i = 0; i < rawHouse.length(); i++) {
                    JSONObject it = rawHouse.optJSONObject(i);
                    if (it != null) normHouse.put(normalizeItem(it, i));
                }
            }
            house = normHouse;
            if (obj.has("iHouseSlots")) houseSlots = Math.max(5, obj.optInt("iHouseSlots", houseSlots));
            persistCharacter();
            log("[house] loaded " + house.length() + "/" + houseSlots + " item House");
            CompletableFuture<Void> hr = houseRequest.getAndSet(null);
            if (hr != null) hr.complete(null);
            return;
        }

        if (inventorySnapshot) {
            CompletableFuture<Void> awaiting = invRequest.get();
            if (awaiting == null || !client.frameAfter(inventoryAfterBatch)) return;
            JSONArray rawItems = AqwApi.itemArray(obj, "items");
            boolean hadClass = ConditionEngine.hasClass(inventory, bank, targetClassUnlock);
            JSONArray normInv = new JSONArray();
            for (int i = 0; i < rawItems.length(); i++) {
                JSONObject raw = rawItems.optJSONObject(i);
                if (raw != null && raw.optInt("bTemp", raw.optInt("bTempItem", 0)) == 0) normInv.put(normalizeItem(raw, i));
            }
            confirmedInventoryQty.clear();
            JSONArray temp = obj.optJSONArray("tempItems");
            JSONObject tempById = obj.optJSONObject("tempItems");
            if (temp != null || tempById != null || !sessionReady) tempInventory.clear();
            if (tempById != null) {
                for (Iterator<String> keys = tempById.keys(); keys.hasNext();) applyTempSnapshot(tempById.optJSONObject(keys.next()));
            }
            if (temp != null) for (int i = 0; i < temp.length(); i++) applyTempSnapshot(temp.optJSONObject(i));
            for (int i = 0; i < rawItems.length(); i++) {
                JSONObject raw = rawItems.optJSONObject(i);
                if (raw != null && raw.optInt("bTemp", raw.optInt("bTempItem", 0)) != 0) applyTempSnapshot(raw);
            }
            synchronized (this) {
                inventory = normInv;
                JSONObject activeCls = ConditionEngine.pickActiveClass(normInv, activeClassName, classGainedCp);
                if (activeCls != null) {
                    activeClassName = activeCls.optString("name", activeClassName);
                    activeClassCp = activeCls.optLong("cp", activeClassCp);
                }
                updateBalances(obj);
                applyLevelExp(obj);
                if (obj.has("iBagSlots")) bagSlots = Math.max(10, obj.optInt("iBagSlots", bagSlots));
                if (obj.has("iBankSlots")) bankSlots = Math.max(10, obj.optInt("iBankSlots", bankSlots));
                JSONArray rawFac = obj.optJSONArray("factions");
                if (rawFac != null) {
                    JSONArray normFac = new JSONArray();
                    for (int i = 0; i < rawFac.length(); i++) normFac.put(normalizeFaction(rawFac.optJSONObject(i)));
                    reputation = normFac;
                }
            }
            persistCharacter();
            checkWarnings();
            log("[inv] loaded " + inventory.length() + "/" + bagSlots + " items, " + reputation.length() + " factions");
            if (!targetFaction.isEmpty()) {
                int rank = ConditionEngine.getFactionRank(reputation, targetFaction);
                if (rank >= 10) {
                    Notifier.enqueueEvent(db, userId, "rank10", "Rank 10 Tercapai: " + targetFaction, username + " sudah Rank 10 " + targetFaction + "!", botLabel, botId);
                    stop(targetFaction + " sudah mencapai Rank 10!");
                }
            }
            invRequest.compareAndSet(awaiting, null);
            awaiting.complete(null);
            if (sessionReady && !hadClass) checkClassUnlock(inventory);
            checkStopItem();
            return;
        }
        if (bankSnapshot != null) {
            CompletableFuture<Void> awaiting = bankRequest.get();
            if (awaiting == null || !client.frameAfter(bankAfterBatch)) return;
            JSONArray norm = new JSONArray();
            for (int i = 0; i < bankSnapshot.length(); i++) {
                JSONObject item = bankSnapshot.optJSONObject(i);
                if (item != null) norm.put(normalizeItem(item, i));
            }
            bank = norm;
            bankLoaded = true;
            persistCharacter();
            log("[bank] loaded " + bank.length() + " item dari Bank");
            bankRequest.compareAndSet(awaiting, null);
            awaiting.complete(null);
            return;
        }
        if ("loadShop".equals(cmd) && obj.optJSONObject("shopinfo") != null) {
            JSONObject info = obj.optJSONObject("shopinfo");
            this.lastShopInfo = info;
            CompletableFuture<JSONObject> awaiting = shopRequest.get();
            if (awaiting != null && client.frameAfter(shopAfterBatch) && info.optInt("ShopID", 0) == requestedShop && info.optJSONArray("items") != null) awaiting.complete(info);
            return;
        }
        if ("moveToArea".equals(cmd)) {
            String area = ConditionEngine.itemKey(obj.optString("areaName"));
            int areaId = obj.optInt("areaId", 0);
            CompletableFuture<Void> awaiting = moveRequest;
            if (areaId <= 0 || area.isEmpty()) return;
            if (awaiting != null && (!client.frameAfter(moveAfterBatch) || !matchesArea(area, requestedMap))) return;
            if (awaiting == null && !currentArea.isEmpty() && !area.equals(currentArea)) return;
            if (!area.equals(currentArea)) pendingDrops.clear();
            roomId = areaId;
            currentArea = area;
            currentMap = baseMap(area);
            currentCell = "Enter";
            inCombat = false;
            selfAuras.clear();
            targetAuras.clear();
            holdingReason = "";
            roomPlayers.clear();
            JSONArray uoBranch = obj.optJSONArray("uoBranch");
            if (uoBranch != null) {
                for (int i = 0; i < uoBranch.length(); i++) {
                    JSONObject ub = uoBranch.optJSONObject(i);
                    if (ub == null) continue;
                    String uName = ub.optString("strUsername", ub.optString("uoName", "")).trim();
                    if (!uName.isEmpty() && (username == null || !uName.equalsIgnoreCase(username))) {
                        roomPlayers.add(uName.toLowerCase(Locale.ROOT));
                    }
                }
            }
            Map<String, String> defs = new HashMap<>();
            JSONArray mondef = obj.optJSONArray("mondef");
            if (mondef != null) {
                for (int i = 0; i < mondef.length(); i++) {
                    JSONObject md = mondef.optJSONObject(i);
                    if (md != null) defs.put(md.optString("MonID"), md.optString("strMonName"));
                }
            }
            Map<String, JSONObject> branch = new HashMap<>();
            JSONArray monBranch = obj.optJSONArray("monBranch");
            if (monBranch != null) {
                for (int i = 0; i < monBranch.length(); i++) {
                    JSONObject mb = monBranch.optJSONObject(i);
                    if (mb != null) branch.put(mb.optString("MonMapID"), mb);
                }
            }
            synchronized (roomMonsters) {
                roomMonsters.clear();
                JSONArray monmap = obj.optJSONArray("monmap");
                if (monmap != null) {
                    for (int i = 0; i < monmap.length(); i++) {
                        JSONObject mm = monmap.optJSONObject(i);
                        if (mm == null) continue;
                        Mob m = new Mob();
                        m.monId = mm.optString("MonID", "0");
                        m.monMapId = mm.optString("MonMapID");
                        m.name = defs.getOrDefault(mm.optString("MonID"), "Monster #" + m.monMapId);
                        JSONObject br = branch.get(m.monMapId);
                        m.frame = br != null ? br.optString("strFrame", mm.optString("strFrame", "Enter")) : mm.optString("strFrame", "Enter");
                        m.hpMax = br != null ? br.optInt("intHPMax", br.optInt("intHP", 1000)) : 1000;
                        m.hp = br != null ? br.optInt("intHP", m.hpMax) : m.hpMax;
                        m.state = br != null ? br.optInt("intState", 1) : 1;
                        roomMonsters.add(m);
                    }
                }
            }
            log("[map] masuk " + obj.optString("areaName", currentMap) + " (roomId=" + roomId + ", mobs=" + roomMonsters.size() + ", players=" + roomPlayers.size() + ")");
            checkSafeRoomEvade(client);
            if (awaiting != null) {
                lastProgressAt = SystemClock.elapsedRealtime();
                awaiting.complete(null);
            }
            return;
        }
        if (!sessionReady) return;
        if ("dropItem".equals(cmd) && obj.optJSONObject("items") != null) {
            JSONObject items = obj.optJSONObject("items");
            Iterator<String> it = items.keys();
            while (it.hasNext()) {
                String key = it.next();
                JSONObject offer = items.optJSONObject(key);
                if (offer == null) continue;
                String id = offer.optString("ItemID", key);
                if (!id.matches("[1-9][0-9]*")) continue;
                String name = offer.optString("sName");
                ConditionEngine.DropDecision decision = ConditionEngine.decideDropAction(name, dropMode, dropWhitelist, dropBlacklist, scriptNeededItems, stopItem);
                if (!decision.accept) {
                    dropsNo++;
                    log("[drop] tolak (" + decision.reason + "): " + name);
                } else {
                    requestDrop(id, offer);
                }
            }
            return;
        }
        if (("addItems".equals(cmd) || "removeItems".equals(cmd)) && obj.optJSONObject("items") != null) {
            boolean adding = "addItems".equals(cmd);
            JSONObject items = obj.optJSONObject("items");
            for (Iterator<String> keys = items.keys(); keys.hasNext();) {
                String key = keys.next();
                JSONObject update = items.optJSONObject(key);
                if (update == null) continue;
                String id = update.optString("ItemID", key);
                PendingDrop pending = adding ? pendingDrops.get(id) : null;
                String offeredName = pending == null || pending.offer == null ? "" : pending.offer.optString("sName");
                String name = update.optString("sName", offeredName);
                String itemKey = ConditionEngine.itemKey(name);
                if (itemKey.isEmpty()) continue;
                boolean temp = update.optInt("bTemp", update.optInt("bTempItem", pending != null && pending.offer != null ? pending.offer.optInt("bTemp", pending.offer.optInt("bTempItem", 0)) : 0)) != 0;
                long previous = temp ? ConditionEngine.getTempQty(tempInventory, name)
                    : ConditionEngine.getScopedQty(inventory, bank, tempInventory, confirmedInventoryQty, name, "inv");
                int qty = Math.max(0, update.optInt("iQty", 0));
                int absolute = update.optInt("iQtyNow", -1);
                int next = absolute >= 0 ? absolute : (int) Math.min(Integer.MAX_VALUE, Math.max(0, previous + (adding ? qty : -qty)));
                if (temp) {
                    if (next > 0) tempInventory.put(itemKey, next);
                    else tempInventory.remove(itemKey);
                } else {
                    confirmedInventoryQty.put(itemKey, next);
                }
                if (next != previous) lastProgressAt = SystemClock.elapsedRealtime();
                if (pending == null || !client.frameAfter(pending.afterBatch) || (!offeredName.isEmpty() && !itemKey.equals(ConditionEngine.itemKey(offeredName)))) continue;
                if (!pendingDrops.remove(id, pending) || SystemClock.elapsedRealtime() - pending.requestedAt > 15000) continue;
                int gained = qty > 0 ? qty : (int) Math.max(0, next - previous);
                if (gained <= 0) continue;
                dropsOk++;
                recordItemGain(name, gained, id);
                log("[drop] diterima: " + name + " ×" + gained);
                if (pending.offer != null && (pending.offer.optInt("bCoins", 0) != 0 || pending.offer.optInt("iRty", 0) >= 30)) {
                    Notifier.enqueueEvent(db, userId, "rare_drop", "Drop Didapat: " + name, username + " mendapatkan " + name + " ×" + gained, botLabel, botId);
                }
            }
            persistCharacter();
            if (adding) checkStopItem();
            if (!stopping) beginInventoryRequest(client);
            return;
        }
        if ("ccqr".equals(cmd)) {
            String qid = obj.optString("QuestID", "");
            boolean ok = !obj.has("bSuccess") || (obj.optInt("bSuccess", 1) != 0 && obj.optBoolean("bSuccess", true));
            String msg = obj.optString("msg", obj.optString("sMsg", ""));
            if (!ok) {
                log("[quest] turn-in gagal #" + (qid.isEmpty() ? "?" : qid) + ": " + (msg.isEmpty() ? "ditolak server" : msg));
                CompletableFuture<JSONObject> ti = turnInRequest.getAndSet(null);
                if (ti != null) {
                    try { ti.complete(new JSONObject().put("ok", false).put("questId", qid).put("message", msg.isEmpty() ? "Turn-in ditolak server." : msg)); } catch (Exception ignored) {}
                }
                return;
            }
            questsDone++;
            lastProgressAt = SystemClock.elapsedRealtime();
            if (!qid.isEmpty()) {
                JSONObject qm = questMeta.get(qid);
                if (qm != null) { try { qm.remove("status"); } catch (Exception ignored) {} }
            }
            long g = obj.optLong("iGold", 0), e = obj.optLong("iExp", 0), r = obj.optLong("iRep", 0);
            String fac = obj.optString("sFactionName", targetFaction);
            applyGoldExpReward(g, e, 0, r, fac);
            if (g == 0 && e == 0 && r == 0) emitLiveSummaryThrottled(true);
            log("[quest] turn-in sukses! #" + (qid.isEmpty() ? "?" : qid) + " (+" + r + " rep, +" + g + " gold, +" + e + " exp)");
            CompletableFuture<JSONObject> ti = turnInRequest.getAndSet(null);
            if (ti != null) {
                try { ti.complete(new JSONObject().put("ok", true).put("questId", qid)); } catch (Exception ignored) {}
            }
            return;
        }
        if ("acceptQuest".equals(cmd)) {
            String qid = obj.optString("QuestID", "");
            boolean ok = !obj.has("bSuccess") || (obj.optInt("bSuccess", 1) != 0 && obj.optBoolean("bSuccess", true));
            if (ok && !qid.isEmpty()) {
                JSONObject qm = questMeta.get(qid);
                if (qm != null) { try { if (!"c".equalsIgnoreCase(qm.optString("status"))) qm.put("status", "a"); } catch (Exception ignored) {} }
            }
            log("[quest] accept #" + (qid.isEmpty() ? "?" : qid) + " -> " + (ok ? "OK" : obj.optString("sMsg", "gagal")));
            return;
        }
        if ("ct".equals(cmd)) {
            JSONObject ms = obj.optJSONObject("m");
            if (ms != null) {
                boolean anyKilled = false;
                boolean anyDamaged = false;
                synchronized (roomMonsters) {
                    Iterator<String> keys = ms.keys();
                    while (keys.hasNext()) {
                        String mid = keys.next();
                        JSONObject st = ms.optJSONObject(mid);
                        if (st == null) continue;
                        for (Mob m : roomMonsters) {
                            if (!m.monMapId.equals(mid)) continue;
                            int prev = m.state;
                            int prevHp = m.hp;
                            if (st.has("intHP")) m.hp = Math.max(0, st.optInt("intHP", m.hp));
                            if (st.has("intHPMax")) m.hpMax = Math.max(1, st.optInt("intHPMax", m.hpMax));
                            if (st.has("intState")) m.state = st.optInt("intState", m.state);
                            if (activeTarget != null && mid.equals(activeTarget.optString("id"))) {
                                try { activeTarget.put("hp", m.hp).put("hp_max", m.hpMax); } catch (Exception ignored) {}
                                if (m.hp < prevHp) anyDamaged = true;
                            }
                            if (prev != 0 && (m.state == 0 || m.hp <= 0)) {
                                m.state = 0; m.hp = 0; kills++;
                                anyKilled = true;
                                lastProgressAt = SystemClock.elapsedRealtime();
                                log("[kill] " + m.name + " mati! (total kill=" + kills + ")");
                            }
                        }
                    }
                }
                if (anyKilled) emitLiveSummaryThrottled(true);
                else if (anyDamaged) emitLiveSummaryThrottled(false);
            }
            JSONObject ps = obj.optJSONObject("p");
            if (ps != null) {
                JSONObject me = ps.optJSONObject(username.toLowerCase(Locale.ROOT));
                if (me == null) me = ps.optJSONObject(username);
                if (me != null) {
                    if (me.has("intHP")) playerHp = me.optInt("intHP", playerHp);
                    if (me.has("intHPMax")) playerMaxHp = me.optInt("intHPMax", playerMaxHp);
                    if (me.has("intMP")) playerMp = me.optInt("intMP", playerMp);
                    if (me.has("intMPMax")) playerMaxMp = me.optInt("intMPMax", playerMaxMp);
                    if (me.has("intState")) {
                        int st = me.optInt("intState", 1);
                        inCombat = st == 2;
                        if (st == 0 && !playerDead) { playerDead = true; deaths++; log("[death] karakter mati — menunggu respawn..."); }
                        else if (st != 0) playerDead = false;
                    }
                }
            }
            JSONArray auras = obj.optJSONArray("a");
            if (auras != null) {
                long now = System.currentTimeMillis();
                for (int i = 0; i < auras.length(); i++) {
                    JSONObject ae = auras.optJSONObject(i);
                    if (ae == null) continue;
                    String aCmd = ae.optString("cmd", "");
                    String tInf = ae.optString("tInf", "");
                    JSONObject aObj = ae.optJSONObject("aura");
                    if (aObj == null) continue;
                    String aName = aObj.optString("nam", aObj.optString("sName", "")).trim().toLowerCase(Locale.ROOT);
                    if (aName.isEmpty()) continue;
                    Map<String, Long> mapTarget = tInf.startsWith("m:") ? targetAuras : (tInf.startsWith("p:") ? selfAuras : null);
                    if (mapTarget == null) continue;
                    if ("aura-".equals(aCmd) || "aura--".equals(aCmd)) {
                        mapTarget.remove(aName);
                    } else if (aCmd.startsWith("aura+")) {
                        int durSec = Math.max(2, aObj.optInt("dur", 8));
                        mapTarget.put(aName, now + durSec * 1000L);
                    }
                }
            }
        }
    }

    private void requestDrop(String id, JSONObject offer) {
        PendingDrop previous = pendingDrops.get(id);
        if (previous != null && SystemClock.elapsedRealtime() - previous.requestedAt <= 15000) {
            if (previous.offer == null && offer != null) pendingDrops.put(id, new PendingDrop(offer, previous.requestedAt, previous.afterBatch));
            return;
        }
        pendingDrops.entrySet().removeIf(entry -> SystemClock.elapsedRealtime() - entry.getValue().requestedAt > 15000);
        SmartFoxClient active = client;
        if (active == null || pendingDrops.size() >= 1024) return;
        long afterBatch = active.receivedBatch();
        if (active.sendXtChecked("getDrop", roomId, id)) pendingDrops.put(id, new PendingDrop(offer, SystemClock.elapsedRealtime(), afterBatch));
    }

    private void applyTempSnapshot(JSONObject item) {
        if (item == null) return;
        String name = ConditionEngine.itemKey(item.optString("sName", item.optString("name")));
        if (name.isEmpty()) return;
        int qty = item.optInt("iQtyNow", item.optInt("iQty", item.optInt("quantity", 0)));
        if (qty > 0) tempInventory.put(name, qty);
        else tempInventory.remove(name);
    }

    private void checkStopItem() {
        if (stopping || stopItem.isEmpty()) return;
        long qty = itemQty(stopItem, "available");
        if (qty >= stopQty) stop("Target item tercapai: " + stopItem + " (" + qty + "x)");
    }

    private void checkClassUnlock(JSONArray items) {
        if (stopping || targetClassUnlock.isEmpty() || targetClassUnlock.toLowerCase(Locale.ROOT).startsWith("all")) return;
        if (!ConditionEngine.hasClass(items, null, targetClassUnlock)) return;
        Notifier.enqueueEvent(db, userId, "class_unlocked", "Class Unlock: " + targetClassUnlock,
            "Selamat! " + username + " sudah memiliki " + targetClassUnlock, botLabel, botId);
        stop("Class " + targetClassUnlock + " berhasil didapatkan!");
    }

    private int resolveCheckpointStart(int len) {
        if (!checkpointUsedOnInitialStart && !startStageLabel.isEmpty() && labelIndex.containsKey(startStageLabel)) {
            checkpointUsedOnInitialStart = true;
            int stageIdx = labelIndex.get(startStageLabel);
            log("[route] mulai dari stage \"" + startStageLabel + "\" (step #" + (stageIdx + 1) + ")");
            return stageIdx;
        }
        boolean wantResume = (reconnects > 0 && resumeFromCheckpoint) || (!checkpointUsedOnInitialStart && lastCheckpointIdx > 0);
        checkpointUsedOnInitialStart = true;
        if (!wantResume || lastCheckpointIdx <= 0 || lastCheckpointIdx >= len) return 0;
        int anchor = lastCheckpointIdx;
        for (int i = lastCheckpointIdx; i >= Math.max(0, lastCheckpointIdx - 25); i--) {
            JSONObject stepObj = commands.optJSONObject(i);
            String st = stepObj == null ? "" : stepObj.optString("type", "");
            if ("join".equals(st) || "label".equals(st)) {
                anchor = i;
                if ("join".equals(st)) break;
            }
        }
        JSONObject anchorObj = commands.optJSONObject(anchor);
        log("[checkpoint] verifikasi ulang selesai → lanjut dari step #" + (anchor + 1) + " (" + (anchorObj != null ? anchorObj.optString("label", anchorObj.optString("type")) : "") + ")");
        return anchor;
    }

    private void executeCommands(SmartFoxClient c) throws Exception {
        int len = Math.max(1, commands.length());
        int idx = resolveCheckpointStart(len);
        Set<Integer> controlSteps = new HashSet<>();
        while (!stopping && c.isConnected()) {
            while (paused && !stopping && c.isConnected()) {
                lastProgressAt = SystemClock.elapsedRealtime();
                sleepSafe(500);
            }
            if (stopping || !c.isConnected()) break;
            checkWatchdog(c);
            if (idx >= len) {
                if (!loopScript) return;
                idx = 0;
                restarts++;
            }
            JSONObject cmd = commands.length() > 0 ? commands.optJSONObject(idx) : new JSONObject().put("type", "delay").put("ms", 2000).put("label", "Idle");
            if (cmd == null) throw new java.io.IOException("Command tidak valid pada posisi " + (idx + 1));
            String type = cmd.optString("type", "");
            boolean controlOnly = GbotParser.isCondition(type) || "require".equals(type)
                || "goto".equals(type) || "label".equals(type) || "custom".equals(type);
            int stepIdxBefore = idx;
            if (!controlOnly) {
                controlSteps.clear();
            } else if (!controlSteps.add(idx)) {
                throw new ScriptControlError("Script terjebak dalam siklus kondisi atau goto. Tambahkan aksi atau delay.");
            }
            updateSummary(idx + 1, cmd.optString("label", type), "running");

            if ("require".equals(type)) {
                idx++;
            } else if (GbotParser.isCondition(type)) {
                if (("if_bank".equals(type) || "bank".equals(cmd.optString("scope"))) && !bankLoaded) requireBankSnapshot(c);
                if ("if_quest".equals(type)) {
                    String qid = cmd.optString("quest_id", "");
                    if (!qid.isEmpty() && !cmd.has("slot") && !questMeta.containsKey(qid)) {
                        CompletableFuture<Void> qm = new CompletableFuture<>();
                        questMetaRequest.set(qm);
                        if (c.sendXtChecked("getQuests", roomId, qid)) {
                            try { SmartFoxClient.await(qm, 3, "quest " + qid); } catch (Exception ignored) {}
                        }
                        questMetaRequest.compareAndSet(qm, null);
                        if (stopping || !c.isConnected()) break;
                    }
                    if (!userDataLoaded && !userIdAqw.isEmpty()) {
                        CompletableFuture<Void> ud = new CompletableFuture<>();
                        userDataRequest.set(ud);
                        if (c.sendXtChecked("retrieveUserData", roomId, userIdAqw)) {
                            try { SmartFoxClient.await(ud, 3, "userData"); } catch (Exception ignored) {}
                        }
                        userDataRequest.compareAndSet(ud, null);
                        if (stopping || !c.isConnected()) break;
                    }
                }
                ConditionEngine.EvalResult ev;
                synchronized (this) {
                    ev = ConditionEngine.evaluate(cmd, inventory, bank, tempInventory, confirmedInventoryQty, reputation, gold, currentArea, playerLevel, questStrings, questMeta, achievements);
                }
                if (ev.unknown) {
                    log("[halt] " + ev.reason);
                    throw new ScriptControlError(ev.reason);
                }
                if (ev.matched) {
                    skippedSteps++;
                    String target = cmd.optString("goto", "");
                    if (!target.isEmpty()) {
                        log("[cond] TRUE (" + ev.label + ") → goto [" + target + "]");
                        idx = labelIndex.get(target);
                    } else {
                        int skip = cmd.optInt("skip", 1);
                        log("[cond] TRUE (" + ev.label + ") → skip " + skip + " step");
                        idx = (int) Math.min(len, (long) idx + skip + 1L);
                    }
                } else {
                    log("[cond] FALSE (" + ev.label + ") → lanjut");
                    idx++;
                }
            } else if ("bank_load".equals(type)) {
                requireBankSnapshot(c);
                idx++;
            } else if ("bank_in".equals(type) || "bank_out".equals(type)) {
                boolean deposit = "bank_in".equals(type);
                if (!deposit && !bankLoaded) requireBankSnapshot(c);
                String itemName = ConditionEngine.itemKey(cmd.optString("item"));
                JSONArray from = deposit ? inventory : bank;
                for (int i = 0; i < from.length(); i++) {
                    JSONObject it = from.optJSONObject(i);
                    if (it != null && ConditionEngine.itemKey(it.optString("name")).equals(itemName)) {
                        if (!moveBankItem(it.optString("item_id"), it.optString("char_item_id"), deposit)) {
                            log("[bank] transfer belum terkonfirmasi: " + it.optString("name"));
                            if (!c.isConnected()) throw new java.io.IOException("Snapshot transfer Bank tidak diterima.");
                        }
                        break;
                    }
                }
                idx++;
            } else if ("join".equals(type)) {
                String cleanMap = resolveJoinMap(cmd.optString("map", "battleon-99999"));
                if (!matchesArea(currentArea, cleanMap)) {
                    if (inCombat || !"Enter".equals(currentCell)) {
                        c.sendXt("moveToCell", roomId, "Enter", "Spawn");
                        currentCell = "Enter"; inCombat = false; sleepSafe(650);
                    }
                    long since = SystemClock.elapsedRealtime() - lastTferAt;
                    if (since < 2600) sleepSafe(2600 - since);
                    lastTferAt = SystemClock.elapsedRealtime();
                    CompletableFuture<Void> awaiting = new CompletableFuture<>();
                    requestedMap = cleanMap;
                    moveAfterBatch = c.receivedBatch();
                    moveRequest = awaiting;
                try {
                    if (!c.sendXtChecked("cmd", roomId, "tfer", username, cleanMap)) throw new java.io.IOException("Gagal mengirim permintaan pindah map.");
                    SmartFoxClient.await(awaiting, 7, "map " + cleanMap);
                } finally {
                    moveRequest = null;
                }
                sleepSafe(750);
                }
                String cell = cmd.optString("cell", "Enter");
                if (!cell.equals(currentCell) && c.sendXtChecked("moveToCell", roomId, cell, cmd.optString("pad", "Spawn"))) {
                    currentCell = cell;
                    paceSleep(550);
                }
                idx++;
            } else if ("move".equals(type)) {
                String cell = cmd.optString("cell", "Enter");
                if (!cell.equals(currentCell)) {
                    c.sendXt("moveToCell", roomId, cell, cmd.optString("pad", "Spawn"));
                    currentCell = cell; sleepSafe(350);
                }
                idx++;
            } else if ("quest_accept".equals(type)) {
                c.sendXt("acceptQuest", roomId, cmd.optString("quest_id", "0"));
                sleepSafe(550); idx++;
            } else if ("quest_complete".equals(type)) {
                String qid = cmd.optString("quest_id", "0");
                activeTurnInQuestId = qid;
                CompletableFuture<JSONObject> ti = new CompletableFuture<>();
                turnInRequest.set(ti);
                JSONObject res = null;
                try {
                    if (!c.sendXtChecked("tryQuestComplete", roomId, qid, -1, "false")) {
                        throw new java.io.IOException("Gagal mengirim turn-in Quest #" + qid);
                    }
                    res = SmartFoxClient.await(ti, 6, "turn-in quest #" + qid);
                } catch (java.io.IOException ioe) {
                    if (stopping || !c.isConnected()) throw ioe;
                    throw new ScriptControlError("Konfirmasi turn-in Quest #" + qid + " tidak diterima server (timeout).");
                } finally {
                    turnInRequest.compareAndSet(ti, null);
                    activeTurnInQuestId = null;
                }
                if (stopping || !c.isConnected()) break;
                if (res == null || !res.optBoolean("ok", false)) {
                    String msg = res == null ? "" : res.optString("message", "");
                    throw new ScriptControlError("Turn-in Quest #" + qid + " gagal: " + (msg.isEmpty() ? "ditolak server" : msg));
                }
                idx++;
            } else if ("get_map_item".equals(type)) {
                c.sendXt("getMapItem", roomId, cmd.optString("map_item_id", "0"));
                log("[map] ambil map item #" + cmd.optString("map_item_id"));
                sleepSafe(500);
                idx++;
            } else if ("buy_item".equals(type)) {
                executeBuyItem(c, cmd);
                idx++;
            } else if ("use_boost".equals(type)) {
                ensureActiveBoosts(c, cmd.optString("boost_type", "xp"), cmd.optString("item", ""));
                paceSleep(450);
                idx++;
            } else if ("use_potion".equals(type)) {
                tryUsePotion(c, cmd.optString("item", potionName), findMob("*"), true);
                paceSleep(450);
                idx++;
            } else if ("sell_item".equals(type)) {
                executeSellItem(c, cmd);
                idx++;
            } else if ("kill".equals(type)) {
                fightUntilKill(c, cmd.optString("target", "*"), 40000);
                idx++;
            } else if ("kill_for".equals(type)) {
                String item = cmd.optString("item", "");
                int qty = Math.max(1, cmd.optInt("qty", 1));
                String scope = cmd.optString("scope", "available");
                if (("bank".equalsIgnoreCase(scope) || "total".equalsIgnoreCase(scope)) && !bankLoaded) requireBankSnapshot(c);
                long have = itemQty(item, scope);
                if (have >= qty) {
                    skippedSteps++;
                    log("[farm] skip! " + item + " sudah cukup (" + have + "/" + qty + ")");
                } else {
                    int maxRounds = Math.max(120, qty * 5);
                    for (int round = 0; round < maxRounds && !stopping && c.isConnected(); round++) {
                        while (paused && !stopping && c.isConnected()) {
                            lastProgressAt = SystemClock.elapsedRealtime();
                            sleepSafe(500);
                        }
                        checkWatchdog(c);
                        if (itemQty(item, scope) >= qty) break;
                        fightUntilKill(c, cmd.optString("target", "*"), 35000);
                        sleepSafe(250);
                    }
                    if (!stopping && c.isConnected() && itemQty(item, scope) < qty) {
                        throw new ScriptControlError("Target " + item + " belum cukup (" + itemQty(item, scope) + "/" + qty + ").");
                    }
                }
                idx++;
            } else if ("skill".equals(type)) {
                Mob m = findMob("*");
                if (m != null) {
                    if (!m.frame.equals(currentCell)) { c.sendXt("moveToCell", roomId, m.frame, "Left"); currentCell = m.frame; sleepSafe(450); }
                    actionId++;
                    int rawIdx = cmd.optInt("index", 1);
                    String sk = sanitizeSkillForRank(rawIdx <= 1 ? "aa" : "a" + Math.min(4, rawIdx), currentClassRank());
                    c.sendXt("gar", roomId, actionId, sk + ">m:" + m.monMapId, "wvz");
                }
                sleepSafe(950); idx++;
            } else if ("get_drop".equals(type)) {
                // Known drops are requested on their server offer. Explicit IDs may
                // request unnamed drops only when the configured rules allow them.
                String key = cmd.optString("item_id", cmd.optString("item"));
                if (key.matches("[1-9][0-9]*") && "all".equals(dropMode) && ConditionEngine.parseDropList(dropBlacklist).isEmpty()) {
                    synchronized (this) { if (!stopping) requestDrop(key, null); }
                }
                sleepSafe(350); idx++;
            } else if ("delay".equals(type)) {
                sleepSafe(Math.max(0, Math.min(10000, cmd.optInt("ms", 500))));
                idx++;
            } else if ("goto".equals(type) && labelIndex.containsKey(cmd.optString("target"))) {
                idx = labelIndex.get(cmd.optString("target"));
                restarts++;
            } else {
                idx++;
            }
            if (!stopping && c.isConnected() && !controlOnly) {
                lastCheckpointIdx = stepIdxBefore + 1;
                lastCheckpointLabel = cmd.optString("label", type);
            }

            sleepSafe(35);
        }
        if (!stopping && !c.isConnected()) throw new java.io.IOException("Socket terputus.");
    }

    private long itemQty(String item, String scope) {
        synchronized (this) {
            return ConditionEngine.getScopedQty(inventory, bank, tempInventory, confirmedInventoryQty, item, scope);
        }
    }

    private void checkWatchdog(SmartFoxClient c) throws Exception {
        if (pendingPurchase != null || paused) {
            lastProgressAt = SystemClock.elapsedRealtime();
            return;
        }
        long idleSec = (SystemClock.elapsedRealtime() - lastProgressAt) / 1000L;
        if (idleSec >= watchdogTimeoutSec || logoutWarnings >= 3) {
            String why = logoutWarnings >= 3 ? "logoutWarning berulang" : ("stuck " + idleSec + "s");
            logoutWarnings = 0;
            lastProgressAt = SystemClock.elapsedRealtime();
            stuckRestarts++;
            if (autoServerHop) {
                triedServers.add(activeServerName.toLowerCase(Locale.ROOT));
                serverHops++;
                Notifier.enqueueEvent(db, userId, "watchdog_hop", "Watchdog Auto Server-Hop", botLabel + ": " + why + " di " + activeServerName, botLabel, botId);
            }
            log("[watchdog] " + why + " — memaksa reconnect...");
            c.destroy();
            throw new Exception("Watchdog: " + why);
        }
    }

    private JSONObject loadShopInfo(SmartFoxClient c, int shopId) throws Exception {
        requestedShop = shopId;
        CompletableFuture<JSONObject> awaiting = new CompletableFuture<>();
        shopAfterBatch = c.receivedBatch();
        shopRequest.set(awaiting);
        try {
            if (!c.sendXtChecked("loadShop", roomId, shopId)) return null;
            return SmartFoxClient.await(awaiting, 5, "shop " + shopId);
        } catch (Exception e) {
            return null;
        } finally {
            shopRequest.compareAndSet(awaiting, null);
        }
    }

    private void executeBuyItem(SmartFoxClient c, JSONObject cmd) throws Exception {
        int shopId = cmd.optInt("shop_id", 0);
        String itemName = cmd.optString("item", "").trim();
        int wantQty = Math.max(1, cmd.optInt("qty", 1));
        if (cmd.optBoolean("check_owned", true)) {
            if (!bankLoaded) requestBankLoad();
            if (itemQty(itemName, "total") >= wantQty) {
                skippedSteps++;
                log("[shop] skip beli \"" + itemName + "\" — sudah dimiliki");
                return;
            }
        }
        JSONObject shopInfo = loadShopInfo(c, shopId);
        if (stopping || !c.isConnected()) return;
        JSONArray sItems = shopInfo == null ? null : shopInfo.optJSONArray("items");
        if (sItems == null) throw new ScriptControlError("Shop #" + shopId + " gagal dimuat dari server untuk membeli \"" + itemName + "\".");

        JSONObject shopItem = null;
        if (cmd.has("item_id") && cmd.optInt("item_id", 0) > 0 && sItems != null) {
            String targetIid = String.valueOf(cmd.optInt("item_id"));
            String targetSid = cmd.optInt("shop_item_id", -1) > 0 ? String.valueOf(cmd.optInt("shop_item_id")) : "";
            for (int i = 0; i < sItems.length(); i++) {
                JSONObject it = sItems.optJSONObject(i);
                if (it != null && targetIid.equals(it.optString("ItemID"))
                        && (targetSid.isEmpty() || targetSid.equals(it.optString("ShopItemID")))) {
                    shopItem = it;
                    break;
                }
            }
        }
        if (shopItem == null && !itemName.isEmpty()) shopItem = findShopItem(sItems, itemName);
        if (shopItem == null) throw new ScriptControlError("Item \"" + (itemName.isEmpty() ? cmd.optString("item_id") : itemName) + "\" tidak ditemukan di Shop #" + shopId + ".");

        long price = shopItem.optLong("iCost", 0);
        boolean isAc = shopItem.optInt("bCoins", 0) != 0;
        if (isAc) {
            String pid = java.util.UUID.randomUUID().toString();
            JSONObject pending = new JSONObject()
                .put("purchase_id", pid)
                .put("bot_id", botId)
                .put("shop_id", shopId)
                .put("item_id", shopItem.optString("ItemID", ""))
                .put("shop_item_id", shopItem.optString("ShopItemID", ""))
                .put("item", shopItem.optString("sName", itemName))
                .put("price", price)
                .put("currency", "AC")
                .put("qty", 1)
                .put("requested_at", PanelDb.nowIso());
            CompletableFuture<Boolean> decisionFut = new CompletableFuture<>();
            synchronized (this) {
                this.pendingPurchase = pending;
                this.purchaseDecisionFuture = decisionFut;
            }
            log("[shop] JEDA PERSETUJUAN AC: \"" + pending.optString("item") + "\" harga " + price + " AC (Shop #" + shopId + "). Pilih Setujui atau Batal di panel.");
            updateSummary(summary.optInt("step", 1), "Menunggu konfirmasi beli " + pending.optString("item") + " (" + price + " AC)", "running");

            if (onPurchaseChanged != null) onPurchaseChanged.run();
            boolean approved = false;
            try {
                approved = Boolean.TRUE.equals(decisionFut.get(15, TimeUnit.MINUTES));
            } catch (Exception ignored) {
                approved = false;
            } finally {
                synchronized (this) {
                    if (this.pendingPurchase == pending) this.pendingPurchase = null;
                    this.purchaseDecisionFuture = null;
                }
                if (onPurchaseChanged != null) onPurchaseChanged.run();
                updateSummary(summary.optInt("step", 1), cmd.optString("label", "buy_item"), "running");
            }
            if (stopping || !c.isConnected()) return;
            if (!approved) throw new ScriptControlError("Pembelian AC \"" + pending.optString("item") + "\" (" + price + " AC) dibatalkan atau belum disetujui.");

            JSONObject verified = loadShopInfo(c, shopId);
            if (stopping || !c.isConnected()) return;
            JSONObject fresh = verified == null ? null : findShopItem(verified.optJSONArray("items"), itemName);
            if (fresh == null) throw new ScriptControlError("Item \"" + pending.optString("item") + "\" hilang dari Shop #" + shopId + " saat verifikasi ulang.");
            long freshPrice = fresh.optLong("iCost", 0);
            boolean freshAc = fresh.optInt("bCoins", 0) != 0;
            if (freshPrice != price || freshAc != isAc) {
                throw new ScriptControlError("Harga \"" + pending.optString("item") + "\" berubah (" + price + " AC -> " + freshPrice + "). Pembelian dibatalkan otomatis.");
            }
            shopItem = fresh;
        }

        CompletableFuture<JSONObject> buyFut = new CompletableFuture<>();
        buyRequest.set(buyFut);
        JSONObject buyResult;
        try {
            if (!c.sendXtChecked("buyItem", roomId, shopItem.optString("ItemID"), shopId, shopItem.optString("ShopItemID"))) {
                throw new java.io.IOException("Gagal mengirim buyItem.");
            }
            buyResult = SmartFoxClient.await(buyFut, 6, "buyItem " + shopItem.optString("sName"));
        } catch (java.io.IOException ioe) {
            if (stopping || !c.isConnected()) throw ioe;
            throw new ScriptControlError("Konfirmasi pembelian \"" + shopItem.optString("sName") + "\" tidak diterima.");
        } finally {
            buyRequest.compareAndSet(buyFut, null);
        }
        if (buyResult.optInt("bitSuccess", 0) == 0) {
            throw new ScriptControlError("Pembelian \"" + shopItem.optString("sName") + "\" gagal: " + buyResult.optString("strMessage", "ditolak server"));
        }
        log("[shop] berhasil membeli \"" + shopItem.optString("sName") + "\" (" + price + (isAc ? " AC" : " Gold") + ")");
        refreshInventory();
        sleepSafe(500);
    }

    private static JSONObject findShopItem(JSONArray items, String targetName) {
        if (items == null) return null;
        String t = ConditionEngine.itemKey(targetName);
        for (int i = 0; i < items.length(); i++) {
            JSONObject it = items.optJSONObject(i);
            if (it != null && ConditionEngine.itemKey(it.optString("sName")).equals(t)) return it;
        }
        return null;
    }

    private void saveQuestMeta(JSONObject q, String fallbackKey) {
        if (q == null) return;
        String qid = q.optString("QuestID", q.optString("id", fallbackKey)).trim();
        if (qid.isEmpty()) return;
        try {
            int slot = q.optString("iSlot").matches("-?\\d+") ? q.optInt("iSlot", -1) : -1;
            int val = q.optString("iValue").matches("\\d+") ? q.optInt("iValue", 0) : 0;
            String qName = q.optString("sName", q.optString("name", ""));
            JSONObject prev = questMeta.get(qid);
            JSONObject meta = new JSONObject(q.toString());
            if (qid.matches("\\d+")) meta.put("QuestID", Integer.parseInt(qid));
            if (!meta.has("sName")) meta.put("sName", qName);
            meta.put("iSlot", slot);
            meta.put("iValue", val);
            meta.put("slot", slot);
            meta.put("value", val);
            meta.put("name", qName);
            if (!meta.has("status") && prev != null && prev.has("status")) {
                meta.put("status", prev.opt("status"));
            }
            questMeta.put(qid, meta);
        } catch (Exception ignored) {}
    }

    private void applyLevelExp(JSONObject data) {
        if (data == null) return;
        int prevLevel = playerLevelKnown ? playerLevel : 0;
        Integer lvl = AqwApi.intField(data, "intLevel", "iLvl");
        if (lvl != null && lvl > 0) {
            playerLevel = lvl;
            playerLevelKnown = true;
        }
        if (data.has("intExp") || data.has("xp")) {
            long expVal = data.optLong("intExp", data.optLong("xp", -1));
            if (expVal >= 0) playerExp = expVal;
        }
        if (data.has("intExpToLevel")) {
            long nextVal = data.optLong("intExpToLevel", -1);
            if (nextVal > 0) playerExpToLevel = nextVal;
        }
        String clsNm = data.optString("strClassName", "").trim();
        if (!clsNm.isEmpty() && inventory.length() == 0) {
            activeClassName = clsNm;
            if (data.has("iCP")) activeClassCp = Math.max(0L, data.optLong("iCP", 0L));
        }
        if (prevLevel > 0 && playerLevel > prevLevel && "levelUp".equals(data.optString("cmd"))) {
            log("[level] Level Up! Level " + playerLevel + " (EXP " + (playerExp != null ? playerExp : 0) + "/" + (playerExpToLevel != null ? playerExpToLevel : 0) + ")");
        }
        if (targetLevel > 0 && stopOnTargetLevel && playerLevel >= targetLevel && !stopping) {
            log("[level] Target Level " + targetLevel + " tercapai! Menghentikan bot secara otomatis...");
            Notifier.enqueueEvent(db, userId, "bot_stopped", "Target Level " + targetLevel + " Tercapai", username + " mencapai Level " + playerLevel, botLabel, botId);
            stop("Target Level " + targetLevel + " tercapai!");
        }
    }

    private void runAutoEnhance(SmartFoxClient c) {
        String resolved = (enhanceType != null && !"auto".equals(enhanceType)) ? enhanceType : classProfile.enhance;
        int[] shops = ClassProfiles.ENHANCE_SHOPS.getOrDefault(resolved, new int[]{147, 763});
        int shopId = playerLevel >= 50 ? shops[1] : shops[0];
        requestedShop = shopId;
        CompletableFuture<JSONObject> awaiting = new CompletableFuture<>();
        shopAfterBatch = c.receivedBatch();
        shopRequest.set(awaiting);
        JSONObject info;
        try {
            if (!c.sendXtChecked("loadShop", roomId, shopId)) return;
            info = SmartFoxClient.await(awaiting, 4, "shop " + shopId);
        } catch (Exception e) {
            return;
        } finally {
            shopRequest.compareAndSet(awaiting, null);
        }
        JSONArray sItems = info.optJSONArray("items");
        String bestId = "";
        int bestLvl = -1;
        for (int i = 0; i < sItems.length(); i++) {
            JSONObject si = sItems.optJSONObject(i);
            if (si == null) continue;
            int lvl = si.optInt("iLvl", 1);
            if (lvl <= Math.max(1, playerLevel) && lvl >= bestLvl) {
                bestLvl = lvl; bestId = si.optString("ItemID", si.optString("id", ""));
            }
        }
        if (bestId.isEmpty() && sItems.optJSONObject(0) != null) bestId = sItems.optJSONObject(0).optString("ItemID", "");
        if (bestId.isEmpty()) return;
        for (int i = 0; i < inventory.length(); i++) {
            JSONObject it = inventory.optJSONObject(i);
            if (it == null || !it.optBoolean("equipped")) continue;
            String slot = it.optString("slot", "").toLowerCase(Locale.ROOT);
            if ("ar".equals(slot) || "weapon".equals(slot) || "he".equals(slot) || "ba".equals(slot)) {
                c.sendXt("enhanceItemShop", roomId, it.optString("char_item_id"), bestId, shopId);
                log("[enhance] → " + it.optString("name"));
                sleepSafe(800);
            }
        }
    }

    private Mob findMob(String targetName) {
        synchronized (roomMonsters) {
            if (roomMonsters.isEmpty()) return null;
            if (targetName != null && !targetName.isEmpty() && !"*".equals(targetName)) {
                String t = ConditionEngine.itemKey(targetName);
                for (Mob m : roomMonsters) if (m.state != 0 && m.hp > 0 && ConditionEngine.itemKey(m.name).equals(t)) return m;
                for (Mob m : roomMonsters) if (ConditionEngine.itemKey(m.name).equals(t)) return m;
                return null;
            }
            for (Mob m : roomMonsters) if (m.state != 0 && m.hp > 0 && m.frame.equals(currentCell)) return m;
            for (Mob m : roomMonsters) if (m.state != 0 && m.hp > 0) return m;
            return roomMonsters.get(0);
        }
    }

    private void fightUntilKill(SmartFoxClient c, String targetName, long maxMs) throws Exception {
        Mob mob = findMob(targetName);
        if (mob == null) throw new ScriptControlError("Target " + targetName + " tidak ada di " + currentMap + ". Periksa map dan nama monster pada script.");
        long end = SystemClock.elapsedRealtime() + maxMs;
        while (!stopping && c.isConnected() && SystemClock.elapsedRealtime() < end && (mob.state == 0 || mob.hp <= 0)) {
            sleepSafe(400);
            Mob updated = findMob(targetName);
            if (updated != null) mob = updated;
        }
        if (stopping || !c.isConnected() || SystemClock.elapsedRealtime() >= end) return;
        if (!mob.frame.equals(currentCell)) {
            c.sendXt("moveToCell", roomId, mob.frame, "Left");
            currentCell = mob.frame; sleepSafe(350);
        }
        try {
            activeTarget = new JSONObject().put("id", mob.monMapId).put("name", mob.name)
                .put("cell", mob.frame).put("hp", mob.hp).put("hp_max", Math.max(1, mob.hpMax));
        } catch (Exception ignored) {}
        String mode = ClassProfiles.resolveCombatMode(combatMode, mob.name, mob.frame, mob.hpMax, scriptName);
        log("[combat] (" + classProfile.label + " • " + mode.toUpperCase() + ") serang " + mob.name);
        while (!stopping && c.isConnected() && SystemClock.elapsedRealtime() < end) {
            checkWatchdog(c);
            if (playerDead) { holdingReason = ""; sleepSafe(2000); c.sendXt("resPlayerTimed", roomId, userIdAqw); continue; }
            if (mob.state == 0 || mob.hp <= 0) { holdingReason = ""; break; }
            ensureActiveBoosts(c, null, null);
            long now = System.currentTimeMillis();
            boolean potionUsed = false;
            if (autoPotion && playerMaxHp > 0 && ((playerHp * 100.0) / playerMaxHp) <= potionHpPercent) {
                potionUsed = tryUsePotion(c, potionName, mob, false);
            }
            ClassProfiles.SkillDecision dec = ClassProfiles.pickReactiveSkill(
                classProfile, mode, skillLastUsed, now,
                pauseOnReflect, reactiveCombat, healHpPercent,
                playerHp, playerMaxHp, mob.hp, mob.hpMax,
                selfAuras, targetAuras, combatRules
            );
            if (dec.usePotion && !potionUsed) {
                tryUsePotion(c, potionName, mob, false);
            }
            if (dec.holdReason != null && !dec.holdReason.isEmpty()) {
                holdingReason = dec.holdReason;
                if (now - lastHoldLogAt > 3000L) {
                    lastHoldLogAt = now;
                    log("[combat-hold] " + dec.holdReason);
                }
                paceSleep(450);
                continue;
            }
            holdingReason = "";
            actionId++;
            String safeKey = sanitizeSkillForRank(dec.key, currentClassRank());
            c.sendXt("gar", roomId, actionId, safeKey + ">m:" + mob.monMapId, "wvz");
            paceSleep(1250);
        }
        holdingReason = "";
    }

    private int currentClassRank() {
        long cp = Math.max(0L, activeClassCp);
        int[] thresholds = {0, 900, 3600, 10000, 22500, 44100, 78400, 129600, 202500, 302500};
        int rank = 1;
        for (int i = 1; i < thresholds.length; i++) {
            if (cp >= thresholds[i]) rank = i + 1;
        }
        return rank;
    }

    private static String sanitizeSkillForRank(String key, int rank) {
        if (key == null || key.isEmpty() || "aa".equals(key)) return "aa";
        if ("a4".equals(key) && rank < 5) return "a1";
        if ("a3".equals(key) && rank < 3) return "a1";
        if ("a2".equals(key) && rank < 2) return "a1";
        return key;
    }

    private void executeSellItem(SmartFoxClient c, JSONObject cmd) {
        String target = ConditionEngine.itemKey(cmd.optString("item", ""));
        if (target.isEmpty()) return;
        int wantQty = Math.max(1, cmd.optInt("qty", 1));
        boolean allowAc = cmd.optBoolean("allow_ac", false);
        JSONObject found = null;
        synchronized (this) {
            for (int i = 0; i < inventory.length(); i++) {
                JSONObject it = inventory.optJSONObject(i);
                if (it != null && ConditionEngine.itemKey(it.optString("name")).equals(target)) {
                    found = it;
                    break;
                }
            }
        }
        if (found == null) {
            log("[sell] skip \"" + cmd.optString("item") + "\" — tidak ada di Inventory");
            return;
        }
        if (found.optBoolean("ac", false) && !allowAc) {
            log("[sell] TOLAK jual item AC \"" + found.optString("name") + "\" (allow_ac=false)");
            return;
        }
        if (found.optBoolean("equipped", false)) {
            log("[sell] TOLAK jual item terpakai \"" + found.optString("name") + "\"");
            return;
        }
        int sellQty = Math.min(wantQty, Math.max(1, found.optInt("quantity", 1)));
        try {
            pendingSoldItem = new JSONObject()
                .put("name", found.optString("name"))
                .put("item_id", found.optString("item_id"))
                .put("char_item_id", found.optString("char_item_id"))
                .put("qty", sellQty)
                .put("ac", found.optBoolean("ac", false));
        } catch (Exception ignored) {}
        if (c.sendXtChecked("sellItem", roomId, found.optString("item_id"), sellQty, found.optString("char_item_id"))) {
            sleepSafe(550);
            refreshInventory();
        }
    }

    private void ensureActiveBoosts(SmartFoxClient c, String forceKind, String preferredName) {
        if (c == null || stopping || !c.isConnected()) return;
        long now = System.currentTimeMillis();
        String[][] kinds = {
            {"xp", String.valueOf(autoBoostXp), String.valueOf(boostXpUntil)},
            {"gold", String.valueOf(autoBoostGold), String.valueOf(boostGoldUntil)},
            {"rep", String.valueOf(autoBoostRep), String.valueOf(boostRepUntil)},
            {"cp", String.valueOf(autoBoostCp), String.valueOf(boostCpUntil)}
        };
        for (String[] entry : kinds) {
            String kind = entry[0];
            boolean enabled = "true".equals(entry[1]) || kind.equalsIgnoreCase(forceKind);
            if (!enabled) continue;
            long until = parseLong(entry[2]);
            if (forceKind == null && until > now + 15000L) continue;
            if (forceKind != null && !kind.equalsIgnoreCase(forceKind)) continue;
            Long prevTry = lastBoostAttempt.get(kind);
            if (forceKind == null && prevTry != null && now - prevTry < 45000L) continue;
            lastBoostAttempt.put(kind, now);

            JSONObject boostItem;
            synchronized (this) {
                boostItem = ConditionEngine.findBoostItem(inventory, kind, kind.equalsIgnoreCase(forceKind) ? preferredName : "");
            }
            if (boostItem == null && pullBoostFromBank) {
                if (!bankLoaded) requestBankLoad();
                JSONObject bankBoost;
                synchronized (this) {
                    bankBoost = ConditionEngine.findBoostItem(bank, kind, kind.equalsIgnoreCase(forceKind) ? preferredName : "");
                }
                if (bankBoost != null) {
                    if (moveToInv(bankBoost.optString("item_id"), bankBoost.optString("char_item_id"))) {
                        synchronized (this) {
                            boostItem = ConditionEngine.findBoostItem(inventory, kind, kind.equalsIgnoreCase(forceKind) ? preferredName : "");
                        }
                    }
                }
            }
            if (boostItem != null) {
                String iid = boostItem.optString("item_id", "");
                if (iid.matches("[1-9][0-9]*") && c.sendXtChecked("serverUseItem", -1, "+", iid)) {
                    long estUntil = now + 3600_000L;
                    if ("xp".equals(kind)) boostXpUntil = estUntil;
                    else if ("gold".equals(kind)) boostGoldUntil = estUntil;
                    else if ("rep".equals(kind)) boostRepUntil = estUntil;
                    else if ("cp".equals(kind)) boostCpUntil = estUntil;
                    log("[boost] mengaktifkan " + boostItem.optString("name", kind.toUpperCase(Locale.ROOT) + " Boost"));
                }
            }
        }
    }

    private boolean tryUsePotion(SmartFoxClient c, String name, Mob mob, boolean force) {
        if (c == null || stopping || !c.isConnected()) return false;
        long now = System.currentTimeMillis();
        if (!force && now - lastPotionAt < potionCooldownMs) return false;
        JSONObject found = null;
        String wanted = ConditionEngine.itemKey(name);
        synchronized (this) {
            for (int i = 0; i < inventory.length(); i++) {
                JSONObject it = inventory.optJSONObject(i);
                if (it == null || it.optInt("quantity", 0) <= 0) continue;
                String key = ConditionEngine.itemKey(it.optString("name"));
                String typeStr = it.optString("type", "").toLowerCase(Locale.ROOT);
                if (!wanted.isEmpty()) {
                    if (key.equals(wanted) || key.contains(wanted)) { found = it; break; }
                } else if (typeStr.contains("potion") || typeStr.contains("elixir") || typeStr.contains("tonic")
                        || key.contains("potion") || key.contains("tonic") || key.contains("elixir")) {
                    found = it;
                    break;
                }
            }
        }
        if (found == null) return false;
        lastPotionAt = now;
        actionId++;
        String targetRef = (mob != null && mob.monMapId != null && !mob.monMapId.isEmpty()) ? ("m:" + mob.monMapId) : ("p:" + userIdAqw);
        if (c.sendXtChecked("gar", roomId, actionId, "i1>" + targetRef, found.optString("item_id"), "wvz")) {
            log("[potion] pakai " + found.optString("name"));
            return true;
        }
        return false;
    }

    private void checkSafeRoomEvade(SmartFoxClient active) {
        if (!safeRoomEvade || active == null || stopping || !sessionReady || currentMap.isEmpty()) return;
        int others = roomPlayers.size();
        if (others >= safeRoomThreshold && SystemClock.elapsedRealtime() - lastSafeEvadeAt > 15000L) {
            lastSafeEvadeAt = SystemClock.elapsedRealtime();
            String safeTarget = currentMap + "-" + (50000 + rng.nextInt(49999));
            log("[safe-room] terdeteksi " + others + " player lain (>= " + safeRoomThreshold + ") → pindah ke " + safeTarget);
            requestedMap = safeTarget;
            moveAfterBatch = active.receivedBatch();
            active.sendXtChecked("cmd", roomId, "tfer", username, safeTarget);
        }
    }

    private String resolveJoinMap(String raw) {
        String map = ConditionEngine.itemKey(raw);
        if (map.isEmpty()) return "private".equals(roomMode) ? ("battleon-" + privateRoomNumber) : "battleon";
        if (map.matches(".*-[0-9]+$")) {
            if ("public".equals(roomMode)) return baseMap(map);
            return map;
        }
        if ("public".equals(roomMode)) return map;
        if ("auto".equals(roomMode)) return map + "-" + (10000 + rng.nextInt(89999));
        return map + "-" + privateRoomNumber;
    }

    private void paceSleep(long baseMs) {
        long extra = pacingJitterMs > 0 ? rng.nextInt(pacingJitterMs + 1) : 0L;
        sleepSafe(Math.max(0L, baseMs + extra));
    }

    private static long parseBoostDurationMs(String msg) {
        Matcher m = Pattern.compile("(\\d+)\\s*(minute|min|hour|hr)").matcher(msg);
        if (m.find()) {
            long n = parseLong(m.group(1));
            String unit = m.group(2);
            if (n > 0) return unit.startsWith("h") ? n * 3600_000L : n * 60_000L;
        }
        return 3600_000L;
    }

    private JSONObject buildBoostsJson() {
        JSONObject o = new JSONObject();
        long now = System.currentTimeMillis();
        try {
            o.put("xp_sec", boostXpUntil > now ? (boostXpUntil - now) / 1000L : 0L)
                .put("gold_sec", boostGoldUntil > now ? (boostGoldUntil - now) / 1000L : 0L)
                .put("rep_sec", boostRepUntil > now ? (boostRepUntil - now) / 1000L : 0L)
                .put("cp_sec", boostCpUntil > now ? (boostCpUntil - now) / 1000L : 0L)
                .put("gear", ConditionEngine.parseGearBoosts(inventory));
        } catch (Exception ignored) {}
        return o;
    }

    private JSONObject buildCombatStateJson() {
        JSONObject o = new JSONObject();
        long now = System.currentTimeMillis();
        try {
            JSONArray selfArr = new JSONArray();
            for (Iterator<Map.Entry<String, Long>> it = selfAuras.entrySet().iterator(); it.hasNext();) {
                Map.Entry<String, Long> e = it.next();
                if (e.getValue() <= now) it.remove();
                else selfArr.put(e.getKey());
            }
            JSONArray targetArr = new JSONArray();
            for (Iterator<Map.Entry<String, Long>> it = targetAuras.entrySet().iterator(); it.hasNext();) {
                Map.Entry<String, Long> e = it.next();
                if (e.getValue() <= now) it.remove();
                else targetArr.put(e.getKey());
            }
            o.put("hp", playerHp).put("hp_max", playerMaxHp)
                .put("mp", playerMp).put("mp_max", playerMaxMp)
                .put("self_auras", selfArr).put("target_auras", targetArr)
                .put("holding_reason", holdingReason == null ? "" : holdingReason);
        } catch (Exception ignored) {}
        return o;
    }

    private void recordItemGain(String name, int qty, String itemId) {
        String key = ConditionEngine.itemKey(name);
        int next = sessionItems.getOrDefault(key, 0) + qty;
        sessionItems.put(key, next);
        try {
            JSONObject match = null;
            for (int i = 0; i < sessionDrops.length(); i++) {
                JSONObject entry = sessionDrops.optJSONObject(i);
                if (entry != null && key.equals(ConditionEngine.itemKey(entry.optString("name")))) {
                    match = entry;
                    break;
                }
            }
            if (match != null) match.put("quantity", next);
            else sessionDrops.put(new JSONObject().put("item_id", itemId).put("name", name).put("quantity", next));
        } catch (Exception ignored) {}

    }

    private void recordRepGain(String facName, long gained) {
        int rank = 1;
        long totalXp = gained;
        synchronized (this) {
            for (int i = 0; i < reputation.length(); i++) {
                JSONObject f = reputation.optJSONObject(i);
                if (f != null && f.optString("name", "").equalsIgnoreCase(facName)) {
                    totalXp = Math.min(302500, f.optLong("xp", 0) + gained);
                    for (int k = 1; k < RANK_TABLE.length; k++) if (totalXp >= RANK_TABLE[k]) rank = k + 1;
                    try {
                        int base = RANK_TABLE[rank - 1];
                        int next = rank >= 10 ? 302500 : RANK_TABLE[rank];
                        f.put("xp", totalXp).put("rank", rank).put("maxed", rank >= 10)
                            .put("next_xp", next).put("current_xp", rank >= 10 ? next : Math.max(0, totalXp - base))
                            .put("required_xp", rank >= 10 ? next : Math.max(1, next - base));
                    } catch (Exception ignored) {}
                    break;
                }
            }
        }
        try {
            boolean found = false;
            for (int i = 0; i < sessionReps.length(); i++) {
                JSONObject r = sessionReps.optJSONObject(i);
                if (r != null && r.optString("name", "").equalsIgnoreCase(facName)) {
                    r.put("rank", rank).put("total", totalXp).put("gained", r.optLong("gained", 0) + gained);
                    found = true; break;
                }
            }
            if (!found) sessionReps.put(new JSONObject().put("name", facName).put("rank", rank).put("total", totalXp).put("gained", gained));
        } catch (Exception ignored) {}
        if (!targetFaction.isEmpty() && facName.equalsIgnoreCase(targetFaction) && rank >= 10) {
            Notifier.enqueueEvent(db, userId, "rank10", "Rank 10 Tercapai: " + facName, username + " sudah Rank 10!", botLabel, botId);
            stop(facName + " sudah mencapai Rank 10!");
        }
    }

    private void checkWarnings() {
        if (gold > 0 && ConditionEngine.isNearGoldCap(gold) && !goldCapWarned) {
            goldCapWarned = true;
            log("[warn] Gold mendekati cap (" + gold + " / 100.000.000)!");
            Notifier.enqueueEvent(db, userId, "gold_cap", "Gold Mendekati Cap", username + ": " + gold + " / 100.000.000", botLabel, botId);
        }
        if (inventory.length() > 0 && ConditionEngine.isBagNearFull(inventory.length(), bagSlots) && !bagFullWarned) {
            bagFullWarned = true;
            log("[warn] Bag hampir penuh (" + inventory.length() + "/" + bagSlots + ")!");
            Notifier.enqueueEvent(db, userId, "bag_full", "Bag Hampir Penuh", username + ": " + inventory.length() + "/" + bagSlots, botLabel, botId);
        }
    }

    private boolean updateBalances(JSONObject data) {
        Long goldValue = AqwApi.balance(data, "iGold", "intGold");
        Long acsValue = AqwApi.balance(data, "iCoins", "intCoins");
        if (goldValue != null) { gold = goldValue; goldKnown = true; }
        if (acsValue != null) { acs = acsValue; acsKnown = true; }
        return goldValue != null || acsValue != null;
    }

    private void persistCharacter() {
        if (characterId == null) return;
        ContentValues v = new ContentValues();
        if (goldKnown) v.put("gold", gold);
        if (acsKnown) v.put("acs", acs);
        if (playerLevelKnown && playerLevel > 0) v.put("level", playerLevel);
        if (playerExp != null) v.put("exp", playerExp);
        if (playerExpToLevel != null) v.put("exp_to_level", playerExpToLevel);
        v.put("bag_slots", bagSlots);
        v.put("bank_slots", bankSlots);
        v.put("house_slots", houseSlots);
        v.put("inventory_json", inventory.toString());
        if (bankLoaded) v.put("bank_json", bank.toString());
        v.put("house_json", house.toString());
        v.put("sold_items_json", soldItems.toString());
        v.put("reputation_json", reputation.toString());
        JSONArray tempArr = new JSONArray();
        for (Map.Entry<String, Integer> e : tempInventory.entrySet()) {
            try { tempArr.put(new JSONObject().put("name", e.getKey()).put("quantity", e.getValue())); } catch (Exception ignored) {}
        }
        v.put("temp_inventory_json", tempArr.toString());
        v.put("updated_at", PanelDb.nowIso());
        db.getWritableDatabase().update("characters", v, "id = ?", new String[]{String.valueOf(characterId)});
        SseHub.emit(botId, "inventory", "{\"character_id\":" + characterId + "}");
    }

    private synchronized void updateSummary(int step, String stage, String state) {
        if (stopping && "running".equals(state)) return;
        try {
            JSONObject activeClsJson = ConditionEngine.pickActiveClass(inventory, activeClassName, classGainedCp);
            if (activeClsJson == null && activeClassName != null && !activeClassName.isEmpty()) {
                long gained = classGainedCp.getOrDefault(ConditionEngine.itemKey(activeClassName), 0L);
                activeClsJson = ConditionEngine.normalizeClassProgress(activeClassName, activeClassCp, true, gained);
            }
            summary.put("id", "run-" + runId).put("state", state).put("stage", stage)
                .put("source_format", isAkiwekScript() ? "akiwek-cs" : sourceFormat)
                .put("akiwek_actions", akiwekActionsCount)
                .put("step", isAkiwekScript() ? Math.max(1, akiwekStagesDone) : step)
                .put("steps", isAkiwekScript() ? Math.max(1, akiwekStagesDone) : Math.max(1, commands.length())).put("loop", loopScript)
                .put("player_level", playerLevel > 0 ? playerLevel : JSONObject.NULL)
                .put("player_exp", playerExp != null ? playerExp : JSONObject.NULL)
                .put("player_exp_to_level", playerExpToLevel != null ? playerExpToLevel : JSONObject.NULL)
                .put("active_class", activeClsJson != null ? activeClsJson : JSONObject.NULL)
                .put("pending_purchase", pendingPurchase != null ? pendingPurchase : JSONObject.NULL)
                .put("gold", sessionGold).put("exp", sessionExp).put("kills", kills).put("deaths", deaths)
                .put("current_gold", goldKnown ? gold : JSONObject.NULL)
                .put("current_acs", acsKnown ? acs : JSONObject.NULL)
                .put("quests_completed", questsDone)
                .put("duration_seconds", Math.max(0, (System.currentTimeMillis() - startedAt) / 1000))
                .put("reconnects", reconnects).put("script_restarts", restarts).put("stuck_restarts", stuckRestarts)
                .put("server_hops", serverHops).put("skipped_steps", skippedSteps)
                .put("drops_accepted", dropsOk).put("drops_rejected", dropsNo)
                .put("bag_slots", bagSlots).put("bank_slots", bankSlots).put("bank_count", bank.length())
                .put("house_slots", houseSlots).put("house_count", house.length())
                .put("gold_cap", ConditionEngine.GOLD_CAP).put("active_server", activeServerName)
                .put("items", sessionDrops).put("reputation", sessionReps)
                .put("boosts", buildBoostsJson())
                .put("combat_state", buildCombatStateJson())
                .put("packet_sniffer", packetSniffer)
                .put("paused", paused)
                .put("checkpoint_idx", lastCheckpointIdx)
                .put("checkpoint_label", lastCheckpointLabel)
                .put("target_level", targetLevel)
                .put("room_players", roomPlayers.size())
                .put("target", activeTarget == null ? JSONObject.NULL : activeTarget)
                .put("requirements", ConditionEngine.buildRequirements(commands, scriptName, inventory, bank, tempInventory, confirmedInventoryQty, reputation, gold, stopItem, stopQty, playerLevel, questStrings, questMeta));
            synchronized (capturedPackets) {
                JSONArray pkts = new JSONArray();
                int start = Math.max(0, capturedPackets.size() - 60);
                for (int i = start; i < capturedPackets.size(); i++) pkts.put(capturedPackets.get(i));
                summary.put("captured_packets", pkts);
            }
            summary.put("rates", ConditionEngine.computeFarmingRates(summary, targetLevel));
            ContentValues v = new ContentValues();
            v.put("summary_json", summary.toString());
            v.put("updated_at", PanelDb.nowIso());
            db.getWritableDatabase().update("bot_runs", v, "id = ?", new String[]{String.valueOf(runId)});
            if ("running".equals(state)) {
                SseHub.emit(botId, "summary", new JSONObject().put("bot_id", botId).put("run_id", runId).put("summary", summary).put("status", "running").toString());
                long nowEl = SystemClock.elapsedRealtime();
                if (onPurchaseChanged != null && nowEl - lastNotifAt > 5000L) {
                    lastNotifAt = nowEl;
                    onPurchaseChanged.run();
                }
            }
        } catch (Exception ignored) {}
    }

    private JSONObject buildStopDiagnosis(String reason, String error) {
        JSONObject o = new JSONObject();
        try {
            String msg = error != null && !error.isEmpty() ? error : (reason == null ? "" : reason);
            String lower = msg.toLowerCase(Locale.ROOT);
            String code = "completed";
            String title = "Sesi Selesai Normal";
            String hint = "";
            if (error != null || lower.matches(".*(tidak ada di|gagal|timeout|terputus|dibatalkan|berubah|stuck|belum).*")) {
                if (lower.contains("tidak ada di")) {
                    code = "wrong_target";
                    title = "Target Monster Tidak Ditemukan";
                    hint = "Periksa nama monster atau map pada langkah ini sebelum menjalankan ulang.";
                } else if (lower.contains("belum cukup") || lower.contains("stuck") || lower.contains("respawn") || lower.contains("monster")) {
                    code = "respawn_wait";
                    title = "Monster Belum Respawn / Progress Macet";
                    hint = "Tunggu monster respawn, ubah cell monster, atau pakai nomor room private lain.";
                } else if (lower.contains("bank")) {
                    code = "bank_timeout";
                    title = "Bank Timeout / Belum Merespons";
                    hint = "Server lambat merespons Bank; coba Sync Bank lalu lanjutkan dari checkpoint.";
                } else if (lower.contains("quest") || lower.contains("turn-in") || lower.contains("slot") || lower.contains("achievement")) {
                    code = "quest_rejected";
                    title = "Quest Ditolak / Progress Belum Diketahui";
                    hint = "Pastikan quest prasyarat sudah terbuka dan slot inventory tidak penuh.";
                } else if (lower.contains("pembelian ac") || lower.contains("harga")) {
                    code = "ac_cancelled";
                    title = "Pembelian AC Dibatalkan / Harga Berubah";
                    hint = "Setujui ulang pembelian AC saat diminta panel.";
                } else {
                    code = "network_disconnect";
                    title = "Koneksi Terputus";
                    hint = "Aktifkan Auto-Reconnect dan jalankan kembali lewat Lanjut dari Checkpoint.";
                }
            }
            o.put("code", code).put("title", title)
                .put("step", summary.optInt("step", 1))
                .put("stage", lastCheckpointLabel == null || lastCheckpointLabel.isEmpty() ? summary.optString("stage", "") : lastCheckpointLabel)
                .put("map", currentMap == null ? "" : currentMap)
                .put("target", activeTarget != null ? activeTarget.optString("name", "") : "")
                .put("cause", msg).put("action_hint", hint);
        } catch (Exception ignored) {}
        return o;
    }

    private void finishRun(String reason, String error) {
        if (!finished.compareAndSet(false, true)) return;
        try {
            String now = PanelDb.nowIso();
            try {
                summary.put("finished_at", now);
                summary.put("diagnosis", buildStopDiagnosis(reason, error));
            } catch (Exception ignored) {}
            SQLiteDatabase w = db.getWritableDatabase();
            boolean wasCurrent;
            w.beginTransaction();
            try {
                updateSummary(summary.optInt("step", 1), reason, "stopped");
                ContentValues rv = new ContentValues();
                rv.put("state", "stopped");
                rv.put("stop_reason", reason);
                if (error != null) rv.put("error", error);
                rv.put("summary_json", summary.toString());
                rv.put("finished_at", now);
                rv.put("updated_at", now);
                w.update("bot_runs", rv, "id = ?", new String[]{String.valueOf(runId)});
                ContentValues bv = new ContentValues();
                bv.put("status", "stopped");
                bv.put("updated_at", now);
                wasCurrent = w.update("bots", bv,
                    "id = ? AND CAST(? AS INTEGER) = (SELECT MAX(id) FROM bot_runs WHERE bot_id = bots.id)",
                    new String[]{String.valueOf(botId), String.valueOf(runId)}) > 0;
                w.setTransactionSuccessful();
            } finally {
                w.endTransaction();
            }
            if (!wasCurrent) return;
            JSONObject payload = db.buildBotPayload(botId);
            JSONObject latest = payload == null ? null : payload.optJSONObject("latest_run");
            if (latest == null || latest.optLong("id") != runId) return;
            SseHub.emit(botId, "status", "{\"bot\":" + payload + "}");
            if (!"App shutdown".equals(reason) && !"Restarted".equals(reason)) {
                Notifier.enqueueEvent(db, userId, "bot_stopped", "Bot Berhenti: " + botLabel, reason, botLabel, botId);
            }
        } finally {
            try {
                if (onFinished != null) onFinished.run();
            } finally {
                finishedSignal.countDown();
            }
        }
    }

    private void log(String text) { db.appendLog(runId, botId, text); }
    public boolean isAkiwekScript() { return "akiwek-cs".equals(sourceFormat) || (akiwekRawContent != null && !akiwekRawContent.isEmpty()); }
    public String getAkiwekSessionId() { return akiwekSessionId; }
    public String getAkiwekBridgeToken() { return akiwekBridgeToken; }
    public void logFromAkiwek(String msg) { log("[akiwek] " + msg); lastProgressAt = SystemClock.elapsedRealtime(); }
    public void stageFromAkiwek(String stage) {
        lastProgressAt = SystemClock.elapsedRealtime();
        String s = stage == null ? "" : stage.trim();
        if (!s.isEmpty() && !s.equals(summary.optString("stage", ""))) {
            akiwekStagesDone++;
        }
        updateSummary(Math.max(1, akiwekStagesDone), s.isEmpty() ? summary.optString("stage", "Menjalankan Akiwek C#") : s, "running");
    }
    public void notifyAkiwekFinished() { akiwekFinishedSignal.countDown(); }

    public synchronized JSONObject buildAkiwekHostState() {
        JSONObject state = new JSONObject();
        try {
            SmartFoxClient active = client;
            state.put("Connected", active != null && active.isConnected());
            state.put("Loaded", sessionReady && !currentArea.isEmpty());
            state.put("LoggedIn", active != null && active.isConnected() && sessionReady);
            state.put("Username", username == null ? "" : username);
            state.put("PlayerId", parseLong(userIdAqw));
            state.put("ServerName", activeServerName == null ? "" : activeServerName);
            state.put("IsMember", false);
            state.put("Level", Math.max(1, playerLevel));
            state.put("Gold", gold);
            state.put("Acs", acs);
            state.put("Health", playerHp > 0 ? playerHp : 100);
            state.put("MaxHealth", Math.max(1, playerMaxHp));
            state.put("Mana", playerMp > 0 ? playerMp : 100);
            state.put("MaxMana", Math.max(1, playerMaxMp));
            state.put("State", playerDead ? 0 : (inCombat ? 2 : 1));
            state.put("MapName", currentMap.isEmpty() ? "battleon" : currentMap);
            state.put("FullMapName", currentArea.isEmpty() ? "battleon-1" : currentArea);
            state.put("RoomId", roomId);
            state.put("Cell", currentCell);
            state.put("Pad", "Spawn");
            JSONArray cells = new JSONArray().put("Enter");
            JSONArray mobs = new JSONArray();
            synchronized (roomMonsters) {
                for (Mob m : roomMonsters) {
                    if (m.frame != null && !m.frame.isEmpty()) cells.put(m.frame);
                    mobs.put(new JSONObject()
                        .put("MonID", parseLong(m.monId))
                        .put("MonMapID", parseLong(m.monMapId))
                        .put("strMonName", m.name)
                        .put("strFrame", m.frame)
                        .put("intHP", m.hp)
                        .put("intHPMax", Math.max(1, m.hpMax))
                        .put("intState", m.state));
                }
            }
            state.put("Cells", cells);
            state.put("Monsters", mobs);
            JSONArray pNames = new JSONArray().put(username == null ? "" : username);
            synchronized (roomPlayers) { for (String p : roomPlayers) pNames.put(p); }
            state.put("PlayerNames", pNames);
            state.put("Inventory", mapArrayToAkiwek(inventory));
            state.put("BagSlots", bagSlots);
            state.put("Bank", mapArrayToAkiwek(bank));
            state.put("BankSlots", bankSlots);
            state.put("BankLoaded", bankLoaded);
            state.put("House", mapArrayToAkiwek(house));
            state.put("HouseSlots", houseSlots);
            JSONArray tArr = new JSONArray();
            for (Map.Entry<String, Integer> e : tempInventory.entrySet()) {
                tArr.put(new JSONObject().put("ItemID", 0).put("sName", e.getKey()).put("iQty", e.getValue()).put("bTemp", true));
            }
            state.put("TempInv", tArr);
            JSONArray fArr = new JSONArray();
            for (int i = 0; i < reputation.length(); i++) {
                JSONObject f = reputation.optJSONObject(i);
                if (f != null) {
                    fArr.put(new JSONObject()
                        .put("sName", f.optString("name"))
                        .put("iRank", f.optInt("rank", 1))
                        .put("iSpillRep", f.optLong("current_xp", 0))
                        .put("iRepToRank", f.optLong("required_xp", 900)));
                }
            }
            state.put("Factions", fArr);
            JSONArray qTree = new JSONArray();
            for (Map.Entry<String, JSONObject> e : questMeta.entrySet()) {
                JSONObject q = e.getValue();
                if (q != null) qTree.put(q);
            }
            state.put("QuestTree", qTree);
            JSONArray dArr = new JSONArray();
            for (Map.Entry<String, PendingDrop> e : pendingDrops.entrySet()) {
                JSONObject off = e.getValue().offer;
                if (off != null) {
                    dArr.put(new JSONObject()
                        .put("ItemID", parseLong(e.getKey()))
                        .put("sName", off.optString("sName"))
                        .put("bCoins", off.optInt("bCoins", 0) != 0)
                        .put("iQty", off.optInt("iQty", 1)));
                }
            }
            state.put("Drops", dArr);
            if (lastShopInfo != null) {
                state.put("CurrentShop", new JSONObject()
                    .put("ID", lastShopInfo.optInt("ShopID", 0))
                    .put("Name", lastShopInfo.optString("sName", ""))
                    .put("Items", lastShopInfo.optJSONArray("items") != null ? lastShopInfo.optJSONArray("items") : new JSONArray()));
            }
            JSONArray slotVals = new JSONArray();
            java.util.List<String> keys = new java.util.ArrayList<>(questStrings.keySet());
            keys.sort((a, b) -> {
                long na = parseLong(a.replace("strQuests", "").isEmpty() ? "0" : a.replace("strQuests", ""));
                long nb = parseLong(b.replace("strQuests", "").isEmpty() ? "0" : b.replace("strQuests", ""));
                return Long.compare(na, nb);
            });
            for (String k : keys) {
                String s = questStrings.get(k);
                if (s == null) continue;
                for (int i = 0; i < s.length(); i++) {
                    int val = Character.digit(s.charAt(i), 36);
                    slotVals.put(val >= 0 ? val : 0);
                }
            }
            state.put("QuestSlotValues", slotVals);
            JSONObject ach = new JSONObject();
            for (Map.Entry<String, Long> e : achievements.entrySet()) ach.put(e.getKey(), e.getValue());
            state.put("Achievements", ach);
        } catch (Exception ignored) {}
        return state;
    }

    private static JSONArray mapArrayToAkiwek(JSONArray src) throws Exception {
        JSONArray out = new JSONArray();
        if (src == null) return out;
        for (int i = 0; i < src.length(); i++) {
            JSONObject it = src.optJSONObject(i);
            if (it == null) continue;
            out.put(new JSONObject()
                .put("ItemID", parseLong(it.optString("item_id")))
                .put("CharItemID", parseLong(it.optString("char_item_id")))
                .put("sName", it.optString("name"))
                .put("sType", it.optString("type", "Item"))
                .put("sES", it.optString("slot", ""))
                .put("bCoins", it.optBoolean("ac", false))
                .put("bEquip", it.optBoolean("equipped", false))
                .put("bUpg", it.optBoolean("member", false))
                .put("iLvl", it.optInt("level", 1))
                .put("iQty", it.optInt("quantity", 1))
                .put("iStk", it.optInt("max_stack", 1))
                .put("sMeta", it.optString("meta", "")));
        }
        return out;
    }

    public JSONObject handleAkiwekAction(JSONObject body) {
        JSONObject out = new JSONObject();
        try {
            SmartFoxClient c = client;
            if (stopping || c == null || !c.isConnected()) return out.put("ok", false).put("reason", "Bot tidak tersambung.");
            while (paused && !stopping && c.isConnected()) {
                lastProgressAt = SystemClock.elapsedRealtime();
                sleepSafe(400);
            }
            if (stopping || !c.isConnected()) return out.put("ok", false).put("reason", "Bot berhenti.");
            lastProgressAt = SystemClock.elapsedRealtime();
            String op = body.optString("op", "");
            akiwekActionsCount++;
            switch (op) {
                case "join": {
                    String cleanMap = resolveJoinMap(body.optString("map", "battleon-99999"));
                    if (!matchesArea(currentArea, cleanMap)) {
                        if (inCombat || !"Enter".equals(currentCell)) {
                            c.sendXt("moveToCell", roomId, "Enter", "Spawn");
                            currentCell = "Enter"; inCombat = false; sleepSafe(650);
                        }
                        long since = SystemClock.elapsedRealtime() - lastTferAt;
                        if (since < 2600) sleepSafe(2600 - since);
                        lastTferAt = SystemClock.elapsedRealtime();
                        CompletableFuture<Void> awaiting = new CompletableFuture<>();
                        requestedMap = cleanMap;
                        moveAfterBatch = c.receivedBatch();
                        moveRequest = awaiting;
                        try {
                            if (c.sendXtChecked("cmd", roomId, "tfer", username, cleanMap)) {
                                SmartFoxClient.await(awaiting, 7, "map " + cleanMap);
                            }
                        } finally { moveRequest = null; }
                    }
                    String cell = body.optString("cell", "Enter");
                    if (!cell.equals(currentCell) && c.sendXtChecked("moveToCell", roomId, cell, body.optString("pad", "Spawn"))) {
                        currentCell = cell;
                        sleepSafe(300);
                    }
                    return out.put("ok", true);
                }
                case "jump": {
                    String cell = body.optString("cell", "Enter");
                    if (!cell.equals(currentCell) && c.sendXtChecked("moveToCell", roomId, cell, body.optString("pad", "Spawn"))) {
                        currentCell = cell;
                        sleepSafe(250);
                    }
                    return out.put("ok", true);
                }
                case "attack_id":
                case "attack_name": {
                    Mob target = null;
                    if ("attack_id".equals(op)) {
                        String mid = String.valueOf(body.optInt("monMapId", 0));
                        synchronized (roomMonsters) {
                            for (Mob m : roomMonsters) if (m.monMapId.equals(mid)) { target = m; break; }
                        }
                    } else {
                        target = findMob(body.optString("name", "*"));
                    }
                    if (target == null) return out.put("ok", false);
                    if (!target.frame.equals(currentCell)) {
                        c.sendXt("moveToCell", roomId, target.frame, "Left");
                        currentCell = target.frame;
                        sleepSafe(250);
                    }
                    activeTarget = new JSONObject().put("id", target.monMapId).put("name", target.name)
                        .put("cell", target.frame).put("hp", target.hp).put("hp_max", Math.max(1, target.hpMax));
                    actionId++;
                    c.sendXtChecked("gar", roomId, actionId, "aa>m:" + target.monMapId, "wvz");
                    return out.put("ok", true);
                }
                case "cancel_target":
                    activeTarget = null;
                    return out.put("ok", true);
                case "skill": {
                    Mob m = null;
                    String tid = activeTarget != null ? activeTarget.optString("id", "") : "";
                    if (!tid.isEmpty()) {
                        synchronized (roomMonsters) {
                            for (Mob rm : roomMonsters) {
                                if (rm.monMapId.equals(tid) && rm.state != 0 && rm.hp > 0) {
                                    m = rm;
                                    break;
                                }
                            }
                        }
                    }
                    if (m == null) m = findMob("*");
                    if (m == null) return out.put("ok", false);
                    actionId++;
                    int idx = body.optInt("index", 0);
                    String sk = idx <= 0 ? "aa" : (idx >= 5 ? "i1" : ("a" + idx));
                    return out.put("ok", c.sendXtChecked("gar", roomId, actionId, sk + ">m:" + m.monMapId, "wvz"));
                }
                case "rest":
                    c.sendXt("restPlayer", roomId);
                    return out.put("ok", true);
                case "get_map_item":
                    c.sendXt("getMapItem", roomId, String.valueOf(body.optInt("itemId", 0)));
                    sleepSafe(400);
                    return out.put("ok", true);
                case "equip":
                case "equip_usable":
                    c.sendXt("equipItem", roomId, String.valueOf(body.optInt("itemId", 0)));
                    sleepSafe(350);
                    return out.put("ok", true);
                case "pickup": {
                    String want = ConditionEngine.itemKey(body.optString("item", ""));
                    for (Map.Entry<String, PendingDrop> e : pendingDrops.entrySet()) {
                        JSONObject off = e.getValue().offer;
                        if (off != null && ConditionEngine.itemKey(off.optString("sName")).equals(want)) {
                            requestDrop(e.getKey(), off);
                            break;
                        }
                    }
                    return out.put("ok", true);
                }
                case "reject": {
                    String want = ConditionEngine.itemKey(body.optString("item", ""));
                    java.util.List<String> keys = new java.util.ArrayList<>(pendingDrops.keySet());
                    for (String k : keys) {
                        PendingDrop pd = pendingDrops.get(k);
                        JSONObject off = pd != null ? pd.offer : null;
                        if (off != null && ConditionEngine.itemKey(off.optString("sName")).equals(want)) {
                            pendingDrops.remove(k);
                            dropsNo++;
                        }
                    }
                    return out.put("ok", true);
                }
                case "load_quests": {
                    JSONArray ids = body.optJSONArray("ids");
                    if (ids != null && ids.length() > 0) {
                        for (int offset = 0; offset < ids.length() && !stopping; offset += 30) {
                            int len = Math.min(30, ids.length() - offset);
                            Object[] arr = new Object[len];
                            for (int i = 0; i < len; i++) arr[i] = String.valueOf(ids.optInt(offset + i));
                            CompletableFuture<Void> qm = new CompletableFuture<>();
                            questMetaRequest.set(qm);
                            c.sendXt("getQuests", roomId, arr);
                            try {
                                SmartFoxClient.await(qm, 2, "getQuests");
                            } catch (Exception ignored) {
                            } finally {
                                questMetaRequest.compareAndSet(qm, null);
                            }
                            sleepSafe(100);
                        }
                    }
                    return out.put("ok", true);
                }
                case "accept_quest": {
                    String qid = String.valueOf(body.optInt("questId", 0));
                    c.sendXt("acceptQuest", roomId, qid);
                    JSONObject qm = questMeta.get(qid);
                    if (qm != null && !"c".equalsIgnoreCase(qm.optString("status"))) {
                        try { qm.put("status", "a"); } catch (Exception ignored) {}
                    }
                    sleepSafe(350);
                    return out.put("ok", true);
                }
                case "complete_quest": {
                    String qid = String.valueOf(body.optInt("questId", 0));
                    String rew = String.valueOf(body.optInt("rewardItemId", -1));
                    activeTurnInQuestId = qid;
                    CompletableFuture<JSONObject> ti = new CompletableFuture<>();
                    turnInRequest.set(ti);
                    try {
                        c.sendXtChecked("tryQuestComplete", roomId, qid, rew, body.optBoolean("special", false), "wvz");
                        JSONObject res = SmartFoxClient.await(ti, 5, "complete #" + qid);
                        return out.put("ok", res != null && res.optBoolean("ok", false));
                    } catch (Exception ignored) {
                        return out.put("ok", false);
                    } finally {
                        turnInRequest.compareAndSet(ti, null);
                        activeTurnInQuestId = null;
                    }
                }
                case "load_bank":
                    synchronized (bankIo) { loadBankSnapshot(c, true); }
                    return out.put("ok", true);
                case "to_bank":
                    return out.put("ok", moveToBank(String.valueOf(body.optInt("itemId", 0)), String.valueOf(body.optInt("charItemId", 0))));
                case "to_inv":
                    return out.put("ok", moveToInv(String.valueOf(body.optInt("itemId", 0)), String.valueOf(body.optInt("charItemId", 0))));
                case "house_to_bank":
                    return out.put("ok", moveHouseToBank(String.valueOf(body.optInt("itemId", 0)), String.valueOf(body.optInt("charItemId", 0))));
                case "load_shop": {
                    JSONObject info = loadShopInfo(c, body.optInt("shopId", 0));
                    if (info == null) return out.put("ok", false);
                    return out.put("ok", true).put("shop", new JSONObject()
                        .put("ID", info.optInt("ShopID", 0))
                        .put("Name", info.optString("sName", ""))
                        .put("Items", info.optJSONArray("items") != null ? info.optJSONArray("items") : new JSONArray()));
                }
                case "buy_item": {
                    try {
                        executeBuyItem(c, new JSONObject()
                            .put("shop_id", body.optInt("shopId", 0))
                            .put("item_id", body.optInt("itemId", 0))
                            .put("shop_item_id", body.optInt("shopItemId", -1))
                            .put("item", "")
                            .put("qty", body.optInt("quantity", 1))
                            .put("check_owned", false));
                        return out.put("ok", true);
                    } catch (Exception buyEx) {
                        return out.put("ok", false).put("reason", buyEx.getMessage());
                    }
                }
                case "sell_item": {
                    if (!allowSell) return out.put("ok", false).put("reason", "Penjualan item (allowSell) dimatikan oleh Operator.");
                    boolean ok = c.sendXtChecked("sellItem", roomId, String.valueOf(body.optInt("itemId", 0)), String.valueOf(body.optInt("quantity", 1)), String.valueOf(body.optInt("charItemId", 0)));
                    return out.put("ok", ok);
                }
                case "send_packet": {
                    String pkt = body.optString("packet", "");
                    if (pkt.toLowerCase(Locale.ROOT).contains("%buyitem%") || pkt.toLowerCase(Locale.ROOT).contains("%sellitem%")) {
                        return out.put("ok", false).put("reason", "Packet mentah buyItem/sellItem diblokir demi keamanan AC.");
                    }
                    if (pkt.startsWith("%xt%")) c.sendRaw(pkt);
                    return out.put("ok", true);
                }
                case "goto": {
                    String u = body.optString("username", "").trim();
                    if (!u.isEmpty()) c.sendXt("cmd", roomId, "goto", u);
                    sleepSafe(400);
                    return out.put("ok", true);
                }
                case "relogin": {
                    String wantSrv = body.optString("server", "").trim();
                    if (!wantSrv.isEmpty()) preferredServer = wantSrv;
                    reloginRequested = true;
                    c.destroy();
                    return out.put("ok", true);
                }
                case "logout": {
                    stopReason = "Logout diminta oleh script";
                    stopping = true;
                    c.destroy();
                    return out.put("ok", true);
                }
                default:
                    return out.put("ok", true);
            }
        } catch (Exception e) {
            try { return out.put("ok", false).put("reason", e.getMessage()); } catch (Exception ignored) { return out; }
        }
    }

    private void executeAkiwekScript(SmartFoxClient c) throws Exception {
        String hostUrl = "http://127.0.0.1:" + LocalHttpServer.PORT + "/internal/akiwek/" + akiwekSessionId;
        updateSummary(1, "Menjalankan Akiwek C#: " + scriptName, "running");
        log("[akiwek] memulai " + scriptName + ".cs via CoreCLR Roslyn (" + hostUrl + ")...");
        String err = AkiwekNativeBridge.startScript(
            akiwekSessionId,
            db.getAkiwekScriptsDir().getAbsolutePath(),
            scriptName + ".cs",
            akiwekRawContent,
            hostUrl,
            akiwekBridgeToken,
            akiwekOptionsJson,
            db.getAkiwekQuestDataFile().getAbsolutePath(),
            db.getAkiwekCacheDir().getAbsolutePath());
        if (err != null && !err.isEmpty()) {
            throw new ScriptControlError("Gagal menjalankan Akiwek C#: " + err);
        }
        try {
            while (!stopping && c.isConnected()) {
                if (akiwekFinishedSignal.await(500, TimeUnit.MILLISECONDS)) break;
            }
        } finally {
            AkiwekNativeBridge.stopScript(akiwekSessionId);
        }
    }
    private void sleepSafe(long ms) { if (stopping) return; try { Thread.sleep(ms); } catch (InterruptedException ignored) {} }
    private static String normalizeMap(String raw) {
        String map = ConditionEngine.itemKey(raw);
        return map.isEmpty() ? "battleon-99999" : map;
    }

    private static String baseMap(String area) {
        return area.replaceFirst("-[0-9]+$", "");
    }

    private static boolean matchesArea(String area, String requested) {
        if (area == null || requested == null || requested.isEmpty()) return false;
        return requested.equals(area) || (requested.equals(baseMap(requested)) && requested.equals(baseMap(area)));
    }
    private static String joinArgs(String[] args) {
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < args.length; i++) { if (i > 0) sb.append(' '); sb.append(args[i]); }
        return sb.toString();
    }
    private static long parseLong(String s) { try { return Long.parseLong(s.trim()); } catch (Exception e) { return 0; } }

    public static JSONObject normalizeItem(JSONObject raw, int idx) {
        JSONObject o = new JSONObject();
        if (raw == null) return o;
        try {
            String t = raw.optString("sType", raw.optString("type", "Item"));
            o.put("char_item_id", raw.optString("CharItemID", raw.optString("char_item_id", "ci-" + idx)));
            o.put("item_id", raw.optString("ItemID", raw.optString("item_id", String.valueOf(idx))));
            o.put("name", raw.optString("sName", raw.optString("name", "Unknown Item")));
            o.put("type", t);
            o.put("slot", raw.optString("sES", raw.optString("slot", "")));
            o.put("ac", raw.optInt("bCoins", 0) != 0);
            o.put("equipped", raw.optInt("bEquip", 0) != 0);
            o.put("member", raw.optInt("bUpg", 0) != 0);
            o.put("level", raw.optInt("iLvl", 1));
            o.put("quantity", raw.optInt("iQtyNow", raw.optInt("iQty", raw.optInt("quantity", 1))));
            o.put("max_stack", raw.optInt("iStk", 1));
            o.put("rarity", raw.optInt("iRty", 10));
            o.put("meta", raw.optString("sMeta", raw.optString("meta", "")));
        } catch (Exception ignored) {}
        return o;
    }

    public static JSONObject normalizeFaction(JSONObject raw) {
        JSONObject o = new JSONObject();
        if (raw == null) return o;
        try {
            long xp = raw.optLong("iRep", raw.optLong("xp", 0));
            int rank = 1;
            for (int i = 1; i < RANK_TABLE.length; i++) if (xp >= RANK_TABLE[i]) rank = i + 1;
            int base = RANK_TABLE[rank - 1];
            int next = rank >= 10 ? 302500 : RANK_TABLE[rank];
            o.put("name", raw.optString("sName", raw.optString("name", "Unknown")));
            o.put("rank", rank);
            o.put("xp", xp);
            o.put("next_xp", next);
            o.put("current_xp", rank >= 10 ? next : Math.max(0, xp - base));
            o.put("required_xp", rank >= 10 ? next : Math.max(1, next - base));
            o.put("maxed", rank >= 10);
        } catch (Exception ignored) {}
        return o;
    }
}
