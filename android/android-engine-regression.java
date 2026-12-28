package com.aqwbot.panel;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.util.Arrays;
import java.util.Base64;
import java.util.HashMap;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.FutureTask;
import java.util.concurrent.TimeUnit;
import java.util.zip.DeflaterOutputStream;
import org.json.JSONArray;
import org.json.JSONObject;

final class AndroidEngineRegression {
    public static void main(String[] args) throws Exception {
        parserAndConditions();
        httpAndSchedule();
        handshakeAndFrames();
        questVerification();
        cancellation();
        System.out.println("Android engine regression passed");
    }

    private static void parserAndConditions() throws Exception {
        JSONArray commands = GbotParser.parse("\uFEFFlabel FARM\nif_gold >= 100 goto FARM\nif_class Alpha / Beta\nif_bank Dust >= 3\nif_map town-2").commands;
        check(commands.length() == 5, "Plain condition command count");
        check("FARM".equals(commands.getJSONObject(1).getString("goto")), "Conditional branch");
        check(commands.getJSONObject(1).getLong("amount") == 100L, "Conditional amount");
        check("if_bank".equals(commands.getJSONObject(3).getString("type")), "Bank condition");
        JSONObject farm = GbotParser.parse("[{\"type\":\"kill_for\",\"target\":\"*\",\"item\":\"Dust\",\"qty\":3}]").commands.getJSONObject(0);
        check("available".equals(farm.getString("scope")), "Farming default scope");
        JSONArray legacy = new JSONArray().put(new JSONObject(farm.toString()).put("scope", "total"));
        JSONObject implicitFarm = new JSONObject(farm.toString());
        implicitFarm.remove("scope");
        String implicit = new JSONArray().put(implicitFarm).toString();
        GbotParser.restoreFarmScopes(legacy, implicit);
        check("available".equals(legacy.getJSONObject(0).getString("scope")), "Legacy farm default is repaired");
        JSONArray explicit = new JSONArray().put(new JSONObject(farm.toString()).put("scope", "total"));
        GbotParser.restoreFarmScopes(explicit, explicit.toString());
        check("total".equals(explicit.getJSONObject(0).getString("scope")), "Explicit total is preserved");

        check(AqwApi.bankItems(new JSONObject().put("cmd", "ignored").put("bankItems", new JSONArray())).length() == 0,
            "Recognize an empty Bank response by its explicit snapshot field");
        check(AqwApi.bankItems(new JSONObject().put("cmd", "loadInventoryBig").put("items", new JSONArray())) == null,
            "Inventory is not a Bank response");
        JSONObject balances = new JSONObject().put("intGold", 12345).put("intCoins", 70);
        check(AqwApi.balance(balances, "iGold", "intGold") == 12345L, "Recognize user-data gold");
        check(AqwApi.balance(balances, "iCoins", "intCoins") == 70L, "Recognize user-data ACs");
        reject("label A\nlabel A");
        reject("goto UNKNOWN");
        reject("if_item Dust ! 2");
        reject("if_item Dust >= 2 goto");
        reject("[{\"type\":\"if_gold\",\"amount\":10,\"skip\":2147483648}]");
        reject("[{\"type\":\"if_gold\",\"amount\":10,\"skip\":-1}]");
        reject("[{\"type\":\"if_gold\",\"amount\":10,\"goto\":2}]");
        reject("[broken");

        JSONArray seed = new JSONArray(Files.readString(Path.of("android", "assets", "seed", "scripts.json")));
        for (int i = 0; i < seed.length(); i++) {
            JSONObject script = seed.getJSONObject(i);
            GbotParser.validate(script.getJSONArray("commands"));
            if ("akiwek-cs".equals(script.optString("source_format"))) {
                check(!script.optString("raw_content").isEmpty(), "Akiwek seed raw_content present");
                check(!script.optJSONObject("akiwek_meta").optString("saga").isEmpty(), "Akiwek story seed saga present");
            } else {
                GbotParser.parse(script.getString("raw_content"));
            }
        }

        // Verify 9 new feature helpers on Android parity
        JSONArray boostInv = new JSONArray()
            .put(new JSONObject().put("item_id", "27552").put("name", "XP Boost! (1 hr)").put("equipped", false))
            .put(new JSONObject().put("item_id", "5001").put("name", "Cape of Awe").put("equipped", true).put("meta", "exp:25,dmgAll:1.15"));
        check("27552".equals(ConditionEngine.findBoostItem(boostInv, "xp", "").optString("item_id")), "Find XP boost item");
        JSONObject gear = ConditionEngine.parseGearBoosts(boostInv);
        check(gear.optInt("exp") == 25 && gear.optInt("dmgAll") == 15, "Parse gear sMeta boosts");

        Map<String, Long> achs = new HashMap<>();
        achs.put("id0", 1L << 6);
        check(Boolean.TRUE.equals(ConditionEngine.checkAchievementBit(achs, "id0", 6)), "Achievement bit 6 set");
        check(Boolean.FALSE.equals(ConditionEngine.checkAchievementBit(achs, "id0", 3)), "Achievement bit 3 unset");
        check(ConditionEngine.checkAchievementBit(achs, "id1", 0) == null, "Missing achievement bit unknown");

        JSONObject rateSummary = new JSONObject()
            .put("duration_seconds", 1800)
            .put("gold", 50000).put("exp", 10000).put("kills", 100).put("quests_completed", 10)
            .put("player_level", 50).put("player_exp", 10000).put("player_exp_to_level", 30000)
            .put("active_class", new JSONObject().put("gained", 5000).put("cp", 5000).put("remaining_cp", 5000).put("maxed", false));
        JSONObject rates = ConditionEngine.computeFarmingRates(rateSummary);
        check(rates.optLong("gold_per_hour") == 100000L && rates.optLong("eta_level_sec") == 3600L, "Compute farming rates & ETA");

        ClassProfiles.Profile lc = ClassProfiles.getClassProfile("ArchPaladin");
        Map<String, Long> targetAuras = new HashMap<>();
        targetAuras.put("counter attack", System.currentTimeMillis() + 5000L);
        ClassProfiles.SkillDecision hold = ClassProfiles.pickReactiveSkill(
            lc, "boss", new HashMap<>(), System.currentTimeMillis(),
            true, true, 60, 1000, 1000, 5000, 10000,
            new HashMap<>(), targetAuras, new JSONArray()
        );
        check(hold.holdReason != null && !hold.holdReason.isEmpty(), "Reflect aura holds skills");

        ClassProfiles.SkillDecision heal = ClassProfiles.pickReactiveSkill(
            lc, "boss", new HashMap<>(), System.currentTimeMillis(),
            true, true, 60, 300, 1000, 5000, 10000,
            new HashMap<>(), new HashMap<>(), new JSONArray()
        );
        check("a2".equals(heal.key), "Low HP triggers heal priority");

        JSONArray ext = GbotParser.parse("[{\"type\":\"use_boost\",\"boost_type\":\"cp\"},{\"type\":\"use_potion\",\"item\":\"Fate Tonic\"},{\"type\":\"sell_item\",\"item\":\"Junk\",\"qty\":1},{\"type\":\"if_quest\",\"slot\":-1,\"field\":\"id0\",\"index\":6,\"match\":\"completed\",\"goto\":\"END\"},{\"type\":\"label\",\"name\":\"END\"}]").commands;
        check(ext.length() == 5, "Extended boost/potion/sell/if_quest field commands parsed");

        JSONObject audit = GbotParser.analyze("[{\"$type\":\"Grimoire.Botting.Commands.Misc.CmdPacket, Grimoire\"},{\"type\":\"goto\",\"target\":\"NOWHERE\"}]");
        check(!audit.optBoolean("ok") && audit.optJSONArray("unsupported").length() >= 1 && audit.optJSONArray("broken_jumps").length() >= 1,
            "Analyze reports unsupported commands and broken jumps");

        JSONArray readyChecks = ConditionEngine.buildPreStartReadiness(
            new JSONArray().put(new JSONObject().put("type", "if_level").put("level", 80)).put(new JSONObject().put("type", "join").put("map", "seraphicwardage-99999")),
            "Legion Revenant", new JSONArray(), new JSONArray(), new HashMap<>(), new JSONArray(), 0L, "", 1, 50
        );
        check(readyChecks.length() >= 2 && "missing".equals(readyChecks.getJSONObject(0).optString("status")), "Pre-start readiness flags missing level and special map");

        JSONArray inventory = new JSONArray().put(new JSONObject().put("name", "Dust").put("quantity", 3))
            .put(new JSONObject().put("name", "Star Dust").put("quantity", 100))
            .put(new JSONObject().put("name", "Dark Alpha").put("type", "Class"));
        JSONArray bank = new JSONArray().put(new JSONObject().put("name", "Dust").put("quantity", 30));
        Map<String, Integer> temp = new HashMap<>();
        temp.put("dust", 2);
        check(ConditionEngine.getScopedQty(inventory, bank, temp, null, "Dust", "available") == 5, "Available items exclude bank and use exact names");
        check(ConditionEngine.getScopedQty(inventory, bank, temp, null, "Dust", "total") == 35, "Total items include bank");
        check(!ConditionEngine.hasClass(inventory, bank, "Alpha / Beta"), "A substring cannot unlock a class");
        check(ConditionEngine.hasClass(inventory, bank, "Dark Alpha / Beta"), "Exact class alias");
        check(!ConditionEngine.decideDropAction("Star Dust", "whitelist", "Dust", "", Set.of("Dust"), "Dust").accept, "Drop filter uses exact names");
        check(ConditionEngine.decideDropAction("Dust", "whitelist", "", "", Set.of("Dust"), "").accept, "Exact script drop");
        check(!ConditionEngine.evaluate(commands.getJSONObject(4), inventory, bank, temp, null, null, 0, "town-1").matched, "Map compares explicit room");
        check(ConditionEngine.evaluate(commands.getJSONObject(4), inventory, bank, temp, null, null, 0, "town-2").matched, "Map matches explicit room");

        // Quest value & level progression tests
        Map<String, String> qStrings = new HashMap<>();
        StringBuilder slotBuf = new StringBuilder();
        for (int i = 0; i < 35; i++) slotBuf.append('0');
        slotBuf.setCharAt(31, '4'); // Slot 31 = value 4 (789..792 done, 793 pending)
        qStrings.put("strQuests", slotBuf.toString());
        Map<String, JSONObject> qMeta = new HashMap<>();
        qMeta.put("792", new JSONObject().put("slot", 31).put("value", 4).put("name", "Player vs Power"));
        qMeta.put("793", new JSONObject().put("slot", 31).put("value", 5).put("name", "Fail to the King"));
        qMeta.put("999", new JSONObject().put("slot", -1).put("value", 0).put("name", "Repeatable"));

        JSONObject qDoneCmd = GbotParser.parse("[{\"type\":\"if_quest\",\"quest_id\":\"792\"}]").commands.getJSONObject(0);
        JSONObject qTodoCmd = GbotParser.parse("[{\"type\":\"if_quest\",\"quest_id\":\"793\"}]").commands.getJSONObject(0);
        JSONObject qUnknownCmd = GbotParser.parse("[{\"type\":\"if_quest\",\"quest_id\":\"999\"}]").commands.getJSONObject(0);
        ConditionEngine.EvalResult resDone = ConditionEngine.evaluate(qDoneCmd, inventory, bank, temp, null, null, 0, "town-2", 80, qStrings, qMeta);
        ConditionEngine.EvalResult resTodo = ConditionEngine.evaluate(qTodoCmd, inventory, bank, temp, null, null, 0, "town-2", 80, qStrings, qMeta);
        ConditionEngine.EvalResult resUnknown = ConditionEngine.evaluate(qUnknownCmd, inventory, bank, temp, null, null, 0, "town-2", 80, qStrings, qMeta);
        ConditionEngine.EvalResult resNoUserData = ConditionEngine.evaluate(qDoneCmd, inventory, bank, temp, null, null, 0, "town-2", 80, new HashMap<>(), qMeta);
        check(resDone.matched && !resDone.unknown, "Completed quest evaluates true");
        check(!resTodo.matched && !resTodo.unknown, "Incomplete quest evaluates false without unknown");
        check(!resUnknown.matched && resUnknown.unknown, "Quest without iSlot returns unknown");
        check(!resNoUserData.matched && resNoUserData.unknown, "Missing strQuests returns unknown even if metadata present");

        // UpdateQuest slot 307 (chunked field strQuests4 index 7) base-36
        ConditionEngine.updateQuestSlotValue(qStrings, 307, 4);
        check(Integer.valueOf(4).equals(ConditionEngine.getQuestSlotValue(qStrings, 307)), "Chunked strQuests4 slot 307 decodes correctly");

        // Level & new commands parsing + strict Grimoire rejection preserved
        JSONObject lvlCmd = GbotParser.parse("label L\nif_level >= 80 goto L").commands.getJSONObject(1);
        check(ConditionEngine.evaluate(lvlCmd, inventory, bank, temp, null, null, 0, "town-2", 80, qStrings, qMeta).matched, "Level 80 matches");
        check(!ConditionEngine.evaluate(lvlCmd, inventory, bank, temp, null, null, 0, "town-2", 79, qStrings, qMeta).matched, "Level 79 below 80");

        // Class Rank/CP progression helper
        JSONObject cp1 = ConditionEngine.normalizeClassProgress("Mage", 450, true, 0);
        check(cp1.getInt("rank") == 1 && cp1.getLong("current_cp") == 450 && cp1.getLong("required_cp") == 900 && cp1.getInt("percent") == 50, "Class rank 1 progress");
        JSONObject cp4 = ConditionEngine.normalizeClassProgress("Ninja", 15250, true, 120);
        check(cp4.getInt("rank") == 4 && cp4.getLong("current_cp") == 5250 && cp4.getLong("required_cp") == 12500 && cp4.getLong("gained") == 120, "Class rank 4 progress");
        JSONObject cp10 = ConditionEngine.normalizeClassProgress("Legion Revenant", 302500, true, 0);
        check(cp10.getInt("rank") == 10 && cp10.getBoolean("maxed") && cp10.getInt("percent") == 100, "Class rank 10 maxed");
        check("get_map_item".equals(GbotParser.parse("map_item 5681").commands.getJSONObject(0).getString("type")), "Parse map_item");
        check("buy_item".equals(GbotParser.parse("buy_item 215 Undead Warrior").commands.getJSONObject(0).getString("type")), "Parse buy_item");
        reject("{\"Commands\":{\"$values\":[{\"$type\":\"Grimoire.Botting.Commands.Misc.CmdIndex, Grimoire\",\"Index\":2}]}}");
        reject("{\"Commands\":{\"$values\":[{\"$type\":\"Grimoire.Botting.Commands.Misc.CmdPacket, Grimoire\"}]}}");
        reject("{\"Commands\":{\"$values\":[{\"$type\":\"Grimoire.Botting.Commands.Item.CmdBuyItem, Grimoire\"}]}}");
        reject("{\"Commands\":{\"$values\":[{\"$type\":\"Grimoire.Botting.Commands.Misc.Statements.CmdInInventory, Grimoire\"}]}}");

        // Verify exported Legion Revenant seed script matches Fealty 2 = 400 per Cohort
        boolean foundLr = false;
        for (int i = 0; i < seed.length(); i++) {
            JSONObject s = seed.getJSONObject(i);
            if ("Class — Legion Revenant (Full Route)".equals(s.optString("name"))) {
                foundLr = true;
                JSONArray lrCmds = s.getJSONArray("commands");
                int cohort400Count = 0;
                for (int j = 0; j < lrCmds.length(); j++) {
                    JSONObject c = lrCmds.getJSONObject(j);
                    if ("kill_for".equals(c.optString("type")) && c.optString("item").contains("Cohort Conquered") && c.optInt("qty") == 400) {
                        cohort400Count++;
                    }
                }
                check(cohort400Count == 10, "Fealty 2 requires 400 for all 10 cohorts");
            }
        }
        check(foundLr, "Legion Revenant Full Route exported into Android seed");
        check(AqwApi.intField(new JSONObject().put("intLevel", 85), "intLevel", "iLvl") == 85, "AqwApi.intField reads intLevel");
    }

