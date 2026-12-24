package com.aqwbot.panel;

import java.util.HashMap;
import java.util.Map;
import java.util.regex.Pattern;

public final class ClassProfiles {
    public static final class SkillSlot {
        public final String key;
        public final long cdMs;
        public SkillSlot(String key, long cdMs) { this.key = key; this.cdMs = cdMs; }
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
            new SkillSlot[]{new SkillSlot("a3", 6000), new SkillSlot("a1", 3000), new SkillSlot("a2", 4000), new SkillSlot("a4", 8000), new SkillSlot("aa", 950)},
            new SkillSlot[]{new SkillSlot("a3", 6000), new SkillSlot("a2", 4000), new SkillSlot("a1", 3000), new SkillSlot("a4", 8000), new SkillSlot("aa", 950)}),
        new Profile(new String[]{"void highlord"}, "vhl", "Void Highlord", "Lucky",
            new SkillSlot[]{new SkillSlot("a2", 4500), new SkillSlot("a3", 5500), new SkillSlot("a1", 3500), new SkillSlot("aa", 950)},
            new SkillSlot[]{new SkillSlot("a3", 5500), new SkillSlot("a4", 15000), new SkillSlot("a2", 4500), new SkillSlot("a1", 3500), new SkillSlot("aa", 950)}),
        new Profile(new String[]{"archpaladin"}, "ap", "ArchPaladin", "Lucky",
            new SkillSlot[]{new SkillSlot("a1", 4000), new SkillSlot("a3", 6000), new SkillSlot("a2", 6000), new SkillSlot("aa", 950)},
            new SkillSlot[]{new SkillSlot("a3", 6000), new SkillSlot("a1", 4000), new SkillSlot("a2", 6000), new SkillSlot("a4", 20000), new SkillSlot("aa", 950)}),
        new Profile(new String[]{"stonecrusher"}, "sc", "StoneCrusher", "Wizard",
            new SkillSlot[]{new SkillSlot("a1", 4000), new SkillSlot("a2", 6000), new SkillSlot("a3", 6000), new SkillSlot("a4", 12000), new SkillSlot("aa", 950)},
            new SkillSlot[]{new SkillSlot("a2", 6000), new SkillSlot("a3", 6000), new SkillSlot("a1", 4000), new SkillSlot("a4", 12000), new SkillSlot("aa", 950)}),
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
