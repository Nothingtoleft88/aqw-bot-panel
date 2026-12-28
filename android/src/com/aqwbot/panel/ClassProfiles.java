package com.aqwbot.panel;

import java.util.HashMap;
import java.util.Map;
import java.util.regex.Pattern;

public final class ClassProfiles {
    public static final class SkillSlot {
        public final String key;
        public final long cdMs;
        public final String role;
        public SkillSlot(String key, long cdMs) { this(key, cdMs, "nuke"); }
        public SkillSlot(String key, long cdMs, String role) { this.key = key; this.cdMs = cdMs; this.role = role; }
    }

    public static final class Profile {
        public final String[] match;
        public final String id;
        public final String label;
        public final String enhance;
        public final SkillSlot[] farm;
        public final SkillSlot[] boss;

        public Profile(String[] match, String id, String label, String enhance, SkillSlot[] farm, SkillSlot[] boss) {
            this.match = match; this.id = id; this.label = label; this.enhance = enhance; this.farm = farm; this.boss = boss;
        }
    }

    public static final Map<String, int[]> ENHANCE_SHOPS = new HashMap<>();
    static {
        ENHANCE_SHOPS.put("Fighter", new int[]{141, 762});
        ENHANCE_SHOPS.put("Thief", new int[]{142, 764});
        ENHANCE_SHOPS.put("Healer", new int[]{143, 766});
        ENHANCE_SHOPS.put("Wizard", new int[]{144, 765});
        ENHANCE_SHOPS.put("Spellbreaker", new int[]{145, 767});
        ENHANCE_SHOPS.put("Lucky", new int[]{147, 763});
    }

    private static final Pattern BOSS_RE = Pattern.compile(
        "\\b(boss|ultra|escherion|vath|kitsune|wolfwing|ledgermayne|tibicenas|kimberly|khasaanda|iadoa|drakath|aeacus|warden)\\b",
        Pattern.CASE_INSENSITIVE
    );

    private static final Profile DEFAULT_PROFILE = new Profile(
        new String[]{}, "default", "Standard", "Lucky",
        new SkillSlot[]{new SkillSlot("a1", 3500), new SkillSlot("a2", 5000), new SkillSlot("a3", 6500), new SkillSlot("a4", 10000), new SkillSlot("aa", 950)},
        new SkillSlot[]{new SkillSlot("a2", 5000), new SkillSlot("a3", 6500), new SkillSlot("a1", 3500), new SkillSlot("a4", 10000), new SkillSlot("aa", 950)}
    );

