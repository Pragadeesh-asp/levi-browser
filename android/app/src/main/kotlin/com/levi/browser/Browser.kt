package com.levi.browser

import android.app.ActivityManager
import android.app.Application
import android.content.ComponentCallbacks2
import android.content.Context
import android.os.Handler
import android.os.Looper
import android.net.Uri
import android.util.AtomicFile
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import org.mozilla.geckoview.ContentBlocking
import org.mozilla.geckoview.GeckoResult
import org.mozilla.geckoview.GeckoRuntime
import org.mozilla.geckoview.GeckoRuntimeSettings
import org.mozilla.geckoview.WebExtension
import org.mozilla.geckoview.WebExtensionController
import java.io.File
import java.util.concurrent.Executors

class App : Application() {
    // The page engine starts more processes with this same class, so nothing starts here.
    override fun onTrimMemory(level: Int) {
        super.onTrimMemory(level)
        @Suppress("DEPRECATION")
        if (Browser.started && (level == ComponentCallbacks2.TRIM_MEMORY_RUNNING_CRITICAL || level >= ComponentCallbacks2.TRIM_MEMORY_MODERATE)) { PagePreviews.clear(); Browser.sleepOthers(0) }
    }
}

class Space(val id: String, var name: String, var color: Int)
class Bookmark(val spaceId: String, val url: String, val title: String, var slot: Int = -1)
class Visit(val spaceId: String, val url: String, var title: String, var at: Long)

val searches = listOf(
    "Google" to "https://www.google.com/search?q={query}",
    "DuckDuckGo" to "https://duckduckgo.com/?q={query}",
    "Brave" to "https://search.brave.com/search?q={query}",
    "Bing" to "https://www.bing.com/search?q={query}",
)
val spaceColors = listOf(0xFF6ED3C5, 0xFFFF7A6B, 0xFFB7A6FF, 0xFFFFD84D, 0xFF8CC4FF, 0xFFF7A8C8, 0xFFA6E36E, 0xFFFFB067).map { it.toInt() }

/** Everything that outlives one screen: the Spaces, their tabs, and the page engine. */
object Browser {
    const val CLAUDE = BuildConfig.CLAUDE
    private const val BLOCKER = "uBlock0@raymondhill.net"
    private const val BLOCKER_FILE = "https://addons.mozilla.org/firefox/downloads/latest/ublock-origin/latest.xpi"

    lateinit var app: Context private set
    lateinit var runtime: GeckoRuntime private set
    var started = false; private set
    var screen: MainActivity? = null

    val spaces = ArrayList<Space>()
    val tabs = ArrayList<Tab>()
    val bookmarks = ArrayList<Bookmark>()
    val history = ArrayList<Visit>()
    var space = ""
    var skinId = "b"
    var motion = true
    var splitId: String? = null
        private set
    var focusUntil = 0L
        private set
    val focusSites = ArrayList<String>()
    private val siteLooks = HashMap<String, String>()
    var breakEvery = 0
        private set
    private val current = HashMap<String, String>()
    var prompts = PromptList(); private set
    var limits = Limits(); private set

    var search = searches[0].second
    var watchLimits = true
    var autoNext = false
    var awake = 4
    var workspaces = Workspaces()
        private set
    var blockerOffered = false
    var blocker: WebExtension? = null; private set
    var blockerBusy = false; private set

    private var helper: WebExtension? = null
    private var memoryPort: WebExtension.Port? = null
    private var memoryWaiting = ArrayList<(List<EngineProcess>?) -> Unit>()
    val main = Handler(Looper.getMainLooper())
    private val disk = Executors.newSingleThreadExecutor()
    private val folder get() = File(app.filesDir, "levi")
    private val tabFolder get() = File(folder, "tabs")
    private val temporaryFocusAllowances = HashMap<String, Long>()
    private var activeBreakMillis = 0L

