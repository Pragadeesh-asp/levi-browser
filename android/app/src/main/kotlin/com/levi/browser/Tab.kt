package com.levi.browser

import android.net.Uri
import org.mozilla.geckoview.AllowOrDeny
import org.mozilla.geckoview.GeckoResult
import org.mozilla.geckoview.GeckoSession
import org.mozilla.geckoview.GeckoSessionSettings
import org.mozilla.geckoview.MediaSession
import org.mozilla.geckoview.WebRequestError
import org.mozilla.geckoview.WebResponse
import org.mozilla.geckoview.WebExtension

/** One tab. It has a page only while it is awake; asleep, it is an address and a saved state. */
class Tab(val id: String, val spaceId: String, val private: Boolean) : GeckoSession.ContentDelegate, GeckoSession.NavigationDelegate, GeckoSession.ProgressDelegate, MediaSession.Delegate, org.mozilla.geckoview.ContentBlocking.Delegate {
    internal var previewRevision = 0
    internal var previewBusy = false
    var blocked = 0
        private set
    internal var trialData: org.json.JSONObject? = null
    override fun onContentBlocked(session: GeckoSession, event: org.mozilla.geckoview.ContentBlocking.BlockEvent) {
        if (session === this.session) blocked++
    }
    var url: String? = null
    var title = ""
    var saved: String? = null
    var usedAt = now()
    var session: GeckoSession? = null; private set
    var pagePort: WebExtension.Port? = null
    var selectedText = ""
    var loading = false; private set
    var progress = 0; private set
    var secure = false; private set
    var canBack = false; private set
    var canForward = false; private set
    var playing = false; private set
    var full = false; private set
    var desktop = false
    var beachCode: String? = null; private set
    var failed: String? = null
        private set(value) { field = value; beachCode = null }
    /** The waiting prompt this tab was opened for. */
    var prompt: String? = null
    var filled = false
    /** The last address that opened as a page, not as a file. */
    private var page: String? = null

    private val agent get() = if (desktop) GeckoSessionSettings.USER_AGENT_MODE_DESKTOP else GeckoSessionSettings.USER_AGENT_MODE_MOBILE
    private val viewport get() = if (desktop) GeckoSessionSettings.VIEWPORT_MODE_DESKTOP else GeckoSessionSettings.VIEWPORT_MODE_MOBILE
    private fun changed() { Browser.screen?.tabChanged(this) }

    val language = PageLanguage(this)
    private fun make(): GeckoSession {
        val next = GeckoSession(GeckoSessionSettings.Builder().contextId(spaceId).usePrivateMode(private).useTrackingProtection(true)
            .userAgentMode(agent).viewportMode(viewport).suspendMediaWhenInactive(false).build())
        session = next
        next.translationsSessionDelegate = language
        next.contentBlockingDelegate = this
        next.contentDelegate = this; next.navigationDelegate = this; next.progressDelegate = this; next.mediaSessionDelegate = this
        next.promptDelegate = Asker; next.permissionDelegate = Asker
        listen()
        return next
    }
    fun listen() = Browser.listenTo(this)

    /** Opens the page if it was asleep. */
    fun wake(): GeckoSession? {
        session?.let { return it }
        val address = url ?: return null
        val state = Browser.savedPage(this)?.let { GeckoSession.SessionState.fromString(it) }
        return make().also { it.open(Browser.runtime); if (state != null && state.size > 0) it.restoreState(state) else it.loadUri(address) }
    }
    fun go(address: String) {
        PagePreviews.forget(this)
        selectedText = ""
        if (Browser.focusBlocked(address)) {
            url = address; failed = "This site is set aside while you focus."; loading = false; progress = 0; changed(); return
        }
        failed = null; url = address; loading = true; progress = 5
        val page = session ?: make().also { it.open(Browser.runtime) }
        page.loadUri(address); changed()
    }
    /** Out of sight: the page stays in memory but stops drawing. */
    fun rest() { session?.setActive(false) }
    fun sleep() { end(); changed() }
    fun end() {
        val page = session ?: return
        Browser.screen?.release(page)
        session = null; pagePort = null; loading = false; playing = false; full = false; canBack = false; canForward = false
        page.close()
    }
    fun showDesktop(on: Boolean) {
        desktop = on
        val page = session ?: return
        page.settings.userAgentMode = agent; page.settings.viewportMode = viewport
        page.reload()
    }

