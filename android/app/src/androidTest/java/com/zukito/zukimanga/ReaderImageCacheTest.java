package com.zukito.zukimanga;

import androidx.test.platform.app.InstrumentationRegistry;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.Properties;
import org.junit.Test;
import static org.junit.Assert.*;

public class ReaderImageCacheTest {
    @Test public void completedImagesPersistButFailuresPartialBodiesAndNoStoreDoNot() throws Exception {
        var context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        File root = Files.createTempDirectory(context.getCacheDir().toPath(), "image-cache-test-").toFile();
        ReaderImageCache cache = new ReaderImageCache(root);
        byte[] png; try (InputStream in = context.getAssets().open("icons/icon-192.png")) { png = in.readAllBytes(); }
        String url = "https://mangakatana.com/cache-fixture.png";
        try (InputStream in = cache.capture(url, "image/png", "public, max-age=3600", png.length, new ByteArrayInputStream(png))) { assertArrayEquals(png, in.readAllBytes()); }
        var hit = new ReaderImageCache(root).get(url); assertNotNull(hit);
        try (InputStream in = hit.getData()) { assertArrayEquals(png, in.readAllBytes()); }
        assertTrue(hit.getResponseHeaders().get("Cache-Control").startsWith("private, max-age="));
        // Consumers may stop exactly at Content-Length without requesting EOF.
        try (InputStream in = cache.capture(url+"?exact", "image/png", null, png.length, new ByteArrayInputStream(png))) { assertEquals(png.length, in.readNBytes(png.length).length); }
        assertNotNull(cache.get(url+"?exact"));
        try (InputStream in = cache.capture(url+"?partial", "image/png", null, png.length, new ByteArrayInputStream(png))) { in.readNBytes(64); }
        assertNull(cache.get(url+"?partial"));
        try (InputStream in = cache.capture(url+"?truncated", "image/png", null, png.length+10, new ByteArrayInputStream(png))) { in.readAllBytes(); }
        assertNull(cache.get(url+"?truncated"));
        try (InputStream in = cache.capture(url+"?html", "image/png", null, -1, new ByteArrayInputStream("<html>Verification</html>".getBytes(StandardCharsets.UTF_8)))) { in.readAllBytes(); }
        assertNull(cache.get(url+"?html"));
        try (InputStream in = cache.capture(url+"?private", "image/png", "no-store", png.length, new ByteArrayInputStream(png))) { in.readAllBytes(); }
        assertNull(cache.get(url+"?private"));
        File directory = new File(root, "reader-images-v1");
        for (File metadata : directory.listFiles((dir,name)->name.endsWith(".meta"))) {
            Properties properties = new Properties(); try (InputStream in = new FileInputStream(metadata)) { properties.load(in); }
            properties.setProperty("until", "1"); try (OutputStream out = new FileOutputStream(metadata)) { properties.store(out, null); }
        }
        assertNull(cache.get(url));
        for (File file : directory.listFiles()) file.delete(); directory.delete(); root.delete();
    }
    @Test public void sourcePolicyRestrictsPostsRedirectHostsAndImageHosts() {
        assertTrue(SourcePolicy.allowsChapterPost("https://www.mangaread.org/manga/example/ajax/chapters/"));
        assertTrue(SourcePolicy.allowsChapterPost("https://manhuaplus.com/manga/example/ajax/chapters/"));
        assertFalse(SourcePolicy.allowsChapterPost("https://www.mangaread.org/wp-admin/admin-ajax.php"));
        assertFalse(SourcePolicy.allowsChapterPost("https://mangakatana.com/manga/example/ajax/chapters/"));
        assertFalse(SourcePolicy.allowsChapterPost("https://www.mangaread.org/manga/example/ajax/chapters/?action=other"));
        assertFalse(SourcePolicy.allows("https://manhuaplus.com.evil.example/image.png"));
        assertFalse(SourcePolicy.allows("http://manhuaplus.com/image.png"));
        assertFalse(SourcePolicy.allows("https://user@manhuaplus.com/image.png"));
    }
}