    fun start(context: Context) {
        if (started) return
        app = context.applicationContext
        val memory = ActivityManager.MemoryInfo().also { app.getSystemService(ActivityManager::class.java).getMemoryInfo(it) }.totalMem
        awake = if (memory < 3L shl 30) 2 else if (memory < 5L shl 30) 4 else 8
        tabFolder.mkdirs()
        load()
        runtime = GeckoRuntime.create(app, GeckoRuntimeSettings.Builder()
            .contentBlocking(ContentBlocking.Settings.Builder()
                .enhancedTrackingProtectionLevel(ContentBlocking.EtpLevel.DEFAULT)
                .antiTracking(ContentBlocking.AntiTracking.DEFAULT)
                .cookieBehavior(ContentBlocking.CookieBehavior.ACCEPT_FIRST_PARTY_AND_ISOLATE_OTHERS)
                .safeBrowsing(ContentBlocking.SafeBrowsing.DEFAULT).build())
            .globalPrivacyControlEnabled(true)
            .lowMemoryDetection(true)
            .aboutConfigEnabled(false)
            .remoteDebuggingEnabled(BuildConfig.DEBUG)
            .consoleOutput(BuildConfig.DEBUG)
            .preferredColorScheme(GeckoRuntimeSettings.COLOR_SCHEME_SYSTEM)
            .build())
        started = true
        setUpExtensions()
        main.post(object : Runnable { override fun run() {
            endLimits()
            if (screen?.visible == true && breakEvery > 0 && tab?.private != true) {
                activeBreakMillis += 20_000
                if (activeBreakMillis >= breakEvery * 60_000L) { activeBreakMillis = 0; screen?.breakReminder() }
            }
            if (focusUntil > 0 && focusUntil <= now()) { focusUntil = 0; save(); screen?.refresh() }
            temporaryFocusAllowances.entries.removeAll { it.value <= now() }
            main.postDelayed(this, 20_000)
        } })
    }

    /* ---------- Saving ---------- */
    private fun read(name: String): JSONObject? = runCatching { JSONObject(String(AtomicFile(File(folder, name)).readFully())) }.getOrNull()
    private fun write(file: File, text: String) = disk.execute {
        val target = AtomicFile(file)
        runCatching {
            val out = target.startWrite()
            try { out.write(text.toByteArray()); target.finishWrite(out) } catch (error: Exception) { target.failWrite(out); throw error }
        }.onFailure { Log.e("LEVI", "save", it) }
    }
    private fun tabFile(tab: Tab) = File(tabFolder, "${tab.id}.txt")
    private fun load() {
        val state = read("state.json")
        spaces += state?.optJSONArray("spaces").rows { row -> row.text("id")?.let { Space(it, row.optString("name", "Space"), row.optInt("color", spaceColors[0])) } }
        if (spaces.isEmpty()) spaces += Space("main", "Main", spaceColors[0])
        workspaces = Workspaces(state?.optJSONObject("workspaces") ?: JSONObject())
        val known = spaces.map { it.id }.toSet()
        tabs += state?.optJSONArray("tabs").rows { row ->
            val id = row.text("id"); val where = row.text("space")
            if (id == null || where == null || where !in known) null
            else Tab(id, where, false).apply { url = row.text("url"); title = row.optString("title"); usedAt = row.optLong("used") }
        }
        state?.optJSONObject("current")?.let { row -> for (key in row.keys()) current[key] = row.optString(key) }
        bookmarks += state?.optJSONArray("bookmarks").rows { Bookmark(it.optString("space"), it.optString("url"), it.optString("title"), it.optInt("slot",-1)) }
        history += read("history.json")?.optJSONArray("visits").rows { Visit(it.optString("space"), it.optString("url"), it.optString("title"), it.optLong("at")) }
        space = state?.text("space")?.takeIf { it in known } ?: spaces[0].id
        state?.optJSONObject("settings")?.let {
            it.optString("search").let { url -> if (searches.any { known -> known.second == url }) search = url }
            watchLimits = it.optBoolean("watchLimits", true); autoNext = it.optBoolean("autoNext", false); blockerOffered = it.optBoolean("blockerOffered", false)
            skinId = it.optString("skin", "b").takeIf { id -> leviSkins.any { skin -> skin.id == id } } ?: "b"
            motion = it.optBoolean("motion", true)
            splitId = it.optString("split", "").takeIf(String::isNotBlank)
            focusUntil = it.optLong("focusUntil", 0)
            it.optJSONArray("focusSites")?.let { sites -> for (index in 0 until sites.length()) sites.optString(index).takeIf(String::isNotBlank)?.let(focusSites::add) }
            breakEvery = it.optInt("breakEvery", 0).takeIf { minutes -> minutes in listOf(0, 25, 50, 90) } ?: 0
            it.optJSONObject("siteLooks")?.let { looks -> for (key in looks.keys()) looks.optString(key).takeIf { look -> look in setOf("a", "b", "c") }?.let { look -> siteLooks[key] = look } }
        }
        prompts = PromptList.from(read("prompts.json")).apply { wakeAll() }
        limits = Limits.from(read("usage-limits.json"))
        tabFolder.listFiles()?.filter { file -> tabs.none { file.name.startsWith(it.id) } }?.forEach { it.delete() }
    }
    private val saveNow = Runnable {
        write(File(folder, "state.json"), JSONObject()
            .put("schema", 1).put("space", space).put("workspaces", workspaces.data)
            .put("spaces", JSONArray(spaces.map { JSONObject().put("id", it.id).put("name", it.name).put("color", it.color) }))
            .put("tabs", JSONArray(tabs.filter { !it.private }.map { JSONObject().put("id", it.id).put("space", it.spaceId).put("url", it.url ?: JSONObject.NULL).put("title", it.title).put("used", it.usedAt) }))
            .put("current", JSONObject(current.toMap<String, Any>()))
            .put("bookmarks", JSONArray(bookmarks.map { JSONObject().put("slot",it.slot).put("space", it.spaceId).put("url", it.url).put("title", it.title) }))
            .put("settings", JSONObject().put("search", search).put("watchLimits", watchLimits).put("autoNext", autoNext).put("blockerOffered", blockerOffered).put("skin", skinId).put("motion", motion).put("split", splitId ?: "").put("focusUntil", focusUntil).put("focusSites", JSONArray(focusSites)).put("breakEvery", breakEvery).put("siteLooks", JSONObject(siteLooks as Map<*, *>)))
            .toString())
        write(File(folder, "history.json"), JSONObject().put("visits", JSONArray(history.map { JSONObject().put("space", it.spaceId).put("url", it.url).put("title", it.title).put("at", it.at) })).toString())
    }
    fun save() { main.removeCallbacks(saveNow); main.postDelayed(saveNow, 800) }
    fun saveAtOnce() { main.removeCallbacks(saveNow); saveNow.run() }
    fun savePage(tab: Tab, state: String) { tab.saved = state; if (!tab.private) write(tabFile(tab), state) }
    fun savedPage(tab: Tab): String? = tab.saved ?: if (tab.private) null else runCatching { String(AtomicFile(tabFile(tab)).readFully()) }.getOrNull()
    private fun forgetPage(tab: Tab) { if (!tab.private) disk.execute { AtomicFile(tabFile(tab)).delete() } }

