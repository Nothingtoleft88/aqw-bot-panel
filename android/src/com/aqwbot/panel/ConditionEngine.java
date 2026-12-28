package com.aqwbot.panel;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONObject;

public final class ConditionEngine {
    public static final long GOLD_CAP = 100_000_000L;
    public static final long GOLD_CAP_WARN = 95_000_000L;
    public static final int[] RANK_TABLE = {0, 900, 3600, 10000, 22500, 44100, 78400, 129600, 202500, 302500};
    public static final int CLASS_MAX_CP = 302500;

    public static JSONObject findBoostItem(JSONArray list, String kind, String preferredName) {
        if (list == null) return null;
        String k = kind == null ? "xp" : kind.toLowerCase(Locale.ROOT);
        String[] ids;
        String pat;
        switch (k) {
            case "gold": ids = new String[]{"27554", "22450", "19763"}; pat = "(?i).*\\bgold\\s*boost\\b.*"; break;
            case "rep": ids = new String[]{"27553", "22449", "19762"}; pat = "(?i).*\\b(rep|reputation)\\s*boost\\b.*"; break;
            case "cp": ids = new String[]{"27555", "22447", "19761"}; pat = "(?i).*\\b(cp|class(\\s*points?)?)\\s*boost\\b.*"; break;
            default: ids = new String[]{"27552", "22448", "19189"}; pat = "(?i).*\\b(xp|exp|experience)\\s*boost\\b.*"; break;
        }
        String pref = itemKey(preferredName);
        if (!pref.isEmpty()) {
            for (int i = 0; i < list.length(); i++) {
                JSONObject it = list.optJSONObject(i);
                if (it != null && pref.equals(itemKey(it.optString("name")))) return it;
            }
        }
        for (String id : ids) {
            for (int i = 0; i < list.length(); i++) {
                JSONObject it = list.optJSONObject(i);
                if (it != null && id.equals(it.optString("item_id"))) return it;
            }
        }
        for (int i = 0; i < list.length(); i++) {
            JSONObject it = list.optJSONObject(i);
            if (it != null && it.optString("name", "").matches(pat)) return it;
        }
        return null;
    }

    public static JSONObject parseGearBoosts(JSONArray inv) {
        JSONObject out = new JSONObject();
        int exp = 0, gold = 0, rep = 0, cp = 0, dmgAll = 0;
        if (inv != null) {
            for (int i = 0; i < inv.length(); i++) {
                JSONObject it = inv.optJSONObject(i);
                if (it == null || !it.optBoolean("equipped", false)) continue;
                String meta = it.optString("meta", "");
                if (meta.isEmpty()) continue;
                for (String part : meta.split(",")) {
                    String[] kv = part.split(":", 2);
                    if (kv.length < 2) continue;
                    String k = kv[0].trim().toLowerCase(Locale.ROOT);
                    double v;
                    try { v = Double.parseDouble(kv[1].trim()); } catch (Exception e) { continue; }
                    if (v <= 0) continue;
                    int pct = (v > 1.0 && v <= 5.0) ? (int) Math.round((v - 1.0) * 100.0) : (int) Math.round(v);
                    if ("exp".equals(k)) exp = Math.max(exp, pct);
                    else if ("gold".equals(k)) gold = Math.max(gold, pct);
                    else if ("rep".equals(k)) rep = Math.max(rep, pct);
                    else if ("cp".equals(k)) cp = Math.max(cp, pct);
                    else if ("dmgall".equals(k)) dmgAll = Math.max(dmgAll, pct);
                }
            }
        }
        try {
            out.put("exp", exp).put("gold", gold).put("rep", rep).put("cp", cp).put("dmgAll", dmgAll);
        } catch (Exception ignored) {}
        return out;
    }

    public static Boolean checkAchievementBit(Map<String, Long> achievements, String field, int index) {
        if (achievements == null || field == null || field.isEmpty() || index < 0 || index > 31) return null;
        Long val = achievements.get(field);
        if (val == null) return null;
        return ((val & (1L << index)) != 0L) ? Boolean.TRUE : Boolean.FALSE;
    }

    public static long estimateRemainingExpToLevel(int curLevel, Long curExp, Long curToLevel, int targetLevel) {
        int lvl = Math.max(1, curLevel);
        int tgt = Math.min(100, Math.max(0, targetLevel));
        if (tgt <= lvl) return 0L;
        long total = 0L;
        if (curExp != null && curToLevel != null && curToLevel > 0L) {
            total += Math.max(0L, curToLevel - curExp);
        } else {
            total += Math.round(1000.0 * Math.pow(lvl, 2.35));
        }
        for (int l = lvl + 1; l < tgt; l++) {
            total += Math.round(1000.0 * Math.pow(l, 2.35));
        }
        return total;
    }

