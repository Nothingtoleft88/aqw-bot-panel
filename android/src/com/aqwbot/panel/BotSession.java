package com.aqwbot.panel;

import android.content.ContentValues;
import android.database.sqlite.SQLiteDatabase;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONObject;

public final class BotSession {
    private static final int[] RANK_TABLE = {0, 900, 3600, 10000, 22500, 44100, 78400, 129600, 202500, 302500};

    private static final class Mob {
        String monMapId;
        String name;
        String frame;
        int hp;
        int hpMax;
        int state;
    }

    private final PanelDb db;
    private final long userId;
    private final long botId;
    private final String botLabel;
    private final long runId;
    private final Long characterId;
    private final String usernameInit;
    private final String password;
    private final String preferredServer;
    private final String scriptName;
    private final String scriptCategory;
    private final JSONArray commands;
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
    private final Set<String> scriptNeededItems;
    private final Map<String, Integer> labelIndex = new HashMap<>();

    private volatile boolean stopping = false;
    private volatile SmartFoxClient client = null;
    private Thread runnerThread;
    private final long startedAt = System.currentTimeMillis();
    private volatile long lastProgressAt = System.currentTimeMillis();
    private volatile int logoutWarnings = 0;
    private final Set<String> triedServers = new HashSet<>();
    private String activeServerName;
    private String username;
    private String userIdAqw = "";
    private int roomId = 1;
    private String currentMap = "";
    private String currentCell = "Enter";
    private int actionId = 0;
    private int playerLevel = 1;
    private int playerHp = 0;
    private int playerMaxHp = 0;
    private boolean playerDead = false;
    private boolean inCombat = false;
    private long lastTferAt = 0;
    private int bagSlots = 60;
    private int bankSlots = 100;
    private long gold = 0;
    private long acs = 0;
    private boolean goldCapWarned = false;
    private boolean bagFullWarned = false;
    private JSONArray inventory = new JSONArray();
    private JSONArray bank = new JSONArray();
    private JSONArray reputation = new JSONArray();
    private final Map<String, Integer> tempInventory = new ConcurrentHashMap<>();
    private final Map<String, Integer> sessionItems = new ConcurrentHashMap<>();
    private final Map<String, String> dropMap = new ConcurrentHashMap<>();
    private final Map<String, Long> skillLastUsed = new HashMap<>();
    private final List<Mob> roomMonsters = new ArrayList<>();
    private ClassProfiles.Profile classProfile;

    private volatile CountDownLatch moveLatch;
    private volatile CountDownLatch invLatch;
    private volatile CountDownLatch bankLatch;
    private final AtomicReference<JSONObject> shopRef = new AtomicReference<>(null);
    private volatile CountDownLatch shopLatch;

    private final JSONObject summary = new JSONObject();
    private int kills = 0, deaths = 0, questsDone = 0, reconnects = 0, restarts = 0, stuckRestarts = 0, serverHops = 0, skippedSteps = 0, dropsOk = 0, dropsNo = 0;
    private long sessionGold = 0, sessionExp = 0;
    private final JSONArray sessionDrops = new JSONArray();
    private final JSONArray sessionReps = new JSONArray();
    private JSONObject activeTarget = null;
    private final Runnable onFinished;