    private static void httpAndSchedule() throws Exception {
        String payload = "{\"label\":\"É 工\"}";
        int length = payload.getBytes(StandardCharsets.UTF_8).length;
        String base = "POST /api/bots?q=%C3%89+工&flag HTTP/1.1\r\nHost: 127.0.0.1:3100\r\n";
        PanelHttpRequest request = readHttp(base.replace("工", "%E5%B7%A5")
            + "Content-Length: " + length + "\r\n\r\n" + payload);
        check(payload.equals(request.body), "Content-Length uses UTF-8 bytes");
        check("É 工".equals(request.query.get("q")) && request.query.containsKey("flag"), "Query decoding");
        request = readHttp("POST /api/bots HTTP/1.1\r\nHost: 127.0.0.1:3100\r\nTransfer-Encoding: chunked\r\n\r\n"
            + Integer.toHexString(length) + "\r\n" + payload + "\r\n0\r\n\r\n");
        check(payload.equals(request.body), "Chunked request");
        try {
            readHttp(base + "Content-Length: 42\r\n\r\n" + payload);
            throw new AssertionError("Truncated body accepted");
        } catch (PanelHttpRequest.Invalid e) {
            check(e.status == 400, "Truncated body status");
        }
        byte[] chunk = SseHub.formatSseChunk("log", payload);
        String encoded = new String(chunk, StandardCharsets.UTF_8);
        int boundary = encoded.indexOf("\r\n");
        int measured = Integer.parseInt(encoded.substring(0, boundary), 16);
        check(measured == chunk.length - boundary - 4, "SSE chunk byte length");

        long atMidnight = Instant.parse("2026-12-27T00:00:00Z").toEpochMilli();
        check("2027-01-03T00:00:00.000Z".equals(Scheduler.computeNextRunAt("weekly", "00:00", 0, null, atMidnight)),
            "Same slot advances one week across year boundary");
        check("2026-12-27T00:00:00.000Z".equals(Scheduler.computeNextRunAt("weekly", "00:00", 0, null, atMidnight - 1)),
            "Sunday UTC matches before midnight");
    }