    public static JSONObject computeFarmingRates(JSONObject summary) {
        return computeFarmingRates(summary, summary != null ? summary.optInt("target_level", 0) : 0);
    }

    public static JSONObject computeFarmingRates(JSONObject summary, int targetLevel) {
        JSONObject out = new JSONObject();
        long elapsedSec = Math.max(0L, summary != null ? summary.optLong("duration_seconds", 0L) : 0L);
        double hours = elapsedSec > 0 ? elapsedSec / 3600.0 : 0.0;
        long gold = summary != null ? summary.optLong("gold", 0L) : 0L;
        long exp = summary != null ? summary.optLong("exp", 0L) : 0L;
        long kills = summary != null ? summary.optLong("kills", 0L) : 0L;
        long quests = summary != null ? summary.optLong("quests_completed", 0L) : 0L;
        JSONObject cls = summary != null ? summary.optJSONObject("active_class") : null;
        long cpGained = cls != null ? cls.optLong("gained", 0L) : 0L;
        long expPerHr = (elapsedSec >= 3 && exp > 0) ? Math.round(exp / hours) : 0L;
        long cpPerHr = (elapsedSec >= 3 && cpGained > 0) ? Math.round(cpGained / hours) : 0L;
        int curLvl = summary != null ? summary.optInt("player_level", 0) : 0;
        int tgtLvl = Math.min(100, Math.max(0, targetLevel));
        try {
            out.put("elapsed_seconds", elapsedSec)
                .put("gold_per_hour", (elapsedSec >= 3 && gold > 0) ? Math.round(gold / hours) : 0L)
                .put("exp_per_hour", expPerHr)
                .put("cp_per_hour", cpPerHr)
                .put("kills_per_hour", (elapsedSec >= 3 && kills > 0) ? Math.round(kills / hours) : 0L)
                .put("quests_per_hour", (elapsedSec >= 3 && quests > 0) ? Math.round(quests / hours) : 0L)
                .put("target_level", tgtLvl);
            if (expPerHr > 0 && summary != null && !summary.isNull("player_exp") && !summary.isNull("player_exp_to_level") && curLvl < 100) {
                long rem = Math.max(0L, summary.optLong("player_exp_to_level") - summary.optLong("player_exp"));
                out.put("eta_level_sec", Math.round((rem / (double) expPerHr) * 3600.0));
            } else {
                out.put("eta_level_sec", JSONObject.NULL);
            }
            if (expPerHr > 0 && tgtLvl > curLvl && curLvl > 0) {
                Long curExpObj = (summary != null && !summary.isNull("player_exp")) ? summary.optLong("player_exp") : null;
                Long curToObj = (summary != null && !summary.isNull("player_exp_to_level")) ? summary.optLong("player_exp_to_level") : null;
                long remTgt = estimateRemainingExpToLevel(curLvl, curExpObj, curToObj, tgtLvl);
                out.put("eta_target_level_sec", Math.round((remTgt / (double) expPerHr) * 3600.0));
            } else {
                out.put("eta_target_level_sec", JSONObject.NULL);
            }
            if (cpPerHr > 0 && cls != null && !cls.optBoolean("maxed", false)) {
                long remNext = Math.max(0L, cls.optLong("remaining_cp", 0L));
                long remMax = Math.max(0L, CLASS_MAX_CP - cls.optLong("cp", 0L));
                out.put("eta_class_next_sec", Math.round((remNext / (double) cpPerHr) * 3600.0));
                out.put("eta_class_rank10_sec", Math.round((remMax / (double) cpPerHr) * 3600.0));
            } else {
                out.put("eta_class_next_sec", JSONObject.NULL);
                out.put("eta_class_rank10_sec", JSONObject.NULL);
            }
        } catch (Exception ignored) {}
        return out;
    }

    public static JSONObject normalizeClassProgress(String name, long rawCp, boolean equipped, long gained) {
        long cp = Math.max(0L, Math.min(CLASS_MAX_CP, rawCp));
        int rank = 1;
        for (int i = 1; i < RANK_TABLE.length; i++) {
            if (cp >= RANK_TABLE[i]) rank = i + 1;
        }
        int baseCp = RANK_TABLE[rank - 1];
        int nextCp = rank >= 10 ? CLASS_MAX_CP : RANK_TABLE[rank];
        long currentCp = rank >= 10 ? nextCp : Math.max(0L, cp - baseCp);
        long requiredCp = rank >= 10 ? nextCp : Math.max(1L, nextCp - baseCp);
        long remainingCp = rank >= 10 ? 0L : Math.max(0L, requiredCp - currentCp);
        int percent = rank >= 10 ? 100 : (int) Math.min(100L, Math.round((currentCp * 100.0) / Math.max(1L, requiredCp)));
        JSONObject out = new JSONObject();
        try {
            out.put("name", (name == null || name.trim().isEmpty()) ? "Unknown Class" : name);
            out.put("equipped", equipped);
            out.put("rank", rank);
            out.put("cp", cp);
            out.put("base_cp", baseCp);
            out.put("next_cp", nextCp);
            out.put("current_cp", currentCp);
            out.put("required_cp", requiredCp);
            out.put("remaining_cp", remainingCp);
            out.put("maxed", rank >= 10);
            out.put("percent", percent);
            out.put("gained", Math.max(0L, gained));
        } catch (Exception ignored) {}
        return out;
    }

