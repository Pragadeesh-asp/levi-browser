package com.levi.browser

import java.io.ByteArrayOutputStream
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Test

class TransferProgressTest {
    @Test fun handlesKnownAndUnknownSize() {
        val bytes = ByteArray(150123) { it.toByte() }
        for (total in listOf(bytes.size.toLong(),null)) {
            val out = ByteArrayOutputStream()
            val job = TransferProgress("test",total,"test",null)
            job.copy(bytes.inputStream(),out)
            assertEquals(bytes.size.toLong(),job.received)
            assertArrayEquals(bytes,out.toByteArray())
        }
    }

    @Test(expected=IllegalStateException::class) fun rejectsTruncatedBody() {
        TransferProgress("test",100L,"test",null).copy(ByteArray(99).inputStream(),ByteArrayOutputStream())
    }
}
