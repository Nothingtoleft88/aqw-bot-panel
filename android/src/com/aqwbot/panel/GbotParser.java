package com.aqwbot.panel;

import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONObject;

public final class GbotParser {
    public static final class ParsedScript {
        public final JSONArray commands;
        public final String format;
        public ParsedScript(JSONArray commands, String format) { this.commands = commands; this.format = format; }
    }

    public static ParsedScript parse(String rawContent) throws Exception {
        if (rawContent == null || rawContent.trim().isEmpty()) {
            throw new Exception("Isi script kosong.");
        }
        String trimmed = rawContent.trim();
        Object parsed;
        try {
            if (trimmed.startsWith("[")) parsed = new JSONArray(trimmed);
            else if (trimmed.startsWith("{")) parsed = new JSONObject(trimmed);
            else return parsePlain(trimmed);
        } catch (Exception e) {
            return parsePlain(trimmed);
        }

        JSONArray rawCommands = null;
        String format = "simple-json";
        if (parsed instanceof JSONArray) {
            rawCommands = (JSONArray) parsed;
        } else {
            JSONObject obj = (JSONObject) parsed;
            if (obj.has("Commands") && obj.optJSONObject("Commands") != null && obj.optJSONObject("Commands").has("$values")) {
                rawCommands = obj.optJSONObject("Commands").optJSONArray("$values");
                format = "grimoire-gbot";
            } else if (obj.optJSONArray("commands") != null) {
                rawCommands = obj.optJSONArray("commands");
            } else if (obj.optJSONArray("Commands") != null) {
                rawCommands = obj.optJSONArray("Commands");
            }
        }
        if (rawCommands == null) throw new Exception("Format .gbot tidak dikenali.");

        JSONArray out = new JSONArray();
        for (int i = 0; i < rawCommands.length(); i++) {
            JSONObject norm = normalize(rawCommands.opt(i), i);
            if (norm != null) out.put(norm);
        }
        if (out.length() == 0) throw new Exception("Script tidak memiliki command yang valid.");
        return new ParsedScript(out, format);
    }