    public static JSONObject pickActiveClass(JSONArray inv, String preferredName, Map<String, Long> gainedByName) {
        if (inv == null) return null;
        JSONObject equippedMatch = null;
        JSONObject prefMatch = null;
        JSONObject firstMatch = null;
        String pref = itemKey(preferredName);
        for (int i = 0; i < inv.length(); i++) {
            JSONObject it = inv.optJSONObject(i);
            if (it == null) continue;
            boolean isCls = "Class".equalsIgnoreCase(it.optString("type")) || "ar".equalsIgnoreCase(it.optString("slot"));
            if (!isCls) continue;
            if (firstMatch == null) firstMatch = it;
            if (it.optBoolean("equipped", false) && equippedMatch == null) equippedMatch = it;
            if (!pref.isEmpty() && itemKey(it.optString("name")).equals(pref) && prefMatch == null) prefMatch = it;
        }
        JSONObject chosen = equippedMatch != null ? equippedMatch : (prefMatch != null ? prefMatch : firstMatch);
        if (chosen == null) return null;
        String clsName = chosen.optString("name", "Unknown Class");
        long gained = gainedByName != null ? gainedByName.getOrDefault(itemKey(clsName), 0L) : 0L;
        long cp = chosen.has("cp") ? chosen.optLong("cp", 0L) : chosen.optLong("quantity", 0L);
        return normalizeClassProgress(clsName, cp, chosen.optBoolean("equipped", false), gained);
    }

    public static final class DropDecision {
        public final boolean accept;
        public final String reason;
        public DropDecision(boolean accept, String reason) { this.accept = accept; this.reason = reason; }
    }

    public static final class EvalResult {
        public final boolean matched;
        public final String label;
        public final boolean unknown;
        public final String reason;
        public EvalResult(boolean matched, String label) {
            this(matched, label, false, "");
        }
        public EvalResult(boolean matched, String label, boolean unknown, String reason) {
            this.matched = matched;
            this.label = label;
            this.unknown = unknown;
            this.reason = reason == null ? "" : reason;
        }
    }

    public static final class QuestProgress {
        public final String status;
        public final String questId;
        public final int slot;
        public final int required;
        public final Integer actual;
        public final String label;
        public final String reason;
        public QuestProgress(String status, String questId, int slot, int required, Integer actual, String label, String reason) {
            this.status = status;
            this.questId = questId;
            this.slot = slot;
            this.required = required;
            this.actual = actual;
            this.label = label;
            this.reason = reason;
        }
    }

    static String itemKey(String raw) {
        return raw == null ? "" : raw.trim().toLowerCase(Locale.ROOT);
    }

    static boolean classNameMatches(String name, String aliases) {
        String key = itemKey(name);
        if (key.isEmpty() || aliases == null) return false;
        for (String alias : aliases.split("/")) {
            if (key.equals(itemKey(alias))) return true;
        }
        return false;
    }

    public static List<String> parseDropList(String raw) {
        List<String> out = new ArrayList<>();
        if (raw == null || raw.trim().isEmpty()) return out;
        Set<String> seen = new HashSet<>();
        for (String part : raw.split("[\\r\\n,;]+")) {
            String s = part.trim().toLowerCase(Locale.ROOT);
            if (!s.isEmpty() && seen.add(s)) out.add(s);
        }
        return out;
    }

    public static Set<String> extractScriptItemNames(JSONArray commands) {
        Set<String> set = new HashSet<>();
        if (commands == null) return set;
        for (int i = 0; i < commands.length(); i++) {
            JSONObject cmd = commands.optJSONObject(i);
            if (cmd == null) continue;
            String type = cmd.optString("type", "");
            if ("kill_for".equals(type) || "get_drop".equals(type) || "if_item".equals(type)
                || "if_bank".equals(type) || "bank_in".equals(type) || "bank_out".equals(type) || "buy_item".equals(type)) {
                String item = cmd.optString("item", "").trim().toLowerCase(Locale.ROOT);
                if (!item.isEmpty() && !"*".equals(item)) set.add(item);
            } else if ("require".equals(type)) {
                String kind = cmd.optString("kind", "");
                if ("item".equals(kind) || "temp".equals(kind)) {
                    String target = cmd.optString("target", "").trim().toLowerCase(Locale.ROOT);
                    if (!target.isEmpty()) set.add(target);
                }
            }
        }
        return set;
    }