    private static final Profile[] PROFILES = new Profile[]{
        new Profile(new String[]{"ninja", "assassin", "rogue", "thief", "shadowstalker"}, "ninja", "Ninja / Thief", "Lucky",
            new SkillSlot[]{new SkillSlot("a1", 4000), new SkillSlot("a2", 4000), new SkillSlot("a3", 6000), new SkillSlot("aa", 950)},
            new SkillSlot[]{new SkillSlot("a4", 12000), new SkillSlot("a2", 4000), new SkillSlot("a1", 4000), new SkillSlot("a3", 6500), new SkillSlot("aa", 950)}),
        new Profile(new String[]{"legion revenant"}, "lr", "Legion Revenant", "Wizard",
            new SkillSlot[]{new SkillSlot("a3", 6000, "buff"), new SkillSlot("a1", 3000), new SkillSlot("a2", 4000, "heal"), new SkillSlot("a4", 8000, "buff"), new SkillSlot("aa", 950)},
            new SkillSlot[]{new SkillSlot("a3", 6000, "buff"), new SkillSlot("a2", 4000, "heal"), new SkillSlot("a1", 3000), new SkillSlot("a4", 8000, "buff"), new SkillSlot("aa", 950)}),
        new Profile(new String[]{"void highlord"}, "vhl", "Void Highlord", "Lucky",
            new SkillSlot[]{new SkillSlot("a2", 4500, "heal"), new SkillSlot("a3", 5500, "def"), new SkillSlot("a1", 3500), new SkillSlot("aa", 950)},
            new SkillSlot[]{new SkillSlot("a3", 5500, "def"), new SkillSlot("a4", 15000, "nuke"), new SkillSlot("a2", 4500, "heal"), new SkillSlot("a1", 3500), new SkillSlot("aa", 950)}),
        new Profile(new String[]{"archpaladin"}, "ap", "ArchPaladin", "Lucky",
            new SkillSlot[]{new SkillSlot("a1", 4000), new SkillSlot("a3", 6000, "def"), new SkillSlot("a2", 6000, "heal"), new SkillSlot("aa", 950)},
            new SkillSlot[]{new SkillSlot("a3", 6000, "def"), new SkillSlot("a1", 4000), new SkillSlot("a2", 6000, "heal"), new SkillSlot("a4", 20000, "nuke"), new SkillSlot("aa", 950)}),
        new Profile(new String[]{"stonecrusher"}, "sc", "StoneCrusher", "Wizard",
            new SkillSlot[]{new SkillSlot("a1", 4000), new SkillSlot("a2", 6000, "heal"), new SkillSlot("a3", 6000, "buff"), new SkillSlot("a4", 12000, "buff"), new SkillSlot("aa", 950)},
            new SkillSlot[]{new SkillSlot("a2", 6000, "heal"), new SkillSlot("a3", 6000, "buff"), new SkillSlot("a1", 4000), new SkillSlot("a4", 12000, "buff"), new SkillSlot("aa", 950)}),
        new Profile(new String[]{"blaze binder", "pyromancer"}, "bb", "Blaze Binder / Pyromancer", "Wizard",
            new SkillSlot[]{new SkillSlot("a1", 3500), new SkillSlot("a4", 8000), new SkillSlot("a2", 5000), new SkillSlot("a3", 6000), new SkillSlot("aa", 950)},
            new SkillSlot[]{new SkillSlot("a2", 5000), new SkillSlot("a3", 6000), new SkillSlot("a1", 3500), new SkillSlot("a4", 8000), new SkillSlot("aa", 950)}),
        new Profile(new String[]{"shaman", "evolved shaman"}, "shaman", "Shaman", "Wizard",
            new SkillSlot[]{new SkillSlot("a1", 2500), new SkillSlot("a2", 4000), new SkillSlot("aa", 950)},
            new SkillSlot[]{new SkillSlot("a4", 10000), new SkillSlot("a1", 2500), new SkillSlot("a2", 4000), new SkillSlot("a3", 6000), new SkillSlot("aa", 950)}),
        new Profile(new String[]{"chaos slayer"}, "cs", "Chaos Slayer", "Lucky",
            new SkillSlot[]{new SkillSlot("a1", 4000), new SkillSlot("a2", 5000), new SkillSlot("a3", 6000), new SkillSlot("aa", 950)},
            new SkillSlot[]{new SkillSlot("a3", 6000), new SkillSlot("a2", 5000), new SkillSlot("a1", 4000), new SkillSlot("a4", 14000), new SkillSlot("aa", 950)}),
        new Profile(new String[]{"lord of order"}, "loo", "Lord of Order", "Lucky",
            new SkillSlot[]{new SkillSlot("a1", 3500), new SkillSlot("a2", 5000), new SkillSlot("a3", 6000), new SkillSlot("a4", 12000), new SkillSlot("aa", 950)},
            new SkillSlot[]{new SkillSlot("a3", 6000), new SkillSlot("a2", 5000), new SkillSlot("a1", 3500), new SkillSlot("a4", 12000), new SkillSlot("aa", 950)}),
        new Profile(new String[]{"dragon of time", "lightcaster", "scarlet sorceress", "blood sorceress", "mage", "wizard", "dark caster"}, "caster", "Caster", "Wizard",
            new SkillSlot[]{new SkillSlot("a1", 3000), new SkillSlot("a2", 4500), new SkillSlot("a3", 6000), new SkillSlot("a4", 9000), new SkillSlot("aa", 950)},
            new SkillSlot[]{new SkillSlot("a3", 6000), new SkillSlot("a2", 4500), new SkillSlot("a1", 3000), new SkillSlot("a4", 9000), new SkillSlot("aa", 950)}),
        new Profile(new String[]{"vampire lord", "master ranger", "eternal inversionist"}, "farmer", "AoE Farmer", "Lucky",
            new SkillSlot[]{new SkillSlot("a1", 2500), new SkillSlot("a2", 4000), new SkillSlot("a3", 5000), new SkillSlot("a4", 10000), new SkillSlot("aa", 950)},
            new SkillSlot[]{new SkillSlot("a2", 4000), new SkillSlot("a3", 5000), new SkillSlot("a1", 2500), new SkillSlot("a4", 10000), new SkillSlot("aa", 950)}),
        new Profile(new String[]{"healer", "oracle", "acolyte"}, "healer", "Healer / Support", "Healer",
            new SkillSlot[]{new SkillSlot("a1", 3500), new SkillSlot("a3", 6000), new SkillSlot("a2", 7000), new SkillSlot("aa", 950)},
            new SkillSlot[]{new SkillSlot("a2", 6000), new SkillSlot("a1", 3500), new SkillSlot("a3", 6000), new SkillSlot("a4", 12000), new SkillSlot("aa", 950)}),
        new Profile(new String[]{"warrior", "warlord", "berserker", "gladiator", "dragonslayer"}, "fighter", "Fighter / Warrior", "Fighter",
            new SkillSlot[]{new SkillSlot("a1", 3500), new SkillSlot("a2", 5000), new SkillSlot("a3", 6500), new SkillSlot("aa", 950)},
            new SkillSlot[]{new SkillSlot("a3", 6500), new SkillSlot("a1", 3500), new SkillSlot("a2", 5000), new SkillSlot("a4", 12000), new SkillSlot("aa", 950)}),
    };