    /* ---------- Spaces and tabs ---------- */
    val here get() = spaces.firstOrNull { it.id == space } ?: spaces[0]
    val tab get() = tabs.firstOrNull { it.id == current[space] && it.spaceId == space }
    val splitTab get() = tabs.firstOrNull { it.id == splitId && it.spaceId == space && it !== tab }
    fun tabsOf(id: String) = tabs.filter { it.spaceId == id }
    fun spaceName(id: String?) = spaces.firstOrNull { it.id == id }?.name

    fun ensureTab() { if (tab == null) tabsOf(space).maxByOrNull { it.usedAt }?.let(::show) ?: open(null) }
    fun open(url: String?, spaceId: String = space, private: Boolean = false, show: Boolean = true): Tab {
        // A link fills the empty tab that is open, as on the desktop.
        val empty = tab?.takeIf { url != null && show && it.url == null && it.spaceId == spaceId && it.private == private }
        if (empty != null) { empty.go(url!!); show(empty); return empty }
        val fresh = Tab(newId(), spaceId, private)
        tabs += fresh
        if (url != null) fresh.go(url)
        if (show) show(fresh)
        save(); return fresh
    }
    private fun gate(id: String, proceed: () -> Unit): Boolean {
        val activity = screen
        if (activity == null) return id != space && app.getSharedPreferences("device-lock",Context.MODE_PRIVATE).getBoolean("space.$id",false)
        if (!activity.needsCheck(id)) return false
        activity.withCredential(id, proceed)
        return true
    }
    fun openAssigned(url: String, id: String, foreground: Boolean = true) {
        if (!gate(id) { openAssigned(url,id,foreground) }) open(url,id,false,foreground)
    }
    fun show(next: Tab) {
        if (gate(next.spaceId) { if (next in tabs) show(next) }) return
        val before = tab
        if (splitId != null) {
            if (next.id == splitId) splitId = before?.id
            else if (next.id != before?.id) splitId = null
        }
        space = next.spaceId; current[space] = next.id; next.usedAt = now()
        if (before !== next) before?.rest()
        trimTabs()
        save(); screen?.showTab()
    }
    fun splitWith(other: Tab?) {
        val active = tab ?: return
        if (other == null) { splitId = null }
        else {
            require(other !== active && other.spaceId == active.spaceId && other.private == active.private) { "Choose another tab in this Space with the same privacy mode." }
            splitId = other.id
        }
        save(); screen?.showTab()
    }
    fun swapSplit() {
        val other = splitTab ?: return
        val active = tab ?: return
        splitId = active.id; current[space] = other.id; save(); screen?.showTab()
    }
    fun setFocus(minutes: Int) { focusUntil = if (minutes <= 0) 0 else now() + minutes * 60; save(); screen?.refresh() }
    fun setBreakReminder(minutes: Int) { breakEvery = minutes.takeIf { it in listOf(0, 25, 50, 90) } ?: 0; activeBreakMillis = 0; save() }
    fun focusBlocked(address: String): Boolean {
        if (focusUntil <= now()) return false
        val host = Uri.parse(address).host?.lowercase()?.removePrefix("www.") ?: return false
        if ((temporaryFocusAllowances[host] ?: 0) > now()) return false
        return focusSites.any { host == it || host.endsWith(".$it") }
    }
    fun allowFocusFor(address: String) { Uri.parse(address).host?.lowercase()?.removePrefix("www.")?.let { temporaryFocusAllowances[it] = now() + 300 } }
    fun normalizeFocusSite(raw: String): String? {
        val value = raw.trim().lowercase().removePrefix("https://").removePrefix("http://").removePrefix("www.").substringBefore('/').substringBefore(':').trimEnd('.')
        return value.takeIf { it.contains('.') && it.length <= 253 && it.split('.').all { part -> part.isNotEmpty() && part.length <= 63 && part.matches(Regex("[a-z0-9](?:[a-z0-9-]*[a-z0-9])?")) } }
    }
    private fun lookKey(address: String?): String? = address?.let { Uri.parse(it).host?.lowercase()?.removePrefix("www.") }
    fun siteLook(tab: Tab) = lookKey(tab.url)?.let(siteLooks::get)
    fun applySiteLook(tab: Tab) { tab.pagePort?.let { port -> runCatching { port.postMessage(JSONObject().put("type", "set-look").put("look", siteLook(tab).orEmpty())) } } }
    fun setSiteLook(tab: Tab, look: String?) {
        val host = lookKey(tab.url) ?: return
        if (look == null) siteLooks.remove(host) else if (look in setOf("a", "b", "c")) siteLooks[host] = look else return
        save(); applySiteLook(tab)
    }
    fun destination(url: String): String? {
        val host = Workspaces.host(url) ?: return null
        return spaces.firstOrNull { host in workspaces.sites(it.id) }?.id
    }
    fun switch(id: String) {
        if (gate(id) { switch(id) }) return
        if (id == space) return
        tab?.rest(); space = id
        tab?.let(::show) ?: ensureTab()
    }
    fun close(gone: Tab) {
        val at = tabsOf(gone.spaceId).indexOf(gone); val shown = gone === tab
        if (at < 0) return
        TransferProgress.rows.removeAll { it.privateTab == gone.id }
        PagePreviews.forget(gone)
        gone.end(); tabs.remove(gone); forgetPage(gone)
        val closesSplit = splitId == gone.id || shown && splitId != null
        if (closesSplit) splitId = null
        gone.prompt?.let { back(it) }
        if (current[gone.spaceId] == gone.id) current.remove(gone.spaceId)
        if (shown) tabsOf(space).let { left -> if (left.isEmpty()) open(null) else show(left[(at - 1).coerceIn(0, left.lastIndex)]) }
        save()
        if (closesSplit && !shown) screen?.showTab()
    }
    /** Lets every tab sleep but the open one and the last few. A sleeping tab uses no memory and comes back as it was. */
    fun trimTabs() {
        val cap = workspaces.limit(space)
        if (cap == 0) sleepOthers(awake) else {
            val recent = tabsOf(space).filter { it !== tab && it !== splitTab && it.session != null && !it.playing && it.prompt == null }
            recent.sortedByDescending { it.usedAt }.drop(cap - 1).forEach { it.sleep() }
            sleepOthers(maxOf(awake, cap - 1))
        }
    }
    fun sleepOthers(keep: Int): Int {
        val ready = tabs.filter { it !== tab && it !== splitTab && it.session != null && !it.playing && it.prompt == null }.sortedByDescending { it.usedAt }
        return ready.drop(keep).onEach { it.sleep() }.size
    }
    fun addSpace(name: String): Space = Space(newId(), name.trim().take(40).ifEmpty { "Space" }, spaceColors[spaces.size % spaceColors.size]).also { spaces += it; save() }
    /** Deletes a Space with its tabs, sign-ins and bookmarks. */
    fun deleteSpace(gone: Space) {
        if (spaces.size < 2) return
        tabsOf(gone.id).forEach { PagePreviews.forget(it); it.end(); tabs.remove(it); forgetPage(it); it.prompt?.let(::back) }
        workspaces.data.remove(gone.id)
        spaces.remove(gone); current.remove(gone.id)
        TransferProgress.rows.removeAll { it.space == gone.id }
        bookmarks.removeAll { it.spaceId == gone.id }; history.removeAll { it.spaceId == gone.id }
        prompts.rows.filter { it.spaceId == gone.id }.forEach { prompts.edit(it.id, it.text, null) }
        limits.forget(gone.id); queueChanged()
        runtime.storageController.clearDataForSessionContext(gone.id)
        if (space == gone.id) { space = spaces[0].id; tab?.let(::show) ?: ensureTab() }
        save()
    }
    /** Signs a Space out everywhere and deletes what websites stored in it. */
    fun clearSpace(id: String) {
        tabsOf(id).forEach { PagePreviews.forget(it); it.sleep() }
        runtime.storageController.clearDataForSessionContext(id)
        if (id == space) screen?.showTab()
    }

