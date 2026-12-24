package com.aqwbot.panel;

import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;

public final class SseHub {
    private static final Map<Long, List<OutputStream>> BOT_SUBS = new ConcurrentHashMap<>();

    public static void subscribe(long botId, OutputStream out) {
        BOT_SUBS.computeIfAbsent(botId, k -> new CopyOnWriteArrayList<>()).add(out);
    }

    public static void unsubscribe(long botId, OutputStream out) {
        List<OutputStream> list = BOT_SUBS.get(botId);
        if (list != null) list.remove(out);
    }

    public static void emit(long botId, String event, String jsonPayload) {
        List<OutputStream> list = BOT_SUBS.get(botId);
        if (list == null || list.isEmpty()) return;
        byte[] chunk = formatSseChunk(event, jsonPayload);
        for (OutputStream out : list) {
            try {
                synchronized (out) {
                    out.write(chunk);
                    out.flush();
                }
            } catch (Exception e) {
                list.remove(out);
            }
        }
    }

    public static byte[] formatSseChunk(String event, String jsonPayload) {
        String data = "event: " + event + "\ndata: " + jsonPayload + "\n\n";
        byte[] raw = data.getBytes(StandardCharsets.UTF_8);
        String header = Integer.toHexString(raw.length) + "\r\n";
        byte[] h = header.getBytes(StandardCharsets.US_ASCII);
        byte[] out = new byte[h.length + raw.length + 2];
        System.arraycopy(h, 0, out, 0, h.length);
        System.arraycopy(raw, 0, out, h.length, raw.length);
        out[out.length - 2] = '\r';
        out[out.length - 1] = '\n';
        return out;
    }

    public static byte[] formatPingChunk() {
        byte[] raw = ": ping\n\n".getBytes(StandardCharsets.UTF_8);
        String header = Integer.toHexString(raw.length) + "\r\n";
        byte[] h = header.getBytes(StandardCharsets.US_ASCII);
        byte[] out = new byte[h.length + raw.length + 2];
        System.arraycopy(h, 0, out, 0, h.length);
        System.arraycopy(raw, 0, out, h.length, raw.length);
        out[out.length - 2] = '\r';
        out[out.length - 1] = '\n';
        return out;
    }
}
