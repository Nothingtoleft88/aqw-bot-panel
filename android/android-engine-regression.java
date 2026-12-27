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
            GbotParser.parse(script.getString("raw_content"));
        }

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