    public static DropDecision decideDropAction(
        String itemName, String dropMode, String whitelistRaw, String blacklistRaw,
        Set<String> scriptNeeded, String stopItem
    ) {
        String name = itemKey(itemName);
        if (name.isEmpty()) return new DropDecision(false, "empty_name");

        for (String b : parseDropList(blacklistRaw)) {
            if (name.equals(b)) return new DropDecision(false, "blacklist");
        }
        String stop = stopItem == null ? "" : stopItem.trim().toLowerCase(Locale.ROOT);
        if (!stop.isEmpty() && (name.equals(stop))) {
            return new DropDecision(true, "stop_item");
        }
        if (!"whitelist".equals(dropMode)) return new DropDecision(true, "allow_all");

        if (scriptNeeded != null) {
            for (String req : scriptNeeded) {
                if (name.equals(itemKey(req))) return new DropDecision(true, "script_required");
            }
        }
        for (String w : parseDropList(whitelistRaw)) {
            if (name.equals(w)) return new DropDecision(true, "whitelist");
        }
        return new DropDecision(false, "not_in_whitelist");
    }

    public static boolean isNearGoldCap(long gold) { return gold >= GOLD_CAP_WARN; }
    public static boolean isBagNearFull(int count, int slots) { return slots > 0 && count >= Math.max(1, slots - 2); }

    private static boolean compare(long left, String op, long right) {
        if (">".equals(op)) return left > right;
        if ("<".equals(op)) return left < right;
        if ("<=".equals(op)) return left <= right;
        if ("==".equals(op) || "=".equals(op)) return left == right;
        if ("!=".equals(op)) return left != right;
        return left >= right;
    }

    public static long getQty(JSONArray list, String target) {
        if (list == null || target == null || target.trim().isEmpty()) return 0;
        String t = target.trim().toLowerCase(Locale.ROOT);
        long total = 0;
        for (int i = 0; i < list.length(); i++) {
            JSONObject o = list.optJSONObject(i);
            if (o == null) continue;
            String nm = o.optString("name", o.optString("sName", "")).trim().toLowerCase(Locale.ROOT);
            if (nm.equals(t)) total += o.optLong("quantity", o.optLong("iQty", 1));
        }
        return total;
    }

    public static long getTempQty(Map<String, Integer> temp, String target) {
        if (temp == null || target == null || target.trim().isEmpty()) return 0;
        String t = target.trim().toLowerCase(Locale.ROOT);
        long total = 0;
        for (Map.Entry<String, Integer> e : temp.entrySet()) {
            String k = e.getKey().toLowerCase(Locale.ROOT);
            if (k.equals(t)) total += e.getValue();
        }
        return total;
    }

    public static long getTotalQty(JSONArray inv, JSONArray bank, Map<String, Integer> temp, Map<String, Integer> sessionItems, String item) {
        return getScopedQty(inv, bank, temp, sessionItems, item, "total");
    }

    public static long getScopedQty(JSONArray inv, JSONArray bank, Map<String, Integer> temp, Map<String, Integer> confirmedInventory, String item, String scope) {
        String key = itemKey(item);
        long invQty = confirmedInventory != null && confirmedInventory.containsKey(key)
            ? confirmedInventory.get(key) : getQty(inv, key);
        long tempQty = getTempQty(temp, key);
        long bankQty = getQty(bank, key);
        switch (itemKey(scope)) {
            case "inv":
            case "inventory": return invQty;
            case "temp": return tempQty;
            case "bank": return bankQty;
            case "available": return invQty + tempQty;
            default: return invQty + tempQty + bankQty;
        }
    }

    public static int getFactionRank(JSONArray rep, String faction) {
        if (rep == null || faction == null || faction.trim().isEmpty()) return 0;
        String t = faction.trim().toLowerCase(Locale.ROOT);
        for (int i = 0; i < rep.length(); i++) {
            JSONObject f = rep.optJSONObject(i);
            if (f == null) continue;
            if (itemKey(f.optString("name", "")).equals(t)) {
                return f.optInt("rank", 0);
            }
        }
        return 0;
    }

