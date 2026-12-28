package com.aqwbot.panel;

import java.io.IOException;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import org.json.JSONArray;
import org.json.JSONObject;

final class QuestVerifier {
    static final int MAX_QUESTS = 240;
    private static final int BATCH_SIZE = 12;

    private QuestVerifier() {}

    static JSONObject verify(String username, String password, String server, List<String> ids) throws Exception {
        if (ids.isEmpty()) return report(username, server, ids, new HashMap<>());
        AqwApi.AuthResult auth = AqwApi.login(username, password);
        AqwApi.ServerInfo chosen = null;
        AqwApi.ServerInfo fallback = null;
        for (AqwApi.ServerInfo item : auth.servers) {
            if (!item.online) continue;
            if (item.name.equalsIgnoreCase(server)) chosen = item;
            if (fallback == null || (item.count < item.max && item.count < fallback.count)) fallback = item;
        }
        if (chosen == null) chosen = fallback;
        if (chosen == null) chosen = new AqwApi.ServerInfo("Artix", "sock7.aq.com", 5588, 0, 1500, true);
        return query(auth, chosen, ids);
    }

    static JSONObject query(AqwApi.AuthResult auth, AqwApi.ServerInfo chosen, List<String> ids) throws Exception {
        Map<String, JSONObject> quests = new HashMap<>();
        ArrayBlockingQueue<Object> packets = new ArrayBlockingQueue<>(96);
        AtomicBoolean disconnected = new AtomicBoolean();
        SmartFoxClient client = new SmartFoxClient(chosen.ip, chosen.port, new SmartFoxClient.Listener() {
            @Override public void onApiOk() {}
            @Override public void onRndK() {}
            @Override public void onApiKo() {}
            @Override public void onJoinOk(int roomId) {}
            @Override public void onXt(String cmd, String roomId, String[] args, String raw) {}
            @Override public void onError(Exception e) { disconnected.set(true); }
            @Override public void onClose(boolean byCaller) { disconnected.set(true); }

            @Override public void onJson(JSONObject json) {
                JSONObject envelope = json.optJSONObject("b");
                JSONObject obj = envelope == null ? json : envelope.optJSONObject("o");
                if (obj == null || !"getQuests".equals(obj.optString("cmd"))) return;
                Object payload = obj.opt("quests");
                if (payload instanceof JSONObject || payload instanceof JSONArray) packets.offer(payload);
            }
        });
        try {
            client.connect();
            client.authenticate(auth.username, auth.token, auth.userId);
            int room = client.firstJoin();
            long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(45);
            for (int i = 0; i < ids.size(); i += BATCH_SIZE) {
                List<String> batch = ids.subList(i, Math.min(i + BATCH_SIZE, ids.size()));
                Set<String> wanted = new HashSet<>(batch);
                if (!client.sendXtChecked("getQuests", room, batch.toArray())) throw new IOException("Socket quest terputus.");
                long waitUntil = Math.min(deadline, System.nanoTime() + TimeUnit.SECONDS.toNanos(3));
                boolean replied = false;
                while (!wanted.isEmpty() && !disconnected.get() && System.nanoTime() < waitUntil) {
                    Object payload = packets.poll(Math.min(TimeUnit.MILLISECONDS.toNanos(250), Math.max(1, waitUntil - System.nanoTime())), TimeUnit.NANOSECONDS);
                    if (payload == null) continue;
                    replied = true;
                    readQuests(payload, wanted, quests);
                    waitUntil = Math.min(waitUntil, System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(650));
                }
                if (!replied) throw new IOException("Respons daftar quest belum diterima.");
            }
            return report(auth.username, chosen.name, ids, quests);
        } finally {
            client.destroy();
        }
    }

    private static void readQuests(Object payload, Set<String> wanted, Map<String, JSONObject> quests) {
        if (payload instanceof JSONArray) {
            JSONArray entries = (JSONArray) payload;
            for (int i = 0; i < entries.length(); i++) save(entries.optJSONObject(i), "", wanted, quests);
        } else {
            JSONObject entries = (JSONObject) payload;
            java.util.Iterator<String> keys = entries.keys();
            while (keys.hasNext()) {
                String key = keys.next();
                save(entries.optJSONObject(key), key, wanted, quests);
            }
        }
    }

    private static void save(JSONObject quest, String key, Set<String> wanted, Map<String, JSONObject> result) {
        if (quest == null) return;
        String id = quest.optString("QuestID", quest.optString("id", key));
        if (wanted.remove(id)) result.put(id, quest);
    }

    private static JSONObject report(String username, String server, List<String> ids, Map<String, JSONObject> quests) throws Exception {
        JSONArray results = new JSONArray();
        for (String id : ids) {
            JSONObject quest = quests.get(id);
            JSONObject row = new JSONObject().put("quest_id", id).put("found", quest != null);
            if (quest == null) {
                row.put("name", JSONObject.NULL).put("faction", JSONObject.NULL)
                    .put("rep", 0).put("gold", 0).put("exp", 0).put("level", 0);
            } else {
                Object factionId = quest.opt("FactionID");
                String faction = factionId == null || factionId == JSONObject.NULL ? "" : "Faction #" + factionId;
                row.put("name", quest.optString("sName", quest.optString("name")))
                    .put("faction", quest.optString("sFactionName", quest.optString("sFaction", faction)))
                    .put("rep", quest.optInt("iRep")).put("gold", quest.optInt("iGold")).put("exp", quest.optInt("iExp"))
                    .put("level", quest.optInt("iLvl")).put("member", quest.optInt("bUpg") != 0)
                    .put("once", quest.optInt("bOnce") != 0)
                    .put("completion_slot", quest.optString("iSlot").matches("-?\\d+") ? quest.optLong("iSlot") : JSONObject.NULL)
                    .put("completion_value", quest.optString("iValue").matches("\\d+") ? quest.optLong("iValue") : JSONObject.NULL);
            }
            results.put(row);
        }
        return new JSONObject().put("username", username).put("server", server.isEmpty() ? "-" : server)
            .put("total", ids.size()).put("found_count", quests.size()).put("missing_count", ids.size() - quests.size())
            .put("results", results);
    }
}
