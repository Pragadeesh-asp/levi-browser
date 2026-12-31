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
import android.graphics.drawable.RippleDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.provider.MediaStore
import android.provider.Settings
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.WindowManager
import android.webkit.URLUtil
import android.widget.FrameLayout
import android.widget.ImageButton
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.ScrollView
import android.widget.TextView
import org.mozilla.geckoview.GeckoSession
import org.mozilla.geckoview.GeckoView
import org.mozilla.geckoview.WebResponse
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.InputStream

class MainActivity : Activity() {
    var visible = false; private set
    private lateinit var root: FrameLayout
    private lateinit var page: FrameLayout
    private lateinit var view: GeckoView
    private lateinit var secondaryView: GeckoView
    private lateinit var primarySlot: FrameLayout
    private lateinit var secondarySlot: FrameLayout
    private lateinit var splitViews: LinearLayout
    private lateinit var cover: FrameLayout
    private lateinit var tools: LinearLayout
    private lateinit var dock: LinearLayout
    private lateinit var urlPill: LinearLayout
    private lateinit var progress: ProgressBar
    private lateinit var address: TextView
    private lateinit var count: TextView
    private lateinit var spaceButton: FrameLayout
    private lateinit var backButton: ImageButton
    private lateinit var forwardButton: ImageButton
    private lateinit var reloadButton: ImageButton
    private lateinit var menuButton: TextView
    private lateinit var starButton: TextView
    private lateinit var addTabButton: ImageButton
    private lateinit var aiButton: TextView
    private lateinit var memoryButton: ImageButton
    private lateinit var memoryStatus: TextView
    private lateinit var findBar: LinearLayout
    lateinit var panels: Panels private set
    private var note: View? = null
    private var coverFor = ""
    private var beach: GeckoView? = null
    private fun clearBeach() {
        beach?.let { val page = it.session; it.releaseSession(); cover.removeView(it); page?.close() }
        beach = null
    }

    private val memoryHandler = Handler(Looper.getMainLooper())
    private var memoryInFlight = false
    private val memoryTicker = object : Runnable {
        override fun run() {
            if (!visible) return
            if (memoryInFlight) { memoryHandler.postDelayed(this, 1200); return }
            memoryInFlight = true
            Browser.measure { use -> runOnUiThread {
                memoryInFlight = false
                if (isFinishing || isDestroyed) return@runOnUiThread
                val text = if (use == null) "Memory usage · waiting for Gecko" else {
                    val total = use.tabs.values.sum() + use.engine
                    val current = Browser.tab?.let { use.tabs[it.id] } ?: 0L
                    "Memory · ${sizeText(total)} total · ${sizeText(current)} this tab"
                }
                if (::memoryStatus.isInitialized) {
                    memoryStatus.text = text.removePrefix("Memory · ").removePrefix("Memory usage · ")
                    memoryStatus.contentDescription = "LEVI memory usage: ${text.removePrefix("Memory · ").removePrefix("Memory usage · ")}; tap for details"
                    panels.memoryChanged(text)
                }
                if (visible) memoryHandler.postDelayed(this, 3500)
            } }
        }
    }

    // Gecko sessions share one Android activity. Protect the whole window,
    // including intent entry points, instead of hiding only the Space chooser.
    private val lockPrefs by lazy { getSharedPreferences("device-lock", MODE_PRIVATE) }
    val lockEnabled get() = lockPrefs.getBoolean("enabled", false)
    fun protectedSpace(id: String) = lockPrefs.getBoolean("space.$id", false)
    private var approved: (() -> Unit)? = null
    private var grant: String? = null
    fun needsCheck(id: String) = id != Browser.space && grant != id && protectedSpace(id)
    fun withCredential(id: String, action: () -> Unit) {
        if (askingCredential || shielded || !visible) return
        approved = {
            if (Browser.spaces.any { it.id == id }) {
                grant = id
                try { action() } finally { grant = null }
            }
        }
        authenticate()
    }
    fun changeSpaceCheck(id: String) {
        val enable = !protectedSpace(id)
        withCredential(id) {
            val prefs = lockPrefs.edit().putBoolean("space.$id", enable)
            if (enable) prefs.putBoolean("enabled", true)
            prefs.apply()
            panels.refresh()
        }
    }
    private var shielded = false
    private var askingCredential = false
    private var deferredEntry: (() -> Unit)? = null
    private var requestedLock: Boolean? = null