    /* ---------- The page reports ---------- */
    override fun onTitleChange(session: GeckoSession, title: String?) {
        this.title = title.orEmpty()
        Browser.history.firstOrNull { it.spaceId == spaceId && it.url == url }?.title = this.title
        Browser.save(); changed()
    }
    override fun onLocationChange(session: GeckoSession, url: String?, perms: List<GeckoSession.PermissionDelegate.ContentPermission>, hasUserGesture: Boolean) {
        if (url == null || url == "about:blank" && this.url != null) return
        if (this.url != url) PagePreviews.forget(this)
        language.reset()
        this.url = url; page = url; failed = null
        selectedText = ""
        Browser.applySiteLook(this)
        Browser.visited(this, url); changed()
    }
    override fun onCanGoBack(session: GeckoSession, canGoBack: Boolean) { canBack = canGoBack; changed() }
    override fun onCanGoForward(session: GeckoSession, canGoForward: Boolean) { canForward = canGoForward; changed() }
    override fun onPageStart(session: GeckoSession, url: String) {
        if (this.session !== session) return
        if (this.url != url) PagePreviews.forget(this)
        loading = true; progress = 5; changed()
    }
    override fun onFirstContentfulPaint(session: GeckoSession) {
        if (this.session === session) Browser.screen?.schedulePreview(this)
    }
    override fun onPageStop(session: GeckoSession, success: Boolean) {
        if (session !== this.session) return
        loading = false; changed()
        if (success) Browser.screen?.schedulePreview(this) else PagePreviews.forget(this)
    }
    override fun onProgressChange(session: GeckoSession, progress: Int) { this.progress = progress; changed() }
    override fun onSecurityChange(session: GeckoSession, securityInfo: GeckoSession.ProgressDelegate.SecurityInformation) { secure = securityInfo.isSecure; changed() }
    override fun onSessionStateChange(session: GeckoSession, sessionState: GeckoSession.SessionState) { sessionState.toString()?.let { Browser.savePage(this, it) } }
    override fun onFullScreen(session: GeckoSession, fullScreen: Boolean) { full = fullScreen; changed() }
    override fun onCloseRequest(session: GeckoSession) { Browser.close(this) }
    override fun onCrash(session: GeckoSession) = gone()
    override fun onKill(session: GeckoSession) = gone()
    /** Android may take a page's memory away. The open tab comes back at once, others when you open them. */
    private fun gone() { end(); if (Browser.tab === this) Browser.screen?.showTab() else changed() }
    override fun onContextMenu(session: GeckoSession, screenX: Int, screenY: Int, element: GeckoSession.ContentDelegate.ContextElement) { Browser.screen?.pageMenu(this, element) }
    override fun onExternalResponse(session: GeckoSession, response: WebResponse) {
        // The address was a file: the tab goes back to the page it had, or to the start page.
        loading = false; url = page; Browser.save()
        val screen = Browser.screen
        if (Browser.tab === this) screen?.showTab() else changed()
        if (screen != null) screen.download(response) else response.body?.close()
    }

    override fun onLoadRequest(session: GeckoSession, request: GeckoSession.NavigationDelegate.LoadRequest): GeckoResult<AllowOrDeny>? {
        if (Browser.focusBlocked(request.uri)) {
            url = request.uri; failed = "This site is set aside while you focus."; loading = false; changed()
            return GeckoResult.fromValue(AllowOrDeny.DENY)
        }
        val scheme = Uri.parse(request.uri).scheme?.lowercase() ?: return null
        if (scheme in setOf("http", "https", "about", "data", "blob", "moz-extension", "resource", "view-source", "javascript")) return null
        // Another app opens only after a tap, and the person is asked first.
        if (request.hasUserGesture) Browser.screen?.openElsewhere(request.uri)
        return GeckoResult.fromValue(AllowOrDeny.DENY)
    }
    override fun onNewSession(session: GeckoSession, uri: String): GeckoResult<GeckoSession>? {
        val from = this
        val fresh = Tab(newId(), spaceId, private).apply { url = uri; desktop = from.desktop }
        val page = fresh.make()
        Browser.tabs += fresh
        // The engine opens this page itself right after it gets it.
        Browser.main.post { Browser.show(fresh) }
        return GeckoResult.fromValue(page)
    }
    override fun onLoadError(session: GeckoSession, uri: String?, error: WebRequestError): GeckoResult<String>? {
        failed = when (error.code) {
            WebRequestError.ERROR_OFFLINE -> "This phone is offline."
            WebRequestError.ERROR_UNKNOWN_HOST -> "No website has this address."
            WebRequestError.ERROR_NET_TIMEOUT, WebRequestError.ERROR_CONNECTION_REFUSED, WebRequestError.ERROR_NET_RESET, WebRequestError.ERROR_NET_INTERRUPT -> "The website does not answer."
            WebRequestError.ERROR_SECURITY_BAD_CERT, WebRequestError.ERROR_SECURITY_SSL -> "The connection is not safe, so LEVI did not open the page."
            WebRequestError.ERROR_SAFEBROWSING_PHISHING_URI, WebRequestError.ERROR_SAFEBROWSING_MALWARE_URI, WebRequestError.ERROR_SAFEBROWSING_HARMFUL_URI, WebRequestError.ERROR_SAFEBROWSING_UNWANTED_URI -> "This website is reported as dangerous, so LEVI did not open it."
            else -> "The page could not be opened."
        }
        beachCode = when (error.code) {
            WebRequestError.ERROR_OFFLINE -> "OFF"
            WebRequestError.ERROR_UNKNOWN_HOST -> "DNS"
            WebRequestError.ERROR_NET_TIMEOUT -> "408"
            WebRequestError.ERROR_CONNECTION_REFUSED, WebRequestError.ERROR_NET_RESET, WebRequestError.ERROR_NET_INTERRUPT -> "SOS"
            else -> null
        }
        if (uri != null) url = uri
        loading = false; changed(); return null
    }
    override fun onPlay(session: GeckoSession, mediaSession: MediaSession) { playing = true }
    override fun onPause(session: GeckoSession, mediaSession: MediaSession) { playing = false }
    override fun onStop(session: GeckoSession, mediaSession: MediaSession) { playing = false }
    override fun onDeactivated(session: GeckoSession, mediaSession: MediaSession) { playing = false }
}
