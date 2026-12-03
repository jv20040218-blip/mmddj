package com.yuntavern.client

import org.json.JSONArray
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

internal object TabletPack {
    data class Chunk(val offset: Long, val bytes: Long, val sha256: String)
    class RangeUnsupported : IOException()

    fun parseRanges(list: JSONArray, total: Long): List<Chunk> {
        if (list.length() !in 1..1024) throw IOException("分块清单无效")
        var offset = 0L
        val chunks = (0 until list.length()).map { index ->
            val item = list.getJSONObject(index)
            val chunk = Chunk(item.getLong("offset"), item.getLong("bytes"), item.getString("sha256"))
            if (chunk.offset != offset || chunk.bytes !in 1L..8L * 1024 * 1024 ||
                chunk.bytes > total - offset || !chunk.sha256.matches(Regex("[0-9a-f]{64}"))) {
                throw IOException("分块地址或校验值无效")
            }
            offset += chunk.bytes
            chunk
        }
        if (offset != total) throw IOException("分块总长度不匹配")
        return chunks
    }

    fun download(
        url: String, total: Long, sha256: String, chunks: List<Chunk>, stage: File, output: File,
        stopped: () -> Boolean, progress: (Long, Long) -> Unit, authorize: (HttpURLConnection) -> Unit
    ) {
        val parts = chunks.map { File(stage, "${it.offset}.chunk") }
        for ((index, chunk) in chunks.withIndex()) {
            if (stopped()) throw InterruptedException()
            val part = parts[index]
            if (part.length() != chunk.bytes || !part.isFile || digest(part) != chunk.sha256) {
                fetchChunk(url, total, chunk, part, stopped, authorize)
            }
            progress(chunk.offset + chunk.bytes, total)
        }
        output.outputStream().use { target ->
            for (part in parts) {
                if (stopped()) throw InterruptedException()
                part.inputStream().use { it.copyTo(target) }
            }
        }
        if (output.length() != total || digest(output) != sha256) throw IOException("剧情包总哈希不符")
    }

    private fun fetchChunk(
        url: String, total: Long, chunk: Chunk, part: File, stopped: () -> Boolean,
        authorize: (HttpURLConnection) -> Unit
    ) {
        val end = chunk.offset + chunk.bytes - 1
        val connection = URL(url).openConnection() as HttpURLConnection
        val temp = File(part.parentFile, part.name + ".tmp")
        try {
            connection.instanceFollowRedirects = false
            connection.connectTimeout = 10000
            connection.readTimeout = 20000
            connection.setRequestProperty("Accept-Encoding", "identity")
            connection.setRequestProperty("Range", "bytes=${chunk.offset}-$end")
            authorize(connection)
            val status = connection.responseCode
            if (status == HttpURLConnection.HTTP_OK) throw RangeUnsupported()
            if (status != HttpURLConnection.HTTP_PARTIAL ||
                connection.getHeaderField("Content-Range") != "bytes ${chunk.offset}-$end/$total" ||
                connection.contentEncoding?.equals("identity", true) == false) {
                throw IOException("服务器分块返回无效（HTTP $status）")
            }
            connection.inputStream.use { input ->
                temp.outputStream().use { out ->
                    val buffer = ByteArray(32768)
                    var written = 0L
                    while (true) {
                        if (stopped()) throw InterruptedException()
                        val size = input.read(buffer)
                        if (size < 0) break
                        written += size
                        if (written > chunk.bytes) throw IOException("分块超出预期长度")
                        out.write(buffer, 0, size)
                    }
                    if (written != chunk.bytes) throw IOException("分块下载不完整")
                }
            }
            if (digest(temp) != chunk.sha256 || !temp.renameTo(part)) {
                throw IOException("分块校验或保存失败")
            }
        } finally {
            connection.disconnect()
            temp.delete()
        }
    }

    private fun digest(file: File): String {
        val sha = MessageDigest.getInstance("SHA-256")
        file.inputStream().use { input ->
            val bytes = ByteArray(32768)
            while (true) {
                val n = input.read(bytes)
                if (n < 0) break
                sha.update(bytes, 0, n)
            }
        }
        return sha.digest().joinToString("") { "%02x".format(it) }
    }
}