    fun visited(tab: Tab, url: String) {
        if (tab.private || !url.startsWith("http")) return
        history.removeAll { it.spaceId == tab.spaceId && it.url == url }
        history.add(0, Visit(tab.spaceId, url, tab.title, now()))
        while (history.size > 2000) history.removeAt(history.lastIndex)
        save()
    }
    fun bookmarked(url: String?) = bookmarks.firstOrNull { it.spaceId == space && it.url == url }
    fun mergeLinks(target: String, links: List<Bookmark>, asTabs: Boolean): Int {
        require(spaces.any { it.id == target })
        val existing = if (asTabs) tabsOf(target).filterNot { it.private }.mapNotNull { it.url }
            else bookmarks.filter { it.spaceId == target }.map { it.url }
        val fresh = Workspaces.missing(existing, links)
        for (link in fresh) {
            if (asTabs) tabs.add(Tab(newId(), target, false).apply { url = link.url; title = link.title })
            else bookmarks.add(Bookmark(target, link.url, link.title))
        }
        save()
        return fresh.size
    }
    fun toggleBookmark(tab: Tab) {
        val url = tab.url ?: return
        val old = bookmarked(url)
        if (old != null) bookmarks.remove(old) else bookmarks.add(Bookmark(space, url, tab.title.ifEmpty { hostOf(url) }))
        save()
    }

