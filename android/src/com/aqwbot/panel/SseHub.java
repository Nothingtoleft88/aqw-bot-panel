package com.aqwbot.panel;

import java.io.IOException;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.Set;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;

final class SseHub {
    private static final ConcurrentHashMap<Long, Set<Subscription>> BOT_SUBS = new ConcurrentHashMap<>();
    private static final byte[] PING = chunk(": ping\n\n");

    static final class Subscription implements AutoCloseable {
        private final long botId;
        private final Socket socket;
        private final ArrayBlockingQueue<byte[]> queue = new ArrayBlockingQueue<>(64);

        private Subscription(long botId, Socket socket) {
            this.botId = botId;
            this.socket = socket;
        }

        byte[] nextChunk() throws InterruptedException {
            byte[] event = queue.poll(15, TimeUnit.SECONDS);
            return event == null ? PING : event;
        }

        void offer(byte[] event) {
            if (!socket.isClosed() && !queue.offer(event)) close();
        }

        @Override
        public void close() {
            BOT_SUBS.computeIfPresent(botId, (id, entries) -> {
                entries.remove(this);
                return entries.isEmpty() ? null : entries;
            });
            try { socket.close(); } catch (IOException ignored) { /* Already closing. */ }
        }
    }

    static Subscription subscribe(long botId, Socket socket) {
        Subscription subscription = new Subscription(botId, socket);
        BOT_SUBS.compute(botId, (id, entries) -> {
            if (entries == null) entries = ConcurrentHashMap.newKeySet();
            entries.add(subscription);
            return entries;
        });
        return subscription;
    }

    static void emit(long botId, String event, String jsonPayload) {
        Set<Subscription> entries = BOT_SUBS.get(botId);
        if (entries == null || entries.isEmpty()) return;
        byte[] encoded = formatSseChunk(event, jsonPayload);
        for (Subscription entry : entries) entry.offer(encoded);
    }

    static byte[] formatSseChunk(String event, String jsonPayload) {
        return chunk("event: " + event + "\ndata: " + jsonPayload + "\n\n");
    }

    private static byte[] chunk(String data) {
        byte[] body = data.getBytes(StandardCharsets.UTF_8);
        byte[] header = (Integer.toHexString(body.length) + "\r\n").getBytes(StandardCharsets.US_ASCII);
        byte[] bytes = new byte[header.length + body.length + 2];
        System.arraycopy(header, 0, bytes, 0, header.length);
        System.arraycopy(body, 0, bytes, header.length, body.length);
        bytes[bytes.length - 2] = '\r';
        bytes[bytes.length - 1] = '\n';
        return bytes;
    }
}
