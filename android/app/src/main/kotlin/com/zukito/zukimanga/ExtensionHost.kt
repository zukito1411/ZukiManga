package com.zukito.zukimanga

import android.app.Application
import android.content.Context
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.webkit.WebResourceResponse
import dalvik.system.DexClassLoader
import eu.kanade.tachiyomi.network.NetworkHelper
import eu.kanade.tachiyomi.source.SourceFactory
import eu.kanade.tachiyomi.source.model.*
import eu.kanade.tachiyomi.source.online.HttpSource
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withTimeout
import kotlinx.serialization.json.Json
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.File
import java.io.FileOutputStream
import java.io.FilterInputStream
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap
import uy.kohesive.injekt.Injekt
import uy.kohesive.injekt.api.*

/** Runs the pinned, signature-verified upstream APKs; no website HTML selectors live here. */
class ExtensionHost @JvmOverloads constructor(private val context: Context, networkOverride: NetworkHelper? = null) {
    private val lock by lazy { JSONObject(context.assets.open("extensions/lock.json").bufferedReader().use { it.readText() }) }
    private val loaded = ConcurrentHashMap<String, HttpSource>()
    private val seeds = ConcurrentHashMap<String, SManga>()
    private val cache = ConcurrentHashMap<String, Snapshot>()
    private val guards = ConcurrentHashMap<String, Any>()
    private val searchLocks = ConcurrentHashMap<String, Mutex>()
    private data class Snapshot(val manga: SManga, val chapters: List<SChapter>, val expires: Long)

    init {
        val application = context.applicationContext as Application
        val network = networkOverride ?: NetworkHelper(application, { SourcePolicy.allows(it) }, refererFor = { SourcePolicy.referer(it) })
        Injekt.importModule(object : InjektModule {
            override fun InjektRegistrar.registerInjectables() {
                // Keiyoushi resolves Application when it opens source preferences.
                addSingleton<Application>(application)
                addSingleton<Context>(application)
                addSingleton(network)
                addSingleton(Json { ignoreUnknownKeys = true; explicitNulls = false })
            }
        })
    }