    private fun shield() {
        shielded = true
        window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        root.visibility = View.INVISIBLE
    }
    private fun reveal() {
        shielded = false
        root.visibility = View.VISIBLE
        if (!lockEnabled && Browser.tab?.private != true) window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
        val action = deferredEntry
        deferredEntry = null
        action?.invoke()
    }
    @Suppress("DEPRECATION")
    private fun authenticate() {
        if (askingCredential) return
        val manager = getSystemService(android.app.KeyguardManager::class.java)
        val auth = manager.createConfirmDeviceCredentialIntent("LEVI Browser", "Use your device screen lock to continue")
        if (auth == null) {
            approved = null
            requestedLock = null
            say("Set a secure device screen lock in Android Settings first.")
            if (shielded) finish()
            return
        }
        askingCredential = true
        try { startActivityForResult(auth, 72) }
        catch (_: android.content.ActivityNotFoundException) {
            askingCredential = false; requestedLock = null; approved = null
            say("Device verification is unavailable.")
            if (shielded) finish()
        }
    }
    fun changeDeviceLock() {
        if (askingCredential || shielded) return
        if (lockEnabled && Browser.spaces.any { protectedSpace(it.id) }) {
            say("Turn off each Space's extra check before removing the browser lock.")
            return
        }
        requestedLock = !lockEnabled
        authenticate()
    }

