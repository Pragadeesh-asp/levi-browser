package com.levi.browser

import org.mozilla.geckoview.GeckoSession
import org.mozilla.geckoview.TranslationsController.SessionTranslation

class PageLanguage(private val tab: Tab) : SessionTranslation.Delegate {
    companion object {
        private val prefs get() = Browser.app.getSharedPreferences("language",0)
        var offer: Boolean
            get() = prefs.getBoolean("offer",true)
            set(value) { prefs.edit().putBoolean("offer",value).apply() }
    }
    private var request = 0
    private var pending = false
    private var source = ""
    private var asked = false
    var translated = false
        private set
    fun reset() { request++; pending=false; source=""; asked=false; translated=false }

    override fun onTranslationStateChange(session: GeckoSession, state: SessionTranslation.TranslationState?) {
        if (state == null) return
        if (session !== tab.session) return
        val lang = state.detectedLanguages?.docLangTag?.substringBefore('-')?.lowercase()
        if (!lang.isNullOrBlank() && lang != "und") source=lang
        if (state.hasVisibleChange == true && state.error == null && state.requestedTranslationPair != null) {
            pending=false
            translated=true
        }
        if (pending && state.error != null) {
            pending=false
            if (Browser.tab === tab) web()
        }
        if (!translated && !asked && offer && source.isNotBlank() && source != "en" && Browser.tab === tab && Browser.screen?.hasWindowFocus()==true &&
            Browser.screen?.panels?.layer?.visibility == android.view.View.GONE) {
            ask()
        }
    }

    fun web() {
        val screen = Browser.screen ?: return
        val address = tab.url?.substringBefore('#') ?: return
        val uri = android.net.Uri.parse(address)
        if (uri.userInfo != null || uri.scheme !in listOf("http","https") || uri.host == null) return
        screen.confirm("Use Google Translate?", "Only use this for public pages. Google will receive the full address on ${uri.host}, including query parameters. Opens in a new tab.", "Translate") {
            if (Browser.tab === tab && tab.url?.substringBefore('#') == address) {
                Browser.open("https://translate.google.com/translate?sl=auto&tl=en&u=" + android.net.Uri.encode(address),private=tab.private)
            }
        }
    }

    fun ask() {
        val screen = Browser.screen ?: return
        val session = tab.session ?: return
        val engine = session.sessionTranslation ?: return web()
        val url = tab.url
        val from = source
        if (translated) {
            engine.restoreOriginalPage().accept({
                if (session === tab.session && tab.url == url) translated=false
            }, { screen.say("Could not restore this page. Reload to see the original.") })
            return
        }
        if (from.isEmpty() || from == "en") return web()
        asked=true
        screen.confirm("Translate to English?", "GeckoView detected ${java.util.Locale.forLanguageTag(from).getDisplayLanguage(java.util.Locale.ENGLISH)}. It may download a language model to translate on this device.", "Translate") {
            if (Browser.tab !== tab || session !== tab.session || tab.url != url) return@confirm
            val ticket = ++request
            pending = true
            screen.say("Translating on this device…")
            fun fallback() {
                if (ticket != request || !pending) return
                pending=false
                if (Browser.screen === screen && screen.hasWindowFocus() && Browser.tab === tab && session === tab.session && tab.url == url &&
                    screen.panels.layer.visibility == android.view.View.GONE) web()
            }
            // A first translation may still be fetching its model. Keep watching for visible changes.
            Browser.main.postDelayed({
                if (ticket == request && pending && session === tab.session && Browser.tab === tab)
                    Browser.screen?.say("Still translating. Tools also offers Google Translate for public pages.")
            }, 20000L)
            engine.translate(from,"en",SessionTranslation.TranslationOptions.Builder().downloadModel(true).build())
                .accept({}, { fallback() })
        }
    }
}