    public static boolean hasClass(JSONArray inv, JSONArray bank, String className) {
        if (className == null || className.trim().isEmpty()) return false;
        for (JSONArray list : new JSONArray[]{inv, bank}) {
            if (list == null) continue;
            for (int i = 0; i < list.length(); i++) {
                JSONObject it = list.optJSONObject(i);
                if (it == null) continue;
                String type = it.optString("type", "");
                String slot = it.optString("slot", "").toLowerCase(Locale.ROOT);
                if (!"Class".equalsIgnoreCase(type) && !"ar".equals(slot)) continue;
                if (classNameMatches(it.optString("name"), className)) return true;
            }
        }
        return false;
    }

    public static Integer getQuestSlotValue(Map<String, String> questStrings, int slot) {
        if (slot < 0 || questStrings == null || questStrings.isEmpty()) return null;
        int chunk = slot / 100;
        String field = chunk > 0 ? "strQuests" + (chunk + 1) : "strQuests";
        String str = questStrings.get(field);
        if (str == null) return null;
        int index = slot % 100;
        if (index >= str.length()) return null;
        int val = Character.digit(str.charAt(index), 36);
        return val >= 0 ? Integer.valueOf(val) : null;
    }

    public static void updateQuestSlotValue(Map<String, String> questStrings, int slot, int value) {
        if (questStrings == null || slot < 0 || value < 0 || value > 35) return;
        int chunk = slot / 100;
        String field = chunk > 0 ? "strQuests" + (chunk + 1) : "strQuests";
        int index = slot % 100;
        String cur = questStrings.get(field);
        StringBuilder sb = new StringBuilder(cur == null ? "" : cur);
        while (sb.length() <= index) sb.append('0');
        sb.setCharAt(index, Character.forDigit(value, 36));
        questStrings.put(field, sb.toString());
    }

    public static QuestProgress evaluateQuestProgress(JSONObject cmd, Map<String, String> questStrings, Map<String, JSONObject> questMeta) {
        return evaluateQuestProgress(cmd, questStrings, questMeta, null);
    }

    public static QuestProgress evaluateQuestProgress(JSONObject cmd, Map<String, String> questStrings, Map<String, JSONObject> questMeta, Map<String, Long> achievements) {
        String qid = cmd == null ? "" : cmd.optString("quest_id", "").trim();
        JSONObject meta = (questMeta != null && !qid.isEmpty()) ? questMeta.get(qid) : null;
        int slot = (cmd != null && cmd.has("slot") && !cmd.isNull("slot")) ? cmd.optInt("slot", -1)
            : (meta != null ? meta.optInt("slot", -1) : -1);
        int required = (cmd != null && cmd.has("value") && !cmd.isNull("value")) ? cmd.optInt("value", 0)
            : (meta != null ? meta.optInt("value", 0) : 0);
        String field = (cmd != null && !cmd.optString("field", "").trim().isEmpty()) ? cmd.optString("field").trim()
            : (meta != null ? meta.optString("field", "").trim() : "");
        int bitIndex = (cmd != null && cmd.has("index") && !cmd.isNull("index")) ? cmd.optInt("index", -1)
            : (meta != null ? meta.optInt("index", -1) : -1);

        if (!field.isEmpty() && bitIndex >= 0) {
            Boolean bitDone = checkAchievementBit(achievements, field, bitIndex);
            if (bitDone != null && (slot < 0 || required <= 0 || bitDone)) {
                int reqCount = Math.max(1, required);
                return new QuestProgress(bitDone ? "completed" : "incomplete", qid, slot, reqCount, bitDone ? reqCount : 0,
                    "Daily/Weekly #" + (qid.isEmpty() ? "?" : qid) + (bitDone ? " (Selesai)" : " (Belum)"),
                    bitDone ? "completed" : "incomplete");
            }
        }

        String qLabel = "Quest #" + (qid.isEmpty() ? "?" : qid) + " (slot=" + (slot >= 0 ? slot : "?") + ")";
        if (slot < 0 || required <= 0) {
            if (!field.isEmpty() && bitIndex >= 0) {
                return new QuestProgress("unknown", qid, slot, 1, null,
                    "Daily/Weekly #" + (qid.isEmpty() ? "?" : qid) + " (" + field + ":" + bitIndex + ")",
                    "Status bit harian/mingguan " + field + "[" + bitIndex + "] belum diterima dari server (initUserData).");
            }
            return new QuestProgress("unknown", qid, slot, required, null, qLabel,
                "Metadata progres Quest #" + (qid.isEmpty() ? "?" : qid) + " (iSlot/iValue) belum tersedia dari server.");
        }
        Integer actual = getQuestSlotValue(questStrings, slot);
        if (actual == null) {
            return new QuestProgress("unknown", qid, slot, required, null, qLabel,
                "Nilai progres karakter untuk Quest #" + (qid.isEmpty() ? "?" : qid) + " (slot " + slot + ") belum diterima dari server (initUserData).");
        }
        boolean completed = actual >= required;
        return new QuestProgress(completed ? "completed" : "incomplete", qid, slot, required, actual,
            "Quest #" + (qid.isEmpty() ? "?" : qid) + " (" + actual + "/" + required + ")",
            completed ? "completed" : "incomplete");
    }

