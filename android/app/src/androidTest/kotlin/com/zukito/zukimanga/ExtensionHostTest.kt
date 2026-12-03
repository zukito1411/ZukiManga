package com.zukito.zukimanga

import android.net.Uri
import androidx.test.platform.app.InstrumentationRegistry
import dalvik.system.DexClassLoader
import eu.kanade.tachiyomi.network.NetworkHelper
import okhttp3.Interceptor
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okhttp3.MediaType.Companion.toMediaType
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.CyclicBarrier
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

class ExtensionHostTest {
    @Test fun officialPackagesExecuteCatalogDetailsChaptersAndPages() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val requests = ConcurrentLinkedQueue<String>()
        val fixture = Interceptor { chain ->
            val original = chain.request()
            check(SourcePolicy.allows(original.url.toString()))
            requests.add(original.url.toString())
            var request = original
            val url = original.url
            val data: ByteArray
            val mime: String
            if (url.host == "mangakatana.com") {
                val type = when { url.encodedPath.contains("manhwa") || url.queryParameter("include") == "manhwa" -> "manhwa"; url.encodedPath.contains("manhua") || url.queryParameter("include") == "manhua" -> "manhua"; else -> "manga" }
                val id = "$type.42"
                val format = type.replaceFirstChar { it.uppercase() }
                val chapter = url.encodedPath.contains("/c")
                val table = listOf("2", "1.5", "1").joinToString("") { "<tr><td class='chapter'><a href='https://mangakatana.com/manga/$id/c$it'>Chapter $it</a></td><td class='update_time'>Dec-01-2026</td></tr>" }
                val details = "<div class='media'><div class='cover'><img src='/imgs/42.jpg'></div><div class='info'><h1 class='heading'>Native $format</h1><div class='genres'><a>$format</a></div><div class='summary'><p>Native English fixture.</p></div><div class='value status'>Completed</div></div></div><table>$table</table>"
                val catalog = "<div id='book_list'><div class='item'><div class='text'><h3><a href='https://mangakatana.com/manga/$id'>Native $format</a></h3></div><img src='/imgs/42.jpg'></div></div>"
                val html = when { chapter -> "<script>var imgs=['https://i1.mangakatana.com/fixture/1.jpg','https://i1.mangakatana.com/fixture/2.jpg'];reader.attr('data-src',imgs[i]);</script>"; url.encodedPath.contains("/page/") -> catalog; else -> details }
                data = html.toByteArray(); mime = "text/html"
            } else if (url.host == "mangapill.com") {
                val chapters = listOf("2", "1.5", "1").joinToString("") { "<a href='/chapters/42-${it.replace(".", "")}/native-manga-chapter-$it'>Chapter $it</a>" }
                val details = "<div class='container'><div><div><img data-src='https://cdn.readdetectiveconan.com/file/cover.jpeg'></div><div><div><h1>Native Manga</h1></div><div><p>Plain source description.</p></div><div><div></div><div><div>Finished</div></div></div></div></div></div><div id='chapters'><div>$chapters</div></div>"
                val catalog = "<div class='grid'><div><a href='/manga/42/native-manga'><img data-src='https://cdn.readdetectiveconan.com/file/cover.jpeg'></a><div class='line-clamp-2'>Native Manga</div></div></div>"
                val html = when { url.encodedPath == "/search" -> catalog; url.encodedPath.startsWith("/chapters/") -> "<picture><img data-src='https://cdn.readdetectiveconan.com/file/1.jpeg'></picture><picture><img data-src='https://cdn.readdetectiveconan.com/file/2.jpeg'></picture>"; else -> details }
                data = html.toByteArray(); mime = "text/html"
            } else {
                data = context.assets.open("icons/icon-32.png").use { it.readBytes() }; mime = "image/png"
            }
            Response.Builder().request(request).protocol(Protocol.HTTP_1_1).code(200).message("OK").body(data.toResponseBody(mime.toMediaType())).build()
        }
        val host = ExtensionHost(context, NetworkHelper(context, { SourcePolicy.allows(it) }, fixture))
        fun json(path: String): String {
            val response = host.handle(Uri.parse("https://appassets.androidplatform.net/extensions/$path"))
            val value = response.data.bufferedReader().use { it.readText() }
            assertEquals(value, 200, response.statusCode)
            return value
        }
        for (provider in listOf("katana", "pill", "weeb")) {
            assertTrue(host.source(provider).javaClass.classLoader is DexClassLoader)
            val status = JSONObject(json("status?provider=$provider"))
            assertTrue(status.getBoolean("verified")); assertEquals("Keiyoushi extension", status.getString("engine"))
        }
        for (type in listOf("manga", "manhwa", "manhua")) {
            val found = JSONObject(json("search?provider=katana&type=$type"))
            assertEquals(1, found.getJSONArray("items").length())
            val item = JSONObject(json("item?provider=katana&id=$type.42"))
            assertEquals(type, item.getString("type"))
            assertEquals("Native English fixture.", item.getString("description"))
            val index = JSONArray(json("chapters?provider=katana&id=$type.42"))
            assertEquals(3, index.length())
            val pages = JSONArray(json("pages?provider=katana&id=$type.42&chapter=$type.42.c1"))
            assertEquals(2, pages.length())
        }
        assertEquals(1, JSONObject(json("search?provider=pill&type=manga&q=Native")).getJSONArray("items").length())
        assertEquals("Plain source description.", JSONObject(json("item?provider=pill&id=42.native-manga")).getString("description"))
        assertEquals(3, JSONArray(json("chapters?provider=pill&id=42.native-manga")).length())
        val pages = JSONArray(json("pages?provider=pill&id=42.native-manga&chapter=42-1.native-manga-chapter-1"))
        assertEquals(2, pages.length())
        val image = host.handle(Uri.parse(pages.getString(0)))
        assertEquals("image/png", image.mimeType)
        assertEquals(137, image.data.use { it.read() })
        assertEquals(502, host.handle(Uri.parse("https://appassets.androidplatform.net/extensions/pages?provider=pill&id=42.native-manga&chapter=42-999.wrong")).statusCode)
        assertTrue(requests.any { it.contains("mangapill.com/search") })
        assertTrue(requests.any { it.contains("include=manhwa") })
        assertTrue(requests.any { it.contains("include=manhua") })

        val formats = listOf("manga", "manhwa", "manhua")
        val executor = Executors.newFixedThreadPool(formats.size)
        try {
            repeat(8) { index ->
                val start = CyclicBarrier(formats.size)
                val searches = formats.map { type ->
                    executor.submit<String> {
                        start.await(10, TimeUnit.SECONDS)
                        val found = JSONObject(json("search?provider=katana&type=$type&page=${index + 1}"))
                        found.getJSONArray("items").getJSONObject(0).getString("id")
                    }
                }
                assertEquals(formats.map { "$it.42" }, searches.map { it.get(20, TimeUnit.SECONDS) })
            }
        } finally {
            executor.shutdownNow()
        }
    }
}
