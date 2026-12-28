package com.aqwbot.panel;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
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
        String trimmed = rawContent.replaceFirst("^\\uFEFF", "").trim();
        Object parsed;
        try {
            if (trimmed.startsWith("[")) parsed = new JSONArray(trimmed);
            else if (trimmed.startsWith("{")) parsed = new JSONObject(trimmed);
            else return parsePlain(trimmed);
        } catch (Exception e) {
            throw new Exception("JSON .gbot tidak valid.", e);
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
        java.util.Map<String, Integer> blocked = new java.util.LinkedHashMap<>();
        for (int i = 0; i < rawCommands.length(); i++) {
            JSONObject command = rawCommands.optJSONObject(i);
            if (command == null) continue;
            String tag = command.optString("$type").split(",", 2)[0];
            String name = tag.substring(tag.lastIndexOf('.') + 1);
            if (tag.contains(".Statements.") || name.matches("(?i)Cmd(?:Index|Packet|Buy[A-Za-z0-9_]*|Load|SkillSet)")) {
                blocked.putIfAbsent(name, i + 1);
            }
        }
        if (!blocked.isEmpty()) {
            java.util.StringJoiner details = new java.util.StringJoiner(", ");
            blocked.forEach((name, index) -> details.add(name + " (#" + index + ")"));
            throw new Exception("Script Grimoire memerlukan konversi. Command belum didukung: " + details + ".");
        }
        for (int i = 0; i < rawCommands.length(); i++) {
            JSONObject norm = normalize(rawCommands.opt(i), i);
            if (norm != null) out.put(norm);
        }
        if (out.length() == 0) throw new Exception("Script tidak memiliki command yang valid.");
        validate(out);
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
            String verb = parts[0].toLowerCase(Locale.ROOT);
            String arg = parts.length > 1 ? parts[1].trim() : "";
            JSONObject o = new JSONObject();
            o.put("id", idx);
            if ("join".equals(verb)) {
                o.put("type", "join").put("map", arg.isEmpty() ? "battleon-99999" : arg).put("label", "Join " + (arg.isEmpty() ? "battleon-99999" : arg));
            } else if ("kill".equals(verb)) {
                o.put("type", "kill").put("target", arg.isEmpty() ? "*" : arg).put("label", "Kill " + (arg.isEmpty() ? "*" : arg));
            } else if ("move".equals(verb)) {
                String[] name = arg.split("\\s+", 2);
                String cell = name[0].isEmpty() ? "Enter" : name[0];
                o.put("type", "move").put("cell", cell).put("pad", name.length > 1 ? name[1] : "Spawn").put("label", "Move " + cell);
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
            } else if ("map_item".equals(verb) || "get_map_item".equals(verb)) {
                o.put("type", "get_map_item").put("map_item_id", arg.trim()).put("label", "Get Map Item #" + arg.trim());
            } else if ("buy_item".equals(verb)) {
                Matcher bm = Pattern.compile("^(\\d+)\\s+(.+)$").matcher(arg);
                if (!bm.find()) throw new Exception("Format buy_item tidak valid (gunakan: buy_item <shop_id> <nama_item>): " + line);
                o.put("type", "buy_item").put("shop_id", safeInt(bm.group(1), 0)).put("item", bm.group(2).trim()).put("qty", 1)
                    .put("label", "Buy " + bm.group(2).trim() + " (Shop #" + bm.group(1) + ")");
            } else if ("boost".equals(verb) || "use_boost".equals(verb)) {
                String trimmedArg = arg.trim();
                String bType = trimmedArg.matches("(?i)xp|gold|rep|cp") ? trimmedArg.toLowerCase(Locale.ROOT) : "xp";
                o.put("type", "use_boost").put("boost_type", bType).put("label", "Use Boost " + (trimmedArg.isEmpty() ? bType : trimmedArg));
                if (!trimmedArg.isEmpty() && !trimmedArg.matches("(?i)xp|gold|rep|cp")) o.put("item", trimmedArg);
            } else if ("potion".equals(verb) || "use_potion".equals(verb)) {
                String trimmedArg = arg.trim();
                o.put("type", "use_potion").put("label", "Use Potion " + (trimmedArg.isEmpty() ? "Auto" : trimmedArg));
                if (!trimmedArg.isEmpty()) o.put("item", trimmedArg);
            } else if ("sell_item".equals(verb)) {
                o.put("type", "sell_item").put("item", arg.trim()).put("qty", 1).put("label", "Sell " + arg.trim());
            } else if (isCondition(verb)) {
                o = parsePlainCondition(arg, verb, o);
            } else if ("require".equals(verb)) {
                Matcher m = Pattern.compile("^(\\w+)\\s+(.+?)(?:\\s+(\\d+))?$").matcher(arg);
                if (m.find()) {
                    o.put("type", "require").put("kind", m.group(1).toLowerCase(Locale.ROOT)).put("target", m.group(2).trim()).put("qty", m.group(3) == null ? 1 : safeInt(m.group(3), 1)).put("label", "Require " + arg);
                } else {
                    o.put("type", "custom").put("raw", line).put("label", line);
                }
            } else {
                o.put("type", "custom").put("raw", line).put("label", line);
            }
            out.put(o);
        }
        if (out.length() == 0) throw new Exception("Script tidak memiliki baris perintah.");
        validate(out);
        return new ParsedScript(out, "plain-dsl");
    }

    private static JSONObject parsePlainCondition(String arg, String verb, JSONObject out) throws Exception {
        String type = "if_qty".equals(verb) ? "if_item" : "if_faction".equals(verb) ? "if_rep" : verb;
        Matcher branch = Pattern.compile("^(.*?)(?:\\s+goto\\s+([^\\s]+))?$", Pattern.CASE_INSENSITIVE).matcher(arg);
        if (!branch.matches()) throw new Exception("Kondisi .gbot tidak valid: " + arg);
        String expr = branch.group(1).trim();
        String target = branch.group(2) == null ? "" : branch.group(2);
        if (expr.isEmpty() || Pattern.compile("(?:^|\\s)goto(?:\\s|$)", Pattern.CASE_INSENSITIVE).matcher(expr).find()) {
            throw new Exception("Kondisi .gbot tidak valid: " + arg);
        }
        out.put("type", type).put("label", "If " + arg).put("goto", target).put("skip", 1);
        if ("if_class".equals(type)) return out.put("name", expr);
        if ("if_map".equals(type)) return out.put("map", expr);
        if ("if_quest".equals(type)) {
            String[] tokens = expr.split("\\s+");
            String match = "completed";
            String qidToken = tokens.length > 0 ? tokens[0] : "";
            if (tokens.length > 1 && ("completed".equalsIgnoreCase(tokens[0]) || "incomplete".equalsIgnoreCase(tokens[0]))) {
                match = tokens[0].toLowerCase(Locale.ROOT);
                qidToken = tokens[1];
            }
            if (!qidToken.matches("[1-9][0-9]*")) throw new Exception("Quest ID if_quest tidak valid: " + arg);
            return out.put("quest_id", qidToken).put("match", match);
        }
        Matcher quantity = Pattern.compile("^(.*?)\\s*(>=|<=|==|!=|>|<|=)\\s*([0-9]+)$").matcher(expr);
        if (!quantity.matches()) throw new Exception("Operator atau jumlah kondisi tidak valid: " + arg);
        String subject = quantity.group(1).trim();
        String op = quantity.group(2);
        if (subject.matches(".*[<>=!].*")) throw new Exception("Operator kondisi tidak valid: " + arg);
        long qty = exactNumber(quantity.group(3), 0, Long.MAX_VALUE);
        out.put("op", op);
        if ("if_gold".equals(type)) {
            if (!subject.isEmpty()) throw new Exception("Format if_gold tidak valid: " + arg);
            return out.put("amount", qty);
        }
        if ("if_level".equals(type)) {
            if (!subject.isEmpty()) throw new Exception("Format if_level tidak valid: " + arg);
            return out.put("level", qty);
        }
        if (subject.isEmpty()) throw new Exception("Target kondisi kosong: " + arg);
        if ("if_rep".equals(type)) return out.put("faction", subject).put("rank", qty);
        return out.put("item", subject).put("qty", qty);
    }

    static boolean isCondition(String type) {
        switch (type) {
            case "if_item": case "if_qty": case "if_bank": case "if_rep": case "if_faction":
            case "if_gold": case "if_class": case "if_map": case "if_quest": case "if_level": return true;
            default: return false;
        }
    }

    static void validate(JSONArray commands) throws Exception {
        Set<String> labels = new HashSet<>();
        for (int i = 0; i < commands.length(); i++) {
            JSONObject command = commands.optJSONObject(i);
            if (command == null) throw new Exception("Command " + (i + 1) + " tidak valid.");
            if ("label".equals(command.optString("type"))) {
                String label = command.optString("name");
                if (label.trim().isEmpty() || !labels.add(label)) throw new Exception("Label kosong atau duplikat pada command " + (i + 1) + ".");
            }
        }
        for (int i = 0; i < commands.length(); i++) {
            JSONObject command = commands.optJSONObject(i);
            String type = command.optString("type");
            boolean conditional = isCondition(type);
            if ("goto".equals(type) || conditional) {
                String target = command.optString(conditional ? "goto" : "target", "");
                if ((!conditional || !target.isEmpty()) && !labels.contains(target)) {
                    throw new Exception("Tujuan goto tidak ditemukan pada command " + (i + 1) + ": " + target);
                }
            }
            if (conditional) {
                exactNumber(command.opt("skip"), 0, Integer.MAX_VALUE);
                String op = command.optString("op", ">=");
                if (!op.matches(">=|<=|>|<|==|!=|=")) throw new Exception("Operator kondisi tidak valid: " + op);
                switch (type) {
                    case "if_item": case "if_qty": case "if_bank":
                        requireTarget(command, "item", i);
                        exactNumber(command.opt("qty"), 0, Integer.MAX_VALUE);
                        break;
                    case "if_rep": case "if_faction":
                        requireTarget(command, "faction", i);
                        exactNumber(command.opt("rank"), 0, Integer.MAX_VALUE);
                        break;
                    case "if_class": requireTarget(command, "name", i); break;
                    case "if_map": requireTarget(command, "map", i); break;
                    case "if_gold": exactNumber(command.opt("amount"), 0, Long.MAX_VALUE); break;
                    case "if_level": exactNumber(command.opt("level"), 1, Integer.MAX_VALUE); break;
                    case "if_quest": {
                        boolean hasQ = !command.optString("quest_id", "").trim().isEmpty() && command.optString("quest_id", "").trim().matches("[1-9][0-9]*");
                        boolean hasField = command.optString("field", "").trim().matches("(?i)i[dwmaq]\\d+") && command.has("index") && !command.isNull("index");
                        boolean hasSlot = command.has("slot") && !command.isNull("slot") && !(hasField && command.optInt("slot", -1) == -1);
                        if (!hasQ && !hasSlot && !hasField) throw new Exception("if_quest membutuhkan quest_id, slot, atau field+index pada command " + (i + 1) + ".");
                        if (hasField) {
                            exactNumber(command.opt("index"), 0, 31);
                        }
                        if (hasSlot) {
                            exactNumber(command.opt("slot"), 0, Integer.MAX_VALUE);
                            exactNumber(command.opt("value"), 1, 35);
                        }
                        if (command.has("match") && !command.optString("match", "completed").toLowerCase(Locale.ROOT).matches("completed|incomplete")) {
                            throw new Exception("Mode match if_quest tidak valid pada command " + (i + 1) + ".");
                        }
                        break;
                    }
                    default: break;
                }
            }
            if ("get_map_item".equals(type)) {
                if (!command.optString("map_item_id", "").trim().matches("[1-9][0-9]*")) {
                    throw new Exception("map_item_id tidak valid pada command " + (i + 1) + ".");
                }
            }
            if ("buy_item".equals(type)) {
                requireTarget(command, "item", i);
                if (!command.has("shop_id") || command.optLong("shop_id", 0) < 1) {
                    throw new Exception("shop_id buy_item tidak valid pada command " + (i + 1) + ".");
                }
                exactNumber(command.opt("shop_id"), 1, Integer.MAX_VALUE);
                if (command.has("qty")) exactNumber(command.opt("qty"), 1, Integer.MAX_VALUE);
            }
            if ("use_boost".equals(type) && command.has("boost_type") && !command.isNull("boost_type")) {
                if (!command.optString("boost_type").matches("(?i)xp|gold|rep|cp")) {
                    throw new Exception("Jenis boost tidak valid pada command " + (i + 1) + ".");
                }
            }
            if ("sell_item".equals(type)) {
                requireTarget(command, "item", i);
                if (command.has("qty")) exactNumber(command.opt("qty"), 1, Integer.MAX_VALUE);
            }
            if ("kill_for".equals(type)) {
                requireTarget(command, "item", i);
                exactNumber(command.opt("qty"), 1, Integer.MAX_VALUE);
            }
            if ("kill_for".equals(type) || "if_item".equals(type) || "if_qty".equals(type)) {
                if (!command.optString("scope", "total").toLowerCase(Locale.ROOT).matches("total|inv|inventory|temp|bank|available")) {
                    throw new Exception("Scope item tidak valid pada command " + (i + 1) + ".");
                }
            }
        }
    }

    private static void requireTarget(JSONObject command, String field, int index) throws Exception {
        if (command.optString(field).trim().isEmpty()) throw new Exception("Target kosong pada command " + (index + 1) + ".");
    }

    private static long exactNumber(Object number, long min, long max) throws Exception {
        if (number == null || number == JSONObject.NULL) return min;
        try {
            long value = new java.math.BigDecimal(number.toString()).longValueExact();
            if (value < min || value > max) throw new NumberFormatException();
            return value;
        } catch (ArithmeticException | NumberFormatException e) {
            throw new Exception("Angka di luar batas .gbot: " + number, e);
        }
    }

    private static JSONObject withBranch(JSONObject normalized, JSONObject input) throws Exception {
        Object skip = input.opt("skip");
        Object target = input.opt("goto");
        if (target == null || target == JSONObject.NULL) target = input.opt("Goto");
        if (target != null && target != JSONObject.NULL && !(target instanceof String)) throw new Exception("Tujuan goto harus berupa teks.");
        return normalized.put("goto", target == null || target == JSONObject.NULL ? "" : ((String) target).trim())
            .put("skip", skip == null || skip == JSONObject.NULL ? 1 : exactNumber(skip, 0, Integer.MAX_VALUE));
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
        String lower = typeTag.toLowerCase(Locale.ROOT);
        JSONObject o = new JSONObject().put("id", idx + 1);

        if (lower.contains("cmdjoin") || "join".equals(lower)) {
            String map = cmd.optString("Map", cmd.optString("map", "battleon-99999"));
            return o.put("type", "join").put("map", map).put("cell", cmd.optString("Cell", cmd.optString("cell", "Enter"))).put("pad", cmd.optString("Pad", cmd.optString("pad", "Spawn"))).put("label", "Join " + map);
        }
        if (lower.contains("cmdkillfor") || "kill_for".equals(lower)) {
            String target = cmd.optString("Monster", cmd.optString("target", "*"));
            String item = cmd.optString("ItemName", cmd.optString("item", ""));
            long qty = exactNumber(cmd.opt("Quantity") != null ? cmd.opt("Quantity") : cmd.opt("qty"), 1, Integer.MAX_VALUE);
            return o.put("type", "kill_for").put("target", target).put("item", item).put("qty", qty).put("scope", cmd.optString("scope", "available").toLowerCase(Locale.ROOT)).put("label", "Farm " + item + " (" + qty + "x) dari " + target);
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
            return o.put("type", "get_drop").put("item", item).put("item_id", cmd.optString("ItemID", cmd.optString("item_id", item))).put("label", "Pickup " + item);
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
            String target = cmd.optString("Label", cmd.optString("target", "")).trim();
            return o.put("type", "goto").put("target", target).put("label", "Goto [" + target + "]");
        }
        if (lower.contains("label")) {
            String nm = cmd.optString("Name", cmd.optString("name", "")).trim();
            return o.put("type", "label").put("name", nm).put("label", "Label [" + nm + "]");
        }
        if (lower.contains("movetocell") || "move".equals(lower)) {
            String cell = cmd.optString("Cell", cmd.optString("cell", "Enter"));
            String pad = cmd.optString("Pad", cmd.optString("pad", "Spawn"));
            return o.put("type", "move").put("cell", cell).put("pad", pad).put("label", "Move " + cell + " (" + pad + ")");
        }
        if ("if_item".equals(lower) || "if_qty".equals(lower) || lower.contains("cmdinbag")) {
            String item = cmd.optString("ItemName", cmd.optString("item", ""));
            long qty = exactNumber(cmd.opt("Quantity") != null ? cmd.opt("Quantity") : cmd.opt("qty") == null ? 1 : cmd.opt("qty"), 0, Integer.MAX_VALUE);
            String op = cmd.optString("op", ">=");
            return withBranch(o.put("type", "if_item").put("item", item).put("qty", qty).put("op", op).put("scope", cmd.optString("scope", "total").toLowerCase(Locale.ROOT)).put("label", cmd.optString("label", "If " + item + " " + op + " " + qty)), cmd);
        }
        if ("if_bank".equals(lower)) {
            String item = cmd.optString("ItemName", cmd.optString("item", ""));
            long qty = exactNumber(cmd.opt("Quantity") != null ? cmd.opt("Quantity") : cmd.opt("qty") == null ? 1 : cmd.opt("qty"), 0, Integer.MAX_VALUE);
            return withBranch(o.put("type", "if_bank").put("item", item).put("qty", qty).put("op", cmd.optString("op", ">=")).put("label", cmd.optString("label", "If Bank " + item)), cmd);
        }
        if ("if_rep".equals(lower) || "if_faction".equals(lower)) {
            String fac = cmd.optString("Faction", cmd.optString("faction", ""));
            long rank = exactNumber(cmd.opt("Rank") != null ? cmd.opt("Rank") : cmd.opt("rank") == null ? 10 : cmd.opt("rank"), 0, Integer.MAX_VALUE);
            return withBranch(o.put("type", "if_rep").put("faction", fac).put("rank", rank).put("op", cmd.optString("op", ">=")).put("label", cmd.optString("label", "If Rep " + fac)), cmd);
        }
        if ("if_gold".equals(lower)) {
            long amt = exactNumber(cmd.opt("Amount") != null ? cmd.opt("Amount") : cmd.opt("amount"), 0, Long.MAX_VALUE);
            return withBranch(o.put("type", "if_gold").put("amount", amt).put("op", cmd.optString("op", ">=")).put("label", cmd.optString("label", "If Gold >= " + amt)), cmd);
        }
        if ("if_class".equals(lower)) {
            String nm = cmd.optString("Name", cmd.optString("name", ""));
            return withBranch(o.put("type", "if_class").put("name", nm).put("label", cmd.optString("label", "If Class " + nm)), cmd);
        }
        if ("if_map".equals(lower)) {
            String mp = cmd.optString("Map", cmd.optString("map", ""));
            return withBranch(o.put("type", "if_map").put("map", mp).put("label", cmd.optString("label", "If Map " + mp)), cmd);
        }
        if ("if_level".equals(lower)) {
            long lvl = exactNumber(cmd.opt("Level") != null ? cmd.opt("Level") : cmd.opt("level"), 1, Integer.MAX_VALUE);
            String op = cmd.optString("op", ">=");
            return withBranch(o.put("type", "if_level").put("level", lvl).put("op", op).put("label", cmd.optString("label", "If Level " + op + " " + lvl)), cmd);
        }
        if ("if_quest".equals(lower)) {
            String qid = cmd.optString("QuestID", cmd.optString("QuestId", cmd.optString("quest_id", ""))).trim();
            if (!qid.isEmpty()) o.put("quest_id", qid);
            if (cmd.has("slot") && !cmd.isNull("slot")) o.put("slot", exactNumber(cmd.opt("slot"), -1, Integer.MAX_VALUE));
            if (cmd.has("value") && !cmd.isNull("value")) o.put("value", exactNumber(cmd.opt("value"), 0, 35));
            if (!cmd.optString("field", "").isEmpty()) o.put("field", cmd.optString("field").trim());
            if (cmd.has("index") && !cmd.isNull("index")) o.put("index", exactNumber(cmd.opt("index"), 0, 31));
            o.put("match", cmd.optString("match", "completed").toLowerCase(Locale.ROOT));
            return withBranch(o.put("type", "if_quest").put("label", cmd.optString("label", "If Quest #" + (qid.isEmpty() ? cmd.optString("slot") : qid))), cmd);
        }
        if ("get_map_item".equals(lower)) {
            String mid = cmd.optString("MapItemID", cmd.optString("map_item_id", "")).trim();
            return o.put("type", "get_map_item").put("map_item_id", mid).put("label", cmd.optString("label", "Get Map Item #" + mid));
        }
        if ("buy_item".equals(lower)) {
            long shopId = exactNumber(cmd.opt("ShopID") != null ? cmd.opt("ShopID") : cmd.opt("shop_id"), 0, Integer.MAX_VALUE);
            String item = cmd.optString("ItemName", cmd.optString("item", ""));
            long qty = exactNumber(cmd.opt("Quantity") != null ? cmd.opt("Quantity") : (cmd.opt("qty") == null ? 1 : cmd.opt("qty")), 1, Integer.MAX_VALUE);
            o.put("type", "buy_item").put("shop_id", shopId).put("item", item).put("qty", qty)
                .put("check_owned", cmd.optBoolean("check_owned", true))
                .put("label", cmd.optString("label", "Buy " + item + " (Shop #" + shopId + ")"));
            if (!cmd.optString("map", "").isEmpty()) o.put("map", cmd.optString("map"));
            return o;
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
        if ("use_boost".equals(lower) || "boost".equals(lower)) {
            String bType = cmd.optString("boost_type", cmd.optString("kind", "xp"));
            if (!bType.matches("(?i)xp|gold|rep|cp")) bType = "xp";
            String item = cmd.optString("item", cmd.optString("ItemName", "")).trim();
            o.put("type", "use_boost").put("boost_type", bType.toLowerCase(Locale.ROOT))
                .put("label", cmd.optString("label", "Use Boost " + (item.isEmpty() ? bType.toUpperCase(Locale.ROOT) : item)));
            if (!item.isEmpty()) o.put("item", item);
            return o;
        }
        if ("use_potion".equals(lower) || "potion".equals(lower)) {
            String item = cmd.optString("item", cmd.optString("ItemName", "")).trim();
            o.put("type", "use_potion").put("label", cmd.optString("label", "Use Potion " + (item.isEmpty() ? "Auto" : item)));
            if (!item.isEmpty()) o.put("item", item);
            return o;
        }
        if ("sell_item".equals(lower) || "sell".equals(lower)) {
            String item = cmd.optString("item", cmd.optString("ItemName", "")).trim();
            long qty = exactNumber(cmd.opt("qty") != null ? cmd.opt("qty") : (cmd.opt("Quantity") == null ? 1 : cmd.opt("Quantity")), 1, Integer.MAX_VALUE);
            return o.put("type", "sell_item").put("item", item).put("qty", qty).put("label", cmd.optString("label", "Sell " + item));
        }
        if ("require".equals(lower)) {
            String kind = cmd.optString("kind", "item");
            String target = cmd.optString("target", cmd.optString("item", ""));
            int qty = cmd.optInt("qty", cmd.optInt("amount", cmd.optInt("rank", 1)));
            return o.put("type", "require").put("kind", kind).put("target", target).put("qty", qty).put("label", cmd.optString("label", "Require " + target));
        }
        return o.put("type", "custom").put("label", cmd.optString("label", cmd.optString("Text", typeTag)));
    }

    static JSONArray restoreFarmScopes(JSONArray stored, String rawContent) {
        if (stored == null || rawContent.isEmpty()) return stored;
        boolean needsReview = false;
        for (int i = 0; i < stored.length(); i++) {
            JSONObject command = stored.optJSONObject(i);
            if (command != null && "kill_for".equals(command.optString("type")) && "total".equals(command.optString("scope"))) {
                needsReview = true;
                break;
            }
        }
        if (!needsReview) return stored;
        try {
            JSONArray original = parse(rawContent).commands;
            if (original.length() != stored.length()) return stored;
            for (int i = 0; i < stored.length(); i++) {
                JSONObject old = stored.optJSONObject(i);
                JSONObject fresh = original.optJSONObject(i);
                if (old != null && fresh != null && "kill_for".equals(old.optString("type"))
                        && old.optString("type").equals(fresh.optString("type"))
                        && old.optString("item").equals(fresh.optString("item"))
                        && "total".equals(old.optString("scope")) && "available".equals(fresh.optString("scope"))) {
                    old.put("scope", "available");
                }
            }
        } catch (Exception e) {
            android.util.Log.d("AqwPanel", "Legacy script could not be rechecked for implicit farm scope.");
        }
        return stored;
    }

    public static String inferCategory(String name, String desc) {
        String n = name == null ? "" : name.toLowerCase(Locale.ROOT);
        if (n.startsWith("story ") || n.startsWith("story —") || n.startsWith("story all")) return "Story";
        if (n.startsWith("rep ") || n.startsWith("rep —") || n.startsWith("rep all")) return "Reputation";
        if (n.startsWith("daily ") || n.startsWith("daily —")) return "Daily";
        if (n.startsWith("class ") || n.startsWith("class —") || n.startsWith("class all")) return "Class";
        if (n.startsWith("endgame ") || n.startsWith("endgame —")) return "Endgame";
        if (n.startsWith("farming ") || n.startsWith("farming —")) return "Farming";
        String s = (n + " " + (desc == null ? "" : desc)).toLowerCase(Locale.ROOT);
        if (s.contains("story") || s.contains("chaos lord") || s.contains("oaklore") || s.contains("drakath") || s.contains("seraphic war")) return "Story";
        if (s.contains("reputation") || s.contains("rep —")) return "Reputation";
        if (s.contains("daily") || s.contains("museum") || s.contains("elders' blood") || s.contains("mine crafting") || s.contains("the collector")) return "Daily";
        if (s.contains("class") || s.contains("shaman") || s.contains("stonecrusher") || s.contains("archpaladin") || s.contains("blaze binder") || s.contains("lord of order") || s.contains("void highlord") || s.contains("legion revenant") || s.contains("chaos avenger") || s.contains("blood sorceress") || s.contains("shadowscythe") || s.contains("cryomancer")) return "Class";
        if (s.contains("legion token") || s.contains("spirit orb") || s.contains("supplies") || s.contains("void aura") || s.contains("nulgath") || s.contains("blod") || s.contains("blade of awe")) return "Endgame";
        if (s.contains("farm") || s.contains("gold") || s.contains("exp") || s.contains("level") || s.contains("icestorm")) return "Farming";
        return "Custom";
    }

    public static JSONObject analyze(String rawContent) {
        JSONObject out = new JSONObject();
        JSONArray unsupported = new JSONArray();
        JSONArray brokenJumps = new JSONArray();
        JSONArray warnings = new JSONArray();
        JSONArray suggestions = new JSONArray();
        try {
            out.put("ok", false).put("format", "unknown").put("command_count", 0)
                .put("unsupported", unsupported).put("broken_jumps", brokenJumps)
                .put("warnings", warnings).put("suggestions", suggestions).put("preview", new JSONArray()).put("reason", "");
            String trimmed = rawContent == null ? "" : rawContent.trim();
            if (trimmed.isEmpty()) return out.put("reason", "Isi script kosong.");
            if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
                JSONArray rawList;
                try {
                    if (trimmed.startsWith("[")) {
                        rawList = new JSONArray(trimmed);
                        out.put("format", "simple-json");
                    } else {
                        JSONObject root = new JSONObject(trimmed);
                        if (root.optJSONObject("Commands") != null && root.optJSONObject("Commands").optJSONArray("$values") != null) {
                            rawList = root.optJSONObject("Commands").optJSONArray("$values");
                            out.put("format", "grimoire-gbot");
                        } else if (root.optJSONArray("commands") != null) {
                            rawList = root.optJSONArray("commands");
                            out.put("format", "simple-json");
                        } else if (root.optJSONArray("Commands") != null) {
                            rawList = root.optJSONArray("Commands");
                            out.put("format", "grimoire-gbot");
                        } else {
                            return out.put("reason", "Struktur JSON .gbot tidak dikenali.");
                        }
                    }
                } catch (Exception jsonErr) {
                    return out.put("reason", "JSON tidak valid: " + jsonErr.getMessage());
                }
                Map<String, Integer> labels = new HashMap<>();
                List<JSONObject> jumpRefs = new ArrayList<>();
                for (int i = 0; i < rawList.length(); i++) {
                    JSONObject cmd = rawList.optJSONObject(i);
                    int stepNum = i + 1;
                    if (cmd == null) {
                        unsupported.put(new JSONObject().put("index", stepNum).put("command", "null").put("reason", "Entry bukan objek.").put("fix_hint", "Hapus baris rusak."));
                        continue;
                    }
                    String tag = cmd.optString("$type", "");
                    String baseTag = tag.contains(",") ? tag.substring(0, tag.indexOf(',')) : tag;
                    String gName = baseTag.contains(".") ? baseTag.substring(baseTag.lastIndexOf('.') + 1) : baseTag;
                    if (!tag.isEmpty() && (baseTag.contains(".Statements.") || gName.matches("(?i)(CmdIndex|CmdPacket|CmdBuy\\w*|CmdLoad|CmdSkillSet)"))) {
                        unsupported.put(new JSONObject().put("index", stepNum).put("command", gName.isEmpty() ? tag : gName)
                            .put("reason", "Command Grimoire belum didukung.").put("fix_hint", "Konversi ke step panel standar."));
                    }
                    String t = cmd.optString("type", "").toLowerCase(Locale.ROOT);
                    if ("label".equals(t)) {
                        String nm = cmd.optString("name", "").trim();
                        if (nm.isEmpty()) brokenJumps.put(new JSONObject().put("index", stepNum).put("type", "label").put("target", "").put("reason", "Nama label kosong."));
                        else if (labels.containsKey(nm)) brokenJumps.put(new JSONObject().put("index", stepNum).put("type", "label").put("target", nm).put("reason", "Label duplikat \"" + nm + "\" (sudah ada di #" + labels.get(nm) + ")."));
                        else labels.put(nm, stepNum);
                    } else if ("goto".equals(t) && !cmd.optString("target", "").trim().isEmpty()) {
                        jumpRefs.add(new JSONObject().put("index", stepNum).put("type", "goto").put("target", cmd.optString("target").trim()));
                    } else if (t.startsWith("if_") && !cmd.optString("goto", "").trim().isEmpty()) {
                        jumpRefs.add(new JSONObject().put("index", stepNum).put("type", t).put("target", cmd.optString("goto").trim()));
                    }
                    if ("buy_item".equals(t)) {
                        warnings.put(new JSONObject().put("index", stepNum).put("type", "buy_item").put("message", "Langkah #" + stepNum + " membeli \"" + cmd.optString("item", "?") + "\" (Shop #" + cmd.optInt("shop_id", 0) + ")."));
                    }
                }
                for (JSONObject ref : jumpRefs) {
                    String target = ref.optString("target");
                    if (!labels.containsKey(target)) {
                        brokenJumps.put(new JSONObject().put("index", ref.optInt("index")).put("type", ref.optString("type")).put("target", target)
                            .put("reason", "Target label \"" + target + "\" tidak ditemukan."));
                    }
                }
            } else {
                out.put("format", "plain-dsl");
            }
            try {
                ParsedScript ps = parse(trimmed);
                out.put("ok", unsupported.length() == 0 && brokenJumps.length() == 0)
                    .put("format", ps.format).put("command_count", ps.commands.length());
                JSONArray prev = new JSONArray();
                for (int i = 0; i < Math.min(30, ps.commands.length()); i++) prev.put(ps.commands.get(i));
                out.put("preview", prev);
            } catch (Exception e) {
                out.put("ok", false).put("reason", e.getMessage());
            }
            if (unsupported.length() > 0) suggestions.put("Ganti command Grimoire yang ditandai dengan step panel.");
            if (brokenJumps.length() > 0) suggestions.put("Tambahkan label yang hilang atau perbaiki target goto.");
        } catch (Exception ignored) {}
        return out;
    }

    private static int safeInt(String s, int def) {
        try { return Integer.parseInt(s.trim()); } catch (Exception e) { return def; }
    }
}
