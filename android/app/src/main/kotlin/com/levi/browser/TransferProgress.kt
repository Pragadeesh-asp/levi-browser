package com.levi.browser

import java.io.InputStream
import java.io.OutputStream

class TransferProgress(val name: String, val total: Long?, val space: String, val privateTab: String?) {
    companion object {
        val rows = mutableListOf<TransferProgress>()
    }
    @Volatile var received = 0L
    @Volatile var rate = 0L
    @Volatile var sampled = System.nanoTime()
    var result: Boolean? = null

    fun copy(input: InputStream, output: OutputStream) {
        val buffer = ByteArray(65536)
        var previous = 0L
        while (true) {
            val n = input.read(buffer)
            if (n < 0) break
            output.write(buffer,0,n)
            received += n
            val now = System.nanoTime()
            if (now - sampled >= 400_000_000L) {
                rate = ((received-previous)*1e9/(now-sampled)).toLong()
                previous = received
                sampled = now
            }
        }
        check(total == null || received == total) { "Incomplete file" }
    }
}