    private static PanelHttpRequest readHttp(String message) throws IOException {
        return PanelHttpRequest.read(new ByteArrayInputStream(message.getBytes(StandardCharsets.UTF_8)));
    }

    private static void handshakeAndFrames() throws Exception {
        try (ServerSocket server = loopback()) {
            FutureTask<Void> peer = new FutureTask<>(() -> {
                try (Socket socket = server.accept()) {
                    socket.setSoTimeout(5000);
                    check(read(socket).contains("action='verChk'"), "Version request");
                    frame(socket, "<msg t='sys'><body action='other'><a action='apiOK'/></body></msg>");
                    frame(socket, "%xt%loginResponse%-1%true%4%");
                    socket.setSoTimeout(150);
                    try {
                        read(socket);
                        throw new AssertionError("Client sent login after an unrelated response");
                    } catch (SocketTimeoutException expected) {}
                    socket.setSoTimeout(5000);
                    frame(socket, "<msg t='sys'><body action='apiOK' r='0'></body></msg>");
                    check(read(socket).contains("action='login'"), "Login request");
                    frame(socket, "%xt%loginResponse%-1%true%123%Test%");
                    check(read(socket).contains("%firstJoin%"), "Initial join request");
                    frame(socket, "{\"cmd\":\"moveToArea\",\"areaId\":42,\"areaName\":\"town-2\"}");
                    byte[] compressed = deflate("{\"cmd\":\"truncated\"}".getBytes(StandardCharsets.UTF_8));
                    frame(socket, "Z" + Base64.getEncoder().encodeToString(Arrays.copyOf(compressed, compressed.length - 2)));
                    frame(socket, "Z" + Base64.getEncoder().encodeToString(deflate(new byte[4 * 1024 * 1024 + 1])));
                    frame(socket, "Z" + Base64.getEncoder().encodeToString(deflate("{\"cmd\":\"valid\"}".getBytes(StandardCharsets.UTF_8))));
                    check(read(socket).isEmpty(), "Caller closed the socket");
                    return null;
                }
            });
            start(peer);

            CompletableFuture<JSONObject> payload = new CompletableFuture<>();
            SmartFoxClient client = new SmartFoxClient("127.0.0.1", server.getLocalPort(), new Listener() {
                @Override public void onJson(JSONObject json) {
                    if (!"moveToArea".equals(json.optString("cmd"))) payload.complete(json);
                }
            });
            try {
                client.connect();
                check("123".equals(client.authenticate("Tester", "fixture-token", "321")), "Use only a correlated login response");
                check(client.firstJoin() == 42, "Initial room waits for move response");
                check("valid".equals(payload.get(4, TimeUnit.SECONDS).getString("cmd")), "Reject truncated and oversized compressed responses");
            } finally {
                client.destroy();
            }
            peer.get(5, TimeUnit.SECONDS);
        }
    }