    public static EvalResult evaluate(
        JSONObject cmd, JSONArray inv, JSONArray bank, Map<String, Integer> temp,
        Map<String, Integer> sessionItems, JSONArray rep, long gold, String currentMap
    ) {
        return evaluate(cmd, inv, bank, temp, sessionItems, rep, gold, currentMap, 0, null, null, null);
    }

    public static EvalResult evaluate(
        JSONObject cmd, JSONArray inv, JSONArray bank, Map<String, Integer> temp,
        Map<String, Integer> sessionItems, JSONArray rep, long gold, String currentMap,
        int playerLevel, Map<String, String> questStrings, Map<String, JSONObject> questMeta
    ) {
        return evaluate(cmd, inv, bank, temp, sessionItems, rep, gold, currentMap, playerLevel, questStrings, questMeta, null);
    }

    public static EvalResult evaluate(
        JSONObject cmd, JSONArray inv, JSONArray bank, Map<String, Integer> temp,
        Map<String, Integer> sessionItems, JSONArray rep, long gold, String currentMap,
        int playerLevel, Map<String, String> questStrings, Map<String, JSONObject> questMeta,
        Map<String, Long> achievements
    ) {
        String type = cmd.optString("type", "").toLowerCase(Locale.ROOT);
        String op = cmd.optString("op", ">=");
        if ("if_quest".equals(type)) {
            QuestProgress p = evaluateQuestProgress(cmd, questStrings, questMeta, achievements);
            if ("unknown".equals(p.status)) {
                return new EvalResult(false, p.label, true, p.reason);
            }
            String mode = "incomplete".equalsIgnoreCase(cmd.optString("match", "completed")) ? "incomplete" : "completed";
            return new EvalResult(mode.equals(p.status), p.label);
        }
        if ("if_level".equals(type)) {
            int reqLvl = cmd.optInt("level", cmd.optInt("value", 1));
            if (playerLevel <= 0) {
                return new EvalResult(false, "Level " + reqLvl, true, "Level karakter dari server belum diketahui.");
            }
            return new EvalResult(compare(playerLevel, op, reqLvl), "Level (" + playerLevel + "/" + reqLvl + ")");
        }
        if ("if_item".equals(type) || "if_qty".equals(type)) {
            String item = cmd.optString("item", "");
            String scope = cmd.optString("scope", "total").toLowerCase(Locale.ROOT);
            long cur = getScopedQty(inv, bank, temp, sessionItems, item, scope);
            long req = cmd.optLong("qty", cmd.optLong("value", 1));
            return new EvalResult(compare(cur, op, req), item + " (" + cur + "/" + req + ")");
        }
        if ("if_bank".equals(type)) {
            String item = cmd.optString("item", "");
            long cur = getQty(bank, item);
            long req = cmd.optLong("qty", 1);
            return new EvalResult(compare(cur, op, req), "Bank " + item + " (" + cur + "/" + req + ")");
        }
        if ("if_rep".equals(type)) {
            String fac = cmd.optString("faction", "");
            int cur = getFactionRank(rep, fac);
            int req = cmd.optInt("rank", 10);
            return new EvalResult(compare(cur, op, req), "Rep " + fac + " (Rank " + cur + "/" + req + ")");
        }
        if ("if_gold".equals(type)) {
            long req = cmd.optLong("amount", 0);
            return new EvalResult(compare(gold, op, req), "Gold (" + gold + "/" + req + ")");
        }
        if ("if_class".equals(type)) {
            String nm = cmd.optString("name", "");
            boolean ok = hasClass(inv, bank, nm);
            return new EvalResult(ok, "Class " + nm);
        }
        if ("if_map".equals(type)) {
            String target = itemKey(cmd.optString("map", "")).replaceFirst("-[0-9]+$", "");
            String requested = itemKey(cmd.optString("map", ""));
            String area = itemKey(currentMap);
            boolean ok = !target.isEmpty() && (requested.equals(area)
                || (requested.equals(target) && target.equals(area.replaceFirst("-[0-9]+$", ""))));
            return new EvalResult(ok, "Map " + target);
        }
        return new EvalResult(false, cmd.optString("label", type));
    }

