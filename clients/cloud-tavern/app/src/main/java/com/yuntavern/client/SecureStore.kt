package com.yuntavern.client

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

class SecureStore(context: Context) {

    private val prefs = context.getSharedPreferences("secure", Context.MODE_PRIVATE)
    private val alias = "yt_login_key"

    private fun key(): SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        val entry = ks.getEntry(alias, null)
        if (entry is KeyStore.SecretKeyEntry) return entry.secretKey
        val gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        gen.init(
            KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .build()
        )
        return gen.generateKey()
    }

    fun save(user: String, pass: String) {
        try {
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.ENCRYPT_MODE, key())
            val body = cipher.iv + cipher.doFinal((user + "\u0000" + pass).toByteArray(Charsets.UTF_8))
            prefs.edit().putString("cred", Base64.encodeToString(body, Base64.NO_WRAP)).apply()
        } catch (e: Exception) {
        }
    }

    fun load(): Pair<String, String>? {
        val stored = prefs.getString("cred", null) ?: return null
        return try {
            val all = Base64.decode(stored, Base64.NO_WRAP)
            val iv = all.copyOfRange(0, 12)
            val body = all.copyOfRange(12, all.size)
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, iv))
            val plain = String(cipher.doFinal(body), Charsets.UTF_8)
            val i = plain.indexOf('\u0000')
            if (i < 0) null else plain.substring(0, i) to plain.substring(i + 1)
        } catch (e: Exception) {
            null
        }
    }

    fun has(): Boolean = prefs.contains("cred")

    fun clear() {
        prefs.edit().remove("cred").apply()
    }
}