    private static ParsedScript parsePlain(String text) throws Exception {
        JSONArray out = new JSONArray();
        int idx = 0;
        for (String rawLine : text.split("\\r?\\n")) {
            String line = rawLine.trim();
            if (line.isEmpty() || line.startsWith("#") || line.startsWith("//")) continue;
            idx++;
            String[] parts = line.split("\\s+", 2);
            String verb = parts[0].toLowerCase();
            String arg = parts.length > 1 ? parts[1].trim() : "";
            JSONObject o = new JSONObject();
            o.put("id", idx);
            if ("join".equals(verb)) {
                o.put("type", "join").put("map", arg.isEmpty() ? "battleon-99999" : arg).put("label", "Join " + (arg.isEmpty() ? "battleon-99999" : arg));
            } else if ("kill".equals(verb)) {
                o.put("type", "kill").put("target", arg.isEmpty() ? "*" : arg).put("label", "Kill " + (arg.isEmpty() ? "*" : arg));
            } else if ("accept".equals(verb) || "quest".equals(verb)) {
                o.put("type", "quest_accept").put("quest_id", arg.isEmpty() ? "0" : arg).put("label", "Accept Quest #" + arg);
            } else if ("complete".equals(verb) || "turnin".equals(verb)) {
                o.put("type", "quest_complete").put("quest_id", arg.isEmpty() ? "0" : arg).put("label", "Complete Quest #" + arg);
            } else if ("drop".equals(verb) || "pickup".equals(verb)) {
                o.put("type", "get_drop").put("item", arg.isEmpty() ? "*" : arg).put("label", "Pickup " + arg);
            } else if ("delay".equals(verb) || "wait".equals(verb)) {
                int ms = safeInt(arg, 1000);
                o.put("type", "delay").put("ms", ms).put("label", "Delay " + ms + "ms");
            } else if ("skill".equals(verb)) {
                int sk = safeInt(arg, 1);
                o.put("type", "skill").put("index", sk).put("label", "Use skill " + sk);
            } else if ("label".equals(verb)) {
                o.put("type", "label").put("name", arg).put("label", "Label " + arg);
            } else if ("goto".equals(verb)) {
                o.put("type", "goto").put("target", arg).put("label", "Goto " + arg);
            } else if ("bank_load".equals(verb)) {
                o.put("type", "bank_load").put("label", "Load Bank");
            } else if ("bank_in".equals(verb)) {
                o.put("type", "bank_in").put("item", arg).put("label", "Bank In " + arg);
            } else if ("bank_out".equals(verb)) {
                o.put("type", "bank_out").put("item", arg).put("label", "Bank Out " + arg);
            } else if ("if_item".equals(verb)) {
                Matcher m = Pattern.compile("^(.+?)\\s*(>=|<=|>|<|==|!=)\\s*(\\d+)(?:\\s+goto\\s+(\\S+))?$", Pattern.CASE_INSENSITIVE).matcher(arg);
                if (m.find()) {
                    o.put("type", "if_item").put("item", m.group(1).trim()).put("op", m.group(2)).put("qty", safeInt(m.group(3), 1)).put("goto", m.group(4) == null ? "" : m.group(4)).put("skip", 1).put("label", "If " + arg);
                } else {
                    o.put("type", "custom").put("raw", line).put("label", line);
                }
            } else if ("if_rep".equals(verb)) {
                Matcher m = Pattern.compile("^(.+?)\\s*(>=|<=|>|<|==|!=)\\s*(\\d+)(?:\\s+goto\\s+(\\S+))?$", Pattern.CASE_INSENSITIVE).matcher(arg);
                if (m.find()) {
                    o.put("type", "if_rep").put("faction", m.group(1).trim()).put("op", m.group(2)).put("rank", safeInt(m.group(3), 10)).put("goto", m.group(4) == null ? "" : m.group(4)).put("skip", 1).put("label", "If Rep " + arg);
                } else {
                    o.put("type", "custom").put("raw", line).put("label", line);
                }
            } else if ("require".equals(verb)) {
                Matcher m = Pattern.compile("^(\\w+)\\s+(.+?)(?:\\s+(\\d+))?$").matcher(arg);
                if (m.find()) {
                    o.put("type", "require").put("kind", m.group(1).toLowerCase()).put("target", m.group(2).trim()).put("qty", m.group(3) == null ? 1 : safeInt(m.group(3), 1)).put("label", "Require " + arg);
                } else {
                    o.put("type", "custom").put("raw", line).put("label", line);
                }
            } else {
                o.put("type", "custom").put("raw", line).put("label", line);
            }
            out.put(o);
        }
        if (out.length() == 0) throw new Exception("Script tidak memiliki baris perintah.");
        return new ParsedScript(out, "plain-dsl");
    }

