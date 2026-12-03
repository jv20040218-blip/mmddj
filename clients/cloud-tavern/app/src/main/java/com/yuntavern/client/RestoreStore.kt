package com.yuntavern.client

import android.content.Context
import android.util.AtomicFile
import org.json.JSONObject
import java.io.File
import java.security.MessageDigest
import java.util.concurrent.Executors

/**
 * Per-conversation reading position and input draft. One small JSON file per
 * site/character/group/chat identity, written through a temp file and renamed.
 */
class RestoreStore(private val context: Context) {

    private val dir = File(context.filesDir, "restore").apply { mkdirs() }
    private val io = Executors.newSingleThreadExecutor()
    private val lock = Any()

    fun keyFor(host: String, userTag: String, characterId: String, groupId: String, chatId: String): String {
        val raw = "$host|$userTag|$characterId|$groupId|$chatId"
        val digest = MessageDigest.getInstance("SHA-256").digest(raw.toByteArray(Charsets.UTF_8))
        return digest.take(12).joinToString("") { "%02x".format(it) }
    }

    fun save(userTag: String, payload: String, completion: (Boolean) -> Unit) {
        if (payload.length > MAX_BYTES) return completion(false)
        val record = try {
            JSONObject(payload)
        } catch (e: Exception) {
            return completion(false)
        }
        val host = record.optString("host")
        val chatId = record.optString("chatId")
        if (host.isBlank() || chatId.isBlank()) return completion(false)
        val key = keyFor(
            host,
            userTag,
            record.optString("characterId"),
            record.optString("groupId"),
            chatId
        )
        record.put("key", key)
        record.put("savedAt", System.currentTimeMillis())
        val body = record.toString()
        val target = File(dir, "$key.json")
        io.execute {
            val saved = synchronized(lock) {
                val file = AtomicFile(target)
                var stream: java.io.FileOutputStream? = null
                try {
                    stream = file.startWrite()
                    stream.write(body.toByteArray(Charsets.UTF_8))
                    stream.fd.sync()
                    file.finishWrite(stream)
                    true
                } catch (_: Exception) {
                    stream?.let { file.failWrite(it) }
                    false
                }
            }
            completion(saved)
        }
    }

    fun load(host: String, userTag: String, characterId: String, groupId: String, chatId: String): String? {
        if (host.isBlank() || chatId.isBlank()) return null
        val key = keyFor(host, userTag, characterId, groupId, chatId)
        val f = File(dir, "$key.json")
        return try {
            synchronized(lock) { AtomicFile(f).readFully().toString(Charsets.UTF_8) }
        } catch (e: Exception) {
            null
        }
    }

    fun stats(): JSONObject {
        val files = dir.listFiles { f -> f.isFile && f.name.endsWith(".json") } ?: emptyArray()
        var last = 0L
        for (f in files) last = maxOf(last, f.lastModified())
        return JSONObject()
            .put("count", files.size)
            .put("last", last)
            .put("bytes", files.sumOf { it.length() })
    }

    fun clear(): Int {
        val files = dir.listFiles() ?: return 0
        var n = 0
        synchronized(lock) {
            for (f in files) {
                if (f.isFile && f.delete()) n++
            }
        }
        return n
    }

    companion object {
        private const val MAX_BYTES = 4 * 1024 * 1024
    }
}