    public BotSession(PanelDb db, JSONObject botCfg, long runId, String scriptName, String scriptCategory, JSONArray commands, String username, String password, Runnable onFinished) {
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
        this.onFinished = onFinished;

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
        this.scriptNeededItems = ConditionEngine.extractScriptItemNames(this.commands);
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

    public void start() {
        runnerThread = new Thread(this::runOuterLoop, "aqw-bot-" + botId);
        runnerThread.setDaemon(true);
        runnerThread.start();
    }

    public void stop(String reason) {
        if (stopping) return;
        stopping = true;
        log("[worker] stop requested: " + reason);
        SmartFoxClient c = client;
        if (c != null) c.destroy();
        if (runnerThread != null) runnerThread.interrupt();
        finishRun(reason, null);
    }

    public boolean refreshInventory() {
        SmartFoxClient c = client;
        if (c == null || !c.loggedIn) return false;
        c.sendXt("retrieveInventory", roomId, userIdAqw);
        log("[inv] meminta refresh inventory & reputation...");
        return true;
    }

    public boolean requestBankLoad() {
        SmartFoxClient c = client;
        if (c == null || !c.loggedIn) return false;
        c.sendXt("loadBank", roomId, "All");
        log("[bank] meminta daftar item Bank dari server...");
        return true;
    }

    public synchronized boolean moveToBank(String itemId, String charItemId) {
        SmartFoxClient c = client;
        if (c == null || !c.loggedIn || itemId == null || charItemId == null) return false;
        c.sendXt("bankFromInv", roomId, itemId, charItemId);
        JSONArray next = new JSONArray();
        for (int i = 0; i < inventory.length(); i++) {
            JSONObject it = inventory.optJSONObject(i);
            if (it == null) continue;
            if (charItemId.equals(it.optString("char_item_id")) || itemId.equals(it.optString("item_id"))) {
                try { it.put("equipped", false); } catch (Exception ignored) {}
                bank.put(it);
                log("[bank] pindah ke Bank: " + it.optString("name"));
            } else {
                next.put(it);
            }
        }
        inventory = next;
        persistCharacter();
        return true;
    }

    public synchronized boolean moveToInv(String itemId, String charItemId) {
        SmartFoxClient c = client;
        if (c == null || !c.loggedIn || itemId == null || charItemId == null) return false;
        c.sendXt("bankToInv", roomId, itemId, charItemId);
        JSONArray next = new JSONArray();
        for (int i = 0; i < bank.length(); i++) {
            JSONObject it = bank.optJSONObject(i);
            if (it == null) continue;
            if (charItemId.equals(it.optString("char_item_id")) || itemId.equals(it.optString("item_id"))) {
                try { it.put("equipped", false); } catch (Exception ignored) {}
                inventory.put(it);
                log("[bank] tarik ke Inventory: " + it.optString("name"));
            } else {
                next.put(it);
            }
        }
        bank = next;
        persistCharacter();
        return true;
    }

    public int autoBankAcItems() {
        List<String[]> toMove = new ArrayList<>();
        synchronized (this) {
            for (int i = 0; i < inventory.length(); i++) {
                JSONObject it = inventory.optJSONObject(i);
                if (it == null || !it.optBoolean("ac") || it.optBoolean("equipped")) continue;
                if ("Class".equals(it.optString("type"))) continue;
                String nm = it.optString("name", "").toLowerCase(Locale.ROOT);
                if (!stopItem.isEmpty() && nm.contains(stopItem.toLowerCase(Locale.ROOT))) continue;
                if (!targetClassUnlock.isEmpty() && nm.contains(targetClassUnlock.toLowerCase(Locale.ROOT))) continue;
                boolean req = false;
                for (String s : scriptNeededItems) if (nm.equals(s) || nm.contains(s)) { req = true; break; }
                if (!req) toMove.add(new String[]{it.optString("item_id"), it.optString("char_item_id")});
            }
        }
        int moved = 0;
        for (String[] pair : toMove) {
            if (stopping || moved >= 15) break;
            if (moveToBank(pair[0], pair[1])) {
                moved++;
                sleepSafe(400);
            }
        }
        if (moved > 0) log("[bank] auto-bank selesai: " + moved + " item AC disimpan");
        return moved;
    }

    private void runOuterLoop() {
        int attempt = 0;
        while (!stopping) {
            try {
                connectAndExecute();
                if (stopping || !loopScript) break;
            } catch (Exception e) {
                if (stopping) break;
                log("[net] terputus: " + e.getMessage());
                if (!autoReconnect) {
                    finishRun(e.getMessage(), e.getMessage());
                    return;
                }
                attempt++;
                reconnects = attempt;
                long waitMs = Math.min(30_000L, 2000L * attempt);
                updateSummary(summary.optInt("step", 1), "Reconnect dalam " + (waitMs / 1000) + "s...", "running");
                sleepSafe(waitMs);
            }
        }
        if (!stopping) {
            finishRun("Script selesai (mode non-loop)", null);
        }
    }

    private void connectAndExecute() throws Exception {
        log("[auth] login HTTP ke API AQW untuk " + usernameInit + "...");
        AqwApi.AuthResult auth = AqwApi.login(usernameInit, password);
        this.userIdAqw = auth.userId;
        this.username = auth.username;

        AqwApi.ServerInfo chosen = null;
        if (autoServerHop && !triedServers.isEmpty()) {
            int bestCount = Integer.MAX_VALUE;
            for (AqwApi.ServerInfo s : auth.servers) {
                if (s.online && !triedServers.contains(s.name.toLowerCase(Locale.ROOT)) && s.count < bestCount) {
                    bestCount = s.count;
                    chosen = s;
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
        lastProgressAt = System.currentTimeMillis();

        final CountDownLatch loginLatch = new CountDownLatch(1);
        final AtomicReference<String> loginErr = new AtomicReference<>(null);
        invLatch = new CountDownLatch(1);
        moveLatch = new CountDownLatch(1);

        final SmartFoxClient[] ref = new SmartFoxClient[1];
        SmartFoxClient c = new SmartFoxClient(chosen.ip, chosen.port, new SmartFoxClient.Listener() {
            boolean sent = false;
            @Override public void onApiOk() { if (!sent) { sent = true; ref[0].sendLogin(auth.username, auth.token); } }
            @Override public void onRndK() { if (!sent) { sent = true; ref[0].sendLogin(auth.username, auth.token); } }
            @Override public void onApiKo() { loginErr.set("apiKO: versi client ditolak"); loginLatch.countDown(); }
            @Override public void onJoinOk(int rid) { roomId = rid; log("[room] joinOK roomId=" + rid); }
            @Override public void onXt(String cmd, String rid, String[] args, String raw) { handleXt(cmd, args, raw, loginLatch, loginErr); }
            @Override public void onJson(JSONObject json) { handleJson(json); }
            @Override public void onError(Exception e) { log("[socket-err] " + e.getMessage()); loginLatch.countDown(); }
            @Override public void onClose(boolean byCaller) { if (!byCaller) loginLatch.countDown(); }
        });
        ref[0] = c;
        this.client = c;

        log("[net] connecting " + chosen.name + " (" + chosen.ip + ":" + chosen.port + ")...");
        c.connect();
        if (!loginLatch.await(15, TimeUnit.SECONDS)) throw new Exception("Timeout menunggu loginResponse");
        if (loginErr.get() != null) throw new Exception(loginErr.get());
        c.loggedIn = true;
        log("[auth] loginResponse sukses (userId=" + userIdAqw + ")");

        c.sendXt("firstJoin", 1);
        sleepSafe(600);
        if (stopping) return;
        c.sendXt("retrieveInventory", roomId, userIdAqw);
        c.sendXt("getQuests", roomId);
        invLatch.await(8, TimeUnit.SECONDS);
        moveLatch.await(4, TimeUnit.SECONDS);
        if (stopping) return;

        // Class equip & auto-enhance
        String activeCls = selectedClass;
        for (int i = 0; i < inventory.length(); i++) {
            JSONObject it = inventory.optJSONObject(i);
            if (it == null) continue;
            boolean isCls = "Class".equals(it.optString("type")) || "ar".equalsIgnoreCase(it.optString("slot"));
            if (!isCls) continue;
            if (!selectedClass.isEmpty() && it.optString("name").equalsIgnoreCase(selectedClass)) {
                if (!it.optBoolean("equipped")) {
                    c.sendXt("equipItem", roomId, it.optString("item_id"));
                    log("[class] equip " + it.optString("name"));
                    sleepSafe(500);
                }
                activeCls = it.optString("name");
                break;
            } else if (selectedClass.isEmpty() && it.optBoolean("equipped")) {
                activeCls = it.optString("name");
            }
        }
        classProfile = ClassProfiles.getClassProfile(activeCls);
        log("[class] profile=" + classProfile.label + " | mode=" + combatMode);
        if (autoEnhance && !stopping) runAutoEnhance(c);
        if (autoBankAc && !stopping) autoBankAcItems();

        executeCommands(c);
    }

    private void handleXt(String cmd, String[] args, String raw, CountDownLatch loginLatch, AtomicReference<String> loginErr) {
        if ("loginResponse".equals(cmd)) {
            boolean ok = args.length > 0 && ("true".equals(args[0]) || "1".equals(args[0]));
            if (ok) { if (args.length > 1 && !"-1".equals(args[1])) userIdAqw = args[1]; }
            else loginErr.set("loginResponse ditolak server");
            loginLatch.countDown();
            return;
        }
        if ("server".equals(cmd)) { log("[srv] " + joinArgs(args)); return; }
        if ("warning".equals(cmd) || "notify".equals(cmd)) { log("[warn] " + joinArgs(args)); return; }
        if ("logoutWarning".equals(cmd)) {
            logoutWarnings++;
            log("[warn] logoutWarning #" + logoutWarnings);
            return;
        }
        if ("ccqr".equals(cmd)) {
            questsDone++;
            lastProgressAt = System.currentTimeMillis();
            log("[quest] quest selesai (total=" + questsDone + ")");
            return;
        }
        if ("dropItem".equals(cmd) && args.length > 0 && !args[0].isEmpty()) {
            String rawDrop = args[0];
            ConditionEngine.DropDecision d = ConditionEngine.decideDropAction(rawDrop, dropMode, dropWhitelist, dropBlacklist, scriptNeededItems, stopItem);
            if (!d.accept) {
                dropsNo++;
                log("[drop] tolak (" + d.reason + "): " + rawDrop);
                return;
            }
            if (rawDrop.matches("\\d+")) {
                dropMap.put(rawDrop, rawDrop);
                if (client != null) client.sendXt("getDrop", roomId, rawDrop);
            }
            dropsOk++;
            recordItemGain(rawDrop, 1, rawDrop);
            log("[drop] ambil drop (" + d.reason + "): " + rawDrop);
            return;
        }
        if ("addGoldExp".equals(cmd) && args.length >= 2) {
            long g = parseLong(args[0]), e = parseLong(args[1]);
            long r = args.length > 2 ? parseLong(args[2]) : 0;
            String f = args.length > 3 ? args[3] : targetFaction;
            if (g > 0) sessionGold += g;
            if (e > 0) sessionExp += e;
            if (r > 0 && !f.isEmpty()) recordRepGain(f, r);
            if (g > 0 || e > 0 || r > 0) log("[reward] +" + g + " gold, +" + e + " exp" + (r > 0 ? ", +" + r + " rep (" + f + ")" : ""));
        }
    }

    private void handleJson(JSONObject json) {
        JSONObject b = json.optJSONObject("b");
        JSONObject obj = b != null ? b.optJSONObject("o") : json;
        if (obj == null) return;
        String cmd = obj.optString("cmd", "");

        if ("loadInventoryBig".equals(cmd) || obj.optJSONArray("items") != null && !"dropItem".equals(cmd) && !"loadBank".equals(cmd)) {
            JSONArray rawItems = obj.optJSONArray("items");
            if (rawItems == null) rawItems = new JSONArray();
            JSONArray normInv = new JSONArray();
            for (int i = 0; i < rawItems.length(); i++) normInv.put(normalizeItem(rawItems.optJSONObject(i), i));
            synchronized (this) {
                inventory = normInv;
                if (obj.has("iGold")) gold = obj.optLong("iGold", gold);
                if (obj.has("iCoins")) acs = obj.optLong("iCoins", acs);
                if (obj.has("iLvl")) playerLevel = obj.optInt("iLvl", playerLevel);
                if (obj.has("iBagSlots")) bagSlots = Math.max(10, obj.optInt("iBagSlots", bagSlots));
                if (obj.has("iBankSlots")) bankSlots = Math.max(10, obj.optInt("iBankSlots", bankSlots));
                JSONArray rawFac = obj.optJSONArray("factions");
                if (rawFac != null) {
                    JSONArray normFac = new JSONArray();
                    for (int i = 0; i < rawFac.length(); i++) normFac.put(normalizeFaction(rawFac.optJSONObject(i)));
                    reputation = normFac;
                }
            }
            lastProgressAt = System.currentTimeMillis();
            persistCharacter();
            checkWarnings();
            log("[inv] loaded " + inventory.length() + "/" + bagSlots + " items, " + reputation.length() + " factions");
            if (!targetFaction.isEmpty()) {
                int rank = ConditionEngine.getFactionRank(reputation, targetFaction);
                if (rank >= 10) {
                    Notifier.notifyEvent(db, userId, "rank10", "Rank 10 Tercapai: " + targetFaction, username + " sudah Rank 10 " + targetFaction + "!", botLabel, botId);
                    stop(targetFaction + " sudah mencapai Rank 10!");
                }
            }
            if (invLatch != null) invLatch.countDown();
            return;
        }
        if ("loadBank".equals(cmd) || obj.optJSONArray("bankItems") != null) {
            JSONArray raw = obj.optJSONArray("items");
            if (raw == null) raw = obj.optJSONArray("bankItems");
            if (raw == null) raw = new JSONArray();
            JSONArray norm = new JSONArray();
            for (int i = 0; i < raw.length(); i++) norm.put(normalizeItem(raw.optJSONObject(i), i));
            synchronized (this) { bank = norm; }
            persistCharacter();
            log("[bank] loaded " + bank.length() + " item dari Bank");
            if (bankLatch != null) bankLatch.countDown();
            return;
        }
        if ("loadShop".equals(cmd) && obj.optJSONObject("shopinfo") != null) {
            shopRef.set(obj.optJSONObject("shopinfo"));
            if (shopLatch != null) shopLatch.countDown();
            return;
        }
        if ("moveToArea".equals(cmd)) {
            if (obj.has("areaId")) roomId = obj.optInt("areaId", roomId);
            currentMap = obj.optString("areaName", "").toLowerCase(Locale.ROOT).split("-")[0];
            currentCell = "Enter";
            inCombat = false;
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
            log("[map] masuk " + obj.optString("areaName", currentMap) + " (roomId=" + roomId + ", mobs=" + roomMonsters.size() + ")");
            if (moveLatch != null) moveLatch.countDown();
            return;
        }
        if ("dropItem".equals(cmd) && obj.optJSONObject("items") != null) {
            JSONObject items = obj.optJSONObject("items");
            Iterator<String> it = items.keys();
            while (it.hasNext()) {
                String id = it.next();
                JSONObject o = items.optJSONObject(id);
                if (o == null) continue;
                String nm = o.optString("sName", id);
                int qty = o.optInt("iQty", 1);
                boolean isAc = o.optInt("bCoins", 0) != 0;
                ConditionEngine.DropDecision d = ConditionEngine.decideDropAction(nm, dropMode, dropWhitelist, dropBlacklist, scriptNeededItems, stopItem);
                if (!d.accept) {
                    dropsNo++;
                    log("[drop] tolak (" + d.reason + "): " + nm);
                    continue;
                }
                dropMap.put(nm.toLowerCase(Locale.ROOT), id);
                if (client != null) client.sendXt("getDrop", roomId, id);
                dropsOk++;
                recordItemGain(nm, qty, id);
                lastProgressAt = System.currentTimeMillis();
                log("[drop] auto-pickup (" + d.reason + "): " + nm + " ×" + qty);
                if (isAc || o.optInt("iRty", 0) >= 30 || (!stopItem.isEmpty() && nm.toLowerCase(Locale.ROOT).contains(stopItem.toLowerCase(Locale.ROOT)))) {
                    Notifier.notifyEvent(db, userId, "rare_drop", "Drop Didapat: " + nm, username + " mendapatkan " + nm + " ×" + qty, botLabel, botId);
                }
            }
            return;
        }
        if ("addItems".equals(cmd) && obj.optJSONObject("items") != null) {
            JSONObject items = obj.optJSONObject("items");
            Iterator<String> it = items.keys();
            while (it.hasNext()) {
                String id = it.next();
                JSONObject o = items.optJSONObject(id);
                if (o == null) continue;
                String nm = o.optString("sName", "");
                int qty = o.optInt("iQtyNow", o.optInt("iQty", 1));
                boolean isTemp = o.optInt("bTemp", 0) != 0;
                if (!nm.isEmpty()) {
                    if (isTemp) tempInventory.put(nm.toLowerCase(Locale.ROOT), qty);
                    else sessionItems.put(nm.toLowerCase(Locale.ROOT), qty);
                    lastProgressAt = System.currentTimeMillis();
                    if (!targetClassUnlock.isEmpty() && !targetClassUnlock.toLowerCase(Locale.ROOT).startsWith("all")) {
                        for (String a : targetClassUnlock.toLowerCase(Locale.ROOT).split("/")) {
                            if (!a.trim().isEmpty() && nm.toLowerCase(Locale.ROOT).contains(a.trim())) {
                                Notifier.notifyEvent(db, userId, "class_unlocked", "Class Unlock: " + nm, "Selamat! " + username + " berhasil dapat " + nm, botLabel, botId);
                                stop("Class " + nm + " berhasil didapatkan!");
                                return;
                            }
                        }
                    }
                }
            }
            return;
        }
        if ("ccqr".equals(cmd)) {
            questsDone++;
            lastProgressAt = System.currentTimeMillis();
            long g = obj.optLong("iGold", 0), e = obj.optLong("iExp", 0), r = obj.optLong("iRep", 0);
            String fac = obj.optString("sFactionName", targetFaction);
            if (g > 0) sessionGold += g;
            if (e > 0) sessionExp += e;
            if (r > 0 && !fac.isEmpty()) recordRepGain(fac, r);
            log("[quest] turn-in sukses! #" + obj.optString("QuestID", "?") + " (+" + r + " rep, +" + g + " gold)");
            return;
        }
        if ("ct".equals(cmd)) {
            JSONObject ms = obj.optJSONObject("m");
            if (ms != null) {
                synchronized (roomMonsters) {
                    Iterator<String> keys = ms.keys();
                    while (keys.hasNext()) {
                        String mid = keys.next();
                        JSONObject st = ms.optJSONObject(mid);
                        if (st == null) continue;
                        for (Mob m : roomMonsters) {
                            if (!m.monMapId.equals(mid)) continue;
                            int prev = m.state;
                            if (st.has("intHP")) m.hp = Math.max(0, st.optInt("intHP", m.hp));
                            if (st.has("intHPMax")) m.hpMax = Math.max(1, st.optInt("intHPMax", m.hpMax));
                            if (st.has("intState")) m.state = st.optInt("intState", m.state);
                            if (activeTarget != null && mid.equals(activeTarget.optString("id"))) {
                                try { activeTarget.put("hp", m.hp).put("hp_max", m.hpMax); } catch (Exception ignored) {}
                            }
                            if (prev != 0 && (m.state == 0 || m.hp <= 0)) {
                                m.state = 0; m.hp = 0; kills++;
                                lastProgressAt = System.currentTimeMillis();
                                log("[kill] " + m.name + " mati! (total kill=" + kills + ")");
                            }
                        }
                    }
                }
            }
            JSONObject ps = obj.optJSONObject("p");
            if (ps != null) {
                JSONObject me = ps.optJSONObject(username.toLowerCase(Locale.ROOT));
                if (me == null) me = ps.optJSONObject(username);
                if (me != null) {
                    if (me.has("intHP")) playerHp = me.optInt("intHP", playerHp);
                    if (me.has("intHPMax")) playerMaxHp = me.optInt("intHPMax", playerMaxHp);
                    if (me.has("intState")) {
                        int st = me.optInt("intState", 1);
                        inCombat = st == 2;
                        if (st == 0 && !playerDead) { playerDead = true; deaths++; log("[death] karakter mati — menunggu respawn..."); }
                        else if (st != 0) playerDead = false;
                    }
                }
            }
        }
    }

    private void executeCommands(SmartFoxClient c) throws Exception {
        int len = Math.max(1, commands.length());
        int idx = 0;
        while (!stopping && c.isConnected()) {
            // Watchdog check
            long idleSec = (System.currentTimeMillis() - lastProgressAt) / 1000L;
            if (idleSec >= watchdogTimeoutSec || logoutWarnings >= 3) {
                String why = logoutWarnings >= 3 ? "logoutWarning berulang" : ("stuck " + idleSec + "s");
                logoutWarnings = 0;
                lastProgressAt = System.currentTimeMillis();
                stuckRestarts++;
                if (autoServerHop) {
                    triedServers.add(activeServerName.toLowerCase(Locale.ROOT));
                    serverHops++;
                    Notifier.notifyEvent(db, userId, "watchdog_hop", "Watchdog Auto Server-Hop", botLabel + ": " + why + " di " + activeServerName, botLabel, botId);
                }
                log("[watchdog] " + why + " — memaksa reconnect...");
                c.destroy();
                throw new Exception("Watchdog: " + why);
            }

            JSONObject cmd = commands.length() > 0 ? commands.optJSONObject(idx) : new JSONObject().put("type", "delay").put("ms", 2000).put("label", "Idle");
            if (cmd == null) { idx++; continue; }
            String type = cmd.optString("type", "");
            updateSummary(idx + 1, cmd.optString("label", type), "running");

            if ("require".equals(type)) {
                idx++;
            } else if ("if_item".equals(type) || "if_bank".equals(type) || "if_rep".equals(type) || "if_gold".equals(type) || "if_class".equals(type) || "if_map".equals(type)) {
                ConditionEngine.EvalResult ev = ConditionEngine.evaluate(cmd, inventory, bank, tempInventory, sessionItems, reputation, gold, currentMap);
                if (ev.matched) {
                    skippedSteps++;
                    String g = cmd.optString("goto", "");
                    if (!g.isEmpty() && labelIndex.containsKey(g)) {
                        log("[cond] TRUE (" + ev.label + ") → goto [" + g + "]");
                        idx = labelIndex.get(g);
                        continue;
                    }
                    int skip = Math.max(1, cmd.optInt("skip", 1));
                    log("[cond] TRUE (" + ev.label + ") → skip " + skip + " step");
                    idx += skip + 1;
                    continue;
                }
                log("[cond] FALSE (" + ev.label + ") → lanjut");
                idx++;
            } else if ("bank_load".equals(type)) {
                bankLatch = new CountDownLatch(1);
                requestBankLoad();
                bankLatch.await(4, TimeUnit.SECONDS);
                idx++;
            } else if ("bank_in".equals(type)) {
                String nm = cmd.optString("item", "").toLowerCase(Locale.ROOT);
                for (int i = 0; i < inventory.length(); i++) {
                    JSONObject it = inventory.optJSONObject(i);
                    if (it != null && it.optString("name", "").toLowerCase(Locale.ROOT).contains(nm)) {
                        moveToBank(it.optString("item_id"), it.optString("char_item_id"));
                        break;
                    }
                }
                sleepSafe(450);
                idx++;
            } else if ("bank_out".equals(type)) {
                String nm = cmd.optString("item", "").toLowerCase(Locale.ROOT);
                for (int i = 0; i < bank.length(); i++) {
                    JSONObject it = bank.optJSONObject(i);
                    if (it != null && it.optString("name", "").toLowerCase(Locale.ROOT).contains(nm)) {
                        moveToInv(it.optString("item_id"), it.optString("char_item_id"));
                        break;
                    }
                }
                sleepSafe(450);
                idx++;
            } else if ("join".equals(type)) {
                String cleanMap = normalizeMap(cmd.optString("map", "battleon-99999"));
                String base = cleanMap.split("-")[0];
                if (!base.equalsIgnoreCase(currentMap)) {
                    if (inCombat || !"Enter".equals(currentCell)) {
                        c.sendXt("moveToCell", roomId, "Enter", "Spawn");
                        currentCell = "Enter"; inCombat = false; sleepSafe(650);
                    }
                    long since = System.currentTimeMillis() - lastTferAt;
                    if (since < 2600) sleepSafe(2600 - since);
                    lastTferAt = System.currentTimeMillis();
                    moveLatch = new CountDownLatch(1);
                    c.sendXt("cmd", roomId, "tfer", username, cleanMap);
                    moveLatch.await(7, TimeUnit.SECONDS);
                    sleepSafe(650);
                    lastProgressAt = System.currentTimeMillis();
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
                c.sendXt("tryQuestComplete", roomId, cmd.optString("quest_id", "0"), -1, "false");
                sleepSafe(700); idx++;
            } else if ("kill".equals(type)) {
                fightUntilKill(c, cmd.optString("target", "*"), 40000);
                idx++;
            } else if ("kill_for".equals(type)) {
                String item = cmd.optString("item", "");
                int qty = Math.max(1, cmd.optInt("qty", 1));
                long have = ConditionEngine.getTotalQty(inventory, bank, tempInventory, sessionItems, item);
                if (!item.isEmpty() && have >= qty) {
                    skippedSteps++;
                    log("[farm] skip! " + item + " sudah cukup (" + have + "/" + qty + ")");
                } else {
                    for (int r = 0; r < 25 && !stopping && c.isConnected(); r++) {
                        if (ConditionEngine.getTotalQty(inventory, bank, tempInventory, sessionItems, item) >= qty) break;
                        fightUntilKill(c, cmd.optString("target", "*"), 35000);
                    }
                }
                idx++;
            } else if ("skill".equals(type)) {
                Mob m = findMob("*");
                if (m != null) {
                    if (!m.frame.equals(currentCell)) { c.sendXt("moveToCell", roomId, m.frame, "Left"); currentCell = m.frame; sleepSafe(300); }
                    actionId++;
                    int rawIdx = cmd.optInt("index", 1);
                    String sk = rawIdx <= 1 ? "aa" : "a" + Math.min(4, rawIdx);
                    c.sendXt("gar", roomId, actionId, sk + ">m:" + m.monMapId, "wvz");
                }
                sleepSafe(950); idx++;
            } else if ("get_drop".equals(type)) {
                String key = cmd.optString("item", "").toLowerCase(Locale.ROOT);
                String id = key.matches("\\d+") ? key : dropMap.get(key);
                if (id != null) c.sendXt("getDrop", roomId, id);
                sleepSafe(350); idx++;
            } else if ("delay".equals(type)) {
                sleepSafe(Math.min(10000, cmd.optInt("ms", 500)));
                idx++;
            } else if ("goto".equals(type) && labelIndex.containsKey(cmd.optString("target"))) {
                idx = labelIndex.get(cmd.optString("target"));
                restarts++;
                continue;
            } else {
                idx++;
            }

            if (stopping) break;
            if (!c.isConnected()) throw new Exception("Socket terputus.");
            if (idx >= len) {
                if (!loopScript) break;
                idx = 0; restarts++;
            }
        }
    }

    private void runAutoEnhance(SmartFoxClient c) {
        String resolved = (enhanceType != null && !"auto".equals(enhanceType)) ? enhanceType : classProfile.enhance;
        int[] shops = ClassProfiles.ENHANCE_SHOPS.getOrDefault(resolved, new int[]{147, 763});
        int shopId = playerLevel >= 50 ? shops[1] : shops[0];
        shopRef.set(null);
        shopLatch = new CountDownLatch(1);
        c.sendXt("loadShop", roomId, shopId);
        try { shopLatch.await(4, TimeUnit.SECONDS); } catch (Exception ignored) {}
        JSONObject info = shopRef.get();
        if (info == null || info.optJSONArray("items") == null) return;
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
        if (bestId.isEmpty() && sItems.length() > 0) bestId = sItems.optJSONObject(0).optString("ItemID", "");
        if (bestId.isEmpty()) return;
        for (int i = 0; i < inventory.length(); i++) {
            JSONObject it = inventory.optJSONObject(i);
            if (it == null || !it.optBoolean("equipped")) continue;
            String slot = it.optString("slot", "").toLowerCase(Locale.ROOT);
            if ("ar".equals(slot) || "weapon".equals(slot) || "he".equals(slot) || "ba".equals(slot)) {
                c.sendXt("enhanceItemShop", roomId, it.optString("char_item_id"), shopId, bestId);
                log("[enhance] → " + it.optString("name"));
                sleepSafe(800);
            }
        }
    }

    private Mob findMob(String targetName) {
        synchronized (roomMonsters) {
            if (roomMonsters.isEmpty()) return null;
            if (targetName != null && !targetName.isEmpty() && !"*".equals(targetName)) {
                String t = targetName.toLowerCase(Locale.ROOT);
                for (Mob m : roomMonsters) if (m.state != 0 && m.hp > 0 && m.name.toLowerCase(Locale.ROOT).contains(t)) return m;
                for (Mob m : roomMonsters) if (m.name.toLowerCase(Locale.ROOT).contains(t)) return m;
            }
            for (Mob m : roomMonsters) if (m.state != 0 && m.hp > 0 && m.frame.equals(currentCell)) return m;
            for (Mob m : roomMonsters) if (m.state != 0 && m.hp > 0) return m;
            return roomMonsters.get(0);
        }
    }

    private void fightUntilKill(SmartFoxClient c, String targetName, long maxMs) {
        Mob mob = findMob(targetName);
        if (mob == null) { log("[combat] tidak ada monster di " + currentMap); return; }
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
        long end = System.currentTimeMillis() + maxMs;
        int startKills = kills;
        while (!stopping && c.isConnected() && System.currentTimeMillis() < end) {
            if (playerDead) { sleepSafe(2000); c.sendXt("resPlayerTimed", roomId, userIdAqw); continue; }
            if (mob.state == 0 || mob.hp <= 0 || kills > startKills) break;
            String sk = ClassProfiles.pickNextSkill(classProfile, mode, skillLastUsed, System.currentTimeMillis());
            actionId++;
            c.sendXt("gar", roomId, actionId, sk + ">m:" + mob.monMapId, "wvz");
            if (playerMaxHp > 0 && playerHp > 0 && playerHp < playerMaxHp * 0.4) c.sendXt("restPlayer", roomId);
            sleepSafe(950);
        }
    }

    private void recordItemGain(String name, int qty, String itemId) {
        String key = name.toLowerCase(Locale.ROOT);
        int next = sessionItems.getOrDefault(key, 0) + qty;
        sessionItems.put(key, next);
        try {
            for (int i = 0; i < sessionDrops.length(); i++) {
                JSONObject d = sessionDrops.optJSONObject(i);
                if (d != null && key.equals(d.optString("name", "").toLowerCase(Locale.ROOT))) {
                    d.put("quantity", next);
                    return;
                }
            }
            sessionDrops.put(new JSONObject().put("item_id", itemId).put("name", name).put("quantity", next));
        } catch (Exception ignored) {}
        if (!stopItem.isEmpty() && key.equals(stopItem.toLowerCase(Locale.ROOT)) && next >= stopQty) {
            stop("Target item tercapai: " + name + " (" + next + "x)");
        }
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
            Notifier.notifyEvent(db, userId, "rank10", "Rank 10 Tercapai: " + facName, username + " sudah Rank 10!", botLabel, botId);
            stop(facName + " sudah mencapai Rank 10!");
        }
    }

    private void checkWarnings() {
        if (gold > 0 && ConditionEngine.isNearGoldCap(gold) && !goldCapWarned) {
            goldCapWarned = true;
            log("[warn] Gold mendekati cap (" + gold + " / 100.000.000)!");
            Notifier.notifyEvent(db, userId, "gold_cap", "Gold Mendekati Cap", username + ": " + gold + " / 100.000.000", botLabel, botId);
        }
        if (inventory.length() > 0 && ConditionEngine.isBagNearFull(inventory.length(), bagSlots) && !bagFullWarned) {
            bagFullWarned = true;
            log("[warn] Bag hampir penuh (" + inventory.length() + "/" + bagSlots + ")!");
            Notifier.notifyEvent(db, userId, "bag_full", "Bag Hampir Penuh", username + ": " + inventory.length() + "/" + bagSlots, botLabel, botId);
        }
    }

    private void persistCharacter() {
        if (characterId == null) return;
        ContentValues v = new ContentValues();
        v.put("gold", gold);
        v.put("acs", acs);
        v.put("bag_slots", bagSlots);
        v.put("bank_slots", bankSlots);
        v.put("inventory_json", inventory.toString());
        v.put("bank_json", bank.toString());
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

    private void updateSummary(int step, String stage, String state) {
        try {
            summary.put("id", "run-" + runId).put("state", state).put("stage", stage)
                .put("step", step).put("steps", Math.max(1, commands.length())).put("loop", loopScript)
                .put("gold", sessionGold).put("exp", sessionExp).put("kills", kills).put("deaths", deaths)
                .put("quests_completed", questsDone)
                .put("duration_seconds", Math.max(0, (System.currentTimeMillis() - startedAt) / 1000))
                .put("reconnects", reconnects).put("script_restarts", restarts).put("stuck_restarts", stuckRestarts)
                .put("server_hops", serverHops).put("skipped_steps", skippedSteps)
                .put("drops_accepted", dropsOk).put("drops_rejected", dropsNo)
                .put("bag_slots", bagSlots).put("bank_slots", bankSlots).put("bank_count", bank.length())
                .put("gold_cap", ConditionEngine.GOLD_CAP).put("active_server", activeServerName)
                .put("items", sessionDrops).put("reputation", sessionReps)
                .put("target", activeTarget == null ? JSONObject.NULL : activeTarget)
                .put("requirements", ConditionEngine.buildRequirements(commands, scriptName, inventory, bank, tempInventory, sessionItems, reputation, gold, stopItem, stopQty));
            ContentValues v = new ContentValues();
            v.put("summary_json", summary.toString());
            v.put("updated_at", PanelDb.nowIso());
            db.getWritableDatabase().update("bot_runs", v, "id = ?", new String[]{String.valueOf(runId)});
            SseHub.emit(botId, "summary", new JSONObject().put("bot_id", botId).put("run_id", runId).put("summary", summary).put("status", "running".equals(state) ? "running" : "stopped").toString());
        } catch (Exception ignored) {}
    }

    private void finishRun(String reason, String error) {
        String now = PanelDb.nowIso();
        updateSummary(summary.optInt("step", 1), reason, "stopped");
        SQLiteDatabase w = db.getWritableDatabase();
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
        w.update("bots", bv, "id = ?", new String[]{String.valueOf(botId)});
        JSONObject payload = db.buildBotPayload(botId);
        if (payload != null) SseHub.emit(botId, "status", "{\"bot\":" + payload.toString() + "}");
        if (!"App shutdown".equals(reason) && !"Restarted".equals(reason)) {
            Notifier.notifyEvent(db, userId, "bot_stopped", "Bot Berhenti: " + botLabel, reason, botLabel, botId);
        }
        if (onFinished != null) onFinished.run();
    }

    private void log(String text) { db.appendLog(runId, botId, text); }
    private void sleepSafe(long ms) { if (stopping) return; try { Thread.sleep(ms); } catch (InterruptedException ignored) {} }
    private static String normalizeMap(String raw) {
        String s = raw == null ? "battleon-99999" : raw.trim().toLowerCase(Locale.ROOT);
        String[] p = s.split("-");
        if (p.length == 1) return p[0];
        if (p[1].matches("\\d+")) return p[0] + "-" + p[1];
        return p[0] + "-99999";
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
            o.put("quantity", raw.optInt("iQty", 1));
            o.put("max_stack", raw.optInt("iStk", 1));
            o.put("rarity", raw.optInt("iRty", 10));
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