    private static void questVerification() throws Exception {
        try (ServerSocket server = loopback()) {
            FutureTask<Void> peer = new FutureTask<>(() -> {
                try (Socket socket = server.accept()) {
                    socket.setSoTimeout(5000);
                    check(read(socket).contains("verChk"), "Quest version handshake");
                    frame(socket, "<msg t='sys'><body action='apiOK' r='0'></body></msg>");
                    check(read(socket).contains("action='login'"), "Quest login handshake");
                    frame(socket, "%xt%loginResponse%-1%true%777%Tester%");
                    check(read(socket).contains("%firstJoin%"), "Quest first join");
                    frame(socket, new JSONObject().put("cmd", "moveToArea").put("areaId", 42).put("areaName", "town-2").toString());
                    check(read(socket).contains("%getQuests%42%123%124%"), "Quest batch uses joined room");
                    JSONObject fixture = new JSONObject().put("QuestID", 123).put("sName", "Fixture");
                    frame(socket, new JSONObject().put("cmd", "getQuests").put("quests", new JSONObject().put("123", fixture)).toString());
                    check(read(socket).isEmpty(), "Verifier closes its socket");
                    return null;
                }
            });
            start(peer);
            AqwApi.ServerInfo host = new AqwApi.ServerInfo("Mock", "127.0.0.1", server.getLocalPort(), 0, 100, true);
            AqwApi.AuthResult auth = new AqwApi.AuthResult("777", "Tester", "test-token", java.util.List.of(host));
            JSONObject result = QuestVerifier.query(auth, host, java.util.List.of("123", "124"));
            check(result.getInt("found_count") == 1 && result.getInt("missing_count") == 1, "Quest report counts");
            check("Fixture".equals(result.getJSONArray("results").getJSONObject(0).getString("name")), "Quest report details");
            peer.get(5, TimeUnit.SECONDS);
        }
    }

