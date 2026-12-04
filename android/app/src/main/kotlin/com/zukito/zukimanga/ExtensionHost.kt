package com.zukito.zukimanga

import android.app.Application
import android.content.Context
import android.content.pm.PackageManager
import android.net.Uri
import android.util.Base64
import android.os.Build
import android.webkit.WebResourceResponse
import dalvik.system.DexClassLoader
import eu.kanade.tachiyomi.network.NetworkHelper
import eu.kanade.tachiyomi.source.SourceFactory
import eu.kanade.tachiyomi.source.model.*
import eu.kanade.tachiyomi.source.online.HttpSource
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.delay
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withTimeout
import kotlinx.serialization.json.Json
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.InputStream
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
    private val formatHints = ConcurrentHashMap<String, String>()
    private val cache = ConcurrentHashMap<String, Snapshot>()
    private val guards = ConcurrentHashMap<String, Any>()
    private data class PageSnapshot(val pages: List<Page>, val expires: Long)
    private val pageCache = ConcurrentHashMap<String, PageSnapshot>()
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
        "hub", "read" -> {
            check(Regex("^u[A-Za-z0-9_-]{1,2200}$").matches(id)) { "Invalid reading ID." }
            val decoded = String(Base64.decode(id.substring(1), Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING), Charsets.UTF_8)
            check(decoded.length in 1..1500 && Regex("^/?[A-Za-z0-9][A-Za-z0-9%._/-]*$").matches(decoded) && decoded.split('/').none { it == ".." || it == "." }) { "Invalid reading path." }
            decoded
        }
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
        if (provider in listOf("hub", "read")) {
            val uri = Uri.parse(value)
            val raw = if (uri.isAbsolute) {
                check(SourcePolicy.allows(value)) { "Unexpected reading URL." }
                uri.encodedPath.orEmpty()
            } else value
            val encoded = "u" + Base64.encodeToString(raw.toByteArray(Charsets.UTF_8), Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)
            path(provider, encoded, chapter)
            return encoded
        }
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
    private fun format(provider: String, manga: SManga): String {
        val tags = manga.getGenres().orEmpty().map { it.trim().lowercase() }.toSet()
        val korean = tags.any { it in listOf("manhwa", "korean", "south korean") }
        val chinese = tags.any { it in listOf("manhua", "chinese") }
        if (korean && chinese) return ""
        if (korean) return "manhwa"
        if (chinese) return "manhua"
        if (tags.any { it in listOf("manga", "japanese") }) return "manga"
        // Search filters can establish a format when the details omit it.
        // A requested tab by itself never establishes the title's format.
        return formatHints["$provider:${sourceId(provider, manga.url)}"].orEmpty()
    }
    private fun supported(manga: SManga) = manga.getGenres().orEmpty().none { it.lowercase() in listOf("adult", "hentai", "erotica") }
    private fun imageUrl(provider: String, url: String?) = url?.takeIf { SourcePolicy.allows(it) }?.let {
        "https://appassets.androidplatform.net/extensions/image?provider=" + provider + "&url=" + Uri.encode(it)
    }.orEmpty()
    private fun aliases(manga: SManga): JSONArray {
        val description = manga.description.orEmpty()
        val marker = Regex("Alternative (?:Names|Titles)[:：]", RegexOption.IGNORE_CASE).find(description) ?: return JSONArray()
        val value = description.substring(marker.range.last + 1).substringBefore("\n\n")
        return JSONArray(value.split(Regex("[;\n]")).map { it.trim().trimStart('-', '*').trim() }.filter { it.isNotBlank() && it.length <= 200 }.take(20))
    }
    private fun seriesJson(provider: String, manga: SManga, type: String? = null): JSONObject {
        val id = sourceId(provider, manga.url)
        return JSONObject().put("id", id).put("key", "$provider:$id").put("provider", provider)
            .put("type", type ?: format(provider, manga)).put("title", manga.title).put("aliases", aliases(manga))
            .put("genres", JSONArray(manga.getGenres().orEmpty()))
            .put("description", manga.description.orEmpty()).put("creator", manga.author.orEmpty())
            .put("year", "").put("cover", imageUrl(provider, manga.thumbnail_url)).put("language", "en")
            .put("url", source(provider).getMangaUrl(manga)).put("status", when(manga.status) {
                SManga.ONGOING -> "Ongoing"; SManga.COMPLETED, SManga.PUBLISHING_FINISHED -> "Completed"
                SManga.ON_HIATUS -> "Hiatus"; SManga.CANCELLED -> "Canceled"; else -> ""
            })
    }
    private fun genreKey(value: String) = when (val key = value.lowercase().replace(Regex("[^a-z0-9]+"), "-").trim('-')) {
        "school" -> "school-life"; "science-fiction", "scifi" -> "sci-fi"; else -> key
    }
    private data class CatalogFilters(val list: FilterList, val type: String?, val genreApplied: Boolean)
    private fun filters(provider: String, type: String?, genre: String, sort: String): CatalogFilters {
        val list = source(provider).getFilterList()
        var confirmedType: String? = null
        var genreApplied = false
        val excludedFormats = mutableSetOf<String>()
        fun adjust(filter: Filter<*>) {
            when(filter) {
                is Filter.Group<*> -> filter.state.filterIsInstance<Filter<*>>().forEach(::adjust)
                is Filter.TriState -> {
                    filter.state = Filter.TriState.STATE_IGNORE
                    val name = filter.name.lowercase()
                    if (name in listOf("adult", "erotica", "hentai")) filter.state = Filter.TriState.STATE_EXCLUDE
                    if (provider in listOf("katana", "read", "hub") && type != null && name in listOf("manhwa", "manhua")) {
                        filter.state = if (type == name) Filter.TriState.STATE_INCLUDE else Filter.TriState.STATE_EXCLUDE
                        if (filter.state == Filter.TriState.STATE_EXCLUDE) excludedFormats.add(name)
                        else confirmedType = type
                    }
                    if (name == "manga" && type == "manga") { filter.state = Filter.TriState.STATE_INCLUDE; confirmedType = type }
                    if (genre.isNotBlank() && genreKey(filter.name) == genre) { filter.state = Filter.TriState.STATE_INCLUDE; genreApplied = true }
                }
                is Filter.CheckBox -> {
                    filter.state = false
                    if (filter.name.contains("hide", true) && filter.name.contains("nsfw", true)) filter.state = true
                    if (genre.isNotBlank() && genreKey(filter.name) == genre) { filter.state = true; genreApplied = true }
                }
                is Filter.Select<*> -> {
                    filter.state = 0
                    val desired = when {
                        filter.name.contains("adult", true) -> "none"
                        provider == "hub" && filter.name.contains("genre", true) -> type ?: genre.takeIf { it.isNotBlank() }
                        filter.name.equals("Type", true) && provider == "pill" -> "manga"
                        filter.name.contains("sort", true) || filter.name.equals("Order by", true) || filter.name.equals("Order", true) -> when(sort) { "title" -> "alphabet"; "recent" -> "latest"; else -> if (provider == "katana") "chapters" else "popular" }
                        else -> null
                    }
                    desired?.let { word -> filter.values.indexOfFirst { genreKey(it.toString()) == genreKey(word) || it.toString().contains(word, true) || word == "alphabet" && it.toString() == "A-Z" }.takeIf { it >= 0 }?.let {
                        filter.state = it
                        if (filter.name.contains("genre", true) && word == genre) genreApplied = true
                        if (provider == "pill" && filter.name.equals("Type", true)) confirmedType = "manga"
                        if (provider == "hub" && filter.name.contains("genre", true) && word == type) confirmedType = type
                    } }
                }
                else -> {}
            }
        }
        list.forEach(::adjust)
        if (provider == "katana" && type == "manga" && excludedFormats.containsAll(listOf("manhwa", "manhua"))) confirmedType = "manga"
        return CatalogFilters(list, confirmedType, genreApplied)
    }
    private fun search(provider: String, uri: Uri): JSONObject {
        val type = uri.getQueryParameter("type")?.takeIf { it in listOf("manga", "manhwa", "manhua") }
        if (provider == "pill" && type != null && type != "manga") return JSONObject().put("items", JSONArray()).put("total", 0).put("hasNext", false)
        val page = uri.getQueryParameter("page")?.toIntOrNull()?.coerceIn(1, 10000) ?: 1
        val query = uri.getQueryParameter("q").orEmpty().take(150)
        val sort = uri.getQueryParameter("sort") ?: "popular"
        val genre = uri.getQueryParameter("genre").orEmpty().take(40)
        var confirmedType: String? = null
        var genreApplied = false
        val result = runBlocking {
            withTimeout(60000) {
                // Extensions can reuse mutable filters across catalog requests.
                searchLocks.computeIfAbsent(provider) { Mutex() }.withLock {
                    var settings = filters(provider, type, genre, sort)
                    // Some official extensions populate their filter list asynchronously on first use.
                    // Wait only for that shared metadata, never for individual title details.
                    val filterDeadline = System.currentTimeMillis() + 1000
                    while ((type != null || genre.isNotBlank()) &&
                        settings.list.any { it is Filter.Header && it.name == "Tap 'Reset' to load filters" } &&
                        System.currentTimeMillis() < filterDeadline) {
                        delay(50)
                        settings = filters(provider, type, genre, sort)
                    }
                    // MangaKatana ignores its category filters during text search.
                    val ignoresFilters = provider == "katana" && query.isNotBlank()
                    confirmedType = settings.type?.takeUnless { ignoresFilters }
                    genreApplied = settings.genreApplied && !ignoresFilters
                    source(provider).getSearchManga(page, query, settings.list)
                }
            }
        }
        val items = JSONArray()
        for (manga in result.mangas) {
            val id = sourceId(provider, manga.url)
            if (seeds.size > 500) { seeds.clear(); formatHints.clear() }
            seeds["$provider:$id"] = manga
            confirmedType?.let { formatHints["$provider:$id"] = it }
            if (!supported(manga)) continue
            val knownType = format(provider, manga)
            // Keep unclassified candidates for internal title matching; category shelves filter them.
            if (type != null && knownType.isNotBlank() && knownType != type) continue
            val item = seriesJson(provider, manga, knownType)
            if (genreApplied && genre.isNotBlank()) item.getJSONArray("genres").put(genre)
            items.put(item)
        }
        return JSONObject().put("items", items).put("total", (page - 1) * 15 + items.length()).put("hasNext", result.hasNextPage).put("estimated", true)
    }
    private fun chapterNumber(provider: String, chapter: SChapter): String? =
        (if (provider == "katana") Regex("\\.c(\\d+(?:\\.\\d+)?)$").find(sourceId(provider, chapter.url, true))?.groupValues?.get(1) else null)
            ?: Regex("(?:chapter|episode|ch\\.?|ep\\.?|#)\\s*(?:no\\.?\\s*)?(\\d+(?:\\.\\d+)?)", RegexOption.IGNORE_CASE).find(chapter.name)?.groupValues?.get(1)
            ?: Regex("^\\s*(\\d+(?:\\.\\d+)?)\\s*$").find(chapter.name)?.groupValues?.get(1)
            ?: chapter.chapter_number.takeIf { it.isFinite() && it >= 0 }?.let { java.math.BigDecimal(it.toString()).stripTrailingZeros().toPlainString() }
    private fun chaptersJson(provider: String, id: String, snapshot: Snapshot): JSONArray {
        val rows = JSONArray()
        for (chapter in snapshot.chapters) {
            val cid = sourceId(provider, chapter.url, true)
            val number = chapterNumber(provider, chapter)
            val volume = Regex("\\b(?:season|s|volume|vol\\.?)\\s*(\\d+)", RegexOption.IGNORE_CASE).find(chapter.name)?.groupValues?.get(1).orEmpty()
            rows.put(JSONObject().put("id", cid).put("key", "source-chapter:$provider:$id:$cid").put("seriesKey", "$provider:$id")
                .put("title", chapter.name).put("number", number ?: JSONObject.NULL).put("volume", volume)
                .put("language", "en").put("readable", true).put("pages", JSONObject.NULL))
        }
        return rows
    }
    private fun pages(provider: String, chapter: SChapter, refresh: Boolean = false): List<Page> {
        val key = provider + ":" + chapter.url + ":" + chapter.memo.toString()
        pageCache[key]?.takeIf { !refresh && it.expires > System.currentTimeMillis() }?.let { return it.pages }
        val result = runBlocking { withTimeout(45000) { source(provider).getPageList(chapter) } }
        check(result.isNotEmpty() && result.size <= 1200) { "No readable chapter pages." }
        val resolved = result.map { page ->
            val url = page.imageUrl ?: runBlocking { source(provider).getImageUrl(page) }
            check(SourcePolicy.allows(url)) { "Unsupported chapter image host." }
            Page(page.index, page.url, url)
        }
        check(resolved.map { it.imageUrl }.distinct().size == resolved.size) { "Incomplete chapter manifest." }
        if (pageCache.size >= 40) pageCache.keys.firstOrNull()?.let { pageCache.remove(it) }
        pageCache[key] = PageSnapshot(resolved, System.currentTimeMillis() + 180000)
        return resolved
    }
    private fun imagePrefix(stream: InputStream): ByteArray {
        val prefix = ByteArray(16)
        var count = 0
        while (count < prefix.size) {
            val read = stream.read(prefix, count, prefix.size - count)
            if (read <= 0) break
            count += read
        }
        return prefix.copyOf(count)
    }
    private fun imageMime(data: ByteArray): String? {
        val bytes = data.map { it.toInt() and 255 }
        return when {
            bytes.size >= 3 && bytes[0] == 255 && bytes[1] == 216 && bytes[2] == 255 -> "image/jpeg"
            bytes.size >= 8 && bytes.take(8) == listOf(137, 80, 78, 71, 13, 10, 26, 10) -> "image/png"
            data.size >= 6 && String(data, 0, 3, Charsets.US_ASCII) == "GIF" -> "image/gif"
            data.size >= 12 && String(data, 0, 4, Charsets.US_ASCII) == "RIFF" && String(data, 8, 4, Charsets.US_ASCII) == "WEBP" -> "image/webp"
            data.size >= 12 && String(data, 4, 4, Charsets.US_ASCII) == "ftyp" && String(data, 8, 4, Charsets.US_ASCII) in listOf("avif", "avis") -> "image/avif"
            else -> null
        }
    }
    private fun imageIsReadable(provider: String, page: Page): Boolean = runBlocking {
        source(provider).getImage(page).use { response ->
            response.isSuccessful && response.body.byteStream().use { imageMime(imagePrefix(it)) != null }
        }
    }
    private fun available(provider: String, id: String, title: String, deep: Boolean): JSONObject {
        val data = snapshot(provider, id, title)
        if (!supported(data.manga) || data.chapters.isEmpty() || format(provider, data.manga).isBlank()) return JSONObject().put("readable", false)
        val ordered = data.chapters.sortedBy { chapterNumber(provider, it)?.toDoubleOrNull() ?: Double.MAX_VALUE }
        // Title opening loads the full index plus an opening manifest/image. Catalog listings
        // never invoke this probe. Deeper probes are reserved for explicit audits.
        val probes = (if (deep) listOf(ordered.first(), ordered[ordered.size / 2], ordered.last()) else listOf(ordered.first())).distinctBy { it.url }
        val readable = probes.all { chapter ->
            runCatching {
                val material = pages(provider, chapter)
                (if (deep) listOf(material.first(), material.last()) else listOf(material.first())).distinctBy { it.imageUrl }.all { imageIsReadable(provider, it) }
            }.getOrDefault(false)
        }
        if (!readable) return JSONObject().put("readable", false)
        return JSONObject().put("series", seriesJson(provider, data.manga)).put("chapters", chaptersJson(provider, id, data))
            .put("readable", true).put("verifiedAt", System.currentTimeMillis())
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
                "/extensions/availability" -> available(provider, id, uri.getQueryParameter("title").orEmpty(), uri.getQueryParameter("deep") == "1")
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
                    val material = pages(provider, chapter, uri.getQueryParameter("refresh") == "1")
                    check(imageIsReadable(provider, material.first())) { "Chapter images are unavailable." }
                    JSONArray(material.map { imageUrl(provider, it.imageUrl) })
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
        val buffered = BufferedInputStream(body.byteStream())
        val mime = try {
            check(response.isSuccessful) { "Image request unavailable." }
            buffered.mark(16)
            val detected = imageMime(imagePrefix(buffered)) ?: error("The response is not an image.")
            buffered.reset()
            detected
        } catch (failure: Throwable) { response.close(); throw failure }
        val stream = object : FilterInputStream(buffered) {
            override fun close() { try { super.close() } finally { response.close() } }
        }
        return WebResourceResponse(mime, null,
            response.code, "OK", mapOf("Cache-Control" to "no-store", "X-Content-Type-Options" to "nosniff"), stream)
    }
    private fun json(body: String, status: Int) = WebResourceResponse("application/json", "UTF-8", status, if(status == 200) "OK" else "Extension request failed",
        mapOf("Cache-Control" to "no-store"), ByteArrayInputStream(body.toByteArray()))
}
