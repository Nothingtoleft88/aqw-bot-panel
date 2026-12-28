package com.aqwbot.panel;

import java.lang.reflect.Method;

/**
 * Bridge into embedded Mono/.NET AkiwekRuntimeEntry (compiled into the APK by AkiwekRunner.Android).
 * Safe to load even in standalone JDK regression tests where Mono runtime is absent.
 */
public final class AkiwekNativeBridge {
    private static volatile Class<?> entryClass;
    private static volatile boolean resolved;

    private AkiwekNativeBridge() {}

    private static Class<?> getEntryClass() {
        if (!resolved) {
            synchronized (AkiwekNativeBridge.class) {
                if (!resolved) {
                    try {
                        entryClass = Class.forName("com.aqwbot.panel.AkiwekRuntimeEntry");
                    } catch (Throwable ignored) {
                        entryClass = null;
                    }
                    resolved = true;
                }
            }
        }
        return entryClass;
    }

    public static boolean isAvailable() {
        return getEntryClass() != null;
    }

    public static String checkScript(String scriptsRoot, String scriptName, String rawCode, String cacheDir) {
        Class<?> cls = getEntryClass();
        if (cls == null) {
            return "{\"ok\":false,\"rejected\":true,\"reason\":\"Runtime .NET Roslyn belum tersedia di lingkungan uji ini.\"}";
        }
        try {
            Method m = cls.getMethod("checkScript", String.class, String.class, String.class, String.class);
            Object res = m.invoke(null, scriptsRoot, scriptName, rawCode, cacheDir);
            return res != null ? String.valueOf(res) : "{\"ok\":false,\"rejected\":true,\"reason\":\"Null compiler response\"}";
        } catch (Throwable t) {
            Throwable cause = t.getCause() != null ? t.getCause() : t;
            String msg = cause.getMessage() != null ? cause.getMessage().replace("\"", "'") : cause.toString();
            return "{\"ok\":false,\"rejected\":true,\"reason\":\"" + msg + "\"}";
        }
    }

    public static String startScript(
            String sessionId,
            String scriptsRoot,
            String scriptName,
            String rawCode,
            String hostUrl,
            String bearerToken,
            String optionsJson,
            String questDataPath,
            String cacheDir) {
        Class<?> cls = getEntryClass();
        if (cls == null) {
            return "Runtime .NET Roslyn tidak tersedia di proses ini.";
        }
        try {
            Method m = cls.getMethod("startScript",
                String.class, String.class, String.class, String.class,
                String.class, String.class, String.class, String.class, String.class);
            Object res = m.invoke(null, sessionId, scriptsRoot, scriptName, rawCode, hostUrl, bearerToken, optionsJson, questDataPath, cacheDir);
            return res != null ? String.valueOf(res) : "";
        } catch (Throwable t) {
            Throwable cause = t.getCause() != null ? t.getCause() : t;
            return cause.getMessage() != null ? cause.getMessage() : cause.toString();
        }
    }

    public static void stopScript(String sessionId) {
        Class<?> cls = getEntryClass();
        if (cls == null) return;
        try {
            Method m = cls.getMethod("stopScript", String.class);
            m.invoke(null, sessionId);
        } catch (Throwable ignored) { }
    }
}