    /* ---------- The prompts that wait ---------- */
    fun queueChanged() {
        write(File(folder, "prompts.json"), prompts.toJson().toString())
        write(File(folder, "usage-limits.json"), limits.toJson().toString())
        screen?.queueChanged()
    }
    private fun back(id: String) { if (prompts.rows.any { it.id == id && it.stage == Stage.opened }) { prompts.stage(id, Stage.waiting); queueChanged() } }
    fun openPrompt(prompt: Prompt, spaceId: String = prompt.spaceId ?: space) {
        if (gate(spaceId) { openPrompt(prompt,spaceId) }) return
        tabs.firstOrNull { it.prompt == prompt.id }?.let { show(it); return }
        switch(spaceId)
        prompts.stage(prompt.id, Stage.opened)
        val page = tab?.takeIf { it.url == null && !it.private } ?: open(null, spaceId)
        page.prompt = prompt.id; page.filled = false
        page.go("$CLAUDE/new"); show(page); queueChanged()
    }
    fun openNext(spaceId: String = space): Boolean { openPrompt(prompts.next(spaceId) ?: return false, spaceId); return true }

    /* ---------- What the helper on claude.ai says ---------- */
    private fun heard(tab: Tab, message: JSONObject, port: WebExtension.Port) {
        val kind = message.optString("type")
        when (kind) {
            "limit" -> if (watchLimits && !tab.private && limits.reached(tab.spaceId, message.optString("message"), message.optLong("resetAtUnix").takeIf { it > 0 })) limitSeen(tab.spaceId)
            "usage" -> if (watchLimits && !tab.private) {
                if (limits.measured(tab.spaceId, Limits.meters(message.optJSONArray("meters")))) limitSeen(tab.spaceId) else queueChanged()
            }
        }
        val prompt = prompts.rows.firstOrNull { it.id == tab.prompt && it.stage == Stage.opened } ?: return
        fun say(text: String) { screen?.say(text) }
        fun giveBack(text: String) { tab.prompt = null; back(prompt.id); say(text) }
        when (kind) {
            "ready" -> port.postMessage(JSONObject().put("type", if (tab.filled) "watch" else "fill").put("text", prompt.text))
            "sign-in" -> say("Sign in to Claude here. LEVI fills in the prompt afterwards.")
            "filled" -> { tab.filled = true; say("The prompt is filled in. Read it, then press Send yourself.") }
            "not-filled" -> { tab.filled = true; screen?.copy(prompt.text); say("LEVI could not fill in the prompt. It is copied: hold Claude’s box and choose Paste.") }
            "has-text" -> giveBack("Claude’s box already has text in it. The prompt is back in the list.")
            "no-box" -> giveBack("No box to write in was found. The prompt is back in the list.")
            "not-sent" -> giveBack("The prompt was not sent. It is back in the list.")
            "sent" -> { tab.prompt = null; prompts.stage(prompt.id, Stage.sent); queueChanged() }
        }
    }
    private fun limitSeen(spaceId: String) {
        queueChanged()
        val limit = limits.of(spaceId) ?: return
        LimitAlarm.set(app, limit.end, spaceId)
        screen?.say("Claude’s limit is reached in ${spaceName(spaceId)}." + (limit.resetAt?.let { " Ready again in ${timeLeft(it)}." } ?: ""))
        screen?.askForNotifications()
    }
    fun limitOver(spaceId: String, told: Boolean) {
        if (limits.of(spaceId) == null) return
        limits.end(spaceId); queueChanged()
        val name = spaceName(spaceId)
        if (!told || name == null) return
        // With LEVI in front, the prompt can open at once; otherwise the notification waits for a tap.
        val next = prompts.next(spaceId) != null
        if (screen?.visible != true) LimitAlarm.notify(app, spaceId, name, next)
        else if (autoNext && next) openNext(spaceId)
        else screen?.say("Claude is ready again in $name.")
    }
    private fun endLimits() = limits.over().forEach { limitOver(it.spaceId, true) }