    private fun entry(provider: String): JSONObject {
        val entries = lock.getJSONArray("extensions")
        return (0 until entries.length()).map { entries.getJSONObject(it) }
            .singleOrNull { it.getString("provider") == provider } ?: error("Unknown extension.")
    }
    private fun digest(bytes: ByteArray) = MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }

    @Suppress("DEPRECATION")
    fun source(provider: String): HttpSource = loaded.computeIfAbsent(provider) {
        val row = entry(provider)
        val directory = File(context.filesDir, "official-extensions").apply { mkdirs() }
        val file = File(directory, provider + "-" + row.getString("sha256") + ".apk")
        if (!file.isFile || digest(file.readBytes()) != row.getString("sha256")) {
            val staged = File(directory, provider + ".part")
            if (staged.exists()) staged.delete()
            FileOutputStream(staged).use { output ->
                check(staged.setReadOnly()) { "Unable to protect extension code." }
                context.assets.open("extensions/$provider.apk").use { it.copyTo(output) }
                output.fd.sync()
            }
            check(digest(staged.readBytes()) == row.getString("sha256")) { "Extension checksum mismatch." }
            check(staged.renameTo(file)) { "Unable to install the bundled extension." }
        }
        file.setReadOnly()
        val flags = PackageManager.GET_META_DATA or PackageManager.GET_SIGNATURES or
            if (Build.VERSION.SDK_INT >= 28) PackageManager.GET_SIGNING_CERTIFICATES else 0
        val pkg = context.packageManager.getPackageArchiveInfo(file.path, flags) ?: error("Invalid extension package.")
        check(pkg.packageName == row.getString("package") && pkg.versionCode == row.getInt("code")) { "Extension identity mismatch." }
        val signatures = if (Build.VERSION.SDK_INT >= 28) pkg.signingInfo?.apkContentsSigners else pkg.signatures
        check(signatures?.size == 1 && digest(signatures[0].toByteArray()) == lock.getString("certificateSha256")) { "Untrusted extension signing certificate." }
        val app = pkg.applicationInfo ?: error("Missing extension metadata.")
        check(app.metaData.get("tachiyomix.extensionLib").toString() == "1.6") { "Unsupported extension API." }
        val name = app.metaData.getString("tachiyomi.extension.class") ?: error("Missing extension entry point.")
        val loader = DexClassLoader(file.path, context.codeCacheDir.path, null, context.classLoader)
        val instance = loader.loadClass(if (name.startsWith('.')) pkg.packageName + name else name).getDeclaredConstructor().newInstance()
        val sources = if (instance is SourceFactory) instance.createSources() else listOf(instance)
        val result = sources.filterIsInstance<HttpSource>().singleOrNull { it.id.toString() == row.getJSONArray("sources").getJSONObject(0).getString("id") && it.lang == "en" }
            ?: error("The extension did not expose its expected English source.")
        check(SourcePolicy.allows(result.baseUrl)) { "Unsupported extension home URL." }
        result.client // Validate host compatibility before advertising the source.
        result
    }

    private fun path(provider: String, id: String, chapter: Boolean = false): String = when (provider) {
        "katana" -> {
            val regex = if (chapter) Regex("^([a-z0-9][a-z0-9.-]*\\.\\d+)\\.(c\\d+(?:\\.\\d+)?)$", RegexOption.IGNORE_CASE)
                else Regex("^([a-z0-9][a-z0-9.-]*\\.\\d+)$", RegexOption.IGNORE_CASE)
            val match = regex.matchEntire(id) ?: error("Invalid source ID.")
            "/manga/" + match.groupValues[1] + if (chapter) "/" + match.groupValues[2] else ""
        }
        "pill" -> {
            check(Regex(if (chapter) "^\\d+-\\d+\\.[a-z0-9][a-z0-9.-]*$" else "^\\d+\\.[a-z0-9][a-z0-9.-]*$", RegexOption.IGNORE_CASE).matches(id)) { "Invalid source ID." }
            "/" + (if (chapter) "chapters" else "manga") + "/" + id.replaceFirst('.', '/')
        }
        "weeb" -> {
            check(Regex("^[0-9A-HJKMNP-TV-Z]{26}$").matches(id)) { "Invalid source ID." }
            "/" + (if (chapter) "chapters" else "series") + "/" + id
        }
        else -> error("Unknown source.")
    }
    private fun sourceId(provider: String, value: String, chapter: Boolean = false): String {
        val uri = Uri.parse(value)
        val parts = (uri.path ?: "").trim('/').split('/')
        val result = when (provider) {
            "katana" -> if (chapter && parts.size == 3) parts[1] + "." + parts[2] else parts.getOrNull(1).orEmpty()
            "pill" -> if (parts.size == 3) parts[1] + "." + parts[2] else ""
            "weeb" -> parts.getOrNull(1).orEmpty()
            else -> ""
        }
        path(provider, result, chapter)
        return result
    }
    private fun seed(provider: String, id: String, title: String = ""): SManga {
        val key = "$provider:$id"
        return seeds[key] ?: SManga.create().apply {
            url = path(provider, id)
            this.title = title.ifBlank { if (provider == "katana") id.substringBeforeLast('.') else id.substringAfter('.') }
                .replace('-', ' ').replaceFirstChar { it.uppercase() }
        }.also { if (seeds.size > 500) seeds.clear(); seeds[key] = it }
    }
    private fun snapshot(provider: String, id: String, title: String = "", refresh: Boolean = false): Snapshot {
        val key = "$provider:$id"
        synchronized(guards.computeIfAbsent(key) { Any() }) {
            cache[key]?.takeIf { !refresh && it.expires > System.currentTimeMillis() }?.let { return it }
            val original = seed(provider, id, title)
            val update = runBlocking { withTimeout(60000) { source(provider).getMangaUpdate(original, emptyList(), true, true) } }
            update.manga.url = original.url
            if (runCatching { update.manga.title }.getOrDefault("").isBlank()) update.manga.title = original.title
            val result = Snapshot(update.manga, update.chapters, System.currentTimeMillis() + 180000)
            if (cache.size >= 80) cache.keys.firstOrNull()?.let { cache.remove(it); guards.remove(it) }
            cache[key] = result
            return result
        }
    }
    private fun format(manga: SManga) = when {
        manga.genre?.contains("manhwa", true) == true -> "manhwa"
        manga.genre?.contains("manhua", true) == true -> "manhua"
        else -> "manga"
    }
    private fun supported(manga: SManga) = manga.getGenres().orEmpty().none { it.lowercase() in listOf("adult", "hentai", "erotica") }
    private fun imageUrl(provider: String, url: String?) = url?.takeIf { SourcePolicy.allows(it) }?.let {
        "https://appassets.androidplatform.net/extensions/image?provider=" + provider + "&url=" + Uri.encode(it)
    }.orEmpty()
    private fun seriesJson(provider: String, manga: SManga, type: String? = null): JSONObject {
        val id = sourceId(provider, manga.url)
        return JSONObject().put("id", id).put("key", "$provider:$id").put("provider", provider)
            .put("type", type ?: format(manga)).put("title", manga.title).put("aliases", JSONArray())
            .put("description", manga.description.orEmpty()).put("creator", manga.author.orEmpty())
            .put("year", "").put("cover", imageUrl(provider, manga.thumbnail_url)).put("language", "en")
            .put("url", source(provider).getMangaUrl(manga)).put("status", when(manga.status) {
                SManga.ONGOING -> "Ongoing"; SManga.COMPLETED, SManga.PUBLISHING_FINISHED -> "Completed"
                SManga.ON_HIATUS -> "Hiatus"; SManga.CANCELLED -> "Canceled"; else -> ""
            })
    }
    private fun filters(provider: String, type: String?, sort: String): FilterList {
        val list = source(provider).getFilterList()
        fun adjust(filter: Filter<*>) {
            when(filter) {
                is Filter.Group<*> -> filter.state.filterIsInstance<Filter<*>>().forEach(::adjust)
                is Filter.TriState -> {
                    val name = filter.name.lowercase()
                    if (name in listOf("adult", "erotica", "hentai")) filter.state = Filter.TriState.STATE_EXCLUDE
                    if (provider == "katana" && type != null && name in listOf("manhwa", "manhua"))
                        filter.state = if (type == name) Filter.TriState.STATE_INCLUDE else Filter.TriState.STATE_EXCLUDE
                }
                is Filter.Select<*> -> {
                    val desired = when {
                        filter.name.equals("Type", true) && provider == "pill" -> "manga"
                        filter.name.contains("sort", true) || filter.name.equals("Order by", true) -> when(sort) { "title" -> "alphabet"; "recent" -> "latest"; else -> "chapter" }
                        else -> null
                    }
                    desired?.let { word -> filter.values.indexOfFirst { it.toString().contains(word, true) }.takeIf { it >= 0 }?.let { filter.state = it } }
                }
                else -> {}
            }
        }
        list.forEach(::adjust)
        return list
    }
    private fun search(provider: String, uri: Uri): JSONObject {
        val type = uri.getQueryParameter("type")?.takeIf { it in listOf("manga", "manhwa", "manhua") }
        if (provider == "pill" && type != null && type != "manga") return JSONObject().put("items", JSONArray()).put("total", 0).put("hasNext", false)
        val page = uri.getQueryParameter("page")?.toIntOrNull()?.coerceIn(1, 10000) ?: 1
        val query = uri.getQueryParameter("q").orEmpty().take(150)
        val sort = uri.getQueryParameter("sort") ?: "popular"
        val result = runBlocking {
            withTimeout(60000) {
                // Extensions can reuse mutable filters across catalog requests.
                searchLocks.computeIfAbsent(provider) { Mutex() }.withLock {
                    source(provider).getSearchManga(page, query, filters(provider, type, sort))
                }
            }
        }
        val items = JSONArray()
        for (manga in result.mangas) {
            val id = sourceId(provider, manga.url)
            if (seeds.size > 500) seeds.clear()
            seeds["$provider:$id"] = manga
            // Search results do not expose genres in the source API. Resolve details before classifying mixed-format sources.
            val detailed = if (provider != "pill" && (query.isNotBlank() || type == null)) snapshot(provider, id).manga else manga
            if (supported(detailed) && (type == null || provider == "pill" || (query.isBlank() || format(detailed) == type)))
                items.put(seriesJson(provider, detailed, if (query.isBlank()) type else null))
        }
        return JSONObject().put("items", items).put("total", (page - 1) * 15 + items.length()).put("hasNext", result.hasNextPage).put("estimated", true)
    }
    private fun chaptersJson(provider: String, id: String, snapshot: Snapshot): JSONArray {
        val rows = JSONArray()
        for (chapter in snapshot.chapters) {
            val cid = sourceId(provider, chapter.url, true)
            val number = Regex("(?:chapter|episode|ch\\.?|ep\\.?|#)\\s*(\\d+(?:\\.\\d+)?)", RegexOption.IGNORE_CASE).find(chapter.name)?.groupValues?.get(1)
                ?: if (provider == "katana") Regex("\\.c(\\d+(?:\\.\\d+)?)$").find(cid)?.groupValues?.get(1) else null
            val volume = Regex("\\b(?:season|s|volume|vol\\.?)\\s*(\\d+)", RegexOption.IGNORE_CASE).find(chapter.name)?.groupValues?.get(1).orEmpty()
            rows.put(JSONObject().put("id", cid).put("key", "source-chapter:$provider:$id:$cid").put("seriesKey", "$provider:$id")
                .put("title", chapter.name).put("number", number ?: JSONObject.NULL).put("volume", volume)
                .put("language", "en").put("readable", true).put("pages", JSONObject.NULL))
        }
        return rows
    }
    fun handle(uri: Uri): WebResourceResponse = try {
        val provider = uri.getQueryParameter("provider") ?: error("Missing provider.")
        entry(provider)
        if (uri.path == "/extensions/image") image(provider, uri.getQueryParameter("url") ?: error("Missing image."))
        else {
            val id = uri.getQueryParameter("id").orEmpty()
            val result: Any = when(uri.path) {
                "/extensions/status" -> JSONObject().put("name", source(provider).name).put("sourceId", source(provider).id.toString()).put("version", entry(provider).getString("version")).put("engine", "Keiyoushi extension").put("verified", true)
                "/extensions/search" -> search(provider, uri)
                "/extensions/item" -> {
                    val data = snapshot(provider, id, uri.getQueryParameter("title").orEmpty())
                    check(supported(data.manga)) { "This title is outside the supported catalog." }
                    seriesJson(provider, data.manga)
                }
                "/extensions/chapters" -> chaptersJson(provider, id, snapshot(provider, id))
                "/extensions/pages" -> {
                    val chapterId = uri.getQueryParameter("chapter") ?: error("Missing chapter.")
                    val data = snapshot(provider, id)
                    val chapter = data.chapters.firstOrNull { sourceId(provider, it.url, true) == chapterId } ?: error("This source no longer lists the chapter.")
                    val pages = runBlocking { withTimeout(60000) { source(provider).getPageList(chapter) } }
                    check(pages.isNotEmpty() && pages.size <= 1200) { "The extension returned an empty or oversized page list." }
                    val urls = pages.map { page -> imageUrl(provider, page.imageUrl ?: runBlocking { source(provider).getImageUrl(page) }) }
                    check(urls.none { it.isBlank() } && urls.distinct().size == urls.size) { "The extension did not provide a complete image list." }
                    JSONArray(urls)
                }
                else -> error("Unknown extension request.")
            }
            json(result.toString(), 200)
        }
    } catch (failure: Throwable) {
        if (BuildConfig.DEBUG) android.util.Log.w("ZukiMangaExtensions", "Extension request failed", failure)
        json(JSONObject().put("error", failure.message?.take(200) ?: "The extension could not complete this request.").toString(), 502)
    }
    private fun image(provider: String, url: String): WebResourceResponse {
        check(SourcePolicy.allows(url)) { "Unsupported image URL." }
        val response = runBlocking { source(provider).getImage(Page(0, imageUrl = url)) }
        val body = response.body
        val stream = object : FilterInputStream(body.byteStream()) {
            override fun close() { try { super.close() } finally { response.close() } }
        }
        return WebResourceResponse(body.contentType()?.let { "${it.type}/${it.subtype}" } ?: "application/octet-stream", null,
            response.code, "OK", mapOf("Cache-Control" to "no-store", "X-Content-Type-Options" to "nosniff"), stream)
    }
    private fun json(body: String, status: Int) = WebResourceResponse("application/json", "UTF-8", status, if(status == 200) "OK" else "Extension request failed",
        mapOf("Cache-Control" to "no-store"), ByteArrayInputStream(body.toByteArray()))
}