    public static JSONArray buildRequirements(
        JSONArray commands, String scriptName, JSONArray inv, JSONArray bank,
        Map<String, Integer> temp, Map<String, Integer> sessionItems, JSONArray rep,
        long gold, String stopItem, int stopQty
    ) {
        return buildRequirements(commands, scriptName, inv, bank, temp, sessionItems, rep, gold, stopItem, stopQty, 0, null, null);
    }

    public static JSONArray buildRequirements(
        JSONArray commands, String scriptName, JSONArray inv, JSONArray bank,
        Map<String, Integer> temp, Map<String, Integer> sessionItems, JSONArray rep,
        long gold, String stopItem, int stopQty, int playerLevel,
        Map<String, String> questStrings, Map<String, JSONObject> questMeta
    ) {
        JSONArray out = new JSONArray();
        Set<String> seen = new HashSet<>();
        String name = scriptName == null ? "" : scriptName;

        Matcher repM = Pattern.compile("^Rep\\s+—\\s+(.+)$", Pattern.CASE_INSENSITIVE).matcher(name);
        if (repM.find()) {
            String fac = repM.group(1).trim();
            int rank = getFactionRank(rep, fac);
            addReq(out, seen, "rep-" + fac.toLowerCase(Locale.ROOT), "rep", fac, "Rank 10 " + fac, rank, 10, rank >= 10);
        }

        Matcher clsM = Pattern.compile("^Class\\s+—\\s+([^(]+)", Pattern.CASE_INSENSITIVE).matcher(name);
        if (clsM.find()) {
            String cls = clsM.group(1).trim();
            if (!cls.toLowerCase(Locale.ROOT).startsWith("all")) {
                boolean owned = hasClass(inv, bank, cls);
                addReq(out, seen, "cls-" + cls.toLowerCase(Locale.ROOT), "class", cls, "Unlock Class " + cls, owned ? 1 : 0, 1, owned);
            }
        }

        if (commands != null) {
            for (int i = 0; i < commands.length(); i++) {
                JSONObject c = commands.optJSONObject(i);
                if (c == null) continue;
                String t = c.optString("type", "");
                if ("kill_for".equals(t)) {
                    String item = c.optString("item", "");
                    if (!item.isEmpty() && !"*".equals(item)) {
                        long cur = getScopedQty(inv, bank, temp, sessionItems, item, c.optString("scope", "available"));
                        long req = Math.max(1, c.optLong("qty", 1));
                        addReq(out, seen, "item-" + item.toLowerCase(Locale.ROOT), "item", item, item, cur, req, cur >= req);
                    }
                } else if ("if_item".equals(t)) {
                    String item = c.optString("item", "");
                    if (!item.isEmpty()) {
                        long cur = getScopedQty(inv, bank, temp, sessionItems, item, c.optString("scope", "total"));
                        long req = Math.max(1, c.optLong("qty", 1));
                        addReq(out, seen, "item-" + item.toLowerCase(Locale.ROOT), "item", item, item, cur, req, compare(cur, c.optString("op", ">="), req));
                    }
                } else if ("if_rep".equals(t)) {
                    String fac = c.optString("faction", "");
                    int cur = getFactionRank(rep, fac);
                    int req = c.optInt("rank", 10);
                    addReq(out, seen, "rep-" + fac.toLowerCase(Locale.ROOT), "rep", fac, "Rep " + fac, cur, req, compare(cur, c.optString("op", ">="), req));
                } else if ("if_level".equals(t)) {
                    int req = Math.max(1, c.optInt("level", 1));
                    addReq(out, seen, "lvl-" + req, "level", "Level", "Level " + req, Math.max(0, playerLevel), req, playerLevel > 0 && compare(playerLevel, c.optString("op", ">="), req));
                } else if ("if_quest".equals(t)) {
                    String qid = c.optString("quest_id", "");
                    if (!qid.isEmpty()) {
                        QuestProgress qp = evaluateQuestProgress(c, questStrings, questMeta);
                        String key = "quest-" + qid;
                        if (seen.add(key)) {
                            try {
                                JSONObject qo = new JSONObject();
                                qo.put("id", key).put("type", "quest").put("target", qid)
                                    .put("label", c.optString("label", "Quest #" + qid))
                                    .put("current", qp.actual != null ? qp.actual : 0)
                                    .put("required", Math.max(1, qp.required))
                                    .put("done", "completed".equals(qp.status))
                                    .put("unknown", "unknown".equals(qp.status));
                                out.put(qo);
                            } catch (Exception ignored) {}
                        }
                    }
                } else if ("require".equals(t)) {
                    String kind = c.optString("kind", "item");
                    String target = c.optString("target", "");
                    long req = Math.max(1, c.optLong("qty", 1));
                    if ("rep".equals(kind)) {
                        int cur = getFactionRank(rep, target);
                        addReq(out, seen, "rep-" + target.toLowerCase(Locale.ROOT), "rep", target, c.optString("label", "Rep " + target), cur, req, cur >= req);
                    } else if ("gold".equals(kind)) {
                        addReq(out, seen, "gold", "gold", "Gold", c.optString("label", "Gold"), gold, req, gold >= req);
                    } else if ("class".equals(kind)) {
                        boolean owned = hasClass(inv, bank, target);
                        addReq(out, seen, "cls-" + target.toLowerCase(Locale.ROOT), "class", target, c.optString("label", "Class " + target), owned ? 1 : 0, 1, owned);
                    } else {
                        long cur = getTotalQty(inv, bank, temp, sessionItems, target);
                        addReq(out, seen, "item-" + target.toLowerCase(Locale.ROOT), "item", target, c.optString("label", target), cur, req, cur >= req);
                    }
                }
            }
        }

        if (stopItem != null && !stopItem.trim().isEmpty()) {
            long cur = getScopedQty(inv, bank, temp, sessionItems, stopItem, "available");
            long req = Math.max(1, stopQty);
            addReq(out, seen, "stop-" + stopItem.toLowerCase(Locale.ROOT), "stop_item", stopItem, "Stop Item: " + stopItem, cur, req, cur >= req);
        }

        return out;
    }

