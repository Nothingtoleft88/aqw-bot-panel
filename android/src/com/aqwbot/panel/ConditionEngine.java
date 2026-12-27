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

    public static final class DropDecision {
        public final boolean accept;
        public final String reason;
        public DropDecision(boolean accept, String reason) { this.accept = accept; this.reason = reason; }
    }

    public static final class EvalResult {
        public final boolean matched;
        public final String label;
        public EvalResult(boolean matched, String label) { this.matched = matched; this.label = label; }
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
                || "if_bank".equals(type) || "bank_in".equals(type) || "bank_out".equals(type)) {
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

    public static EvalResult evaluate(
        JSONObject cmd, JSONArray inv, JSONArray bank, Map<String, Integer> temp,
        Map<String, Integer> sessionItems, JSONArray rep, long gold, String currentMap
    ) {
        String type = cmd.optString("type", "").toLowerCase(Locale.ROOT);
        String op = cmd.optString("op", ">=");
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
