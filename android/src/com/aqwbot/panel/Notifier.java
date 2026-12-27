package com.aqwbot.panel;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.net.URL;

import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.Set;
import java.util.HashSet;
import java.util.Arrays;
import java.util.Locale;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.TimeUnit;
import android.util.Log;
import java.util.concurrent.ConcurrentHashMap;
import org.json.JSONArray;
import org.json.JSONObject;

public final class Notifier {
    private static final Map<String, Long> COOLDOWN = new ConcurrentHashMap<>();

    private static final Set<String> DISCORD_HOSTS = new HashSet<>(Arrays.asList(
        "discord.com", "discordapp.com", "canary.discord.com", "ptb.discord.com"));
    private static final ThreadPoolExecutor SENDER = new ThreadPoolExecutor(1, 1, 0,
        TimeUnit.SECONDS, new ArrayBlockingQueue<>(32), job -> {
            Thread thread = new Thread(job, "aqw-notifications");
            thread.setDaemon(true);
            return thread;
        });

    static void enqueueEvent(PanelDb db, long userId, String eventType, String title, String message, String botLabel, long botId) {
        try {
            SENDER.execute(() -> {
                JSONObject result = notifyEvent(db, userId, eventType, title, message, botLabel, botId);
                if (!result.optBoolean("sent") && !result.has("skipped")) {
                    Log.w("AqwPanel", "Notification could not be sent: " + eventType);
                }
            });
        } catch (RejectedExecutionException e) {
            Log.w("AqwPanel", "Notification queue is full.");
        }
    }

    static boolean isDiscordWebhook(String value) {
        try {
            URI uri = new URI(value);
            String host = uri.getHost();
            String path = uri.getRawPath();
            return "https".equalsIgnoreCase(uri.getScheme()) && host != null
                && DISCORD_HOSTS.contains(host.toLowerCase(Locale.ROOT)) && uri.getRawUserInfo() == null
                && (uri.getPort() == -1 || uri.getPort() == 443) && uri.getRawFragment() == null
                && path != null && path.matches("/api/webhooks/[0-9]+/[A-Za-z0-9._-]+/?");
        } catch (java.net.URISyntaxException e) {
            return false;
        }
    }

    static boolean isTelegramToken(String token) { return token.matches("[0-9]+:[A-Za-z0-9_-]+"); }

    public static JSONObject notifyEvent(PanelDb db, long userId, String eventType, String title, String message, String botLabel, long botId) {
        JSONObject out = new JSONObject();
        try {
            JSONObject s = db.getRawNotificationSettings(userId);
            String discordUrl = s.optString("discord_webhook_url", "");
            String tgToken = s.optString("telegram_bot_token", "");
            String tgChat = s.optString("telegram_chat_id", "");
            JSONObject events = s.optJSONObject("events");
            if (events == null) events = new JSONObject();

            if (discordUrl.isEmpty() && (tgToken.isEmpty() || tgChat.isEmpty())) {
                if (s.optBoolean("secret_unavailable")) return out.put("sent", false).put("error", "Secret webhook tidak terbaca.");
                return out.put("sent", false).put("skipped", "no_channels");
            }
            if (!"test".equals(eventType) && !events.optBoolean(eventType, true)) {
                return out.put("sent", false).put("skipped", "event_disabled");
            }
            if ("gold_cap".equals(eventType) || "bag_full".equals(eventType)) {
                String key = userId + ":" + botId + ":" + eventType;
                long now = System.currentTimeMillis();
                long allowedSince = now - 5 * 60 * 1000L;
                COOLDOWN.entrySet().removeIf(entry -> entry.getValue() <= allowedSince);
                if (COOLDOWN.putIfAbsent(key, now) != null) return out.put("sent", false).put("skipped", "cooldown");
            }

            boolean sent = false;
            JSONObject dRes = new JSONObject().put("attempted", false).put("ok", false);
            if (!discordUrl.isEmpty()) {
                dRes.put("attempted", true);
                try {
                    postDiscord(discordUrl, title, message, botLabel, eventType);
                    dRes.put("ok", true);
                    sent = true;
                } catch (Exception e) {
                    dRes.put("error", safeError(e));
                }
            }
            JSONObject tRes = new JSONObject().put("attempted", false).put("ok", false);
            if (!tgToken.isEmpty() && !tgChat.isEmpty()) {
                tRes.put("attempted", true);
                try {
                    postTelegram(tgToken, tgChat, title, message, botLabel);
                    tRes.put("ok", true);
                    sent = true;
                } catch (Exception e) {
                    tRes.put("error", safeError(e));
                }
            }
            return out.put("sent", sent).put("discord", dRes).put("telegram", tRes);
        } catch (Exception e) {
            try { return out.put("sent", false).put("error", "Pengaturan notifikasi tidak terbaca."); } catch (Exception ignored) { return out; }
        }
    }