    private static JSONObject normalize(Object raw, int idx) throws Exception {
        if (!(raw instanceof JSONObject)) {
            if (raw instanceof String) {
                return new JSONObject().put("id", idx + 1).put("type", "custom").put("raw", raw).put("label", raw);
            }
            return null;
        }
        JSONObject cmd = (JSONObject) raw;
        String typeTag = cmd.optString("$type", cmd.optString("type", cmd.optString("cmd", "custom")));
        String lower = typeTag.toLowerCase();
        JSONObject o = new JSONObject().put("id", idx + 1);

        if (lower.contains("cmdjoin") || "join".equals(lower)) {
            String map = cmd.optString("Map", cmd.optString("map", "battleon-99999"));
            return o.put("type", "join").put("map", map).put("cell", cmd.optString("Cell", cmd.optString("cell", "Enter"))).put("pad", cmd.optString("Pad", cmd.optString("pad", "Spawn"))).put("label", "Join " + map);
        }
        if (lower.contains("cmdkillfor") || "kill_for".equals(lower)) {
            String target = cmd.optString("Monster", cmd.optString("target", "*"));
            String item = cmd.optString("ItemName", cmd.optString("item", "Drop"));
            int qty = cmd.optInt("Quantity", cmd.optInt("qty", 1));
            return o.put("type", "kill_for").put("target", target).put("item", item).put("qty", qty).put("label", "Farm " + item + " (" + qty + "x) dari " + target);
        }
        if (lower.contains("cmdkill") || "kill".equals(lower)) {
            String target = cmd.optString("Monster", cmd.optString("target", "*"));
            return o.put("type", "kill").put("target", target).put("label", "Kill " + target);
        }
        if (lower.contains("acceptquest") || lower.contains("questaccept") || "quest_accept".equals(lower)) {
            JSONObject q = cmd.optJSONObject("Quest");
            String qid = q != null ? q.optString("QuestID", "0") : cmd.optString("QuestId", cmd.optString("quest_id", "0"));
            return o.put("type", "quest_accept").put("quest_id", qid).put("label", "Accept Quest #" + qid);
        }
        if (lower.contains("completequest") || lower.contains("questcomplete") || "quest_complete".equals(lower)) {
            JSONObject q = cmd.optJSONObject("Quest");
            String qid = q != null ? q.optString("QuestID", "0") : cmd.optString("QuestId", cmd.optString("quest_id", "0"));
            return o.put("type", "quest_complete").put("quest_id", qid).put("label", "Complete Quest #" + qid);
        }
        if (lower.contains("getdrop") || "get_drop".equals(lower)) {
            String item = cmd.optString("ItemName", cmd.optString("item", "*"));
            return o.put("type", "get_drop").put("item", item).put("label", "Pickup " + item);
        }
        if (lower.contains("skill")) {
            int i = cmd.optInt("Index", cmd.optInt("index", 1));
            return o.put("type", "skill").put("index", i).put("label", "Cast Skill #" + i);
        }
        if (lower.contains("delay")) {
            int ms = cmd.optInt("Delay", cmd.optInt("ms", 1000));
            return o.put("type", "delay").put("ms", ms).put("label", "Wait " + ms + "ms");
        }
        if (lower.contains("gotolabel") || "goto".equals(lower)) {
            String target = cmd.optString("Label", cmd.optString("target", ""));
            return o.put("type", "goto").put("target", target).put("label", "Goto [" + target + "]");
        }
        if (lower.contains("label")) {
            String nm = cmd.optString("Name", cmd.optString("name", "step-" + (idx + 1)));
            return o.put("type", "label").put("name", nm).put("label", "Label [" + nm + "]");
        }
        if (lower.contains("movetocell") || "move".equals(lower)) {
            String cell = cmd.optString("Cell", cmd.optString("cell", "Enter"));
            String pad = cmd.optString("Pad", cmd.optString("pad", "Spawn"));
            return o.put("type", "move").put("cell", cell).put("pad", pad).put("label", "Move " + cell + " (" + pad + ")");
        }
        if ("if_item".equals(lower) || "if_qty".equals(lower) || lower.contains("cmdinbag")) {
            String item = cmd.optString("ItemName", cmd.optString("item", ""));
            int qty = cmd.optInt("Quantity", cmd.optInt("qty", 1));
            String op = cmd.optString("op", ">=");
            return o.put("type", "if_item").put("item", item).put("qty", qty).put("op", op).put("scope", cmd.optString("scope", "total")).put("goto", cmd.optString("goto", "")).put("skip", cmd.optInt("skip", 1)).put("label", cmd.optString("label", "If " + item + " " + op + " " + qty));
        }
        if ("if_bank".equals(lower)) {
            String item = cmd.optString("ItemName", cmd.optString("item", ""));
            int qty = cmd.optInt("Quantity", cmd.optInt("qty", 1));
            return o.put("type", "if_bank").put("item", item).put("qty", qty).put("op", cmd.optString("op", ">=")).put("goto", cmd.optString("goto", "")).put("skip", cmd.optInt("skip", 1)).put("label", cmd.optString("label", "If Bank " + item));
        }
        if ("if_rep".equals(lower) || "if_faction".equals(lower)) {
            String fac = cmd.optString("Faction", cmd.optString("faction", ""));
            int rank = cmd.optInt("Rank", cmd.optInt("rank", 10));
            return o.put("type", "if_rep").put("faction", fac).put("rank", rank).put("op", cmd.optString("op", ">=")).put("goto", cmd.optString("goto", "")).put("skip", cmd.optInt("skip", 1)).put("label", cmd.optString("label", "If Rep " + fac));
        }
        if ("if_gold".equals(lower)) {
            long amt = cmd.optLong("Amount", cmd.optLong("amount", 0));
            return o.put("type", "if_gold").put("amount", amt).put("op", cmd.optString("op", ">=")).put("goto", cmd.optString("goto", "")).put("skip", cmd.optInt("skip", 1)).put("label", cmd.optString("label", "If Gold >= " + amt));
        }
        if ("if_class".equals(lower)) {
            String nm = cmd.optString("Name", cmd.optString("name", ""));
            return o.put("type", "if_class").put("name", nm).put("goto", cmd.optString("goto", "")).put("skip", cmd.optInt("skip", 1)).put("label", cmd.optString("label", "If Class " + nm));
        }
        if ("if_map".equals(lower)) {
            String mp = cmd.optString("Map", cmd.optString("map", ""));
            return o.put("type", "if_map").put("map", mp).put("goto", cmd.optString("goto", "")).put("skip", cmd.optInt("skip", 1)).put("label", cmd.optString("label", "If Map " + mp));
        }
        if ("bank_load".equals(lower) || lower.contains("loadbank")) {
            return o.put("type", "bank_load").put("label", "Load Bank");
        }
        if ("bank_in".equals(lower) || lower.contains("bankfrominv")) {
            String item = cmd.optString("ItemName", cmd.optString("item", ""));
            return o.put("type", "bank_in").put("item", item).put("label", "Bank In " + item);
        }
        if ("bank_out".equals(lower) || lower.contains("banktoinv")) {
            String item = cmd.optString("ItemName", cmd.optString("item", ""));
            return o.put("type", "bank_out").put("item", item).put("label", "Bank Out " + item);
        }
        if ("require".equals(lower)) {
            String kind = cmd.optString("kind", "item");
            String target = cmd.optString("target", cmd.optString("item", ""));
            int qty = cmd.optInt("qty", 1);
            return o.put("type", "require").put("kind", kind).put("target", target).put("qty", qty).put("label", cmd.optString("label", "Require " + target));
        }
        return o.put("type", "custom").put("label", cmd.optString("label", cmd.optString("Text", typeTag)));
    }

    public static String inferCategory(String name, String desc) {
        String s = ((name == null ? "" : name) + " " + (desc == null ? "" : desc)).toLowerCase();
        if (s.contains("story") || s.contains("chaos lord") || s.contains("oaklore") || s.contains("drakath")) return "Story";
        if (s.startsWith("rep ") || s.contains("reputation") || s.contains("rep —")) return "Reputation";
        if (s.contains("class") || s.contains("shaman") || s.contains("stonecrusher") || s.contains("archpaladin") || s.contains("void highlord") || s.contains("legion revenant")) return "Class";
        if (s.contains("daily") || s.contains("museum") || s.contains("pyromancer")) return "Daily";
        if (s.contains("legion token") || s.contains("spirit orb") || s.contains("void aura") || s.contains("nulgath") || s.contains("blod")) return "Endgame";
        if (s.contains("farm") || s.contains("gold") || s.contains("exp") || s.contains("level") || s.contains("icestorm")) return "Farming";
        return "Custom";
    }

    private static int safeInt(String s, int def) {
        try { return Integer.parseInt(s.trim()); } catch (Exception e) { return def; }
    }
}
