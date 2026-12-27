package com.aqwbot.panel;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URLDecoder;
import java.nio.ByteBuffer;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

final class PanelHttpRequest {
    private static final int HEADER_LIMIT = 32768;
    private static final int BODY_LIMIT = 5 * 1024 * 1024;

    final String method;
    final String path;
    final Map<String, String> query = new HashMap<>();
    final Map<String, String> headers = new HashMap<>();
    String body = "";

    static final class Invalid extends IOException {
        final int status;
        Invalid(int status, String message) { super(message); this.status = status; }
    }

    private PanelHttpRequest(String method, String path) {
        this.method = method;
        this.path = path;
    }

    static PanelHttpRequest read(InputStream input) throws IOException {
        int[] headerBudget = {HEADER_LIMIT};
        String first = line(input, headerBudget, true);
        if (first == null) return null;
        String[] parts = first.split(" ", -1);
        if (parts.length != 3 || !parts[0].matches("[A-Z]+")
                || !parts[1].startsWith("/") || parts[1].startsWith("//")
                || parts[1].contains("#") || !"HTTP/1.1".equals(parts[2])) {
            throw invalid("Request HTTP/1.1 tidak valid.");
        }

        int q = parts[1].indexOf('?');
        String path = decode(q < 0 ? parts[1] : parts[1].substring(0, q), false);
        if (path.contains("\\") || path.startsWith("//") || path.codePoints().anyMatch(Character::isISOControl)) {
            throw invalid("Path tidak valid.");
        }
        for (String segment : path.split("/", -1)) {
            if (".".equals(segment) || "..".equals(segment)) throw invalid("Path tidak valid.");
        }
        PanelHttpRequest req = new PanelHttpRequest(parts[0], path);
        if (q >= 0) {
            for (String pair : parts[1].substring(q + 1).split("&")) {
                if (pair.isEmpty()) continue;
                int eq = pair.indexOf('=');
                req.query.put(decode(eq < 0 ? pair : pair.substring(0, eq), true),
                    eq < 0 ? "" : decode(pair.substring(eq + 1), true));
            }
        }

        String field;
        while (!(field = line(input, headerBudget, false)).isEmpty()) {
            int colon = field.indexOf(':');
            if (colon < 1 || !field.substring(0, colon).matches("[!#$%&'*+.^_`|~0-9A-Za-z-]+")) {
                throw invalid("Header tidak valid.");
            }
            String key = field.substring(0, colon).toLowerCase(Locale.ROOT);
            String value = field.substring(colon + 1).trim();
            if (value.codePoints().anyMatch(c -> Character.isISOControl(c) && c != '\t')) {
                throw invalid("Nilai header tidak valid.");
            }
            String old = req.headers.putIfAbsent(key, value);
            if (old != null) {
                if ("cookie".equals(key)) req.headers.put(key, old + "; " + value);
                else if ("host".equals(key) || "origin".equals(key) || "authorization".equals(key)
                        || "content-length".equals(key) || "transfer-encoding".equals(key)) {
                    throw invalid("Header tunggal dikirim lebih dari sekali.");
                }
            }
        }
        String host = req.headers.get("host");
        if (host == null || !host.matches("(?i)(?:127\\.0\\.0\\.1|localhost):" + LocalHttpServer.PORT)) {
            throw invalid("Host panel lokal tidak valid.");
        }
        String origin = req.headers.get("origin");
        if (origin != null && !origin.equals("http://" + host)) throw new Invalid(403, "Origin tidak diizinkan.");
        if (req.headers.containsKey("expect")) throw new Invalid(417, "Request Expect tidak didukung.");

        String length = req.headers.get("content-length");
        String transfer = req.headers.get("transfer-encoding");
        if (length != null && transfer != null) throw invalid("Framing body ambigu.");
        byte[] bytes = new byte[0];
        if (transfer != null) {
            if (!"chunked".equalsIgnoreCase(transfer)) throw new Invalid(501, "Transfer encoding tidak didukung.");
            bytes = readChunks(input);
        } else if (length != null) {
            if (!length.matches("[0-9]+")) throw invalid("Content-Length tidak valid.");
            long size;
            try { size = Long.parseLong(length); }
            catch (NumberFormatException e) { throw new Invalid(413, "Body terlalu besar."); }
            if (size > BODY_LIMIT) throw new Invalid(413, "Body terlalu besar.");
            bytes = readExactly(input, (int) size);
        }
        try {
            req.body = StandardCharsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT)
                .decode(ByteBuffer.wrap(bytes)).toString();
        } catch (IOException e) {
            throw invalid("Body harus UTF-8.");
        }
        return req;
    }

    private static byte[] readChunks(InputStream input) throws IOException {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        int[] metadataBudget = {HEADER_LIMIT};
        while (true) {
            String raw = line(input, metadataBudget, false);
            int extension = raw.indexOf(';');
            String sizeText = extension < 0 ? raw : raw.substring(0, extension);
            if (!sizeText.matches("[0-9A-Fa-f]+")) throw invalid("Ukuran chunk tidak valid.");
            long size;
            try { size = Long.parseLong(sizeText, 16); }
            catch (NumberFormatException e) { throw new Invalid(413, "Body terlalu besar."); }
            if (size > BODY_LIMIT - bytes.size()) throw new Invalid(413, "Body terlalu besar.");
            if (size == 0) {
                while (!line(input, metadataBudget, false).isEmpty()) { /* Ignore bounded trailers. */ }
                return bytes.toByteArray();
            }
            bytes.write(readExactly(input, (int) size));
            if (input.read() != '\r' || input.read() != '\n') throw invalid("Penutup chunk tidak valid.");
        }
    }

    private static byte[] readExactly(InputStream input, int size) throws IOException {
        byte[] bytes = new byte[size];
        for (int offset = 0; offset < size;) {
            int count = input.read(bytes, offset, size - offset);
            if (count < 0) throw invalid("Body HTTP terpotong.");
            offset += count;
        }
        return bytes;
    }

    private static String line(InputStream input, int[] budget, boolean allowEof) throws IOException {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        for (int b; (b = input.read()) >= 0;) {
            if (--budget[0] < 0) throw new Invalid(431, "Header terlalu besar.");
            if (b == '\r') {
                if (input.read() != '\n') throw invalid("Akhir baris HTTP tidak valid.");
                if (--budget[0] < 0) throw new Invalid(431, "Header terlalu besar.");
                return new String(bytes.toByteArray(), StandardCharsets.ISO_8859_1);
            }
            if (b == '\n' || b == 0) throw invalid("Baris HTTP tidak valid.");
            bytes.write(b);
        }
        if (allowEof && bytes.size() == 0) return null;
        throw invalid("Request HTTP terpotong.");
    }

    private static String decode(String value, boolean form) throws IOException {
        try { return URLDecoder.decode(form ? value : value.replace("+", "%2B"), "UTF-8"); }
        catch (IllegalArgumentException e) { throw invalid("URL tidak valid."); }
    }

    private static Invalid invalid(String message) { return new Invalid(400, message); }
}
