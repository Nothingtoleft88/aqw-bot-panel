package com.aqwbot.panel;

import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import org.json.JSONArray;
import org.json.JSONObject;

public final class Notifier {
    private static final Map<String, Long> COOLDOWN = new ConcurrentHashMap<>();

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
                return out.put("sent", false).put("skipped", "no_channels");
            }
            if (!"test".equals(eventType) && !events.optBoolean(eventType, true)) {
                return out.put("sent", false).put("skipped", "event_disabled");
            }
            if ("gold_cap".equals(eventType) || "bag_full".equals(eventType)) {
                String key = userId + ":" + botId + ":" + eventType;
                Long last = COOLDOWN.get(key);
                long now = System.currentTimeMillis();
                if (last != null && now - last < 5 * 60 * 1000L) {
                    return out.put("sent", false).put("skipped", "cooldown");
                }
                COOLDOWN.put(key, now);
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
                    dRes.put("error", e.getMessage());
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
                    tRes.put("error", e.getMessage());
                }
            }
            return out.put("sent", sent).put("discord", dRes).put("telegram", tRes);
        } catch (Exception e) {
            try { return out.put("sent", false).put("error", e.getMessage()); } catch (Exception ignored) { return out; }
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
        HttpURLConnection conn = (HttpURLConnection) new URL(url).openConnection();
        conn.setRequestMethod("POST");
        conn.setConnectTimeout(6000);
        conn.setReadTimeout(6000);
        conn.setDoOutput(true);
        conn.setRequestProperty("Content-Type", "application/json");
        try (OutputStream os = conn.getOutputStream()) {
            os.write(body.toString().getBytes(StandardCharsets.UTF_8));
        }
        int code = conn.getResponseCode();
        if (code < 200 || code >= 300) throw new Exception("Discord HTTP " + code);
    }

    private static void postTelegram(String token, String chatId, String title, String message, String botLabel) throws Exception {
        String text = "<b>" + esc(title) + "</b>\nBot: <code>" + esc(botLabel) + "</code>\n" + esc(message);
        JSONObject body = new JSONObject()
            .put("chat_id", chatId)
            .put("text", text)
            .put("parse_mode", "HTML")
            .put("disable_web_page_preview", true);
        String url = "https://api.telegram.org/bot" + URLEncoder.encode(token, "UTF-8") + "/sendMessage";
        HttpURLConnection conn = (HttpURLConnection) new URL(url).openConnection();
        conn.setRequestMethod("POST");
        conn.setConnectTimeout(6000);
        conn.setReadTimeout(6000);
        conn.setDoOutput(true);
        conn.setRequestProperty("Content-Type", "application/json");
        try (OutputStream os = conn.getOutputStream()) {
            os.write(body.toString().getBytes(StandardCharsets.UTF_8));
        }
        int code = conn.getResponseCode();
        if (code < 200 || code >= 300) throw new Exception("Telegram HTTP " + code);
    }

    private static String esc(String s) {
        if (s == null) return "";
        return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;");
    }
}
