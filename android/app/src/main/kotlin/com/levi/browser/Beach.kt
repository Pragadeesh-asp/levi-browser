package com.levi.browser

import android.util.Base64
import org.mozilla.geckoview.AllowOrDeny
import org.mozilla.geckoview.GeckoResult
import org.mozilla.geckoview.GeckoSession
import org.mozilla.geckoview.GeckoSessionSettings
import org.mozilla.geckoview.GeckoView

/** Only the bundled document is allowed to load. Never pass a website or its URL to this view. */
internal fun MainActivity.beachView(tab: Tab, code: String): GeckoView {
    val html = assets.open("beach.html").bufferedReader().use { it.readText() }
        .replace("__CODE__", code).replace("__PAUSED__", (!Browser.motion).toString())
    val local = "data:text/html;charset=utf-8;base64," + Base64.encodeToString(html.toByteArray(), Base64.NO_WRAP)
    val surface = GeckoView(this)
    val page = GeckoSession(GeckoSessionSettings.Builder().usePrivateMode(true).build())
    page.navigationDelegate = object : GeckoSession.NavigationDelegate {
        override fun onLoadRequest(session: GeckoSession, request: GeckoSession.NavigationDelegate.LoadRequest): GeckoResult<AllowOrDeny>? {
            if (request.uri == local) return null
            if (request.hasUserGesture) surface.post {
                if (surface.isAttachedToWindow && Browser.tab === tab && tab.beachCode == code) {
                    when (request.uri) {
                        "https://beach.invalid/retry" -> tab.url?.let(tab::go)
                        "https://beach.invalid/home" -> Browser.open(null, private = tab.private)
                    }
                }
            }
            return GeckoResult.fromValue(AllowOrDeny.DENY)
        }
    }
    page.open(Browser.runtime)
    try {
        surface.setSession(page)
        page.loadUri(local)
        return surface
    } catch (failure: Exception) {
        if (surface.session != null) surface.releaseSession()
        page.close()
        throw failure
    }
}
