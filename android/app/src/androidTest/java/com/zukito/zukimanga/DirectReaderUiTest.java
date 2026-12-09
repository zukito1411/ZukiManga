package com.zukito.zukimanga;

import android.content.Intent;
import android.graphics.Bitmap;
import android.net.Uri;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.lang.reflect.Field;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import org.json.JSONObject;
import org.junit.Test;
import static org.junit.Assert.*;

/** Real Android WebView + production parsers/reader, with explicitly synthetic HTTP responses. */
public class DirectReaderUiTest {
    private WebView web;
    private final android.app.Instrumentation instrumentation = InstrumentationRegistry.getInstrumentation();
    private String js(String expression) throws Exception {
        CountDownLatch ready = new CountDownLatch(1);
        String[] result = new String[1];
        instrumentation.runOnMainSync(() -> web.evaluateJavascript(expression, value -> { result[0] = value; ready.countDown(); }));
        assertTrue("WebView evaluation timed out", ready.await(5, TimeUnit.SECONDS));
        return result[0];
    }
    private void until(String expression) throws Exception {
        long end = System.currentTimeMillis() + 15000;
        while (System.currentTimeMillis() < end) { if ("true".equals(js(expression))) return; Thread.sleep(50); }
        fail("WebView condition failed: " + expression + "\n" + js("JSON.stringify({hash:location.hash,text:document.querySelector('#main').innerText})"));
    }
    private WebResourceResponse response(String mime, int status, byte[] body) {
        return new WebResourceResponse(mime, "UTF-8", status, status == 200 ? "OK" : "Unavailable",
            Collections.singletonMap("Cache-Control", "no-store"), new ByteArrayInputStream(body));
    }
    @Test public void titleRecoveryReadingNavigationAndReconnectWithoutRestart() throws Exception {
        var context = instrumentation.getTargetContext();
        MainActivity activity = (MainActivity) instrumentation.startActivitySync(new Intent(context, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        Field field = MainActivity.class.getDeclaredField("web"); field.setAccessible(true); web = (WebView) field.get(activity);
        AtomicBoolean offline = new AtomicBoolean(false), emptyPrimary = new AtomicBoolean(false);
        AtomicInteger firstFailure = new AtomicInteger(1);
        var requests = new CopyOnWriteArrayList<String>();
        byte[] png;
        try (var input = context.getAssets().open("icons/icon-192.png")) { png = input.readAllBytes(); }
        instrumentation.runOnMainSync(() -> {
            web.stopLoading();
            WebViewClient original = web.getWebViewClient();
            web.setWebViewClient(new WebViewClient() {
                @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) { return original.shouldOverrideUrlLoading(view, request); }
                @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                    Uri app = request.getUrl();
                    if (!"appassets.androidplatform.net".equals(app.getHost())) return response("application/json", 200, "{\"response\":{\"docs\":[],\"numFound\":0}}".getBytes(StandardCharsets.UTF_8));
                    if (!"/native".equals(app.getPath())) return original.shouldInterceptRequest(view, request);
                    String target = app.getQueryParameter("url");
                    if (!SourcePolicy.allows(target)) return response("text/plain", 403, new byte[0]);
                    requests.add(target);
                    Uri url = Uri.parse(target); String path = url.getPath();
                    if (offline.get()) return response("text/plain", 503, new byte[0]);
                    if (path.endsWith(".png") || path.endsWith(".jpg") || path.endsWith(".jpeg")) return response("image/png", 200, png);
                    boolean pill = "mangapill.com".equals(url.getHost());
                    String format = path.contains("manhwa") ? "Manhwa" : path.contains("manhua") ? "Manhua" : "Manga";
                    String include = url.getQueryParameter("include");
                    if (path.contains("/page/") && include != null) { if (include.contains("manhwa")) format = "Manhwa"; else if (include.contains("manhua")) format = "Manhua"; }
                    String seriesId = format.equals("Manga") ? "bofuri.42" : "fixture-" + format.toLowerCase(java.util.Locale.ROOT) + ".43";
                    String title = format.equals("Manga") ? "Bofuri (emulator fixture)" : format + " (emulator fixture)", html;
                    if (pill && path.equals("/search")) html = "<a href='/manga/2010/bofuri'><img data-src='https://cdn.readdetectiveconan.com/fixture/cover.png'>" + title + "</a>";
                    else if (!pill && path.contains("/page/") && emptyPrimary.get()) html = "<div id='book_list'></div>";
                    else if (!pill && path.contains("/page/")) html = "<div id='book_list'><div class='item'><h3><a href='/manga/" + seriesId + "'>" + title + "</a></h3><img src='/fixture/cover.png'><div class='genres'><a>"+format+"</a></div></div></div>";
                    else if (path.startsWith("/chapters/")) html = "<picture><img data-src='https://cdn.readdetectiveconan.com/fixture/1.png'></picture><picture><img data-src='https://cdn.readdetectiveconan.com/fixture/2.png'></picture>";
                    else if (path.matches(".*/c[0-9.]+")) html = "<div data-pages='2'></div><script>var imgs=['https://i1.mangakatana.com/fixture/1.png','https://i1.mangakatana.com/fixture/2.png'];obj.attr('data-src',imgs[i]);</script>";
                    else {
                        if (firstFailure.getAndDecrement() > 0) return response("text/plain", 503, new byte[0]);
                        StringBuilder chapters = new StringBuilder();
                        for (int n : new int[]{4,3,2,1}) chapters.append("<a href='").append(pill ? "/chapters/2010-"+n+"/bofuri-chapter-"+n : "/manga/"+seriesId+"/c"+n).append("'>Chapter ").append(n).append("</a>");
                        html = pill ? "<h1>"+title+"</h1><div>Type Manga</div><meta property='og:image' content='https://cdn.readdetectiveconan.com/fixture/cover.png'>"+chapters :
                            "<div class='media'><div class='cover'><img src='/fixture/cover.png'></div><div class='info'><h1 class='heading'>"+title+"</h1><div class='genres'><a>"+format+"</a><a>Action</a></div><div class='alt_name'>Bofuri</div><div class='summary'>Emulator fixture. Not live manga content.</div></div></div><div class='chapters'>"+chapters+"</div>";
                        html += "<script>window.UNTRUSTED_SOURCE_SCRIPT=true;</script>";
                    }
                    return response("text/html", 200, html.getBytes(StandardCharsets.UTF_8));
                }
            });
            web.loadUrl("https://appassets.androidplatform.net/index.html#/search?q=Bofuri%20emulator%20fixture");
        });
        until("document.querySelectorAll('#series-results .catalog-card').length===1");
        assertTrue("Healthy primary must suppress all backups: " + requests, requests.stream().noneMatch(value -> value.contains("mangapill.com/search") && String.valueOf(Uri.parse(value).getQueryParameter("q")).equals("Bofuri emulator fixture")));
        assertTrue("Exact results can display with an English index before any page requests", requests.stream().noneMatch(value -> value.matches(".*/c[1234]")));
        long started = System.currentTimeMillis();
        js("document.querySelector('#series-results .catalog-card').click()");
        until("location.hash.startsWith('#/title/') && document.querySelectorAll('.episodes a').length>=2");
        long titleMs = System.currentTimeMillis() - started;
        until("document.querySelectorAll('.episodes a').length===4");
        assertTrue("Title opening reuses the chapter index", requests.stream().noneMatch(value -> value.contains("/chapters/") || value.matches(".*/c[1234]")));
        assertEquals("false", js("window.UNTRUSTED_SOURCE_SCRIPT===true"));
        String returnedSearch = "location.hash==='#/search?q=Bofuri%20emulator%20fixture' && document.querySelectorAll('#series-results .catalog-card').length===1";
        js("document.querySelector('.detail-back').click()");
        until(returnedSearch);
        js("document.querySelector('#series-results .catalog-card').click()");
        until("location.hash.startsWith('#/title/') && !!document.querySelector('.detail-back')");
        instrumentation.runOnMainSync(activity::onBackPressed);
        until(returnedSearch);
        js("document.querySelector('#series-results .catalog-card').click()");
        until("document.querySelectorAll('.episodes a').length===4");
        js("document.querySelector('[data-action=save]').click()");
        js("document.querySelectorAll('.episodes a')[1].click()");
        until("location.hash.startsWith('#/reader/') && document.querySelector('.reading-page img')?.naturalWidth>0");
        assertEquals("true", js("document.querySelector('.reader').innerText.includes('Chapter 2')"));
        assertEquals("true", js("document.documentElement.scrollWidth<=innerWidth+1"));
        js("document.querySelector('[data-action=next]').click()");
        until("document.querySelector('.reader h1')?.innerText.includes('Chapter 3') && document.querySelector('.reading-page img')?.naturalWidth>0");
        offline.set(true);
        js("document.querySelectorAll('.reading-page img')[1].src += '&fixture=offline'");
        until("document.querySelector('figcaption:not([hidden])')?.innerText.includes('currently unavailable')");
        assertEquals("true", js("location.hash.startsWith('#/reader/') && document.querySelector('.reading-page img').naturalWidth>0"));
        offline.set(false);
        js("dispatchEvent(new Event('online'))");
        until("document.querySelectorAll('.reading-page img').length===2 && !document.querySelector('figcaption:not([hidden])') && document.querySelector('.reading-page img').naturalWidth>0");
        for (int n=0; n<4; n++) {
            js("document.querySelector('.reader-toolbar a').click()");
            until("location.hash.startsWith('#/title/') && document.querySelectorAll('.episodes a').length===4");
            js("document.querySelector('.episodes a').click()");
            until("location.hash.startsWith('#/reader/') && document.querySelector('.reading-page img')?.naturalWidth>0");
        }
        // A fresh WebView JS session must reuse the verified shelf/index rather than re-scrape.
        long listRequests = requests.stream().filter(value -> value.contains("/page/")).count();
        js("location.hash='#/search?q=Bofuri%20emulator%20fixture';location.reload()");
        until("document.querySelectorAll('#series-results .catalog-card').length===1");
        assertEquals(listRequests, requests.stream().filter(value -> value.contains("/page/")).count());
        // An empty primary query enables the second provider, with one matching result.
        emptyPrimary.set(true);
        js("location.hash='#/search?q=Backup%20emulator%20fixture'");
        until("document.querySelectorAll('#series-results .catalog-card').length===1 && decodeURIComponent(document.querySelector('#series-results .catalog-card').hash).includes('pill:')");
        js("document.querySelector('#series-results .catalog-card').click()");
        until("document.querySelectorAll('.episodes a').length===4");
        assertEquals("true", js("location.hash.startsWith('#/title/')"));
        // Discover, Browse and Search all retain genre controls; Discover changes stay on Discover.
        emptyPrimary.set(false);
        js("location.hash='#/'"); until("!!document.querySelector('select[data-filter=genre]')");
        for (String type : new String[]{"manga", "manhwa", "manhua"}) {
            js("document.querySelector('[data-shelf=" + type + "]').scrollIntoView()");
            until("document.querySelectorAll('[data-shelf=" + type + "] .catalog-card').length===1");
        }
        assertEquals("true", js("['manga','manhwa','manhua'].every(type=>[...document.querySelectorAll('[data-shelf='+type+'] .card-meta')].every(el=>el.innerText.toLowerCase().startsWith(type)))"));
        js("document.querySelector('select[data-filter=genre]').value='action';document.querySelector('select[data-filter=genre]').dispatchEvent(new Event('change',{bubbles:true}))");
        until("location.hash.startsWith('#/?') && location.hash.includes('genre=action') && !!document.querySelector('.hero') && document.querySelector('select[data-filter=genre]').value==='action'");
        js("document.querySelector('.category-tab[href^=\"#/browse/manhwa\"]').click()");
        until("document.querySelector('.page-head h1')?.innerText==='Manhwa' && document.querySelector('select[data-filter=genre]').value==='action'");
        js("document.querySelector('.category-tab[href^=\"#/browse/comics\"]').click()");
        until("document.querySelector('.page-head h1')?.innerText==='Comics' && !document.querySelector('select[data-filter=genre]')");
        js("document.querySelector('.category-tab[href^=\"#/browse/manhua\"]').click()");
        until("document.querySelector('.page-head h1')?.innerText==='Manhua' && document.querySelector('select[data-filter=genre]').value==='action'");
        until("document.querySelectorAll('#results .catalog-card').length===1 && document.querySelector('#results .card-meta').innerText.startsWith('Manhua')");
        Bitmap screenshot = instrumentation.getUiAutomation().takeScreenshot();
        try (var output = new FileOutputStream(new File(context.getFilesDir(), "direct-reader-ui.png"))) { screenshot.compress(Bitmap.CompressFormat.PNG,100,output); }
        JSONObject report = new JSONObject().put("network", "synthetic HTTP fixtures in real Android WebView").put("titleVisibleMs",titleMs)
            .put("recoveryWithoutRestart",true).put("repeatedReadingNavigation",true).put("primarySuppressesBackups",true).put("verifiedCacheAfterReload",true).put("secondProviderFallback",true).put("discoverGenreControl",true).put("strictDiscoverFormats",true).put("requests",requests.size());
        try (var output = new FileOutputStream(new File(context.getFilesDir(), "direct-reader-ui.json"))) { output.write(report.toString().getBytes(StandardCharsets.UTF_8)); }
        activity.finish();
    }
}