    /* ---------- Extensions: the helper, and uBlock Origin ---------- */
    private fun setUpExtensions() {
        val extensions = runtime.webExtensionController
        // Only what was chosen in LEVI is installed; a website cannot start this.
        extensions.promptDelegate = object : WebExtensionController.PromptDelegate {
            override fun onInstallPromptRequest(extension: WebExtension, permissions: Array<String>, origins: Array<String>, data: Array<String>): GeckoResult<WebExtension.PermissionPromptResponse>? =
                GeckoResult.fromValue(WebExtension.PermissionPromptResponse(blockerBusy && extension.id == BLOCKER, false, false))
        }
        extensions.ensureBuiltIn("resource://android/assets/levi/", "levi@levi.browser").accept({ found ->
            helper = found
            found?.setMessageDelegate(object : WebExtension.MessageDelegate {
                override fun onConnect(port: WebExtension.Port) {
                    memoryPort = port
                    port.setDelegate(object : WebExtension.PortDelegate {
                        override fun onPortMessage(message: Any, port: WebExtension.Port) { measured(message as? JSONObject) }
                        override fun onDisconnect(port: WebExtension.Port) { if (memoryPort === port) memoryPort = null }
                    })
                }
            }, "levi")
            tabs.forEach { it.listen() }
        }, { Log.e("LEVI", "helper", it) })
        extensions.list().accept({ list ->
            blocker = list?.firstOrNull { it.id == BLOCKER }; screen?.refresh()
            blocker?.let { old -> extensions.update(old).accept({ fresh -> if (fresh != null) blocker = fresh }, { }) }
        }, { })
    }
    fun listenTo(tab: Tab) {
        val session = tab.session ?: return; val extension = helper ?: return
        session.webExtensionController.setMessageDelegate(extension, object : WebExtension.MessageDelegate {
            override fun onConnect(port: WebExtension.Port) {
                if (!isClaude(port.sender.url, CLAUDE) || !port.sender.isTopLevel) { port.disconnect(); return }
                port.setDelegate(object : WebExtension.PortDelegate {
                    override fun onPortMessage(message: Any, port: WebExtension.Port) { (message as? JSONObject)?.let { heard(tab, it, port) } }
                })
            }
        }, "levi")
        session.webExtensionController.setMessageDelegate(extension, object : WebExtension.MessageDelegate {
            override fun onConnect(port: WebExtension.Port) {
                val source = port.sender.url.orEmpty()
                if (!port.sender.isTopLevel || !(source.startsWith("https://") || source.startsWith("http://"))) { port.disconnect(); return }
                tab.pagePort = port
                port.setDelegate(object : WebExtension.PortDelegate {
                    override fun onPortMessage(message: Any, port: WebExtension.Port) { (message as? JSONObject)?.let {
                        when (it.optString("type")) {
                            "trial111" -> if (BuildConfig.DEBUG && port === tab.pagePort) tab.trialData = it
                            "page-text" -> AiAssistant.pageRead(tab, it)
                            "selection" -> tab.selectedText = it.optString("text").take(8_000)
                        }
                    } }
                    override fun onDisconnect(port: WebExtension.Port) { if (tab.pagePort === port) tab.pagePort = null }
                })
                    applySiteLook(tab)
            }
        }, "levi_reader")
    }
    val blocking get() = blocker?.metaData?.enabled == true
    fun setBlocking(on: Boolean, done: (String?) -> Unit) {
        val extensions = runtime.webExtensionController; val found = blocker
        if (blockerBusy) return
        blockerBusy = true; blockerOffered = true; save()
        val work = when {
            found == null -> extensions.install(BLOCKER_FILE)
            on -> extensions.enable(found, WebExtensionController.EnableSource.USER)
            else -> extensions.disable(found, WebExtensionController.EnableSource.USER)
        }
        work.accept({ blocker = it; blockerBusy = false; done(null); tab?.session?.reload() },
            { Log.e("LEVI", "blocker", it); blockerBusy = false; done("The ad blocker could not be added. Check the connection and try again.") })
    }