    public static JSONArray buildPreStartReadiness(
        JSONArray commands, String scriptName, JSONArray inv, JSONArray bank,
        Map<String, Integer> temp, JSONArray rep, long gold, String stopItem, int stopQty, int playerLevel
    ) {
        JSONArray reqs = buildRequirements(commands, scriptName, inv, bank, temp, null, rep, gold, stopItem, stopQty, playerLevel, null, null);
        JSONArray out = new JSONArray();
        Set<String> seenMaps = new HashSet<>();
        for (int i = 0; i < reqs.length(); i++) {
            JSONObject r = reqs.optJSONObject(i);
            if (r == null) continue;
            try {
                String t = r.optString("type");
                String status = r.optBoolean("done") ? "ready" : "missing";
                String detail = r.optLong("current", 0) + "/" + r.optLong("required", 1);
                if ("quest".equals(t) && r.optBoolean("unknown", true)) {
                    status = "unverified";
                    detail = "Progres quest diverifikasi saat login AQW";
                } else if ("level".equals(t) && r.optLong("current", 0) <= 0) {
                    status = "unverified";
                    detail = "Perlu Level " + r.optLong("required") + " (cek saat login)";
                }
                String cat = "rep".equals(t) ? "Reputation" : "level".equals(t) ? "Level" : "quest".equals(t) ? "Quest" : "class".equals(t) ? "Class" : "Item";
                out.put(new JSONObject().put("category", cat).put("label", r.optString("label")).put("status", status).put("detail", detail));
            } catch (Exception ignored) {}
        }
        if (commands != null) {
            for (int i = 0; i < commands.length(); i++) {
                JSONObject c = commands.optJSONObject(i);
                if (c == null) continue;
                try {
                    String t = c.optString("type");
                    if ("join".equals(t) && !c.optString("map").isEmpty()) {
                        String base = c.optString("map").split("-")[0].toLowerCase(Locale.ROOT);
                        if (seenMaps.add(base)) {
                            String hint = null;
                            if ("seraphicwardage".equals(base)) hint = "Butuh Story Seraphic War (#6245)";
                            else if ("revenant".equals(base) || "judgement".equals(base)) hint = "Akses Undead Legion (#793 & Undead Champion)";
                            else if ("icestormarena".equals(base)) hint = "Disarankan Lv. 75+";
                            else if ("tercessuinotlim".equals(base)) hint = "Siapkan item akses / Bone Dust";
                            if (hint != null) {
                                out.put(new JSONObject().put("category", "Map Access").put("label", "Akses /join " + base).put("status", "unverified").put("detail", hint));
                            }
                        }
                    } else if ("buy_item".equals(t) && c.optInt("shop_id", 0) == 215) {
                        out.put(new JSONObject().put("category", "AC Approval").put("label", "Persetujuan AC: " + c.optString("item")).put("status", "unverified").put("detail", "Bot otomatis jeda meminta persetujuan AC."));
                    }
                } catch (Exception ignored) {}
            }
        }
        return out;
    }

    private static void addReq(JSONArray out, Set<String> seen, String key, String type, String target, String label, long cur, long req, boolean done) {
        if (!seen.add(key)) return;
        try {
            JSONObject o = new JSONObject();
            o.put("id", key);
            o.put("type", type);
            o.put("target", target);
            o.put("label", label);
            o.put("current", cur);
            o.put("required", req);
            o.put("done", done);
            out.put(o);
        } catch (Exception ignored) {}
    }
}