    private static void cancellation() throws Exception {
        try (ServerSocket server = loopback()) {
            CountDownLatch versionReceived = new CountDownLatch(1);
            FutureTask<Void> peer = new FutureTask<>(() -> {
                try (Socket socket = server.accept()) {
                    socket.setSoTimeout(3000);
                    check(read(socket).contains("verChk"), "Cancellation fixture received version check");
                    versionReceived.countDown();
                    check(read(socket).isEmpty(), "Cancellation closes the pending handshake socket");
                    return null;
                }
            });
            start(peer);
            SmartFoxClient client = new SmartFoxClient("127.0.0.1", server.getLocalPort(), new Listener());
            client.connect();
            FutureTask<String> auth = new FutureTask<>(() -> client.authenticate("Tester", "fixture-token", "123"));
            start(auth);
            try {
                check(versionReceived.await(2, TimeUnit.SECONDS), "Version received before stop");
            } finally {
                client.destroy();
            }
            try {
                auth.get(2, TimeUnit.SECONDS);
                throw new AssertionError("Cancelled handshake returned success");
            } catch (ExecutionException expected) {
                check(expected.getCause() instanceof IOException, "Cancellation reports socket closure");
            }
            peer.get(3, TimeUnit.SECONDS);
        }
    }

    private static class Listener implements SmartFoxClient.Listener {
        @Override public void onApiOk() {}
        @Override public void onRndK() {}
        @Override public void onApiKo() {}
        @Override public void onJoinOk(int roomId) {}
        @Override public void onXt(String cmd, String roomId, String[] args, String raw) {}
        @Override public void onJson(JSONObject json) {}
        @Override public void onError(Exception e) {}
        @Override public void onClose(boolean byCaller) {}
    }

