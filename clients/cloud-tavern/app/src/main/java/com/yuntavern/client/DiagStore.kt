package com.yuntavern.client

import android.content.Context
import android.net.Uri
import org.json.JSONObject
import java.io.File
import java.util.concurrent.Executors

class DiagStore(private val context: Context) {

    private val dir = File(context.filesDir, "diag").apply { mkdirs() }
    private val current = File(dir, "events.jsonl")
    private val previous = File(dir, "events.1.jsonl")
    private val io = Executors.newSingleThreadExecutor()
    private val lock = Any()

    fun log(event: JSONObject) {
        val line = JSONObject()
            .put("ts", System.currentTimeMillis())
            .put("src", "native")
            .put("ev", event)
            .toString()
        append(line)
    }

    fun logJs(payload: String) {
        append("{\"ts\":" + System.currentTimeMillis() + ",\"src\":\"js\",\"ev\":" + payload + "}")
    }

    private fun append(line: String) {
        io.execute {
            synchronized(lock) {
                try {
                    if (current.exists() && current.length() > 4L * 1024 * 1024) {
                        if (previous.exists()) previous.delete()
                        current.renameTo(previous)
                    }
                    current.appendText(line)
                    current.appendText("\n")
                } catch (_: Exception) {
                }
            }
        }
    }

    fun exportTo(uri: Uri, header: String, done: (Boolean) -> Unit) {
        io.execute {
            val ok = try {
                val out = context.contentResolver.openOutputStream(uri)
                if (out == null) {
                    false
                } else {
                    out.use { stream ->
                        stream.write(header.toByteArray(Charsets.UTF_8))
                        for (f in listOf(previous, current)) {
                            if (f.exists()) f.inputStream().use { it.copyTo(stream) }
                        }
                        stream.write("\n".toByteArray(Charsets.UTF_8))
                        stream.flush()
                    }
                    true
                }
            } catch (_: Exception) {
                false
            }
            done(ok)
        }
    }
}