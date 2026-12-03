package com.zukito.zukimanga

import android.net.Uri
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

class LiveReaderTest {
    @Test fun mangaKatanaChapterLoads() = verifyChapter("katana", "Naruto", "Naruto")
    @Test fun mangaPillChapterLoads() = verifyChapter("pill", "One Piece", "One Piece")

    private fun verifyChapter(provider: String, query: String, title: String) {
        val host = ExtensionHost(InstrumentationRegistry.getInstrumentation().targetContext)
        fun request(route: String, parameters: Map<String, String>): String {
            val uri = Uri.parse("https://appassets.androidplatform.net/extensions/$route")
                .buildUpon().appendQueryParameter("provider", provider)
            parameters.forEach { (key, value) -> uri.appendQueryParameter(key, value) }
            val response = host.handle(uri.build())
            val body = response.data.bufferedReader().use { it.readText() }
            assertEquals("$provider $route: ${if (response.statusCode != 200) body.take(250) else ""}", 200, response.statusCode)
            return body
        }

        val entries = JSONObject(request("search", mapOf("type" to "manga", "q" to query))).getJSONArray("items")
        val series = (0 until entries.length()).map(entries::getJSONObject)
            .firstOrNull { it.getString("title").equals(title, ignoreCase = true) }
        assertNotNull("$provider did not find the test title", series)
        val id = series!!.getString("id")
        val chapters = JSONArray(request("chapters", mapOf("id" to id)))
        assertTrue("$provider returned no chapters", chapters.length() > 0)
        val chapter = (0 until chapters.length()).map(chapters::getJSONObject)
            .firstOrNull { it.optString("number") == "1" } ?: chapters.getJSONObject(0)
        val pages = JSONArray(request("pages", mapOf("id" to id, "chapter" to chapter.getString("id"))))
        assertTrue("$provider returned no chapter pages", pages.length() > 0)
        val image = host.handle(Uri.parse(pages.getString(0)))
        image.data.use { body ->
            assertEquals("$provider first chapter image", 200, image.statusCode)
            assertTrue("$provider returned a non-image MIME type", image.mimeType.startsWith("image/"))
            assertTrue("$provider returned an empty image", body.read() >= 0)
        }
        println("Verified $provider live chapter manifest and first image")
    }
}