    /* ---------- Memory and storage ---------- */
    private fun contextName(id: String) = "gvctx" + java.math.BigInteger(id.toByteArray()).toString(16)
    private fun measured(answer: JSONObject?) {
        val rows = answer?.optJSONArray("processes")?.rows { row ->
            EngineProcess(row.optString("type"), row.optLong("memory"), row.optJSONArray("pages").rows { EnginePage(it.optString("url"), it.optString("space")) })
        }
        if (BuildConfig.BUILD_TYPE == "selftest") Log.i("LEVI", "memory: $answer")
        if (rows == null) Log.w("LEVI", "memory: ${answer?.optString("problem")}")
        val waiting = memoryWaiting; memoryWaiting = ArrayList(); waiting.forEach { it(rows) }
    }
    fun measure(done: (MemoryUse?) -> Unit) {
        val port = memoryPort ?: return done(null)
        memoryWaiting += { rows -> done(rows?.let { found -> memoryOfTabs(found, tabs.filter { it.session != null && it.url != null }.map { Triple(it.id, it.url, contextName(it.spaceId)) }) }) }
        port.postMessage(JSONObject().put("type", "memory"))
    }
    /** What websites keep on this phone: by Space, and the cache that all Spaces share. */
    fun storage(done: (Map<String, Long>, Long) -> Unit) {
        val names = spaces.associate { contextName(it.id) to it.id }
        Thread {
            fun size(file: File): Long = file.walkBottomUp().filter { it.isFile }.sumOf { it.length() }
            val sizes = HashMap<String, Long>()
            File(app.filesDir, "mozilla").walkTopDown().maxDepth(5).filter { it.isDirectory && it.name.contains("geckoViewUserContextId=") }.forEach { site ->
                val found = names[site.name.substringAfter("geckoViewUserContextId=").substringBefore('&').substringBefore('^')] ?: return@forEach
                sizes[found] = (sizes[found] ?: 0) + size(site)
            }
            val cache = size(app.cacheDir)
            main.post { done(sizes, cache) }
        }.start()
    }
}