    private static ServerSocket loopback() throws IOException {
        return new ServerSocket(0, 5, InetAddress.getByName("127.0.0.1"));
    }

    private static void start(FutureTask<?> task) {
        Thread thread = new Thread(task, "android-engine-regression");
        thread.setDaemon(true);
        thread.start();
    }

    private static void frame(Socket socket, String message) throws IOException {
        socket.getOutputStream().write((message + "\0").getBytes(StandardCharsets.UTF_8));
        socket.getOutputStream().flush();
    }

    private static String read(Socket socket) throws IOException {
        ByteArrayOutputStream frame = new ByteArrayOutputStream();
        int next;
        while ((next = socket.getInputStream().read()) > 0) frame.write(next);
        return frame.toString(StandardCharsets.UTF_8);
    }

    private static byte[] deflate(byte[] bytes) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try (DeflaterOutputStream deflate = new DeflaterOutputStream(out)) {
            deflate.write(bytes);
        }
        return out.toByteArray();
    }

    private static void reject(String script) throws Exception {
        try {
            GbotParser.parse(script);
        } catch (Exception expected) {
            return;
        }
        throw new AssertionError("Malformed script accepted: " + script);
    }

    private static void check(boolean valid, String message) {
        if (!valid) throw new AssertionError(message);
    }
}
