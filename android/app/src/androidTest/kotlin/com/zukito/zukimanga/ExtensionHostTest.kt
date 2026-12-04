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
            if (url.host == "www.mangaread.org" || url.host == "mangaread.org") {
                if (url.encodedPath.endsWith(".png")) {
                    data = context.assets.open("icons/icon-32.png").use { it.readBytes() }; mime = "image/png"
                } else {
                    val entries = listOf("2", "1.5", "1").joinToString("") { "<li class='wp-manga-chapter'><a href='https://www.mangaread.org/manga/native-story/chapter-$it/'>Chapter $it</a><span class='chapter-release-date'>01.12.2026</span></li>" }
                    val details = "<div data-post-id='42' data-id='42' id='manga-chapters-holder'></div><div class='post-title'><h1>Native Manhwa</h1></div><div class='summary_image'><img src='https://www.mangaread.org/fixture/cover.png'></div><div class='genres-content'><a href='https://www.mangaread.org/manga-genre/manhwa/'>Manhwa</a></div><div class='description-summary'><div class='summary__content'><p>Native English fixture.</p></div></div><ul>$entries</ul>"
                    val card = "<div class='c-tabs-item__content page-item-detail' data-post-id='42'><div class='post-title'><h3><a href='https://www.mangaread.org/manga/native-story/'>Native Manhwa</a></h3></div><div class='tab-thumb'><img src='https://www.mangaread.org/fixture/cover.png'></div></div>"
                    val html = when {
                        url.encodedPath.contains("chapter-") -> "<div class='reading-content'><div class='page-break'><img src='https://www.mangaread.org/fixture/1.png'></div><div class='page-break'><img src='https://www.mangaread.org/fixture/2.png'></div></div>"
                        url.encodedPath.contains("ajax/chapters") -> "<ul>$entries</ul>"
                        url.encodedPath.trim('/') == "manga" || url.encodedPath.contains("admin-ajax") || url.queryParameter("s") != null -> card
                        else -> details
                    }
                    val filters = "<div class='genres'><a href='https://www.mangaread.org/manga-genre/manhwa/'>Manhwa</a><a href='https://www.mangaread.org/manga-genre/manhua/'>Manhua</a><a href='https://www.mangaread.org/manga-genre/manga/'>Manga</a><a href='https://www.mangaread.org/manga-genre/action/'>Action</a></div>"
                    data = (html + filters).toByteArray(); mime = "text/html"
                }
            } else if (url.host == "mangahub.io" || url.encodedPath.endsWith("graphql")) {
                val manga = JSONObject().put("title", "Native Manhwa").put("slug", "native-story").put("status", "completed")
                    .put("image", "fixture/cover.png").put("author", "Fixture Author").put("artist", "Fixture Artist")
                    .put("genres", "Manhwa").put("description", "Native English fixture.").put("alternativeTitle", "Native Manhwa")
                    .put("chapters", JSONArray(listOf(1, 2).map { JSONObject().put("number", it).put("title", "Chapter $it").put("date", "2026-12-01T00:00:00.000Z") }))
                val pages = JSONObject().put("p", "fixture/").put("i", JSONArray(listOf("1.png", "2.png"))).toString()
                val result = JSONObject().put("search", JSONObject().put("rows", JSONArray().put(manga)))
                    .put("manga", manga).put("chapter", JSONObject().put("pages", pages).put("mangaID", 42).put("number", 1))
                    .put("genres", JSONArray().put(JSONObject().put("title", "Manhwa").put("slug", "manhwa").put("group", "Genre")))
                data = JSONObject().put("data", result).toString().toByteArray(); mime = "application/json"
            } else if (url.host == "mangakatana.com") {
                val type = when { url.encodedPath.contains("manhwa") || url.queryParameter("include") == "manhwa" -> "manhwa"; url.encodedPath.contains("manhua") || url.queryParameter("include") == "manhua" -> "manhua"; else -> "manga" }
                val id = "$type.42"
                val format = type.replaceFirstChar { it.uppercase() }
                val chapter = url.encodedPath.contains("/c")
                val storyId = if (url.encodedPath.contains("broken-middle")) "broken-middle.42" else id
                val chapterNumbers = if (storyId == "broken-middle.42") listOf("3", "2", "1") else listOf("2", "1.5", "1")
                val table = chapterNumbers.joinToString("") { "<tr><td class='chapter'><a href='https://mangakatana.com/manga/$storyId/c$it'>Chapter $it</a></td><td class='update_time'>Dec-01-2026</td></tr>" }
                val formatTag = if (url.encodedPath.contains("unknown")) "" else "<a>$format</a>"
                val details = "<div class='media'><div class='cover'><img src='/imgs/42.jpg'></div><div class='info'><h1 class='heading'>Native $format</h1><div class='genres'>$formatTag<a>Action</a><a>Slice of Life</a></div><div class='summary'><p>Native English fixture.</p></div><div class='value status'>Completed</div></div></div><table>$table</table>"
                val catalogId = if (url.queryParameter("search") == "Unclassified") "unknown.42" else id
                val catalog = "<div id='book_list'><div class='item'><div class='text'><h3><a href='https://mangakatana.com/manga/$catalogId'>Native $format</a></h3></div><img src='/imgs/42.jpg'></div></div>"
                val html = when { url.encodedPath.endsWith("broken-middle.42/c2") -> "<p>No material</p>"; chapter -> "<script>var imgs=['https://i1.mangakatana.com/fixture/1.jpg','https://i1.mangakatana.com/fixture/2.jpg'];reader.attr('data-src',imgs[i]);</script>"; url.encodedPath.contains("/page/") -> catalog; else -> details }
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
        for (provider in listOf("katana", "pill", "weeb", "hub", "read")) {
            assertTrue(host.source(provider).javaClass.classLoader is DexClassLoader)
            val status = JSONObject(json("status?provider=$provider"))
            assertTrue(status.getBoolean("verified")); assertEquals("Keiyoushi extension", status.getString("engine"))
        }
        for (type in listOf("manga", "manhwa", "manhua")) {
            val beforeSearch = requests.size
            val found = JSONObject(json("search?provider=katana&type=$type"))
            assertEquals(1, found.getJSONArray("items").length())
            assertEquals(type, found.getJSONArray("items").getJSONObject(0).getString("type"))
            assertFalse(found.getJSONArray("items").getJSONObject(0).has("chapterCoverage"))
            assertTrue("Search must not fetch title details, chapters or images", requests.drop(beforeSearch).all { Uri.parse(it).path.orEmpty().contains("/page/") })
            val item = JSONObject(json("item?provider=katana&id=$type.42"))
            assertEquals(type, item.getString("type"))
            val beforeProbe = requests.size
            assertTrue(JSONObject(json("availability?provider=katana&id=$type.42")).getBoolean("readable"))
            val catalogProbe = requests.drop(beforeProbe)
            assertEquals("Opening a title probes only its opening manifest and image after the full index", 2, catalogProbe.size)
            assertTrue(item.getJSONArray("genres").toString().contains("Slice of Life"))
            assertFalse(catalogProbe.any { it.contains("/manga/$type.42/c2") })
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
        json("search?provider=katana&type=manhwa&genre=action")
        assertTrue(requests.any { Uri.parse(it).getQueryParameter("include")?.split('_')?.containsAll(listOf("action", "manhwa")) == true })
        val previousRequests = requests.size
        json("search?provider=katana&type=manhwa&genre=romance")
        val included = requests.drop(previousRequests).mapNotNull { Uri.parse(it).getQueryParameter("include") }.flatMap { it.split('_') }
        assertTrue(included.contains("romance")); assertFalse(included.contains("action"))
        assertEquals("Unclassified text searches must not inherit the requested category", "",
            JSONObject(json("search?provider=katana&type=manhwa&q=Unclassified")).getJSONArray("items").getJSONObject(0).getString("type"))
        assertEquals("Unclassified text searches remain searchable without a category", "",
            JSONObject(json("search?provider=katana&q=Unclassified")).getJSONArray("items").getJSONObject(0).getString("type"))
        assertFalse(JSONObject(json("availability?provider=katana&id=unknown.42")).getBoolean("readable"))
        assertTrue(JSONObject(json("availability?provider=katana&id=broken-middle.42")).getBoolean("readable"))
        assertFalse(JSONObject(json("availability?provider=katana&id=broken-middle.42&deep=1")).getBoolean("readable"))

        for (provider in listOf("hub", "read")) {
            val found = JSONObject(json("search?provider=$provider&type=manhwa&q=Native"))
            assertEquals(provider + ": " + requests.joinToString(), 1, found.getJSONArray("items").length())
            val id = found.getJSONArray("items").getJSONObject(0).getString("id")
            val proof = JSONObject(json("availability?provider=$provider&id=$id"))
            assertTrue(provider + ": material probe", proof.getBoolean("readable"))
            assertEquals("manhwa", proof.getJSONObject("series").getString("type"))
            val chapters = proof.getJSONArray("chapters")
            assertTrue(chapters.length() >= 2)
            val chapterId = chapters.getJSONObject(chapters.length() - 1).getString("id")
            assertEquals(2, JSONArray(json("pages?provider=$provider&id=$id&chapter=$chapterId")).length())
        }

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
