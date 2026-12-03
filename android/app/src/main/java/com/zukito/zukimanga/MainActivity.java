package com.zukito.zukimanga;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.CookieManager;
import android.webkit.MimeTypeMap;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import java.io.ByteArrayInputStream;
import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Collections;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONObject;

public final class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String HOME = "https://" + HOST + "/index.html";
    private static final String AGENT = "ZukiManga/1.0 (Android; https://github.com/zukito1411/ZukiManga)";
    private static final int FILE_REQUEST = 41;
    private final ExecutorService reports = Executors.newSingleThreadExecutor();
    private WebView web;
    private ValueCallback<Uri[]> fileResult;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.rgb(16, 15, 23));
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            view.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            return insets.consumeSystemWindowInsets();
        });
        web = new WebView(this);
        WebView.setWebContentsDebuggingEnabled((getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0);
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        setContentView(root);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(false);
        settings.setSupportZoom(true);
        settings.setBuiltInZoomControls(true);
        settings.setDisplayZoomControls(false);
        settings.setTextZoom(100);
        settings.setSupportMultipleWindows(false);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);
        web.setBackgroundColor(Color.rgb(16, 15, 23));
        web.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                if (!HOST.equals(request.getUrl().getHost()))
                    return "GET".equals(request.getMethod()) && SourcePolicy.allows(request.getUrl().toString())
                        ? remote(request.getUrl().toString()) : null;
                if (!"https".equals(request.getUrl().getScheme()) || !"GET".equals(request.getMethod()))
                    return error(403, "Forbidden");
                String path = request.getUrl().getPath();
                if ("/native".equals(path)) {
                    String target = request.getUrl().getQueryParameter("url");
                    return SourcePolicy.allows(target) ? remote(target) : error(403, "Source not allowed");
                }
                try {
                    if (path == null || path.contains("..") || path.contains("\\") || path.contains("\0"))
                        return error(404, "Not found");
                    String name = path.equals("/") ? "index.html" : path.substring(1);
                    String ext = MimeTypeMap.getFileExtensionFromUrl(name);
                    String type = switch (ext) {
                        case "js", "mjs" -> "text/javascript";
                        case "json", "webmanifest" -> "application/json";
                        case "css" -> "text/css";
                        case "html" -> "text/html";
                        default -> MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
                    };
                    return new WebResourceResponse(type == null ? "application/octet-stream" : type,
                        "UTF-8", 200, "OK", Collections.singletonMap("Cache-Control", "no-store"), getAssets().open(name));
                } catch (IOException ignored) { return error(404, "Not found"); }
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if ("https".equals(uri.getScheme()) && HOST.equals(uri.getHost()) && !"/native".equals(uri.getPath())) return false;
                if (!request.isForMainFrame()) return true;
                if ("https".equals(uri.getScheme()) || "http".equals(uri.getScheme())) {
                    try { startActivity(new Intent(Intent.ACTION_VIEW, uri)); }
                    catch (ActivityNotFoundException ignored) {}
                }
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileResult != null) fileResult.onReceiveValue(null);
                fileResult = callback;
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
                intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"image/*", "application/zip", "application/x-cbz", "application/vnd.comicbook+zip"});
                try { startActivityForResult(intent, FILE_REQUEST); }
                catch (ActivityNotFoundException ignored) { fileResult.onReceiveValue(null); fileResult = null; }
                return true;
            }
        });
        if (state == null || web.restoreState(state) == null) web.loadUrl(HOME);
    }

    private static WebResourceResponse error(int status, String message) {
        return new WebResourceResponse("application/json", "UTF-8", status, "Request failed",
            Collections.singletonMap("Cache-Control", "no-store"), new ByteArrayInputStream(("{\"error\":\"" + message + "\"}").getBytes(StandardCharsets.UTF_8)));
    }

    private WebResourceResponse remote(String target) {
        long start = System.currentTimeMillis();
        try {
            HttpsURLConnection connection = connect(target);
            int status = connection.getResponseCode();
            // Validate every redirect destination instead of delegating redirects to the HTTP client.
            for (int redirects = 0; status >= 300 && status < 400 && redirects < 3; redirects++) {
                String location = connection.getHeaderField("Location");
                String next = location == null ? "" : new URL(new URL(target), location).toString();
                connection.disconnect();
                if (!SourcePolicy.allows(next)) return error(502, "Source redirect refused");
                target = next;
                connection = connect(target);
                status = connection.getResponseCode();
            }
            if (status >= 300 && status < 400) { connection.disconnect(); return error(502, "Too many redirects"); }
            String contentType = connection.getContentType();
            String mime = contentType == null ? "application/octet-stream" : contentType.split(";")[0];
            if ("application/octet-stream".equals(mime) && Uri.parse(target).getHost().matches("i[123]\\.mangakatana\\.com")) {
                String path = Uri.parse(target).getPath().toLowerCase(java.util.Locale.ROOT);
                if (path.endsWith(".jpg") || path.endsWith(".jpeg")) mime = "image/jpeg";
                else if (path.endsWith(".png")) mime = "image/png";
                else if (path.endsWith(".webp")) mime = "image/webp";
            }
            Map<String, String> headers = new HashMap<>();
            headers.put("Cache-Control", "no-store");
            headers.put("X-Content-Type-Options", "nosniff");
            for (String key : new String[]{"Retry-After", "Content-Length", "X-Cache"}) {
                String value = connection.getHeaderField(key);
                if (value != null) headers.put(key, value);
            }
            InputStream body = status < 400 ? connection.getInputStream() : connection.getErrorStream();
            if (body == null) body = new ByteArrayInputStream(new byte[0]);
            HttpsURLConnection active = connection;
            String finalTarget = target;
            boolean success = status >= 200 && status < 300;
            boolean cached = headers.getOrDefault("X-Cache", "").matches("(?i)^(HIT|REVALIDATED).*");
            InputStream stream = new FilterInputStream(body) {
                private long bytes;
                private boolean closed;
                @Override public int read() throws IOException { int value = in.read(); if (value >= 0) bytes++; return value; }
                @Override public int read(byte[] buffer, int offset, int count) throws IOException {
                    int size = in.read(buffer, offset, count); if (size > 0) bytes += size; return size;
                }
                @Override public void close() throws IOException {
                    if (closed) return;
                    closed = true;
                    try { super.close(); } finally {
                        active.disconnect();
                        if (Uri.parse(finalTarget).getHost().endsWith(".mangadex.network") && Uri.parse(finalTarget).getPath().matches("/(data|data-saver)/.*"))
                            report(finalTarget, success, bytes, System.currentTimeMillis() - start, cached);
                    }
                }
            };
            return new WebResourceResponse(mime, "UTF-8", status, status < 400 ? "OK" : "Source error", headers, stream);
        } catch (Exception failure) {
            if ((getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0)
                android.util.Log.w("ZukiManga", "Native source request failed", failure);
            return error(502, "The manga source is temporarily unavailable");
        }
    }

    private static HttpsURLConnection connect(String target) throws IOException {
        HttpsURLConnection connection = (HttpsURLConnection) new URL(target).openConnection();
        connection.setInstanceFollowRedirects(false);
        connection.setConnectTimeout(10000);
        connection.setReadTimeout(20000);
        connection.setRequestProperty("User-Agent", AGENT);
        String referer = SourcePolicy.referer(target);
        if (referer != null) connection.setRequestProperty("Referer", referer);
        return connection;
    }

    private void report(String target, boolean success, long bytes, long duration, boolean cached) {
        if (reports.isShutdown()) return;
        reports.execute(() -> {
            try {
                byte[] body = new JSONObject().put("url", target).put("success", success).put("bytes", bytes)
                    .put("duration", duration).put("cached", cached).toString().getBytes(StandardCharsets.UTF_8);
                HttpsURLConnection connection = connect("https://api.mangadex.network/report");
                connection.setRequestMethod("POST"); connection.setDoOutput(true);
                connection.setRequestProperty("Content-Type", "application/json");
                try (var output = connection.getOutputStream()) { output.write(body); }
                try { connection.getInputStream().close(); } finally { connection.disconnect(); }
            } catch (Exception ignored) { /* Reporting must not interrupt reading. */ }
        });
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request != FILE_REQUEST || fileResult == null) return;
        Uri[] uris = null;
        if (result == RESULT_OK && data != null) {
            if (data.getClipData() != null) {
                uris = new Uri[data.getClipData().getItemCount()];
                for (int i = 0; i < uris.length; i++) uris[i] = data.getClipData().getItemAt(i).getUri();
            } else if (data.getData() != null) uris = new Uri[]{ data.getData() };
        }
        fileResult.onReceiveValue(uris); fileResult = null;
    }
    @Override public void onBackPressed() { if (web.canGoBack()) web.goBack(); else super.onBackPressed(); }
    @Override protected void onSaveInstanceState(Bundle state) { super.onSaveInstanceState(state); web.saveState(state); }
    @Override protected void onDestroy() {
        if (fileResult != null) fileResult.onReceiveValue(null);
        web.destroy(); reports.shutdown(); super.onDestroy();
    }
}