    public static Profile getClassProfile(String className) {
        String lower = className == null ? "" : className.trim().toLowerCase();
        if (lower.isEmpty()) return DEFAULT_PROFILE;
        for (Profile p : PROFILES) {
            for (String m : p.match) {
                if (lower.contains(m)) return p;
            }
        }
        return DEFAULT_PROFILE;
    }

    public static String resolveCombatMode(String preferred, String mobName, String mobFrame, int mobHpMax, String scriptName) {
        if ("farm".equals(preferred) || "boss".equals(preferred)) return preferred;
        if (mobHpMax >= 15000) return "boss";
        if (mobName != null && BOSS_RE.matcher(mobName).find()) return "boss";
        if (mobFrame != null && BOSS_RE.matcher(mobFrame).find()) return "boss";
        if (scriptName != null && BOSS_RE.matcher(scriptName).find()) return "boss";
        return "farm";
    }

    private static final Pattern REFLECT_AURA_RE = Pattern.compile(
        "(counter\\s*attack|damage\\s*reflect|reflect|thorns|retaliat|shield\\s*reflect|skill\\s*locked)",
        Pattern.CASE_INSENSITIVE
    );

    public static final class SkillDecision {
        public final String key;
        public final String holdReason;
        public final boolean usePotion;
        public SkillDecision(String key, String holdReason, boolean usePotion) {
            this.key = key; this.holdReason = holdReason; this.usePotion = usePotion;
        }
    }

    public static boolean hasAuraNamed(Map<String, Long> auraMap, String needle) {
        if (auraMap == null || needle == null || needle.trim().isEmpty()) return false;
        String t = needle.trim().toLowerCase();
        long now = System.currentTimeMillis();
        for (Map.Entry<String, Long> e : auraMap.entrySet()) {
            if (e.getValue() != null && e.getValue() > now && e.getKey().toLowerCase().contains(t)) return true;
        }
        return false;
    }

    public static String findDangerousAura(Map<String, Long> targetAuras, Map<String, Long> selfAuras) {
        long now = System.currentTimeMillis();
        for (Map<String, Long> map : new Map[]{targetAuras, selfAuras}) {
            if (map == null) continue;
            for (Map.Entry<String, Long> e : map.entrySet()) {
                if (e.getValue() != null && e.getValue() > now && REFLECT_AURA_RE.matcher(e.getKey()).find()) {
                    return e.getKey();
                }
            }
        }
        return null;
    }

