package com.yuntavern.client

import android.util.JsonReader
import android.util.JsonWriter
import android.util.JsonToken
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.InputStream
import java.io.IOException
import java.math.BigDecimal
import java.security.MessageDigest
import java.util.Properties
import java.util.concurrent.ConcurrentHashMap
import java.util.zip.GZIPInputStream
import java.util.zip.GZIPOutputStream

/** Verified game resources only. Chat and memory storage use separate directories. */
class StoryTextStore(private val root: File) {
    private data class Record(val url: String, val sha: String, val version: String, val count: Int)
    private val records = ConcurrentHashMap<String, Record>()
    private val hashPattern = Regex("[0-9a-f]{64}")

    init { root.mkdirs() }

    fun restore() {
        for (folder in root.listFiles().orEmpty()) {
            if (!folder.isDirectory || !hashPattern.matches(folder.name)) continue
            try {
                val props = Properties().apply { File(folder, "ready.properties").inputStream().use { load(it) } }
                val record = Record(props.getProperty("url"), folder.name, props.getProperty("version"), props.getProperty("count").toInt())
                val index = File(folder, "index.json.gz")
                if (sha(index) != props.getProperty("index_sha256")) continue
                val texts = folder.listFiles { file -> file.name.endsWith(".txt") }.orEmpty()
                if (texts.size != record.count) continue
                if (texts.any { sha(it) != it.name.removeSuffix(".txt") }) continue
                records[record.url] = record
            } catch (_: Exception) { /* A partial generation is never offered to the card. */ }
        }
    }

    @Synchronized fun prepare(url: String, packedSha: String, input: InputStream, stopped: () -> Boolean = { false }) {
        if (!hashPattern.matches(packedSha)) throw IOException("invalid_pack_hash")
        if (records[url]?.sha == packedSha) { input.close(); return }
        val stage = File(root, "$packedSha.partial")
        removeOwned(stage)
        stage.mkdirs()
        var version = ""
        var count = 0
        try {
            JsonReader(GZIPInputStream(input).reader(Charsets.UTF_8).buffered()).use { reader ->
                val output = FileOutputStream(File(stage, "index.json.gz"))
                JsonWriter(GZIPOutputStream(output).writer(Charsets.UTF_8).buffered()).use { writer ->
                    reader.beginObject(); writer.beginObject()
                    while (reader.hasNext()) {
                        if (stopped()) throw InterruptedException()
                        val name = reader.nextName(); writer.name(name)
                        when (name) {
                            "data_version" -> { version = reader.nextString(); writer.value(version) }
                            "corpus" -> {
                                reader.beginObject(); writer.beginObject()
                                while (reader.hasNext()) {
                                    val key = reader.nextName(); writer.name(key)
                                    if (key != "texts") { copy(reader, writer); continue }
                                    reader.beginObject(); writer.beginObject()
                                    while (reader.hasNext()) {
                                        if (stopped()) throw InterruptedException()
                                        val textHash = reader.nextName()
                                        if (!hashPattern.matches(textHash)) throw IOException("invalid_text_hash")
                                        val text = reader.nextString().toByteArray(Charsets.UTF_8)
                                        if (digest(text) != textHash) throw IOException("text_hash_mismatch")
                                        File(stage, "$textHash.txt").outputStream().use { it.write(text) }
                                        writer.name(textHash).value("")
                                        count++
                                    }
                                    reader.endObject(); writer.endObject()
                                }
                                reader.endObject(); writer.endObject()
                            }
                            else -> copy(reader, writer)
                        }
                    }
                    reader.endObject(); writer.endObject()
                }
            }
            if (version.isBlank() || count == 0) throw IOException("story_index_incomplete")
            val props = Properties().apply {
                setProperty("url", url); setProperty("version", version); setProperty("count", count.toString())
                setProperty("index_sha256", sha(File(stage, "index.json.gz")))
            }
            FileOutputStream(File(stage, "ready.properties")).use { props.store(it, "verified game text index"); it.fd.sync() }
            val destination = File(root, packedSha)
            removeOwned(destination)
            if (!stage.renameTo(destination)) throw IOException("story_index_commit_failed")
            records[url] = Record(url, packedSha, version, count)
        } finally { input.close(); removeOwned(stage) }
    }

    fun indexHash(url: String, version: String): String = records[url]?.takeIf { it.version == version }?.sha ?: ""

    fun openIndex(packSha: String): InputStream? {
        if (!hashPattern.matches(packSha) || records.values.none { it.sha == packSha }) return null
        return GZIPInputStream(File(root, "$packSha/index.json.gz").inputStream())
    }

    fun readText(packSha: String, textSha: String): String {
        if (!hashPattern.matches(packSha) || !hashPattern.matches(textSha) || records.values.none { it.sha == packSha }) throw IOException("story_text_not_ready")
        val bytes = File(root, "$packSha/$textSha.txt").readBytes()
        if (digest(bytes) != textSha) throw IOException("story_text_corrupted")
        return bytes.toString(Charsets.UTF_8)
    }

    @Synchronized fun clear() {
        records.clear()
        root.listFiles().orEmpty().forEach { removeOwned(it) }
    }

    private fun removeOwned(folder: File) {
        require(folder.canonicalFile.parentFile == root.canonicalFile)
        require(folder.name.matches(Regex("[0-9a-f]{64}(\\.partial)?")))
        if (folder.exists()) folder.deleteRecursively()
    }

    private fun copy(reader: JsonReader, writer: JsonWriter) {
        when (reader.peek()) {
            JsonToken.BEGIN_OBJECT -> {
                reader.beginObject(); writer.beginObject()
                while (reader.hasNext()) { writer.name(reader.nextName()); copy(reader, writer) }
                reader.endObject(); writer.endObject()
            }
            JsonToken.BEGIN_ARRAY -> {
                reader.beginArray(); writer.beginArray()
                while (reader.hasNext()) copy(reader, writer)
                reader.endArray(); writer.endArray()
            }
            JsonToken.STRING -> writer.value(reader.nextString())
            JsonToken.NUMBER -> writer.value(BigDecimal(reader.nextString()))
            JsonToken.BOOLEAN -> writer.value(reader.nextBoolean())
            JsonToken.NULL -> { reader.nextNull(); writer.nullValue() }
            else -> throw IOException("invalid_story_json")
        }
    }

    private fun digest(bytes: ByteArray): String = MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }
    private fun sha(file: File): String {
        val hash = MessageDigest.getInstance("SHA-256")
        file.inputStream().use { input ->
            val buffer = ByteArray(32768)
            while (true) { val count = input.read(buffer); if (count < 0) break; hash.update(buffer, 0, count) }
        }
        return hash.digest().joinToString("") { "%02x".format(it) }
    }
}