    override fun onCreate(saved: Bundle?) {
        super.onCreate(saved)
        Browser.start(this)
        Browser.screen = this
        view = GeckoView(this).apply { setAutofillEnabled(true); coverUntilFirstPaint(shade(R.color.page)) }
        secondaryView = GeckoView(this).apply { setAutofillEnabled(true); coverUntilFirstPaint(shade(R.color.page)) }
        primarySlot = FrameLayout(this).apply { addView(view) }
        secondarySlot = FrameLayout(this).apply { addView(secondaryView) }
        splitViews = LinearLayout(this).apply {
            orientation = if (resources.configuration.orientation == android.content.res.Configuration.ORIENTATION_LANDSCAPE) LinearLayout.HORIZONTAL else LinearLayout.VERTICAL
        }
        cover = FrameLayout(this).apply { background = SkinBackdropDrawable(this@MainActivity) }
        page = FrameLayout(this).apply { addView(primarySlot, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT)); addView(cover, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT)) }
        progress = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply { max = 100; importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO }
        panels = Panels(this)
        findBar = findBar()
        root = FrameLayout(this).apply { background = SkinBackdropDrawable(this@MainActivity) }
        root.addView(LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            addView(toolbar())
            addView(progress, LinearLayout.LayoutParams(MATCH_PARENT, dp(4)))
            addView(findBar)
            addView(page, LinearLayout.LayoutParams(MATCH_PARENT, 0, 1f))
            addView(dock)
        })
        root.addView(panels.layer)
        setContentView(root)
        applySkin()
        root.setOnApplyWindowInsetsListener { box, insets ->
            if (Browser.tab?.full == true) box.setPadding(0, 0, 0, 0)
            else if (Build.VERSION.SDK_INT >= 30) insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout() or WindowInsets.Type.ime()).let { box.setPadding(it.left, it.top, it.right, it.bottom) }
            else @Suppress("DEPRECATION") box.setPadding(insets.systemWindowInsetLeft, insets.systemWindowInsetTop, insets.systemWindowInsetRight, insets.systemWindowInsetBottom)
            insets
        }
        if (Build.VERSION.SDK_INT >= 29) window.isNavigationBarContrastEnforced = false
        if (lockEnabled) shield()
        val showLauncher = saved == null && intent.action != Intent.ACTION_VIEW && intent.action != Intent.ACTION_SEND && intent.getStringExtra(LimitAlarm.SPACE) == null
        deferredEntry = {
            Browser.ensureTab()
            if (saved == null) take(intent)
            showTab()
            if (showLauncher) panels.launcher()
            if (BuildConfig.DEBUG && java.io.File(filesDir,"stress111").exists()) {
                panels.close()
                Class.forName("com.levi.browser.Stress111").getDeclaredConstructor().newInstance().let { (it as Runnable).run() }
            }
        }
        if (!shielded) reveal()
    }
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent); setIntent(intent)
        deferredEntry = {
            Browser.ensureTab()
            if (intent.action == Intent.ACTION_MAIN && intent.categories?.contains(Intent.CATEGORY_LAUNCHER) == true) panels.launcher()
            else take(intent)
            showTab()
        }
        if (!shielded) reveal()
    }
    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (shielded) return true
        if (event.action != KeyEvent.ACTION_DOWN || event.repeatCount != 0) return super.dispatchKeyEvent(event)
        val ctrl = event.isCtrlPressed; val shift = event.isShiftPressed
        if (ctrl) {
            when (event.keyCode) {
                KeyEvent.KEYCODE_L -> { panels.address(); return true }
                KeyEvent.KEYCODE_T -> { Browser.open(null); panels.address(); return true }
                KeyEvent.KEYCODE_W -> { Browser.tab?.let(Browser::close); return true }
                KeyEvent.KEYCODE_R -> { Browser.tab?.session?.reload(); return true }
                KeyEvent.KEYCODE_F -> { find(); return true }
                KeyEvent.KEYCODE_H -> { panels.library(); return true }
                KeyEvent.KEYCODE_J -> { downloads(); return true }
                KeyEvent.KEYCODE_D -> { panels.bookmark(); return true }
                KeyEvent.KEYCODE_TAB -> { cycleTab(if (shift) -1 else 1); return true }
                KeyEvent.KEYCODE_N -> { if (shift) { Browser.open(null, private = true); panels.address() } else { val space = Browser.addSpace("Space ${Browser.spaces.size + 1}"); Browser.switch(space.id); panels.address() }; return true }
                KeyEvent.KEYCODE_1, KeyEvent.KEYCODE_2, KeyEvent.KEYCODE_3, KeyEvent.KEYCODE_4, KeyEvent.KEYCODE_5, KeyEvent.KEYCODE_6, KeyEvent.KEYCODE_7, KeyEvent.KEYCODE_8, KeyEvent.KEYCODE_9 -> {
                    val list = Browser.tabsOf(Browser.space); val index = if (event.keyCode == KeyEvent.KEYCODE_9) list.lastIndex else event.keyCode - KeyEvent.KEYCODE_1
                    list.getOrNull(index)?.let(Browser::show); return true
                }
            }
        }
        when {
            event.keyCode == KeyEvent.KEYCODE_F1 -> { panels.shortcuts(); return true }
            event.isAltPressed && event.keyCode == KeyEvent.KEYCODE_DPAD_LEFT -> { Browser.tab?.session?.goBack(); return true }
            event.isAltPressed && event.keyCode == KeyEvent.KEYCODE_DPAD_RIGHT -> { Browser.tab?.session?.goForward(); return true }
            event.isAltPressed && event.keyCode == KeyEvent.KEYCODE_R -> { panels.reader(); return true }
            event.isAltPressed && event.keyCode == KeyEvent.KEYCODE_S -> { panels.split(); return true }
            event.isAltPressed && event.keyCode == KeyEvent.KEYCODE_I -> { panels.ai(); return true }
        }
        return super.dispatchKeyEvent(event)
    }
    private fun cycleTab(direction: Int) {
        val tabs = Browser.tabsOf(Browser.space); if (tabs.size < 2) return
        val index = tabs.indexOf(Browser.tab).let { if (it < 0) 0 else it }
        Browser.show(tabs[(index + direction + tabs.size) % tabs.size])
    }
    override fun onStart() { super.onStart(); if (shielded && !askingCredential) authenticate(); visible = true; Browser.screen = this; Browser.tab?.session?.setActive(true); Browser.splitTab?.session?.setActive(true); memoryHandler.removeCallbacks(memoryTicker); memoryHandler.post(memoryTicker) }
    override fun onStop() { if (lockEnabled) shield(); super.onStop(); visible = false; memoryHandler.removeCallbacks(memoryTicker); if (!isChangingConfigurations) { Browser.tab?.takeIf { !it.playing }?.session?.setActive(false); Browser.splitTab?.takeIf { !it.playing }?.session?.setActive(false) }; Browser.tab?.session?.flushSessionState(); Browser.splitTab?.session?.flushSessionState(); Browser.saveAtOnce() }
    override fun onDestroy() { clearBeach(); view.removeCallbacks(previewTask); memoryHandler.removeCallbacks(memoryTicker); if (view.session != null) view.releaseSession(); if (secondaryView.session != null) secondaryView.releaseSession(); if (Browser.screen === this) Browser.screen = null; super.onDestroy() }

    /** Links from other apps, shared text, and a tap on "Claude is ready again". */
    private fun take(intent: Intent) {
        val space = intent.getStringExtra(LimitAlarm.SPACE)
        if (space != null && Browser.spaceName(space) != null) {
            Browser.limitOver(space, false); Browser.switch(space)
            if (intent.getBooleanExtra(LimitAlarm.NEXT, false)) Browser.openNext(space)
            return
        }
        when (intent.action) {
            Intent.ACTION_VIEW -> intent.dataString?.takeIf { it.startsWith("http://", true) || it.startsWith("https://", true) }?.let { panels.close(); Browser.openAssigned(it, Browser.destination(it) ?: Browser.space) }
            Intent.ACTION_SEND -> {
                val text = intent.getStringExtra(Intent.EXTRA_TEXT)?.trim().orEmpty(); val link = Regex("https?://\\S+").find(text)?.value
                if (link != null && link.length > text.length / 2) { panels.close(); Browser.open(link) } else if (text.isNotEmpty()) panels.prompts(text)
            }
        }
    }

    /* ---------- Mobile browser chrome, thumb navigation and persistent memory reading ---------- */
    private fun toolbar(): LinearLayout {
        spaceButton = FrameLayout(this).apply { minimumWidth = dp(48); minimumHeight = dp(48); setOnClickListener { panels.spaces() }; asButton() }
        count = label("", 12.5f, 750).apply { gravity = Gravity.CENTER; includeFontPadding = false; setOnClickListener { panels.tabs() }; asButton() }
        addTabButton = iconButton(R.drawable.ic_plus, "New tab", shade(R.color.yellow)) { Browser.open(null); panels.address() }.sized(40, 40)
        backButton = iconButton(R.drawable.ic_back, "Back") { Browser.tab?.session?.goBack() }.sized(40, 40)
        forwardButton = iconButton(R.drawable.ic_forward, "Forward") { Browser.tab?.session?.goForward() }.sized(40, 40)
        address = label("", 14f, 600, lines = 1).apply { gravity = Gravity.CENTER_VERTICAL; background = pressable(box(shade(R.color.solid), 999, 2)); pad(13, 0); setOnClickListener { panels.address() }; asButton() }
        reloadButton = iconButton(R.drawable.ic_reload, "Reload") { Browser.tab?.let { if (it.loading) it.session?.stop() else if (it.session == null) showTab() else it.session?.reload() } }.sized(40, 40)
        fun action(text: String, name: String, width: Int, run: () -> Unit) =
            label(text, 14f, 750, lines = 1).apply {
                gravity = Gravity.CENTER; contentDescription = name
                setOnClickListener { run() }; asButton()
            }.sized(width, 40).margins(left = 4)
        menuButton = action("•••", "Tools", 48) { panels.menu() }.apply { font(18f,750) }
        aiButton = action("✦ AI", "Open LEVI AI", 56) { panels.ai() }
        starButton = action("☆", "Bookmark", 44) { panels.bookmark() }.apply { font(23f, 650) }
        urlPill = row(starButton, address.sized(0,48,1f), reloadButton.sized(46,48)) { pad(2,0) }
        address.apply { gravity = Gravity.CENTER; pad(1,0); font(15f,550) }
        memoryStatus = label("Memory · measuring…", 12f, 650, quiet = true, lines = 1).apply {
            gravity = Gravity.CENTER_VERTICAL; ellipsize = android.text.TextUtils.TruncateAt.END
            contentDescription = "LEVI memory usage; measuring"
        }
        memoryButton = iconButton(R.drawable.ic_meter, "Memory and storage") { panels.memory() }.sized(34, 27)
        val memoryRow = row(memoryButton, memoryStatus.sized(0, 30, 1f)) {
            pad(8, 0, 12, 0); background = pressable(box(shade(R.color.solid), 999, 0)); setOnClickListener { panels.memory() }; asButton()
        }.sized(MATCH_PARENT, 32)
        val status = row(spaceButton.sized(48,48),memoryRow.sized(0,42,1f),aiButton.sized(56,40)) { pad(8,2,12,2) }
        val actions = row(backButton, forwardButton, addTabButton, count, menuButton) {
            pad(0,2)
            for (i in 0 until childCount) {
                val slot = FrameLayout(this@MainActivity)
                val button = getChildAt(i)
                removeViewAt(i)
                slot.addView(button, FrameLayout.LayoutParams(dp(if (button === addTabButton) 42 else 48),dp(if (button === addTabButton) 42 else 48),Gravity.CENTER))
                addView(slot,i,LinearLayout.LayoutParams(0,dp(48),1f))
            }
        }
        count.font(13f,750)
        dock = column(urlPill,actions) { pad(14,6,14,2) }
        tools = column(status)
        return tools
    }

    private fun paintTabStrip() {
        val items = Browser.tabsOf(Browser.space)
        count.text = items.size.toString(); count.contentDescription = if (items.size == 1) "1 tab; open tab list" else "${items.size} tabs; open tab list"
    }

    /** Apply a saved desktop skin to native chrome without changing any website's own colours. */
    fun applySkin() {
        if (!::root.isInitialized) return
        val skin = leviSkin(Browser.skinId)
        root.background = SkinBackdropDrawable(this); cover.background = SkinBackdropDrawable(this)
        page.setBackgroundColor(skin.page)
        tools.background = null
        dock.background = phoneSurface(0)
        urlPill.background = phoneSurface(28,skin.solid,true)
        address.background = null
        count.setTextColor(skin.ink)
        count.background = android.graphics.drawable.InsetDrawable(
            android.graphics.drawable.GradientDrawable().apply {
                cornerRadius=dp(7).toFloat(); setStroke(dp(2),skin.ink)
            },dp(9),dp(10),dp(9),dp(10))
        listOf(backButton, forwardButton, reloadButton).forEach {
            it.imageTintList = ColorStateList.valueOf(skin.ink)
            it.background = RippleDrawable(ColorStateList.valueOf(0x26808080),null,null)
        }
        memoryStatus.setTextColor(skin.muted)
        memoryButton.imageTintList = ColorStateList.valueOf(skin.muted)
        (memoryButton.parent as View).background = null
        addTabButton.imageTintList = ColorStateList.valueOf(INK)
        addTabButton.background = pressable(phoneSurface(24,skin.accent))
        aiButton.setTextColor(skin.ink); aiButton.background = pressable(phoneSurface(24))
        menuButton.setTextColor(skin.ink); menuButton.background = null
        starButton.setTextColor(skin.ink)
        progress.progressTintList = ColorStateList.valueOf(skin.accent)
        window.statusBarColor = android.graphics.Color.TRANSPARENT; window.navigationBarColor = android.graphics.Color.TRANSPARENT
        if (Build.VERSION.SDK_INT >= 30) {
            val flags = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS or WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
            window.insetsController?.setSystemBarsAppearance(if (skin.dark) 0 else flags, flags)
        } else @Suppress("DEPRECATION") run { window.decorView.systemUiVisibility = if (skin.dark) 0 else View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR or View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR }
        paintTabStrip()
        coverFor = "<skin-refresh>"; Browser.tab?.let(::tabChanged)
        panels.skinChanged()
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
    private val previewTask = Runnable { capturePreview() }
    fun schedulePreview(tab: Tab) {
        if (tab !== Browser.tab || tab.private || !visible) return
        view.removeCallbacks(previewTask)
        view.postDelayed(previewTask, 650)
    }
    fun capturePreview() {
        view.removeCallbacks(previewTask)
        val tab = Browser.tab ?: return
        if (!visible || shielded || tab.private || tab.full || tab.failed != null) return
        PagePreviews.capture(view,tab) { bitmap -> panels.previewReady(tab,bitmap) }
    }

    fun showTab() {
        val tab = Browser.tab ?: return
        closeFind()
        val session = tab.wake()
        if (view.session !== session) { if (view.session != null) view.releaseSession(); if (session != null) { view.coverUntilFirstPaint(shade(R.color.page)); view.setSession(session) } }
        session?.setActive(visible)
        val other = Browser.splitTab
        if (other == null) {
            if (page.indexOfChild(splitViews) >= 0) page.removeView(splitViews)
            if (primarySlot.parent !== page) { primarySlot.away(); page.addView(primarySlot, 0, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT)) }
            if (secondaryView.session != null) secondaryView.releaseSession()
        } else {
            if (page.indexOfChild(primarySlot) >= 0) page.removeView(primarySlot)
            if (splitViews.parent !== page) page.addView(splitViews, 0, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
            if (primarySlot.parent !== splitViews) { primarySlot.away(); splitViews.addView(primarySlot, 0, LinearLayout.LayoutParams(0, MATCH_PARENT, 1f)) }
            if (secondarySlot.parent !== splitViews) { secondarySlot.away(); splitViews.addView(secondarySlot, LinearLayout.LayoutParams(0, MATCH_PARENT, 1f)) }
            val secondSession = other.wake()
            if (secondaryView.session !== secondSession) { if (secondaryView.session != null) secondaryView.releaseSession(); if (secondSession != null) { secondaryView.coverUntilFirstPaint(shade(R.color.page)); secondaryView.setSession(secondSession) } }
            secondSession?.setActive(visible)
            if (view.session !== null) view.session?.setActive(visible)
            paintSplitLabels(tab, other)
        }
        if (tab.private || lockEnabled || shielded) window.addFlags(WindowManager.LayoutParams.FLAG_SECURE) else window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
        coverFor = ""
        tabChanged(tab); panels.refresh()
    }
    private fun paintSplitLabels(active: Tab, other: Tab) {
        fun badge(slot: FrameLayout, tab: Tab, selected: Boolean) {
            val label = (slot.getChildAt(slot.childCount - 1) as? TextView) ?: TextView(this).also {
                it.font(12.5f, 700); it.gravity = Gravity.CENTER; it.setTextColor(ink); it.background = pressable(box(shade(R.color.solid), 999, 1)); it.elevation = dp(5).toFloat()
                slot.addView(it, FrameLayout.LayoutParams(WRAP_CONTENT, dp(36), Gravity.TOP or Gravity.END).apply { setMargins(0, dp(8), dp(8), 0) })
            }
            label.text = if (selected) "● ${tab.title.ifBlank { hostOf(tab.url).ifBlank { "This page" } }}" else "Use ${tab.title.ifBlank { hostOf(tab.url).ifBlank { "other page" } }}"
            label.contentDescription = if (selected) "Active split page" else "Switch browser controls to ${tab.title.ifBlank { hostOf(tab.url) }}"
            label.isClickable = !selected
            label.alpha = if (selected) .85f else 1f
            label.setOnClickListener { if (!selected) Browser.show(tab) }
        }
        badge(primarySlot, active, true); badge(secondarySlot, other, false)
    }
    /** While a page of LEVI is open, a screen reader must not read the website under it. */
    fun behind(hidden: Boolean) { (root.getChildAt(0)).importantForAccessibility = if (hidden) View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS else View.IMPORTANT_FOR_ACCESSIBILITY_AUTO }
    fun release(session: GeckoSession) { if (view.session === session) view.releaseSession(); if (secondaryView.session === session) secondaryView.releaseSession() }
    fun refresh() { coverFor = ""; Browser.tab?.let(::tabChanged); panels.refresh() }
    fun queueChanged() { if (Browser.tab?.url == null) refresh() else panels.refresh() }
    fun breakReminder() { say("You have been browsing for ${Browser.breakEvery} minutes.", "Take a break") { panels.breakNow() } }
    fun tabChanged(tab: Tab) {
        if (tab !== Browser.tab) { paintTabStrip(); panels.tabChanged(); return }
        Browser.splitTab?.let { paintSplitLabels(tab, it) }
        // A tab that fell asleep while open comes back when it is shown again.
        val want = tab.failed ?: if (tab.url == null) "home" else ""
        val key = if (tab.failed != null) "error:${tab.id}:$want:${tab.beachCode}" else want
        if (key != coverFor || coverFor.isEmpty() && cover.visibility != View.GONE) {
            clearBeach()
            coverFor = key; cover.removeAllViews()
            if (want == "home") cover.addView(scroll(panels.home())) else if (want.isNotEmpty()) {
                beach = tab.beachCode?.let { code ->
                    runCatching { beachView(tab, code) }.getOrNull()
                }
                cover.addView(beach ?: scroll(problem(tab, want)))
            }
            cover.visibility = if (want.isEmpty()) View.GONE else View.VISIBLE
        }
        progress.progress = tab.progress; progress.visibility = if (tab.loading) View.VISIBLE else View.INVISIBLE
        progress.progressTintList = ColorStateList.valueOf(Browser.here.color)
        val url = tab.url
        urlPill.visibility = if (url == null) View.GONE else View.VISIBLE
        address.text = when { url == null -> "Search or type an address"; url.startsWith("https://") || url.startsWith("http://") -> (if (url.startsWith("http://")) "Not secure · " else "") + hostOf(url); else -> url }
        address.setTextColor(ink)
        address.contentDescription = "Address: ${address.text}"
        backButton.isEnabled = tab.canBack; backButton.alpha = if (tab.canBack) 1f else .45f
        forwardButton.isEnabled = tab.canForward; forwardButton.alpha = if (tab.canForward) 1f else .45f
        reloadButton.setImageResource(if (tab.loading) R.drawable.ic_stop else R.drawable.ic_reload)
        reloadButton.contentDescription = if (tab.loading) "Stop loading" else "Reload"
        starButton.text = if (Browser.bookmarked(Browser.tab?.url) == null) "☆" else "★"
        starButton.isEnabled = Browser.tab?.let { !it.private && it.url != null } == true
        starButton.alpha = if (starButton.isEnabled) 1f else .45f
        spaceButton.removeAllViews(); spaceButton.addView(badge(Browser.here).apply { background=phoneSurface(20,Browser.here.color,true) }, FrameLayout.LayoutParams(dp(36), dp(36), Gravity.CENTER)); spaceButton.contentDescription = "Space: ${Browser.here.name}"
        paintTabStrip()
        fullScreen(tab.full)
    }
    private fun scroll(inside: View) = ScrollView(this).apply { isFillViewport = true; addView(inside) }
    private fun problem(tab: Tab, text: String) = column(heading(text, 22f), label(tab.url.orEmpty(), 14f, quiet = true, lines = 3).margins(top = 8)).apply {
        pad(24, 48); gravity = Gravity.START
        if (text.startsWith("This site is set aside") && tab.url != null) {
            addView(button("Open for 5 minutes", shade(R.color.yellow), R.drawable.ic_forward) { Browser.allowFocusFor(tab.url!!); tab.go(tab.url!!) }.margins(top = 20))
            addView(button("End focus mode", shade(R.color.solid)) { Browser.setFocus(0); tab.go(tab.url!!) }.margins(top = 8))
        } else addView(button("Try again", shade(R.color.yellow), R.drawable.ic_reload) { tab.url?.let(tab::go) }.margins(top = 20))
    }
    private var wasFull = false
    @Suppress("DEPRECATION")
    private fun fullScreen(on: Boolean) {
        tools.visibility = if (on) View.GONE else View.VISIBLE
        dock.visibility = tools.visibility
        aiButton.visibility = if (on) View.GONE else View.VISIBLE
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
        root.addView(box, FrameLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT, Gravity.BOTTOM).apply { setMargins(dp(12), 0, dp(12), dp(125)) })
        note = box; root.removeCallbacks(hideNote); root.postDelayed(hideNote, 4000L + text.length * 60)
    }
    fun copy(text: String) { getSystemService(ClipboardManager::class.java).setPrimaryClip(ClipData.newPlainText("LEVI", text)) }
    fun share(text: String) = startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text), null))
    fun confirm(title: String, text: String, yes: String, act: () -> Unit) { AlertDialog.Builder(this, dialogStyle).setTitle(title).setMessage(text).setPositiveButton(yes) { _, _ -> act() }.setNegativeButton("Cancel", null).show().leviAccent(this) }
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
    fun passwordSettings() {
        try { startActivity(Intent("android.settings.AUTOFILL_SERVICE_SETTINGS")) }
        catch (_: Exception) { startActivity(Intent(Settings.ACTION_SETTINGS)); say("Choose your password manager under Passwords and autofill in Android Settings.") }
    }
    fun pageMenu(tab: Tab, element: GeckoSession.ContentDelegate.ContextElement) {
        val link = element.linkUri; val source = element.srcUri; val rows = ArrayList<Pair<String, () -> Unit>>()
        if (link != null) {
            rows += "Open in a new tab" to { val new = Browser.open(link, tab.spaceId, tab.private, false); say("Opened in a new tab.", "Show") { Browser.show(new) } }
            if (!tab.private) rows += "Open in a private tab" to { Browser.open(link, tab.spaceId, true) }
            for (space in Browser.spaces) if (space.id != tab.spaceId && !tab.private) rows += "Open in ${space.name}" to { Browser.openAssigned(link, space.id, false) }
            rows += "Copy link" to { copy(link) }; rows += "Share link" to { share(link) }
        }
        if (source != null && source.startsWith("http")) {
            val name = if (element.type == GeckoSession.ContentDelegate.ContextElement.TYPE_IMAGE) "image" else "file"
            rows += "Open $name in a new tab" to { Browser.open(source, tab.spaceId, tab.private) }; rows += "Copy address of $name" to { copy(source) }
        }
        if (rows.isEmpty()) return
        AlertDialog.Builder(this, dialogStyle).setTitle(element.linkText?.trim()?.take(80)?.ifEmpty { null } ?: hostOf(link ?: source)).setItems(rows.map { it.first }.toTypedArray()) { _, at -> rows[at].second() }.show().leviAccent(this)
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
    override fun onActivityResult(code: Int, result: Int, data: Intent?) {
        if (code != 72) { results.remove(code)?.invoke(data.takeIf { result == RESULT_OK }); return }
        if (!askingCredential) return
        askingCredential = false
        val continuation = approved
        approved = null
        val change = requestedLock
        requestedLock = null
        if (result != RESULT_OK) {
            if (shielded) finish()
            return
        }
        if (change != null) {
            lockPrefs.edit().putBoolean("enabled", change).apply()
            if (change) window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
            panels.refresh()
        }
        reveal()
        continuation?.invoke()
    }
    fun importBookmarks() {
        val pick = Intent(Intent.ACTION_OPEN_DOCUMENT).setType("*/*").addCategory(Intent.CATEGORY_OPENABLE)
        result(pick) { choice ->
            val uri = choice?.data ?: return@result
            Thread {
                val imported = runCatching {
                    val raw = contentResolver.openInputStream(uri)?.bufferedReader(Charsets.UTF_8)?.use { it.readText() } ?: error("Could not read that file.")
                    parseBookmarks(raw)
                }.getOrElse { error -> Browser.main.post { say("Could not import bookmarks: ${error.message ?: "check the file"}.") }; return@Thread }
                Browser.main.post {
                    val existing = Browser.bookmarks.filter { it.spaceId == Browser.space }.mapTo(HashSet()) { it.url }
                    var added = 0
                    imported.forEach { (title, address) -> if (address !in existing) { Browser.bookmarks += Bookmark(Browser.space, address, title.ifBlank { hostOf(address) }); existing += address; added++ } }
                    Browser.save(); say(if (added == 0) "No new bookmarks found." else "Imported $added bookmark${if (added == 1) "" else "s"} into ${Browser.here.name}.")
                    panels.refresh()
                }
            }.start()
        }
    }
    private fun parseBookmarks(raw: String): List<Pair<String, String>> {
        fun safe(value: String): String? = runCatching { Uri.parse(value.trim().replace("&amp;", "&").replace("&quot;", "\"").replace("&#39;", "'")).normalizeScheme() }.getOrNull()
            ?.takeIf { it.scheme == "https" || it.scheme == "http" }?.toString()
        if (raw.trimStart().startsWith("{") || raw.trimStart().startsWith("[")) {
            val rows = runCatching { JSONArray(raw) }.getOrElse { JSONObject(raw).optJSONArray("bookmarks") ?: JSONArray() }
            return (0 until rows.length()).mapNotNull { index ->
                val row = rows.optJSONObject(index) ?: return@mapNotNull null
                val url = safe(row.optString("url")) ?: return@mapNotNull null
                row.optString("title") to url
            }
        }
        val link = Regex("(?is)<a\\b[^>]*href\\s*=\\s*(['\\\"])(.*?)\\1[^>]*>(.*?)</a>")
        return link.findAll(raw).mapNotNull { match ->
            val url = safe(match.groupValues[2]) ?: return@mapNotNull null
            val title = match.groupValues[3].replace(Regex("(?is)<[^>]+>"), "").replace("&amp;", "&").replace("&quot;", "\"").replace("&#39;", "'").replace("&lt;", "<").replace("&gt;", ">").trim()
            title to url
        }.toList()
    }
    fun exportBookmarks() {
        val pick = Intent(Intent.ACTION_CREATE_DOCUMENT).setType("text/html").addCategory(Intent.CATEGORY_OPENABLE).putExtra(Intent.EXTRA_TITLE, "LEVI Bookmarks.html")
        result(pick) { choice ->
            val uri = choice?.data ?: return@result
            val rows = Browser.bookmarks.filter { it.spaceId == Browser.space }
            fun escape(text: String) = text.replace("&", "&amp;").replace("\"", "&quot;").replace("<", "&lt;").replace(">", "&gt;")
            val html = "<!DOCTYPE NETSCAPE-Bookmark-file-1>\n<meta charset=\"utf-8\"><title>LEVI Bookmarks</title><h1>LEVI Bookmarks · ${escape(Browser.here.name)}</h1><dl>\n" + rows.joinToString("\n") { "<dt><a href=\"${escape(it.url)}\">${escape(it.title)}</a>" } + "\n</dl>\n"
            Thread { val saved = runCatching { contentResolver.openOutputStream(uri)?.bufferedWriter(Charsets.UTF_8)?.use { it.write(html) } ?: error("Could not write to that location.") }.isSuccess; Browser.main.post { say(if (saved) "Exported ${rows.size} bookmarks." else "Could not save the bookmarks file.") } }.start()
        }
    }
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
        val expected = header("Content-Length")?.toLongOrNull()?.takeIf { it >= 0 && header("Content-Encoding").isNullOrEmpty() }
        val transfer = TransferProgress(name,expected,Browser.space,Browser.tab?.takeIf { it.private }?.id)
        val size = header("Content-Length")?.toLongOrNull()?.let { " (${sizeText(it)})" }.orEmpty()
        var chosen = false
        AlertDialog.Builder(this, dialogStyle).setTitle("Download this file?").setMessage("$name$size\nfrom ${hostOf(response.uri)}" + if (name.endsWith(".apk", true)) "\n\nThis file can install an app. Only continue if you trust the website." else "")
            .setPositiveButton("Download") { _, _ ->
                chosen = true
                if (Build.VERSION.SDK_INT >= 29) save(body, name, type, transfer) else permissions(listOf(Manifest.permission.WRITE_EXTERNAL_STORAGE)) { if (it) save(body, name, type, transfer) else body.close() }
            }.setNegativeButton("Cancel", null).setOnDismissListener { if (!chosen) Thread { body.close() }.start() }.show().leviAccent(this)
    }
    private fun save(body: InputStream, name: String, type: String?, transfer: TransferProgress) {
        TransferProgress.rows.add(0,transfer)
        say("Downloading $name","Show") { downloads() }; val context = Browser.app
        Thread {
            var row: Uri? = null; var file: File? = null
            val done = runCatching {
                if (Build.VERSION.SDK_INT >= 29) {
                    row = context.contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, ContentValues().apply { put(MediaStore.Downloads.DISPLAY_NAME, name); if (type != null && '.' !in name) put(MediaStore.Downloads.MIME_TYPE, type); put(MediaStore.Downloads.IS_PENDING, 1) })!!
                    context.contentResolver.openOutputStream(row!!)!!.use { out -> body.use { transfer.copy(it,out) } }
                    context.contentResolver.update(row!!, ContentValues().apply { put(MediaStore.Downloads.IS_PENDING, 0) }, null, null)
                } else {
                    @Suppress("DEPRECATION") val folder = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS).apply { mkdirs() }
                    file = generateSequence(0) { it + 1 }.map { File(folder, if (it == 0) name else "${name.substringBeforeLast('.')} ($it).${name.substringAfterLast('.', "")}") }.first { !it.exists() }
                    file!!.outputStream().use { out -> body.use { transfer.copy(it,out) } }
                }
            }
            if (done.isFailure) runCatching { row?.let { context.contentResolver.delete(it, null, null) }; file?.delete() }
            Browser.main.post {
                transfer.result = done.isSuccess
                TransferProgress.rows.filter { it.result != null }.drop(40).forEach { TransferProgress.rows.remove(it) }
                if (transfer.space != Browser.space || (transfer.privateTab != null && Browser.tab?.id != transfer.privateTab)) return@post
                Browser.screen?.run { if (done.isSuccess) say("$name is in Downloads.", "Show") { downloads() } else say("$name was not downloaded completely. Try again.") } }
        }.start()
    }
    fun downloads() = panels.downloadsPanel()
    fun systemDownloads() { try { startActivity(Intent(android.app.DownloadManager.ACTION_VIEW_DOWNLOADS)) } catch (_: Exception) { say("Open your Files app to see Downloads.") } }
}