    public static SkillDecision pickReactiveSkill(
        Profile profile, String mode, Map<String, Long> lastUsed, long now,
        boolean pauseOnReflect, boolean reactiveCombat, int healHpPct,
        int playerHp, int playerMaxHp, int mobHp, int mobHpMax,
        Map<String, Long> selfAuras, Map<String, Long> targetAuras, org.json.JSONArray rules
    ) {
        if (pauseOnReflect) {
            String danger = findDangerousAura(targetAuras, selfAuras);
            if (danger != null) return new SkillDecision(null, danger, false);
        }
        SkillSlot[] list = "boss".equals(mode) ? profile.boss : profile.farm;
        int hpPct = playerMaxHp > 0 ? (int) Math.round((playerHp * 100.0) / playerMaxHp) : 100;
        int mobPct = mobHpMax > 0 ? (int) Math.round((mobHp * 100.0) / mobHpMax) : 100;
        if (rules != null) {
            for (int i = 0; i < rules.length(); i++) {
                org.json.JSONObject r = rules.optJSONObject(i);
                if (r == null) continue;
                String cond = r.optString("condition", "");
                String val = r.optString("value", "");
                boolean hit = false;
                if ("self_hp_lt".equals(cond)) hit = hpPct < parseIntOr(val, 60);
                else if ("target_hp_gt".equals(cond)) hit = mobPct > parseIntOr(val, 50);
                else if ("self_aura".equals(cond)) hit = hasAuraNamed(selfAuras, val);
                else if ("target_aura".equals(cond)) hit = hasAuraNamed(targetAuras, val);
                if (!hit) continue;
                String act = r.optString("action", "");
                if ("hold".equals(act)) return new SkillDecision(null, val.isEmpty() ? cond : val, false);
                if ("use_potion".equals(act)) return new SkillDecision(null, null, true);
                if ("use_skill".equals(act)) {
                    String sk = r.optString("skill_key", "");
                    long cd = 3500;
                    for (SkillSlot s : list) if (s.key.equals(sk)) { cd = s.cdMs; break; }
                    Long last = lastUsed.get(sk);
                    if (!sk.isEmpty() && (last == null || now - last >= cd)) {
                        lastUsed.put(sk, now);
                        return new SkillDecision(sk, null, false);
                    }
                }
                if ("heal".equals(act)) {
                    for (SkillSlot s : list) {
                        if ("heal".equals(s.role) || "def".equals(s.role)) {
                            Long last = lastUsed.get(s.key);
                            if (last == null || now - last >= s.cdMs) { lastUsed.put(s.key, now); return new SkillDecision(s.key, null, false); }
                        }
                    }
                }
            }
        }
        if (reactiveCombat && hpPct <= healHpPct) {
            for (String wantedRole : new String[]{"heal", "def"}) {
                for (SkillSlot s : list) {
                    if (wantedRole.equals(s.role)) {
                        Long last = lastUsed.get(s.key);
                        if (last == null || now - last >= s.cdMs) { lastUsed.put(s.key, now); return new SkillDecision(s.key, null, false); }
                    }
                }
            }
        }
        return new SkillDecision(pickNextSkill(profile, mode, lastUsed, now), null, false);
    }

    private static int parseIntOr(String s, int def) {
        try { return Integer.parseInt(s.trim()); } catch (Exception e) { return def; }
    }

    public static String pickNextSkill(Profile profile, String mode, Map<String, Long> lastUsed, long now) {
        SkillSlot[] list = "boss".equals(mode) ? profile.boss : profile.farm;
        for (SkillSlot s : list) {
            Long last = lastUsed.get(s.key);
            if (last == null || now - last >= s.cdMs) {
                lastUsed.put(s.key, now);
                return s.key;
            }
        }
        return "aa";
    }
}