    private static void postDiscord(String url, String title, String message, String botLabel, String eventType) throws Exception {
        JSONObject embed = new JSONObject()
            .put("title", title == null ? "AQW Bot Alert" : title)
            .put("description", message == null ? "" : message)
            .put("color", 0xE6B333)
            .put("fields", new JSONArray()
                .put(new JSONObject().put("name", "Bot").put("value", botLabel == null ? "-" : botLabel).put("inline", true))
                .put(new JSONObject().put("name", "Event").put("value", eventType).put("inline", true)));
        JSONObject body = new JSONObject().put("username", "AQW Bot Panel").put("embeds", new JSONArray().put(embed));
        if (!isDiscordWebhook(url)) throw new DeliveryError("URL Discord Webhook tidak valid.");
        postJson(url, body, "Discord", false);
    }

    private static void postTelegram(String token, String chatId, String title, String message, String botLabel) throws Exception {
        String text = "<b>" + esc(title) + "</b>\nBot: <code>" + esc(botLabel) + "</code>\n" + esc(message);
        JSONObject body = new JSONObject()
            .put("chat_id", chatId)
            .put("text", text)
            .put("parse_mode", "HTML")
            .put("disable_web_page_preview", true);
        if (!isTelegramToken(token)) throw new DeliveryError("Token Telegram tidak valid.");
        postJson("https://api.telegram.org/bot" + token + "/sendMessage", body, "Telegram", true);
    }

    private static void postJson(String url, JSONObject payload, String channel, boolean validateResponse) throws Exception {
        HttpURLConnection conn = (HttpURLConnection) new URL(url).openConnection();
        try {
            byte[] body = payload.toString().getBytes(StandardCharsets.UTF_8);
            conn.setInstanceFollowRedirects(false);
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(6000);
            conn.setReadTimeout(6000);
            conn.setDoOutput(true);
            conn.setFixedLengthStreamingMode(body.length);
            conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            try (OutputStream stream = conn.getOutputStream()) { stream.write(body); }
            int code = conn.getResponseCode();
            if (code < 200 || code >= 300) throw new DeliveryError(channel + " HTTP " + code);
            try (InputStream response = conn.getInputStream()) {
                if (validateResponse) {
                    byte[] bytes = new byte[4096];
                    int read = 0;
                    for (int n; read < bytes.length && (n = response.read(bytes, read, bytes.length - read)) > 0;) read += n;
                    if (!new JSONObject(new String(bytes, 0, read, StandardCharsets.UTF_8)).optBoolean("ok")) {
                        throw new DeliveryError(channel + " menolak pesan.");
                    }
                }
            }
        } finally { conn.disconnect(); }
    }

    private static final class DeliveryError extends IOException {
        DeliveryError(String message) { super(message); }
    }

    private static String safeError(Exception error) {
        if (error instanceof DeliveryError) return error.getMessage();
        if (error instanceof java.net.SocketTimeoutException) return "Webhook tidak merespons sebelum timeout.";
        return "Tidak dapat menghubungi layanan webhook.";
    }

    private static String esc(String s) {
        if (s == null) return "";
        return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;");
    }
}
