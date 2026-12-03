package com.yuntavern.client

import android.content.Context
import android.net.Uri
import android.util.Base64
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import org.json.JSONObject
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.IOException
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicInteger

/**
 * Two kinds of GET resources are kept in app-private storage and served to the WebView:
 *
 *  - PINNED: the story pack, addressed by a short hash in the file name. Verified against the
 *    full SHA-256 from the release manifest before it is ever served.
 *  - FRESH: scripts, styles, manifests and images that have no content hash in the URL. They are
 *    served while younger than a per-class TTL, then revalidated with an ordinary conditional
 *    GET (If-None-Match / If-Modified-Since). A 304 just refreshes the timestamp; a 200 replaces
 *    the file and keeps the previous copy. A network error falls back to the verified copy, and
 *    nothing unverified is ever registered as a hit.
 *
 * Anything outside the whitelist (/api/, the main document, HTML, non-GET) passes through.
 */
class StaticCache(
    private val context: Context,
    private val secure: SecureStore,
    private val log: (JSONObject) -> Unit,
    private val userAgent: () -> String,
    private val cookieFor: (String) -> String?
) {

    data class Pin(val sha256: String, val bytes: Long)

    enum class Group { PINNED, SCRIPT, STYLE, JSON, IMAGE, THUMB }

    private data class Policy(
        val group: Group,
        val ttlMs: Long,
        val maxBytes: Long,
        val keepPrev: Boolean,
        val pinned: Pin?
    )

    private sealed class Fetch {
        class Ok(
            val tmp: File,
            val bytes: Long,
            val mime: String,
            val enc: String,
            val etag: String,
            val lm: String,
            val sha256: String
        ) : Fetch()

        class NotModified(val etag: String, val lm: String) : Fetch()
        class Missing(val reason: String) : Fetch()
    }


    private val dir = File(context.filesDir, "static_cache").apply { mkdirs() }
    private val indexFile = File(dir, "index.json")
    private val index = ConcurrentHashMap<String, JSONObject>()
    private val locks = ConcurrentHashMap<String, Any>()
    private val lock = Any()
    private val prefetchQueue = ConcurrentHashMap<String, Boolean>()
    private val prefetchPool = Executors.newFixedThreadPool(2)
    private val manifestLock = Any()
    private data class ManifestCache(val origin: String, val at: Long, val byPath: Map<String, Pin>)
    @Volatile private var manifestCache: ManifestCache? = null
    private val prefetchBudget = AtomicInteger(PREFETCH_PER_PAGE)
    private val seq = AtomicInteger(0)
    private var storyTextStore: StoryTextStore? = null

    fun attachStoryStore(store: StoryTextStore) { storyTextStore = store }

    /** One page load may leave at most PREFETCH_PER_PAGE images queued for a background copy. */
    fun resetPrefetchBudget() {
        prefetchBudget.set(PREFETCH_PER_PAGE)
    }

    @Volatile var hits = 0
        private set
    @Volatile var revalidated = 0
        private set
    @Volatile var downloads = 0
        private set
    @Volatile var prefetched = 0
        private set
    @Volatile var failures = 0
        private set
    @Volatile var staleServed = 0
        private set
    @Volatile var rangePass = 0
        private set
    @Volatile private var generation = 0

    init {
        synchronized(lock) {
            dir.listFiles { f -> f.isFile && f.name.endsWith(".part") }?.forEach { it.delete() }
            loadIndex()
            dropOrphans()
            evictLocked()
        }
    }

    // ---------------------------------------------------------------- public

    /** Entry point for shouldInterceptRequest. Returns null to let the WebView do its own work. */
    fun handle(request: WebResourceRequest, origin: String): WebResourceResponse? {
        if (request.method != "GET") return null
        val url = request.url
        if (url.scheme != "http" && url.scheme != "https") return null
        val policy = policyFor(url, origin) ?: return null

        // A synthesised 206 is not usable here: WebView merges the declared length into "0, N",
        // drops the body, and trims a 200 body by the range offset on its own. Range requests are
        // therefore always left to the engine so the bytes come from the server unchanged. No
        // whitelisted resource type (script, style, JSON, image) asks for a range in this app.
        if (header(request, "Range") != null) {
            rangePass++
            return null
        }

        return if (policy.pinned != null) {
            pinned(url, policy)
        } else {
            fresh(url, policy)
        }
    }

    fun stats(): JSONObject {
        var count = 0
        var bytes = 0L
        var pinnedBytes = 0L
        var assetBytes = 0L
        for (meta in index.values) {
            val f = File(dir, meta.optString("file"))
            if (!f.isFile || f.length() != meta.optLong("bytes")) continue
            count++
            bytes += f.length()
            if (meta.optString("group") == Group.PINNED.name) pinnedBytes += f.length() else assetBytes += f.length()
        }
        return JSONObject()
            .put("count", count)
            .put("bytes", bytes)
            .put("pinnedBytes", pinnedBytes)
            .put("assetBytes", assetBytes)
            .put("hits", hits)
            .put("revalidated", revalidated)
            .put("downloads", downloads)
            .put("prefetched", prefetched)
            .put("stale", staleServed)
            .put("rangePass", rangePass)
            .put("failures", failures)
    }

    fun summaryLine(): String {
        val s = stats()
        val mb = String.format(Locale.US, "%.1f MB", s.optLong("bytes") / 1048576.0)
        return "命中 ${s.optInt("hits")} / 已存 ${s.optInt("count")} 个（$mb）" +
            if (s.optInt("revalidated") > 0) " / 复用 ${s.optInt("revalidated")}" else "" +
            if (s.optInt("failures") > 0) " / 失败 ${s.optInt("failures")}" else ""
    }

    fun pinnedLine(): String {
        val s = stats()
        val bytes = s.optLong("pinnedBytes")
        return "离线剧情包：" + when {
            bytes <= 0 -> "未下载"
            bytes < 1048576 -> String.format(Locale.US, "%.0f KB", bytes / 1024.0)
            else -> String.format(Locale.US, "%.1f MB", bytes / 1048576.0)
        }
    }

    fun assetsLine(): String {
        val s = stats()
        val mb = String.format(Locale.US, "%.1f MB", s.optLong("assetBytes") / 1048576.0)
        return "静态资源：${s.optInt("count")} 个（$mb）" +
            if (s.optInt("prefetched") > 0) " / 预取 ${s.optInt("prefetched")}" else "" +
            if (s.optInt("stale") > 0) " / 旧版兜底 ${s.optInt("stale")}" else ""
    }

    fun clear(): Int {
        val n = synchronized(lock) {
            val count = index.size
            generation++
            index.clear()
            indexFile.delete()
            dir.listFiles()?.forEach {
                if (it.isDirectory && it.name.matches(Regex("resume-[0-9a-f]{32}"))) it.deleteRecursively()
                else it.delete()
            }
            count
        }
        prefetchQueue.clear()
        return n
    }

    /** App updates must not reuse a six-hour-old entry point with new adapters. */
    fun invalidateScripts() {
        synchronized(lock) {
            val victims = index.entries.filter {
                val path = Uri.parse(it.value.optString("url")).path ?: ""
                path.endsWith(".js") || path.endsWith(".mjs")
            }
            for ((key, meta) in victims) {
                index.remove(key)
                File(dir, meta.optString("file")).delete()
                val previous = meta.optString("prevFile")
                if (previous.isNotBlank()) File(dir, previous).delete()
            }
            persist()
        }
    }

    // ---------------------------------------------------------------- paths

    private fun pinned(url: Uri, policy: Policy): WebResourceResponse? {
        val pin = policy.pinned ?: return null
        val key = keyForPinned(url, pin.sha256)
        servePinned(key, pin)?.let {
            hits++
            logHit("static_hit", url, pin.bytes)
            return it
        }
        synchronized(lockFor(key)) {
            servePinned(key, pin)?.let {
                hits++
                logHit("static_hit", url, pin.bytes)
                return it
            }
            val tmp = try {
                fetch(url, null, null, policy.maxBytes, pin.bytes)
            } catch (e: Exception) {
                null
            }
            if (tmp !is Fetch.Ok) {
                failures++
                log(
                    JSONObject().put("event", "static_download_fail")
                        .put("path", url.path ?: "")
                        .put("reason", (tmp as? Fetch.Missing)?.reason ?: "error")
                )
                return null
            }
            if (tmp.sha256 != pin.sha256) {
                tmp.tmp.delete()
                failures++
                log(JSONObject().put("event", "static_download_fail").put("path", url.path ?: "").put("reason", "sha_mismatch"))
                return null
            }
            commit(key, url, tmp, Group.PINNED, policy, previous = null)
            downloads++
            logHit("static_download_ok", url, tmp.bytes)
            return servePinned(key, pin)
        }
    }

    private fun fresh(url: Uri, policy: Policy): WebResourceResponse? {
        val key = keyForUrl(url)
        val meta = index[key]
        if (meta != null && entryValid(meta)) {
            val age = System.currentTimeMillis() - meta.optLong("storedAt")
            if (age <= policy.ttlMs) {
                hits++
                touch(key)
                return serve(meta, url, "hit")
            }
            synchronized(lockFor(key)) {
                val again = index[key]
                if (again != null && entryValid(again) &&
                    System.currentTimeMillis() - again.optLong("storedAt") <= policy.ttlMs
                ) {
                    hits++
                    touch(key)
                    return serve(again, url, "hit")
                }
                return revalidate(key, url, policy, again ?: meta)
            }
        }

        // Nothing usable on disk. Images wait for a background copy so the first paint is not
        // serialised behind dozens of avatar downloads; scripts and manifests are on the critical
        // path and are fetched now.
        if (policy.group == Group.IMAGE || policy.group == Group.THUMB) {
            enqueuePrefetch(url, policy)
            return null
        }
        synchronized(lockFor(key)) {
            index[key]?.let { if (entryValid(it)) return serve(it, url, "hit") }
            val got = try {
                fetch(url, null, null, policy.maxBytes, -1)
            } catch (e: Exception) {
                null
            }
            if (got !is Fetch.Ok) {
                failures++
                log(
                    JSONObject().put("event", "asset_download_fail")
                        .put("path", url.path ?: "")
                        .put("reason", (got as? Fetch.Missing)?.reason ?: "error")
                )
                return null
            }
            commit(key, url, got, policy.group, policy, previous = index[key])
            downloads++
            log(
                JSONObject().put("event", "asset_download_ok")
                    .put("path", url.path ?: "")
                    .put("bytes", got.bytes)
                    .put("group", policy.group.name)
            )
            return serve(index[key] ?: return null, url, "download")
        }
    }

    private fun revalidate(
        key: String,
        url: Uri,
        policy: Policy,
        meta: JSONObject?
    ): WebResourceResponse? {
        val etag = meta?.optString("etag") ?: ""
        val lm = meta?.optString("lm") ?: ""
        val got = try {
            fetch(url, etag, lm, policy.maxBytes, -1)
        } catch (e: Exception) {
            null
        }
        when (got) {
            is Fetch.NotModified -> {
                if (meta != null && entryValid(meta)) {
                    meta.put("storedAt", System.currentTimeMillis())
                    meta.put("lastUsed", System.currentTimeMillis())
                    if (got.etag.isNotBlank()) meta.put("etag", got.etag)
                    if (got.lm.isNotBlank()) meta.put("lm", got.lm)
                    persist()
                    revalidated++
                    log(JSONObject().put("event", "asset_reval_304").put("path", url.path ?: ""))
                    return serve(meta, url, "304")
                }
                return null
            }
            is Fetch.Ok -> {
                commit(key, url, got, policy.group, policy, previous = meta)
                downloads++
                log(
                    JSONObject().put("event", "asset_reval_200")
                        .put("path", url.path ?: "")
                        .put("bytes", got.bytes)
                )
                return index[key]?.let { serve(it, url, "reval") }
            }
            else -> {
                if (meta != null && entryValid(meta)) {
                    staleServed++
                    touch(key)
                    log(
                        JSONObject().put("event", "asset_stale")
                            .put("path", url.path ?: "")
                            .put("reason", (got as? Fetch.Missing)?.reason ?: "error")
                    )
                    return serve(meta, url, "stale")
                }
                failures++
                log(
                    JSONObject().put("event", "asset_reval_fail")
                        .put("path", url.path ?: "")
                        .put("reason", (got as? Fetch.Missing)?.reason ?: "error")
                )
                return null
            }
        }
    }

    private fun enqueuePrefetch(url: Uri, policy: Policy) {
        val key = keyForUrl(url)
        if (index[key] != null) return
        if (prefetchBudget.decrementAndGet() < 0) return
        if (prefetchQueue.putIfAbsent(key, true) != null) return
        val budget = budgetBytes()
        val gen = generation
        try {
            prefetchPool.execute {
                try {
                    if (gen != generation) return@execute
                    if (index[key] != null) return@execute
                    if (dir.usableSpace < MIN_FREE_BYTES) return@execute
                    if (currentBytes() > budget) return@execute
                    val got = fetch(url, null, null, policy.maxBytes, -1)
                    if (got is Fetch.Ok) {
                        synchronized(lockFor(key)) {
                            if (gen != generation) {
                                got.tmp.delete()
                                return@execute
                            }
                            if (index[key] == null) {
                                commit(key, url, got, policy.group, policy, previous = null)
                                prefetched++
                                log(
                                    JSONObject().put("event", "asset_prefetch_ok")
                                        .put("path", url.path ?: "")
                                        .put("bytes", got.bytes)
                                )
                            } else {
                                got.tmp.delete()
                            }
                        }
                    } else {
                        (got as? Fetch.Ok)?.tmp?.delete()
                        log(
                            JSONObject().put("event", "asset_prefetch_fail")
                                .put("path", url.path ?: "")
                                .put("reason", (got as? Fetch.Missing)?.reason ?: "error")
                        )
                    }
                } finally {
                    prefetchQueue.remove(key)
                }
            }
        } catch (e: Exception) {
            prefetchQueue.remove(key)
        }
    }

    // ---------------------------------------------------------------- serving

    private fun servePinned(key: String, pin: Pin): WebResourceResponse? {
        val meta = index[key] ?: return null
        if (meta.optString("sha256") != pin.sha256) return null
        val f = File(dir, meta.optString("file"))
        if (!f.isFile || f.length() != pin.bytes) {
            index.remove(key)
            f.delete()
            return null
        }
        return serve(meta, null, "pinned")
    }

    private fun serve(meta: JSONObject, url: Uri?, source: String): WebResourceResponse? {
        val f = File(dir, meta.optString("file"))
        if (!f.isFile) return null
        val total = f.length()
        if (total <= 0) return null
        val mime = meta.optString("mime").ifBlank { url?.let { guessMime(it.path ?: "") } ?: "application/octet-stream" }
        val enc = meta.optString("enc")
        val etag = meta.optString("etag")
        val lm = meta.optString("lm")
        meta.put("lastUsed", System.currentTimeMillis())
        return try {
            val headers = linkedMapOf(
                "Content-Length" to total.toString(),
                "Accept-Ranges" to "bytes",
                "X-Yt-Cache" to source
            )
            if (enc.isNotBlank()) headers["Content-Encoding"] = enc
            if (etag.isNotBlank()) headers["ETag"] = etag
            if (lm.isNotBlank()) headers["Last-Modified"] = lm
            WebResourceResponse(mime, null, 200, "OK", headers, FileInputStream(f))
        } catch (e: Exception) {
            null
        }
    }

    // ---------------------------------------------------------------- storage

    private fun commit(
        key: String,
        url: Uri,
        got: Fetch.Ok,
        group: Group,
        policy: Policy,
        previous: JSONObject?
    ) {
        val full = File(dir, "$key.${seq.incrementAndGet()}.bin")
        try {
            if (full.exists()) full.delete()
            if (!got.tmp.renameTo(full)) {
                got.tmp.copyTo(full, overwrite = true)
                got.tmp.delete()
                FileOutputStream(full, true).use { it.fd.sync() }
            }
        } catch (e: Exception) {
            got.tmp.delete()
            full.delete()
            throw IOException("commit_failed")
        }
        synchronized(lock) {
            var prevFile = ""
            var prevBytes = 0L
            if (policy.keepPrev && previous != null) {
                val pf = File(dir, previous.optString("file"))
                // A truncated or half-written copy is not a usable fallback; never keep it.
                val sound = pf.isFile && pf.length() > 0 && pf.length() == previous.optLong("bytes")
                if (sound && pf.name != full.name) {
                    prevFile = pf.name
                    prevBytes = pf.length()
                }
            }
            // Drop every copy that is neither the new file nor the retained previous one.
            val keep = setOf(full.name, prevFile)
            dir.listFiles()?.forEach { f ->
                if (f.isFile && f.name.startsWith("$key.") && f.name.endsWith(".bin") && f.name !in keep) f.delete()
            }
            if (prevFile.isBlank() && previous != null) {
                val pf = File(dir, previous.optString("file"))
                if (pf.isFile && pf.name != full.name) pf.delete()
            }
            val meta = JSONObject()
                .put("url", url.toString())
                .put("group", group.name)
                .put("sha256", got.sha256)
                .put("bytes", got.bytes)
                .put("mime", got.mime.ifBlank { guessMime(url.path ?: "") })
                .put("enc", got.enc)
                .put("etag", got.etag)
                .put("lm", got.lm)
                .put("file", full.name)
                .put("prevFile", prevFile)
                .put("prevBytes", prevBytes)
                .put("storedAt", System.currentTimeMillis())
                .put("lastUsed", System.currentTimeMillis())
                .put("ttl", policy.ttlMs)
            index[key] = meta
            persist()
            evictLocked()
        }
    }

    private fun entryValid(meta: JSONObject): Boolean {
        val f = File(dir, meta.optString("file"))
        return f.isFile && f.length() == meta.optLong("bytes")
    }

    private fun touch(key: String) {
        index[key]?.put("lastUsed", System.currentTimeMillis())
    }

    private fun currentBytes(): Long = index.values.sumOf { meta ->
        val f = File(dir, meta.optString("file"))
        if (f.isFile) f.length() else 0L
    }

    private fun budgetBytes(): Long {
        val mb = context.getSharedPreferences("app", Context.MODE_PRIVATE).getInt("cache_budget_mb", 400)
        return mb.coerceIn(64, 4096).toLong() * 1024 * 1024
    }

    private fun evictLocked() {
        val budget = budgetBytes()
        if (currentBytes() <= budget && index.size <= MAX_ENTRIES) return
        val victims = index.entries
            .filter { it.value.optString("group") != Group.PINNED.name }
            .sortedBy { it.value.optLong("lastUsed") }
        for ((key, meta) in victims) {
            if (currentBytes() <= budget && index.size <= MAX_ENTRIES) break
            index.remove(key)
            File(dir, meta.optString("file")).delete()
            val prev = meta.optString("prevFile")
            if (prev.isNotBlank()) File(dir, prev).delete()
        }
        persist()
    }

    private fun loadIndex() {
        if (!indexFile.isFile) return
        try {
            val root = JSONObject(indexFile.readText())
            val entries = root.optJSONObject("entries") ?: return
            for (key in entries.keys()) {
                val meta = entries.optJSONObject(key) ?: continue
                if (!meta.has("group")) {
                    // v1 entries were all pinned story packs.
                    meta.put("group", Group.PINNED.name)
                    meta.put("ttl", Long.MAX_VALUE)
                    if (!meta.has("lastUsed")) meta.put("lastUsed", meta.optLong("verifiedAt"))
                }
                val prev = meta.optString("prevFile")
                if (prev.isNotBlank()) {
                    val pf = File(dir, prev)
                    if (!pf.isFile || pf.length() != meta.optLong("prevBytes")) {
                        pf.delete()
                        meta.remove("prevFile")
                        meta.put("prevBytes", 0L)
                    }
                }
                index[key] = meta
            }
        } catch (_: Exception) {
        }
    }

    private fun persist() {
        try {
            val root = JSONObject().put("v", 2).put("entries", JSONObject())
            val entries = root.getJSONObject("entries")
            for ((key, meta) in index) entries.put(key, meta)
            val tmp = File(dir, "index.tmp")
            tmp.writeText(root.toString())
            if (!tmp.renameTo(indexFile)) {
                indexFile.delete()
                tmp.renameTo(indexFile)
            }
        } catch (_: Exception) {
        }
    }

    private fun dropOrphans() {
        val keep = HashSet<String>()
        index.values.forEach {
            keep.add(it.optString("file"))
            val p = it.optString("prevFile")
            if (p.isNotBlank()) keep.add(p)
        }
        dir.listFiles()?.forEach { f ->
            if (f.isFile && (f.name.endsWith(".bin") || f.name.endsWith(".part")) && f.name !in keep) f.delete()
        }
    }

    // ---------------------------------------------------------------- network

    private fun fetch(
        url: Uri,
        ifNoneMatch: String?,
        ifModifiedSince: String?,
        maxBytes: Long,
        expectBytes: Long
    ): Fetch {
        val required = if (expectBytes > 0) expectBytes else 0L
        if (dir.usableSpace < required + MIN_FREE_BYTES) return Fetch.Missing("disk_low")
        val key = keyForUrl(url)
        val tmp = File(dir, "$key.${seq.incrementAndGet()}.part")
        tmp.delete()
        var conn: HttpURLConnection? = null
        try {
            conn = (URL(url.toString()).openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = 15000
                readTimeout = 60000
                instanceFollowRedirects = false
                setRequestProperty("Accept", "*/*")
                // Keep the raw bytes so the stored copy is byte-identical to what the server sent.
                setRequestProperty("Accept-Encoding", "identity")
                setRequestProperty("Connection", "close")
                val ua = userAgent()
                if (ua.isNotBlank()) setRequestProperty("User-Agent", ua)
                cookieFor(url.toString())?.let { setRequestProperty("Cookie", it) }
                if (!ifNoneMatch.isNullOrBlank()) setRequestProperty("If-None-Match", ifNoneMatch)
                if (!ifModifiedSince.isNullOrBlank()) setRequestProperty("If-Modified-Since", ifModifiedSince)
                if (hostAllowed(url)) {
                    secure.load()?.let { creds ->
                        val token = Base64.encodeToString(
                            "${creds.first}:${creds.second}".toByteArray(Charsets.UTF_8),
                            Base64.NO_WRAP
                        )
                        setRequestProperty("Authorization", "Basic $token")
                    }
                }
            }
            val code = conn.responseCode
            if (code == 304) {
                return Fetch.NotModified(
                    conn.getHeaderField("ETag") ?: "",
                    conn.getHeaderField("Last-Modified") ?: ""
                )
            }
            if (code != 200) return Fetch.Missing("http_$code")
            if (conn.url.toString() != url.toString()) {
                // Redirect landed on a different resource; let the WebView follow it itself.
                return Fetch.Missing("redirected")
            }
            val mime = (conn.contentType ?: "").substringBefore(';').trim().lowercase()
            if (mime.startsWith("text/html") || mime.startsWith("application/xhtml")) {
                return Fetch.Missing("html_error")
            }
            val declared = conn.contentLengthLong
            if (expectBytes > 0 && declared > 0 && declared != expectBytes) {
                return Fetch.Missing("length_mismatch:$declared")
            }
            if (declared > maxBytes) return Fetch.Missing("too_large:$declared")
            val encoding = conn.getHeaderField("Content-Encoding") ?: ""
            val digest = MessageDigest.getInstance("SHA-256")
            var total = 0L
            FileOutputStream(tmp).use { out ->
                conn.inputStream.use { input: InputStream ->
                    val buf = ByteArray(64 * 1024)
                    while (true) {
                        val r = input.read(buf)
                        if (r < 0) break
                        total += r
                        if (total > maxBytes) throw IOException("length_overflow")
                        if (expectBytes > 0 && total > expectBytes) throw IOException("length_overflow")
                        digest.update(buf, 0, r)
                        out.write(buf, 0, r)
                    }
                }
                out.fd.sync()
            }
            val sha = digest.digest().joinToString("") { "%02x".format(it) }
            if (expectBytes > 0 && total != expectBytes) throw IOException("length_short:$total")
            if (total <= 0) throw IOException("empty")
            return Fetch.Ok(
                tmp = tmp,
                bytes = total,
                mime = mime,
                enc = encoding,
                etag = conn.getHeaderField("ETag") ?: "",
                lm = conn.getHeaderField("Last-Modified") ?: "",
                sha256 = sha
            )
        } catch (e: Exception) {
            try {
                tmp.delete()
            } catch (_: Exception) {
            }
            return Fetch.Missing((e.message ?: "error").take(120))
        } finally {
            try {
                conn?.disconnect()
            } catch (_: Exception) {
            }
        }
    }

    /**
     * The card publishes the pack together with manifest.json holding its full SHA-256. Reading
     * that pin means a card update is picked up without shipping a new APK, while the pack is
     * still only served after a whole-file hash match.
     */
    private fun manifestPinFor(url: Uri, packPath: String): Pin? {
        val root = packPath.substringBefore("/data/", "")
        if (root.isBlank()) return null
        val now = System.currentTimeMillis()
        val origin = "${url.scheme}://${url.authority}$root"
        synchronized(manifestLock) {
            manifestCache?.let {
                if (it.origin == origin && now - it.at < MANIFEST_TTL_MS) return it.byPath[packPath]
            }
            val pins = HashMap<String, Pin>()
            for (manifest in listOf("data/data_manifest.json", "manifest.json")) {
                val manifestUrl = url.buildUpon().path("$root/$manifest").query(null).fragment(null).build()
                val text = fetchText(manifestUrl, 2L * 1024 * 1024) ?: continue
                val packed = runCatching { JSONObject(text).getJSONObject("packed") }.getOrNull() ?: continue
                val rel = packed.optString("path").trimStart('/')
                val sha = packed.optString("sha256").lowercase(Locale.ROOT)
                val bytes = packed.optLong("bytes", -1)
                if ("$root/$rel" == packPath && sha.matches(Regex("[0-9a-f]{64}")) && bytes > 0) {
                    pins[packPath] = Pin(sha, bytes)
                    break
                }
            }
            if (pins.isNotEmpty()) manifestCache = ManifestCache(origin, now, pins)
            return pins[packPath]
        }
    }

    fun downloadStory(baseUrl: String, paused: () -> Boolean, progress: (Long, Long) -> Unit) {
        val base = Uri.parse(baseUrl)
        val root = "/scripts/extensions/third-party/mmddj"
        val endpoint = base.buildUpon().path("$root/data/tablet_assets.json").query(null).fragment(null).build()
        if (!hostAllowed(endpoint)) throw IOException("酒馆地址已切换")
        val release = fetchText(endpoint, 2L * 1024 * 1024)?.let { JSONObject(it) }
        val packed = release?.optJSONObject("pack") ?: fetchText(
            endpoint.buildUpon().path("$root/data/data_manifest.json").build(), 2L * 1024 * 1024
        )?.let { JSONObject(it).getJSONObject("packed") } ?: throw IOException("无法读取剧情资源清单")
        val rel = packed.getString("path")
        val url = endpoint.buildUpon().path("$root/$rel").build()
        if (!PACK_RE.matches(url.path.orEmpty())) throw IOException("剧情资源路径无效")
        val pin = Pin(packed.getString("sha256").lowercase(Locale.ROOT), packed.getLong("bytes"))
        if (!pin.sha256.matches(Regex("[0-9a-f]{64}")) || pin.bytes !in 1L..500L*1024*1024) {
            throw IOException("剧情资源校验信息无效")
        }
        val key = keyForPinned(url, pin.sha256)
        val policy = Policy(Group.PINNED, Long.MAX_VALUE, pin.bytes, true, pin)
        synchronized(lockFor(key)) {
            servePinned(key, pin)?.let {
                it.data.use { stream -> storyTextStore?.prepare(url.toString(), pin.sha256, stream, paused) }
                progress(pin.bytes, pin.bytes)
                return
            }
            if (paused()) throw InterruptedException()
            val startGeneration = generation
            val stopped = { paused() || generation != startGeneration || !hostAllowed(url) }
            val ranges = release?.let {
                if (it.optInt("schema") != 1) throw IOException("剧情清单版本不支持")
                TabletPack.parseRanges(it.getJSONArray("chunks"), pin.bytes)
            }
            val downloaded = if (ranges == null) {
                progress(0, pin.bytes)
                fetch(url, null, null, pin.bytes, pin.bytes) as? Fetch.Ok
                    ?: throw IOException("剧情包下载失败")
            } else {
                val stage = synchronized(lock) {
                    if (stopped()) throw InterruptedException()
                    File(dir, "resume-$key").apply { mkdirs() }
                }
                val retainedBytes = stage.listFiles()?.filter { it.name.endsWith(".chunk") }?.sumOf { it.length() } ?: 0
                if (dir.usableSpace < MIN_FREE_BYTES + pin.bytes * 2 - retainedBytes.coerceAtMost(pin.bytes)) {
                    throw IOException("剩余存储空间不足")
                }
                val target = File(dir, "$key.preload.part")
                try {
                    TabletPack.download(url.toString(), pin.bytes, pin.sha256, ranges, stage, target,
                        stopped, progress) { connection ->
                        cookieFor(url.toString())?.let { connection.setRequestProperty("Cookie", it) }
                        secure.load()?.let { credentials ->
                            val token = Base64.encodeToString(
                                "${credentials.first}:${credentials.second}".toByteArray(Charsets.UTF_8), Base64.NO_WRAP
                            )
                            connection.setRequestProperty("Authorization", "Basic $token")
                        }
                    }
                    Fetch.Ok(target, pin.bytes, "application/gzip", "", "", "", pin.sha256)
                } catch (e: TabletPack.RangeUnsupported) {
                    fetch(url, null, null, pin.bytes, pin.bytes) as? Fetch.Ok
                        ?: throw IOException("剧情包下载失败")
                } catch (e: Exception) {
                    target.delete()
                    throw e
                }
            }
            try {
                if (downloaded.sha256 != pin.sha256 || downloaded.bytes != pin.bytes) {
                    throw IOException("剧情包校验失败")
                }
                synchronized(lock) {
                    if (stopped()) throw InterruptedException()
                    commit(key, url, downloaded, Group.PINNED, policy, previous = null)
                }
                val cached = servePinned(key, pin) ?: throw IOException("剧情缓存写入失败")
                cached.data.use { stream -> storyTextStore?.prepare(url.toString(), pin.sha256, stream, stopped) }
                File(dir, "resume-$key").deleteRecursively()
                downloads++
                progress(pin.bytes, pin.bytes)
            } finally {
                downloaded.tmp.delete()
            }
        }
    }

    private fun fetchText(url: Uri, limit: Long): String? {
        var conn: HttpURLConnection? = null
        return try {
            conn = (URL(url.toString()).openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = 5000
                readTimeout = 10000
                instanceFollowRedirects = false
                setRequestProperty("Accept", "application/json,*/*")
                setRequestProperty("Accept-Encoding", "identity")
                setRequestProperty("Connection", "close")
                val ua = userAgent()
                if (ua.isNotBlank()) setRequestProperty("User-Agent", ua)
                cookieFor(url.toString())?.let { setRequestProperty("Cookie", it) }
                if (hostAllowed(url)) {
                    secure.load()?.let { creds ->
                        val token = Base64.encodeToString(
                            "${creds.first}:${creds.second}".toByteArray(Charsets.UTF_8),
                            Base64.NO_WRAP
                        )
                        setRequestProperty("Authorization", "Basic $token")
                    }
                }
            }
            if (conn.responseCode != 200) return null
            val buf = java.io.ByteArrayOutputStream()
            conn.inputStream.use { input ->
                val chunk = ByteArray(16 * 1024)
                while (true) {
                    val n = input.read(chunk)
                    if (n < 0) break
                    if (buf.size() + n > limit) return null
                    buf.write(chunk, 0, n)
                }
            }
            String(buf.toByteArray(), Charsets.UTF_8)
        } catch (e: Exception) {
            null
        } finally {
            try {
                conn?.disconnect()
            } catch (_: Exception) {
            }
        }
    }

    private fun header(request: WebResourceRequest, name: String): String? {
        for ((k, v) in request.requestHeaders) if (k.equals(name, true)) return v
        return null
    }

    // ---------------------------------------------------------------- rules

    private fun policyFor(url: Uri, origin: String): Policy? {
        if (!origin.equals("${url.scheme}://${url.authority}", ignoreCase = true)) return null
        val path = url.path ?: return null
        if (path.startsWith("/api/") || path.startsWith("/csrf")) return null

        val pack = PACK_RE.find(path)
        if (pack != null) {
            // A pack already verified and stored needs no manifest round trip, so a cold start
            // on a bad network never waits before serving what is on disk.
            val stored = index.values.firstOrNull {
                it.optString("group") == Group.PINNED.name &&
                    it.optString("url") == url.toString() && entryValid(it)
            }
            if (stored != null) {
                return Policy(
                    Group.PINNED, Long.MAX_VALUE, Long.MAX_VALUE, true,
                    Pin(stored.optString("sha256"), stored.optLong("bytes"))
                )
            }
            val pin = PINS[pack.groupValues[1]] ?: manifestPinFor(url, path) ?: return null
            return Policy(Group.PINNED, Long.MAX_VALUE, Long.MAX_VALUE, true, pin)
        }

        if (path.endsWith(".html") || path.endsWith(".htm") || path == "/" || path.isEmpty()) return null

        val lower = path.lowercase()
        val versioned = url.getQueryParameter("v") != null ||
            url.getQueryParameter("version") != null ||
            url.getQueryParameter("hash") != null
        val longTtl = 30L * 24 * 3600 * 1000
        val shortTtl = 6L * 3600 * 1000
        val manifestTtl = 10L * 60 * 1000

        return when {
            path == "/lib.js" || path == "/script.js" || path == "/index.js" ->
                Policy(Group.SCRIPT, if (versioned) longTtl else shortTtl, 16L * 1024 * 1024, true, null)

            path.startsWith("/scripts/") && isScript(lower) ->
                Policy(Group.SCRIPT, if (versioned) longTtl else shortTtl, 16L * 1024 * 1024, true, null)

            path.startsWith("/scripts/") && isJson(lower) ->
                Policy(Group.JSON, manifestTtl, 16L * 1024 * 1024, true, null)

            path.startsWith("/css/") || (path.startsWith("/scripts/") && lower.endsWith(".css")) ->
                Policy(Group.STYLE, if (versioned) longTtl else shortTtl, 8L * 1024 * 1024, true, null)

            path.startsWith("/webfonts/") || path.startsWith("/fonts/") ->
                Policy(Group.STYLE, longTtl, 16L * 1024 * 1024, false, null)

            path == "/manifest.json" || path == "/data_manifest.json" ->
                Policy(Group.JSON, manifestTtl, 8L * 1024 * 1024, true, null)

            path == "/thumbnail" ->
                Policy(Group.THUMB, 7L * 24 * 3600 * 1000, 8L * 1024 * 1024, false, null)

            path.startsWith("/characters/") || path.startsWith("/User Avatars/") || path.startsWith("/User%20Avatars/") ->
                Policy(Group.IMAGE, 12L * 3600 * 1000, 8L * 1024 * 1024, false, null)

            path.startsWith("/backgrounds/") || path.startsWith("/img/") || path.startsWith("/assets/") ->
                Policy(Group.IMAGE, longTtl, 12L * 1024 * 1024, false, null)

            path.startsWith("/scripts/") && isImage(lower) ->
                Policy(Group.IMAGE, longTtl, 12L * 1024 * 1024, false, null)

            else -> null
        }
    }

    private fun isScript(lower: String) =
        lower.endsWith(".js") || lower.endsWith(".mjs") || lower.endsWith(".js.map") || lower.endsWith(".json.gz")

    private fun isJson(lower: String) = lower.endsWith(".json")

    private fun isImage(lower: String) =
        lower.endsWith(".png") || lower.endsWith(".jpg") || lower.endsWith(".jpeg") ||
            lower.endsWith(".webp") || lower.endsWith(".gif") || lower.endsWith(".avif") ||
            lower.endsWith(".bmp") || lower.endsWith(".svg")

    private fun guessMime(path: String): String {
        val lower = path.lowercase()
        return when {
            lower.endsWith(".js") || lower.endsWith(".mjs") -> "text/javascript"
            lower.endsWith(".css") -> "text/css"
            lower.endsWith(".json") -> "application/json"
            lower.endsWith(".json.gz") -> "application/gzip"
            lower.endsWith(".png") -> "image/png"
            lower.endsWith(".jpg") || lower.endsWith(".jpeg") -> "image/jpeg"
            lower.endsWith(".webp") -> "image/webp"
            lower.endsWith(".gif") -> "image/gif"
            lower.endsWith(".avif") -> "image/avif"
            lower.endsWith(".svg") -> "image/svg+xml"
            lower.endsWith(".woff2") -> "font/woff2"
            lower.endsWith(".woff") -> "font/woff"
            lower.endsWith(".ttf") -> "font/ttf"
            else -> "application/octet-stream"
        }
    }

    private fun hostAllowed(url: Uri): Boolean {
        val base = prefsBase() ?: return false
        return Uri.parse(base).let { it.scheme == url.scheme && it.authority == url.authority }
    }

    private fun prefsBase(): String? =
        context.getSharedPreferences("app", Context.MODE_PRIVATE).getString("base_url", null)

    private fun lockFor(key: String): Any = locks.computeIfAbsent(key) { Any() }

    // The query string is part of the identity: a versioned URL (?v=1 vs ?v=2) must not share
    // a cache slot, otherwise a card update would keep serving the old script until the TTL ends.
    private fun keyForUrl(url: Uri): String {
        val raw = "${url.scheme}://${url.authority}|${url.path ?: ""}|${url.query ?: ""}"
        return sha16(raw)
    }

    private fun keyForPinned(url: Uri, sha: String): String =
        sha16("${url.scheme}://${url.authority}|${url.path ?: ""}|$sha")

    private fun sha16(raw: String): String {
        val digest = MessageDigest.getInstance("SHA-256").digest(raw.toByteArray(Charsets.UTF_8))
        return digest.take(16).joinToString("") { "%02x".format(it) }
    }

    private fun logHit(event: String, url: Uri, bytes: Long) {
        log(
            JSONObject().put("event", event)
                .put("path", url.path ?: "")
                .put("bytes", bytes)
        )
    }

    companion object {
        private const val MAX_ENTRIES = 6000
        private const val MIN_FREE_BYTES = 64L * 1024 * 1024
        private const val PREFETCH_PER_PAGE = 60
        private const val MANIFEST_TTL_MS = 10L * 60 * 1000

        // Content-addressed story packs: URL short hash -> full SHA-256 of the gzip file.
        private val PACK_RE =
            Regex("""^/scripts/extensions/third-party/mmddj/data/story_runtime\.([0-9a-f]{16})\.json\.gz$""")
        private val PINS = mapOf(
            "8dfc114e3d53b341" to Pin(
                "7bf5df031b62e3e9eac40433b898fe624455226860a5e25be31fde5664739243", 20867984L
            ),
            "bf5f99510a0c91b0" to Pin(
                "03b6cd2fae1ba9055d37e265a62fc34bbb439e6921eba65b63e16f6f743b8a2a", 20844551L
            )
        )
    }
}
