package eu.kanade.tachiyomi.network

import android.content.Context
import okhttp3.Cache
import okhttp3.Interceptor
import okhttp3.OkHttpClient
import okhttp3.Response
import eu.kanade.tachiyomi.network.interceptor.UncaughtExceptionInterceptor
import java.io.File
import java.io.IOException
import java.util.concurrent.TimeUnit

/** Host network services consumed by the unmodified extension API. */
class NetworkHelper(context: Context, policy: (String) -> Boolean, requestInterceptor: Interceptor? = null, refererFor: (String) -> String? = { null }) {
    val cookieJar = AndroidCookieJar()
    val client: OkHttpClient = OkHttpClient.Builder()
        .cookieJar(cookieJar)
        .cache(Cache(File(context.cacheDir, "extension-http"), 20L * 1024 * 1024))
        .connectTimeout(15, TimeUnit.SECONDS).readTimeout(25, TimeUnit.SECONDS)
        .callTimeout(45, TimeUnit.SECONDS)
        .apply { if (requestInterceptor != null) addInterceptor(requestInterceptor) }
        .addInterceptor(UncaughtExceptionInterceptor())
        .addInterceptor(UserAgentInterceptor())
        .addInterceptor(CloudflareInterceptor())
        .addNetworkInterceptor { chain ->
            if (!policy(chain.request().url.toString())) throw IOException("This extension requested an unsupported source host.")
            val request = chain.request()
            val referer = refererFor(request.url.toString())
            chain.proceed(if (referer != null && request.header("Referer") == null) request.newBuilder().header("Referer", referer).build() else request)
        }.build()
    fun defaultUserAgentProvider() = "ZukiManga/1.0 (Android; https://github.com/zukito1411/ZukiManga)"
}

class UserAgentInterceptor : Interceptor {
    override fun intercept(chain: Interceptor.Chain): Response {
        val request = chain.request()
        return chain.proceed(if (request.header("User-Agent") == null) request.newBuilder()
            .header("User-Agent", "ZukiManga/1.0 (Android)").build() else request)
    }
}

/** Share normal WebView cookies; a challenge is reported without bypassing verification. */
class CloudflareInterceptor : Interceptor {
    override fun intercept(chain: Interceptor.Chain): Response {
        val response = chain.proceed(chain.request())
        if (response.code in listOf(403, 503) && response.header("cf-mitigated") == "challenge") {
            response.close()
            throw IOException("The source requires browser verification. Try another source.")
        }
        return response
    }
}
