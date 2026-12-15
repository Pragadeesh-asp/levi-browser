package com.levi.browser

import android.Manifest
import android.app.Activity
import android.app.AlertDialog
import android.app.role.RoleManager
import android.content.ClipData
import android.content.ClipboardManager
import android.content.ContentValues
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.ColorStateList
import android.content.res.Configuration
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.MediaStore
import android.provider.Settings
import android.view.Gravity
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.WindowManager
import android.webkit.URLUtil
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.ScrollView
import android.widget.TextView
import org.mozilla.geckoview.GeckoSession
import org.mozilla.geckoview.GeckoView
import org.mozilla.geckoview.WebResponse
import java.io.File
import java.io.InputStream

class MainActivity : Activity() {
    var visible = false; private set
    private lateinit var root: FrameLayout
    private lateinit var page: FrameLayout
    private lateinit var view: GeckoView
    private lateinit var cover: FrameLayout
    private lateinit var tools: LinearLayout
    private lateinit var progress: ProgressBar
    private lateinit var address: TextView
    private lateinit var count: TextView
    private lateinit var spaceButton: FrameLayout
    private lateinit var findBar: LinearLayout
    lateinit var panels: Panels private set
    private var note: View? = null
    private var coverFor = ""

    override fun onCreate(saved: Bundle?) {
        super.onCreate(saved)
        Browser.start(this)
        Browser.screen = this
        view = GeckoView(this).apply { setAutofillEnabled(true); coverUntilFirstPaint(shade(R.color.page)) }
        cover = FrameLayout(this).apply { setBackgroundColor(shade(R.color.page)) }
        page = FrameLayout(this).apply { addView(view); addView(cover) }
        progress = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply { max = 100; importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO }
        panels = Panels(this)
        findBar = findBar()
        root = FrameLayout(this).apply { setBackgroundColor(shade(R.color.page)) }
        root.addView(LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            addView(page, LinearLayout.LayoutParams(MATCH_PARENT, 0, 1f))
            addView(progress, LinearLayout.LayoutParams(MATCH_PARENT, dp(4)))
            addView(findBar); addView(toolbar())
        })
        root.addView(panels.layer)
        setContentView(root)
        root.setOnApplyWindowInsetsListener { box, insets ->
            if (Browser.tab?.full == true) box.setPadding(0, 0, 0, 0)
            else if (Build.VERSION.SDK_INT >= 30) insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout() or WindowInsets.Type.ime()).let { box.setPadding(it.left, it.top, it.right, it.bottom) }
            else @Suppress("DEPRECATION") box.setPadding(insets.systemWindowInsetLeft, insets.systemWindowInsetTop, insets.systemWindowInsetRight, insets.systemWindowInsetBottom)
            insets
        }
        val light = resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK != Configuration.UI_MODE_NIGHT_YES
        if (Build.VERSION.SDK_INT >= 30) (WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS or WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS).let { window.insetsController?.setSystemBarsAppearance(if (light) it else 0, it) }
        else @Suppress("DEPRECATION") if (light) window.decorView.systemUiVisibility = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR or View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR
        if (Build.VERSION.SDK_INT >= 29) window.isNavigationBarContrastEnforced = false
        Browser.ensureTab()
        if (saved == null) take(intent)
        showTab()
    }
    override fun onNewIntent(intent: Intent) { super.onNewIntent(intent); take(intent) }
    override fun onStart() { super.onStart(); visible = true; Browser.screen = this; Browser.tab?.session?.setActive(true) }
    override fun onStop() { super.onStop(); visible = false; if (!isChangingConfigurations && Browser.tab?.playing != true) Browser.tab?.session?.setActive(false); Browser.tab?.session?.flushSessionState(); Browser.saveAtOnce() }
    override fun onDestroy() { if (view.session != null) view.releaseSession(); if (Browser.screen === this) Browser.screen = null; super.onDestroy() }

    /** Links from other apps, shared text, and a tap on "Claude is ready again". */
    private fun take(intent: Intent) {
        val space = intent.getStringExtra(LimitAlarm.SPACE)
        if (space != null && Browser.spaceName(space) != null) {
            Browser.limitOver(space, false); Browser.switch(space)
            if (intent.getBooleanExtra(LimitAlarm.NEXT, false)) Browser.openNext(space)
            return
        }
        when (intent.action) {
            Intent.ACTION_VIEW -> intent.dataString?.takeIf { it.startsWith("http://", true) || it.startsWith("https://", true) }?.let { panels.close(); Browser.open(it) }
            Intent.ACTION_SEND -> {
                val text = intent.getStringExtra(Intent.EXTRA_TEXT)?.trim().orEmpty(); val link = Regex("https?://\\S+").find(text)?.value
                if (link != null && link.length > text.length / 2) { panels.close(); Browser.open(link) } else if (text.isNotEmpty()) panels.prompts(text)
            }
        }
    }

    /* ---------- The bar at the bottom ---------- */
    private fun toolbar(): LinearLayout {
        spaceButton = FrameLayout(this).apply { minimumWidth = dp(48); minimumHeight = dp(48); setOnClickListener { panels.spaces() }; asButton() }
        address = label("", 15.5f, 600, lines = 1).apply { gravity = Gravity.CENTER_VERTICAL; background = pressable(box(shade(R.color.solid), 14, 0)); pad(14, 0); setOnClickListener { panels.address() }; asButton() }
        count = label("", 14f, 700).apply { gravity = Gravity.CENTER; background = box(shade(R.color.solid), 8, 0); includeFontPadding = false }
        val tabs = FrameLayout(this).apply { addView(count, FrameLayout.LayoutParams(dp(30), dp(30), Gravity.CENTER)); setOnClickListener { panels.tabs() }; asButton() }
        tools = row(spaceButton.sized(48, 48), address.sized(0, 46, 1f).margins(4, 6, 2, 6), tabs.sized(48, 48), iconButton(R.drawable.ic_library, "Menu") { panels.menu() }) { pad(6, 2); setBackgroundColor(shade(R.color.page)) }
        return tools
    }
    private fun findBar(): LinearLayout {
        val total = label("", 13.5f, quiet = true)
        val field = android.widget.EditText(this).font(16f).let { it as android.widget.EditText }.apply { hint = "Find in page"; setSingleLine(); background = null; imeOptions = android.view.inputmethod.EditorInfo.IME_ACTION_SEARCH }
        fun find(flags: Int) {
            val finder = Browser.tab?.session?.finder ?: return
            if (field.text.isEmpty()) { finder.clear(); total.text = ""; return }
            finder.displayFlags = GeckoSession.FINDER_DISPLAY_HIGHLIGHT_ALL
            finder.find(field.text.toString(), flags).accept({ total.text = if (it?.found == true) "${it.current}/${it.total}" else "Not found" }, { })
        }
        field.addTextChangedListener(object : android.text.TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
            override fun onTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
            override fun afterTextChanged(s: android.text.Editable?) = find(0)
        })
        field.setOnEditorActionListener { _, _, _ -> find(0); true }
        return row(field.sized(0, 50, 1f), total, iconButton(R.drawable.ic_back, "Match before") { find(GeckoSession.FINDER_FIND_BACKWARDS) }, iconButton(R.drawable.ic_forward, "Next match") { find(0) },
            iconButton(R.drawable.ic_stop, "Close find") { closeFind() }) { pad(14, 0); visibility = View.GONE; background = box(shade(R.color.solid), 0, 0); tag = field }
    }
    fun find() { findBar.visibility = View.VISIBLE; keyboard(true, findBar.tag as View) }
    private fun closeFind(): Boolean {
        if (findBar.visibility != View.VISIBLE) return false
        findBar.visibility = View.GONE; keyboard(false, findBar); Browser.tab?.session?.finder?.clear(); return true
    }

    /* ---------- The open tab ---------- */
    fun showTab() {
        val tab = Browser.tab ?: return
        closeFind()
        val session = tab.wake()
        if (view.session !== session) { if (view.session != null) view.releaseSession(); if (session != null) { view.coverUntilFirstPaint(shade(R.color.page)); view.setSession(session) } }
        session?.setActive(visible)
        if (tab.private) window.addFlags(WindowManager.LayoutParams.FLAG_SECURE) else window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
        coverFor = ""
        tabChanged(tab); panels.refresh()
    }
    /** While a page of LEVI is open, a screen reader must not read the website under it. */
    fun behind(hidden: Boolean) { (root.getChildAt(0)).importantForAccessibility = if (hidden) View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS else View.IMPORTANT_FOR_ACCESSIBILITY_AUTO }
    fun release(session: GeckoSession) { if (view.session === session) view.releaseSession() }
    fun refresh() { coverFor = ""; Browser.tab?.let(::tabChanged); panels.refresh() }
    fun queueChanged() { if (Browser.tab?.url == null) refresh() else panels.refresh() }
    fun tabChanged(tab: Tab) {
        if (tab !== Browser.tab) { panels.tabChanged(); return }
        // A tab that fell asleep while open comes back when it is shown again.
        val want = tab.failed ?: if (tab.url == null) "home" else ""
        if (want != coverFor || coverFor.isEmpty() && cover.visibility != View.GONE) {
            coverFor = want; cover.removeAllViews()
            if (want == "home") cover.addView(scroll(panels.home())) else if (want.isNotEmpty()) cover.addView(scroll(problem(tab, want)))
            cover.visibility = if (want.isEmpty()) View.GONE else View.VISIBLE
        }
        progress.progress = tab.progress; progress.visibility = if (tab.loading) View.VISIBLE else View.INVISIBLE
        progress.progressTintList = ColorStateList.valueOf(Browser.here.color)
        val url = tab.url
        address.text = when { url == null -> "Search or type an address"; url.startsWith("https://") || url.startsWith("http://") -> (if (url.startsWith("http://")) "Not secure · " else "") + hostOf(url); else -> url }
        address.contentDescription = "Address: ${address.text}"
        val many = Browser.tabsOf(Browser.space).size
        count.text = if (many > 99) "∞" else "$many"; (count.parent as View).contentDescription = if (many == 1) "1 tab" else "$many tabs"
        spaceButton.removeAllViews(); spaceButton.addView(badge(Browser.here), FrameLayout.LayoutParams(dp(36), dp(36), Gravity.CENTER)); spaceButton.contentDescription = "Space: ${Browser.here.name}"
        fullScreen(tab.full)
    }
    private fun scroll(inside: View) = ScrollView(this).apply { isFillViewport = true; addView(inside) }
    private fun problem(tab: Tab, text: String) = column(heading(text, 22f), label(tab.url.orEmpty(), 14f, quiet = true, lines = 3).margins(top = 8), button("Try again", shade(R.color.yellow), R.drawable.ic_reload) { tab.go(tab.url!!) }.margins(top = 20)) { pad(24, 48); gravity = Gravity.START }
    private var wasFull = false
    @Suppress("DEPRECATION")
    private fun fullScreen(on: Boolean) {
        tools.visibility = if (on) View.GONE else View.VISIBLE
        if (on) progress.visibility = View.GONE
        if (on == wasFull) return
        wasFull = on
        if (Build.VERSION.SDK_INT >= 30) window.insetsController?.run { systemBarsBehavior = WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE; if (on) hide(WindowInsets.Type.systemBars()) else show(WindowInsets.Type.systemBars()) }
        else window.decorView.systemUiVisibility = if (on) View.SYSTEM_UI_FLAG_FULLSCREEN or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY else 0
        root.requestApplyInsets()
    }
    @Deprecated("Android 13 has another way, which needs a newer target")
    override fun onBackPressed() {
        val tab = Browser.tab
        when {
            panels.back() || closeFind() -> Unit
            tab?.full == true -> tab.session?.exitFullScreen()
            tab?.canBack == true -> tab.session?.goBack()
            tab?.url != null && Browser.tabsOf(Browser.space).size > 1 -> Browser.close(tab)
            else -> moveTaskToBack(true)
        }
    }

    /* ---------- Messages, sharing and other apps ---------- */
    private val hideNote = Runnable { note?.away(); note = null }
    fun say(text: String, action: String? = null, act: () -> Unit = {}) {
        hideNote.run()
        val words = label(text, 15f, 600).apply { setTextColor(INK); accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE }.sized(0, WRAP_CONTENT, 1f)
        val box = row(words) { background = box(Browser.here.color, 14, 4, if (Browser.here.color == 0) INK else shade(R.color.edge)); pad(18, 13, 20, 17) }
        if (action != null) box.addView(TextView(this).font(15f, 750).apply { this.text = action; setTextColor(INK); gravity = Gravity.CENTER; minHeight = dp(48); pad(16, 0, 4, 0); setOnClickListener { hideNote.run(); act() }; asButton() })
        root.addView(box, FrameLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT, Gravity.BOTTOM).apply { setMargins(dp(12), 0, dp(12), dp(66)) })
        note = box; root.removeCallbacks(hideNote); root.postDelayed(hideNote, 4000L + text.length * 60)
    }
    fun copy(text: String) { getSystemService(ClipboardManager::class.java).setPrimaryClip(ClipData.newPlainText("LEVI", text)) }
    fun share(text: String) = startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text), null))
    fun confirm(title: String, text: String, yes: String, act: () -> Unit) { AlertDialog.Builder(this, R.style.Dialog).setTitle(title).setMessage(text).setPositiveButton(yes) { _, _ -> act() }.setNegativeButton("Cancel", null).show() }
    fun openElsewhere(address: String) {
        val found = runCatching { if (address.startsWith("intent:")) Intent.parseUri(address, Intent.URI_INTENT_SCHEME) else Intent(Intent.ACTION_VIEW, Uri.parse(address)) }.getOrNull() ?: return
        val backup = found.getStringExtra("browser_fallback_url")
        // A website may only ask for an ordinary "view", never for a chosen part of another app.
        val safe = Intent(Intent.ACTION_VIEW.takeIf { found.action != Intent.ACTION_SENDTO && found.action != Intent.ACTION_DIAL } ?: found.action, found.data).addCategory(Intent.CATEGORY_BROWSABLE).setPackage(found.`package`).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        confirm("Open another app?", "${hostOf(Browser.tab?.url)} wants to open ${address.substringBefore(':').let { if (it == "intent") found.`package` ?: "an app" else "a $it link" }}.", "Open") {
            try { startActivity(safe) } catch (_: Exception) { if (backup?.startsWith("https://") == true) Browser.open(backup) else say("No app on this phone can open this.") }
        }
    }
    fun makeDefault() {
        val roles = if (Build.VERSION.SDK_INT >= 29) getSystemService(RoleManager::class.java) else null
        if (Build.VERSION.SDK_INT >= 29 && roles?.isRoleAvailable(RoleManager.ROLE_BROWSER) == true) {
            if (roles.isRoleHeld(RoleManager.ROLE_BROWSER)) say("LEVI is already your browser for links.") else result(roles.createRequestRoleIntent(RoleManager.ROLE_BROWSER)) { }
        } else runCatching { startActivity(Intent(Settings.ACTION_MANAGE_DEFAULT_APPS_SETTINGS)) }
    }
    fun pageMenu(tab: Tab, element: GeckoSession.ContentDelegate.ContextElement) {
        val link = element.linkUri; val source = element.srcUri; val rows = ArrayList<Pair<String, () -> Unit>>()
        if (link != null) {
            rows += "Open in a new tab" to { val new = Browser.open(link, tab.spaceId, tab.private, false); say("Opened in a new tab.", "Show") { Browser.show(new) } }
            if (!tab.private) rows += "Open in a private tab" to { Browser.open(link, tab.spaceId, true) }
            for (space in Browser.spaces) if (space.id != tab.spaceId && !tab.private) rows += "Open in ${space.name}" to { Browser.open(link, space.id, false, false); say("Opened in ${space.name}.") }
            rows += "Copy link" to { copy(link) }; rows += "Share link" to { share(link) }
        }
        if (source != null && source.startsWith("http")) {
            val name = if (element.type == GeckoSession.ContentDelegate.ContextElement.TYPE_IMAGE) "image" else "file"
            rows += "Open $name in a new tab" to { Browser.open(source, tab.spaceId, tab.private) }; rows += "Copy address of $name" to { copy(source) }
        }
        if (rows.isEmpty()) return
        AlertDialog.Builder(this, R.style.Dialog).setTitle(element.linkText?.trim()?.take(80)?.ifEmpty { null } ?: hostOf(link ?: source)).setItems(rows.map { it.first }.toTypedArray()) { _, at -> rows[at].second() }.show()
    }

    /* ---------- Answers from Android ---------- */
    private var asked = 100
    private val results = HashMap<Int, (Intent?) -> Unit>()
    private val grants = HashMap<Int, (Boolean) -> Unit>()
    fun result(intent: Intent, done: (Intent?) -> Unit) {
        val code = asked++; results[code] = done
        try { @Suppress("DEPRECATION") startActivityForResult(intent, code) } catch (_: Exception) { results.remove(code); done(null); say("No app on this phone can do this.") }
    }
    @Deprecated("The replacement needs another library")
    override fun onActivityResult(code: Int, result: Int, data: Intent?) { results.remove(code)?.invoke(data.takeIf { result == RESULT_OK }) }
    fun permissions(names: List<String>, done: (Boolean) -> Unit) {
        val missing = names.filter { checkSelfPermission(it) != PackageManager.PERMISSION_GRANTED }
        // Having the rough place is enough when the exact one was asked for too.
        if (missing.isEmpty()) return done(true)
        val code = asked++; grants[code] = done; requestPermissions(missing.toTypedArray(), code)
    }
    override fun onRequestPermissionsResult(code: Int, names: Array<String>, given: IntArray) {
        val place = names.isNotEmpty() && names.all { it.contains("LOCATION") }
        grants.remove(code)?.invoke(given.isNotEmpty() && if (place) given.any { it == PackageManager.PERMISSION_GRANTED } else given.all { it == PackageManager.PERMISSION_GRANTED })
    }
    fun askForNotifications() { if (Build.VERSION.SDK_INT >= 33) permissions(listOf(Manifest.permission.POST_NOTIFICATIONS)) { } }

    /* ---------- Downloads ---------- */
    fun download(response: WebResponse) {
        val body = response.body ?: return
        fun header(name: String) = response.headers.entries.firstOrNull { it.key.equals(name, true) }?.value
        val type = header("Content-Type")?.substringBefore(';')?.trim()
        val name = (fileName(response.uri, header("Content-Disposition")) ?: URLUtil.guessFileName(response.uri, null, type)).replace(Regex("[\\\\/:*?\"<>|\\u0000-\\u001f]"), "_").trimStart('.').ifBlank { "download" }.let { if (it.length > 120) it.substringBeforeLast('.').take(100) + "." + it.substringAfterLast('.', "").take(15) else it }
        val size = header("Content-Length")?.toLongOrNull()?.let { " (${sizeText(it)})" }.orEmpty()
        var chosen = false
        AlertDialog.Builder(this, R.style.Dialog).setTitle("Download this file?").setMessage("$name$size\nfrom ${hostOf(response.uri)}" + if (name.endsWith(".apk", true)) "\n\nThis file can install an app. Only continue if you trust the website." else "")
            .setPositiveButton("Download") { _, _ ->
                chosen = true
                if (Build.VERSION.SDK_INT >= 29) save(body, name, type) else permissions(listOf(Manifest.permission.WRITE_EXTERNAL_STORAGE)) { if (it) save(body, name, type) else body.close() }
            }.setNegativeButton("Cancel", null).setOnDismissListener { if (!chosen) Thread { body.close() }.start() }.show()
    }
    private fun save(body: InputStream, name: String, type: String?) {
        say("Downloading $name"); val context = Browser.app
        Thread {
            var row: Uri? = null; var file: File? = null
            val done = runCatching {
                if (Build.VERSION.SDK_INT >= 29) {
                    row = context.contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, ContentValues().apply { put(MediaStore.Downloads.DISPLAY_NAME, name); if (type != null && '.' !in name) put(MediaStore.Downloads.MIME_TYPE, type); put(MediaStore.Downloads.IS_PENDING, 1) })!!
                    context.contentResolver.openOutputStream(row!!)!!.use { out -> body.use { it.copyTo(out, 1 shl 16) } }
                    context.contentResolver.update(row!!, ContentValues().apply { put(MediaStore.Downloads.IS_PENDING, 0) }, null, null)
                } else {
                    @Suppress("DEPRECATION") val folder = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS).apply { mkdirs() }
                    file = generateSequence(0) { it + 1 }.map { File(folder, if (it == 0) name else "${name.substringBeforeLast('.')} ($it).${name.substringAfterLast('.', "")}") }.first { !it.exists() }
                    file!!.outputStream().use { out -> body.use { it.copyTo(out, 1 shl 16) } }
                }
            }
            if (done.isFailure) runCatching { row?.let { context.contentResolver.delete(it, null, null) }; file?.delete() }
            Browser.main.post { Browser.screen?.run { if (done.isSuccess) say("$name is in Downloads.", "Show") { downloads() } else say("$name was not downloaded completely. Try again.") } }
        }.start()
    }
    fun downloads() { try { startActivity(Intent(android.app.DownloadManager.ACTION_VIEW_DOWNLOADS)) } catch (_: Exception) { say("Open your Files app to see Downloads.") } }
}
