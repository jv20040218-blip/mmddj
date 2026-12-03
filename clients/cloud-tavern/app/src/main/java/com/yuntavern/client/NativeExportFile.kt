package com.yuntavern.client

import java.io.File
import java.io.FileOutputStream
import java.util.Base64

/** Chunked local export; only a completed, fsynced file is offered to the picker. */
class NativeExportFile(private val directory: File) {
    private val partial = File(directory, "chat-export.part")
    val ready = File(directory, "chat-export.json")
    private var output: FileOutputStream? = null
    private var expected = 0L
    private var written = 0L

    @Synchronized fun begin(bytes: Long): Boolean {
        abort()
        if (bytes !in 1..512L * 1024 * 1024 || directory.usableSpace < bytes + 16L * 1024 * 1024) return false
        return try {
            output = FileOutputStream(partial)
            expected = bytes
            written = 0
            true
        } catch (_: Exception) { abort(); false }
    }

    @Synchronized fun append(encoded: String): Boolean {
        if (encoded.length > 65536 || output == null) return false
        return try {
            val bytes = Base64.getDecoder().decode(encoded)
            if (written + bytes.size > expected) throw IllegalStateException("export_too_large")
            output!!.write(bytes)
            written += bytes.size
            true
        } catch (_: Exception) { abort(); false }
    }

    @Synchronized fun finish(): Boolean {
        return try {
            if (output == null || written != expected) throw IllegalStateException("export_incomplete")
            output!!.fd.sync()
            output!!.close()
            output = null
            java.nio.file.Files.move(partial.toPath(), ready.toPath(), java.nio.file.StandardCopyOption.REPLACE_EXISTING)
            true
        } catch (_: Exception) { abort(); false }
    }

    @Synchronized fun abort() {
        try { output?.close() } catch (_: Exception) {}
        output = null
        partial.delete()
    }
}
