package com.aqwbot.panel;

import android.content.Context;
import android.util.Base64;
import android.util.AtomicFile;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Arrays;
import javax.crypto.Cipher;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.PBEKeySpec;
import javax.crypto.spec.SecretKeySpec;

public final class CryptoUtil {
    private static final SecureRandom RNG = new SecureRandom();
    private static byte[] secretKeyBytes;

    public static synchronized void init(Context ctx) {
        if (secretKeyBytes != null) return;
        AtomicFile keyFile = new AtomicFile(new File(ctx.getFilesDir(), ".secret.key"));
        try {
            byte[] persisted;
            try { persisted = keyFile.readFully(); }
            catch (java.io.FileNotFoundException e) {
                if (keyFile.getBaseFile().exists() || ctx.getDatabasePath("panel.db").exists()) throw e;
                byte[] generated = new byte[32];
                RNG.nextBytes(generated);
                FileOutputStream writer = keyFile.startWrite();
                try {
                    writer.write(bytesToHex(generated).getBytes(StandardCharsets.US_ASCII));
                    keyFile.finishWrite(writer);
                } catch (Exception writeError) {
                    keyFile.failWrite(writer);
                    throw writeError;
                }
                secretKeyBytes = generated;
                return;
            }
            String hex = new String(persisted, StandardCharsets.US_ASCII).trim();
            if (!hex.matches("[0-9a-fA-F]{64}")) throw new IllegalStateException("Format kunci tidak valid.");
            secretKeyBytes = hexToBytes(hex);
        } catch (Exception e) {
            throw new IllegalStateException("Kunci Vault tidak terbaca. Pulihkan kunci yang cocok dengan database panel.", e);
        }
    }

    public static String hashPassword(String password) {
        try {
            byte[] salt = new byte[16];
            RNG.nextBytes(salt);
            int iters = 100000;
            byte[] dk = pbkdf2(password, salt, iters, 32);
            return "pbkdf2:" + iters + ":" + bytesToHex(salt) + ":" + bytesToHex(dk);
        } catch (Exception e) {
            throw new RuntimeException("hashPassword failed", e);
        }
    }

    public static boolean verifyPassword(String password, String stored) {
        if (password == null || stored == null) return false;
        try {
            if (stored.startsWith("pbkdf2:")) {
                String[] parts = stored.split(":");
                if (parts.length != 4) return false;
                int iters = Integer.parseInt(parts[1]);
                byte[] salt = hexToBytes(parts[2]);
                byte[] expected = hexToBytes(parts[3]);
                byte[] actual = pbkdf2(password, salt, iters, expected.length);
                return MessageDigest.isEqual(expected, actual);
            }
            return MessageDigest.isEqual(
                stored.getBytes(StandardCharsets.UTF_8),
                sha256Hex(password).getBytes(StandardCharsets.UTF_8)
            );
        } catch (Exception e) {
            return false;
        }
    }

    private static byte[] pbkdf2(String password, byte[] salt, int iters, int lenBytes) throws Exception {
        PBEKeySpec spec = new PBEKeySpec(password.toCharArray(), salt, iters, lenBytes * 8);
        try { return SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).getEncoded(); }
        finally { spec.clearPassword(); }
    }

    public static String createSessionToken() {
        byte[] b = new byte[32];
        RNG.nextBytes(b);
        return bytesToHex(b);
    }

    public static String hashToken(String token) {
        return sha256Hex(token == null ? "" : token);
    }

    public static String encryptSecret(String plain) {
        if (plain == null || plain.isEmpty()) return "";
        try {
            byte[] iv = new byte[12];
            RNG.nextBytes(iv);
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.ENCRYPT_MODE, new SecretKeySpec(secretKeyBytes, "AES"), new GCMParameterSpec(128, iv));
            byte[] ct = c.doFinal(plain.getBytes(StandardCharsets.UTF_8));
            byte[] out = new byte[iv.length + ct.length];
            System.arraycopy(iv, 0, out, 0, iv.length);
            System.arraycopy(ct, 0, out, iv.length, ct.length);
            return "gcm:" + Base64.encodeToString(out, Base64.NO_WRAP);
        } catch (Exception e) {
            throw new IllegalStateException("Secret Vault gagal disimpan.", e);
        }
    }

    public static String decryptSecret(String enc) {
        if (enc == null || enc.isEmpty()) return "";
        try {
            if (!enc.startsWith("gcm:")) return enc;
            byte[] raw = Base64.decode(enc.substring(4), Base64.DEFAULT);
            if (raw.length < 28) throw new IllegalArgumentException("Payload GCM tidak lengkap.");
            byte[] iv = Arrays.copyOfRange(raw, 0, 12);
            byte[] ct = Arrays.copyOfRange(raw, 12, raw.length);
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.DECRYPT_MODE, new SecretKeySpec(secretKeyBytes, "AES"), new GCMParameterSpec(128, iv));
            return new String(c.doFinal(ct), StandardCharsets.UTF_8);
        } catch (Exception e) {
            throw new IllegalStateException("Secret Vault tidak terbaca.", e);
        }
    }

    public static String sha256Hex(String input) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            return bytesToHex(md.digest(input.getBytes(StandardCharsets.UTF_8)));
        } catch (Exception e) {
            throw new RuntimeException(e);
        }
    }

    public static String bytesToHex(byte[] bytes) {
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) sb.append(String.format("%02x", b));
        return sb.toString();
    }

    public static byte[] hexToBytes(String hex) {
        int len = hex.length();
        byte[] out = new byte[len / 2];
        for (int i = 0; i < len; i += 2) {
            out[i / 2] = (byte) ((Character.digit(hex.charAt(i), 16) << 4)
                + Character.digit(hex.charAt(i + 1), 16));
        }
        return out;
    }
}
