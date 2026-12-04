package com.zukito.zukimanga;

import android.graphics.BitmapFactory;
import android.webkit.WebResourceResponse;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.security.MessageDigest;
import java.util.*;

/** Bounded cache of completed, decodable images. Failed/partial/HTML responses are never saved. */
final class ReaderImageCache {
    private static final long MAX_BYTES = 64L * 1024 * 1024, MAX_IMAGE = 8L * 1024 * 1024, TTL = 24L * 60 * 60 * 1000;
    private final File directory;
    ReaderImageCache(File root) { directory = new File(root, "reader-images-v1"); directory.mkdirs(); }
    private String key(String url) throws Exception {
        byte[] digest = MessageDigest.getInstance("SHA-256").digest(url.getBytes(StandardCharsets.UTF_8));
        StringBuilder result = new StringBuilder(); for (byte value : digest) result.append(String.format(Locale.ROOT, "%02x", value));
        return result.toString();
    }
    synchronized WebResourceResponse get(String url) {
        try {
            String name = key(url); File data = new File(directory, name + ".img"), metadata = new File(directory, name + ".meta");
            Properties properties = new Properties();
            try (InputStream in = new FileInputStream(metadata)) { properties.load(in); }
            long until = Long.parseLong(properties.getProperty("until"));
            if (until <= System.currentTimeMillis() || data.length() != Long.parseLong(properties.getProperty("length"))) {
                data.delete(); metadata.delete(); return null;
            }
            data.setLastModified(System.currentTimeMillis());
            Map<String, String> headers = new HashMap<>();
            headers.put("Cache-Control", "private, max-age=" + Math.max(0, (until - System.currentTimeMillis()) / 1000));
            headers.put("Content-Length", Long.toString(data.length())); headers.put("X-Content-Type-Options", "nosniff");
            return new WebResourceResponse(properties.getProperty("mime"), null, 200, "OK", headers, new FileInputStream(data));
        } catch (Exception ignored) { return null; }
    }
    InputStream capture(String url, String mime, String control, long expected, InputStream upstream) {
        if (!mime.startsWith("image/") || expected > MAX_IMAGE || control != null && control.toLowerCase(Locale.ROOT).matches(".*(?:no-store|no-cache|private).*")) return upstream;
        long lifetime = TTL;
        if (control != null) {
            java.util.regex.Matcher age = java.util.regex.Pattern.compile("(?i)(?:^|[,\\s])max-age=(\\d+)").matcher(control);
            if (age.find()) try { lifetime = Math.min(TTL, Long.parseLong(age.group(1)) * 1000); } catch (NumberFormatException ignored) {}
        }
        if (lifetime <= 0) return upstream;
        final long until = System.currentTimeMillis() + lifetime;
        try {
            File temp = File.createTempFile("pending-", ".tmp", directory); OutputStream output = new FileOutputStream(temp);
            return new FilterInputStream(upstream) {
                long size; boolean finished, closed, usable = true;
                private void receive(byte[] bytes, int offset, int count) {
                    if (!usable) return;
                    try {
                        if (count > 0) { size += count; if (size > MAX_IMAGE) { usable = false; output.close(); temp.delete(); } else output.write(bytes, offset, count); }
                        else if (count == -1 && !finished) {
                            finished = true; output.close();
                            BitmapFactory.Options bounds = new BitmapFactory.Options(); bounds.inJustDecodeBounds = true;
                            BitmapFactory.decodeFile(temp.getPath(), bounds);
                            if (size > 0 && (expected < 0 || size == expected) && bounds.outWidth > 0 && bounds.outHeight > 0) commit(url, mime, until, temp, size);
                            else temp.delete();
                        }
                    } catch (Exception ignored) { usable = false; temp.delete(); }
                }
                @Override public int read() throws IOException { int value = in.read(); byte[] bytes = {(byte)value}; receive(bytes, 0, value < 0 ? -1 : 1); return value; }
                @Override public int read(byte[] bytes, int offset, int count) throws IOException { int read = in.read(bytes, offset, count); receive(bytes, offset, read); return read; }
                @Override public void close() throws IOException {
                    if (closed) return; closed = true;
                    try { if (!finished && usable && expected > 0 && size == expected) receive(new byte[0], 0, -1); output.close(); if (!finished) temp.delete(); } finally { super.close(); }
                }
            };
        } catch (IOException ignored) { return upstream; }
    }
    private synchronized void commit(String url, String mime, long until, File temp, long size) throws Exception {
        String name = key(url); File data = new File(directory, name + ".img"), metadata = new File(directory, name + ".meta");
        File metaTemp = File.createTempFile("pending-", ".tmp", directory);
        try {
            Properties properties = new Properties(); properties.setProperty("mime", mime); properties.setProperty("until", Long.toString(until)); properties.setProperty("length", Long.toString(size));
            try (OutputStream out = new FileOutputStream(metaTemp)) { properties.store(out, null); }
            Files.move(temp.toPath(), data.toPath(), StandardCopyOption.REPLACE_EXISTING);
            Files.move(metaTemp.toPath(), metadata.toPath(), StandardCopyOption.REPLACE_EXISTING);
            File[] files = directory.listFiles((dir, file) -> file.endsWith(".img")); if (files == null) return;
            Arrays.sort(files, Comparator.comparingLong(File::lastModified).reversed()); long total = 0;
            for (File file : files) { total += file.length(); if (total > MAX_BYTES) { file.delete(); new File(directory, file.getName().replace(".img", ".meta")).delete(); } }
            File[] abandoned = directory.listFiles((dir, file) -> file.endsWith(".tmp"));
            if (abandoned != null) for (File file : abandoned) if (file.lastModified() < System.currentTimeMillis() - 600000) file.delete();
        } finally { temp.delete(); metaTemp.delete(); }
    }
}
