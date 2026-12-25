package com.levi.browser

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Rect
import android.util.LruCache
import org.mozilla.geckoview.GeckoView

/** Main-thread, memory-only thumbnails. Never open a session just to paint a card. */
object PagePreviews {
    private val cache = object : LruCache<String, Bitmap>(12 * 1024 * 1024) {
        override fun sizeOf(key: String, value: Bitmap) = value.allocationByteCount
    }
    fun get(tab: Tab): Bitmap? = if (tab.private) null else cache.get(tab.id)
    fun forget(tab: Tab) {
        tab.previewRevision++
        cache.remove(tab.id)
    }
    private var generation = 0
    fun clear() { generation++; cache.evictAll() }

    fun capture(view: GeckoView, tab: Tab, ready: (Bitmap) -> Unit) {
        val session = tab.session ?: return
        val url = tab.url ?: return
        val revision = tab.previewRevision
        val capturedGeneration = generation
        if (tab.private || tab.failed != null || !Workspaces.web(url) || tab.previewBusy ||
            view.session !== session || !view.isShown || view.width <= 0 || view.height <= 0) return
        tab.previewBusy = true
        try {
            view.capturePixels().accept({ raw ->
                tab.previewBusy = false
                if (raw != null && capturedGeneration == generation && view.session === session && tab.previewRevision == revision && tab.url == url &&
                    tab.session === session && tab in Browser.tabs && tab.failed == null) {
                    val width = minOf(320,raw.width)
                    val height = minOf(raw.height,raw.width * 5 / 4)
                    val mini = Bitmap.createBitmap(width,maxOf(1,height*width/raw.width),Bitmap.Config.RGB_565)
                    Canvas(mini).drawBitmap(raw,Rect(0,0,raw.width,height),
                        Rect(0,0,width,mini.height),Paint(Paint.FILTER_BITMAP_FLAG))
                    cache.put(tab.id,mini)
                    ready(mini)
                }
            }, { tab.previewBusy = false })
        } catch (_: IllegalStateException) {
            // The surface can detach during rotation or a fast Space switch.
            tab.previewBusy = false
        }
    }
}
