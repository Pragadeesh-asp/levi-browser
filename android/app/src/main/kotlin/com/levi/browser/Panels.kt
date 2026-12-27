package com.levi.browser

import android.text.InputType
import android.text.format.DateFormat
import android.app.AlertDialog
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.view.inputmethod.EditorInfo
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import java.util.Date

/** The pages of LEVI itself. One is open at a time, over the website; it is built again when something changes. */
class Panels(private val at: MainActivity) {
    private val column = LinearLayout(at).apply { orientation = LinearLayout.VERTICAL }
    private val title = at.heading("", 24f)
    private val memoryStatus = at.label("Memory · measuring…", 12f, 600, quiet = true, lines = 1).apply { contentDescription = "LEVI memory usage; measuring" }
    private val head = at.column(
        at.row(title.sized(0, WRAP_CONTENT, 1f), at.iconButton(R.drawable.ic_stop, "Close") { close() }) { pad(20, 8, 10, 2) },
        memoryStatus.apply { pad(22, 0, 10, 6) },
    )
    private val scroller = ScrollView(at).apply { addView(column); isFillViewport = true; clipToPadding = false }
    private val composer = at.column()
    val layer = at.column {
        addView(head.sized(MATCH_PARENT,WRAP_CONTENT))
        addView(scroller.sized(MATCH_PARENT, 0, 1f))
        addView(composer.sized(MATCH_PARENT, WRAP_CONTENT))
        background = SkinBackdropDrawable(at); isClickable = true; visibility = View.GONE
    }
    private var toolsSheet: ToolsSheet? = null

    private fun resetSheet() {
        val sheet = toolsSheet ?: return
        layer.removeView(sheet)
        toolsSheet = null
        layer.background = SkinBackdropDrawable(at)
        scroller.visibility = View.VISIBLE
        composer.visibility = View.VISIBLE
    }

    private var build: (() -> Unit)? = null
    private var settingsChild = false
    private var typing = false
    private val timer = Handler(Looper.getMainLooper())
    private var breakRunnable: Runnable? = null
    private val isOpen get() = layer.visibility == View.VISIBLE

    private val launcherMemory = at.label("Measuring…",12f,550,quiet=true,lines=1).apply {
        gravity=Gravity.CENTER_VERTICAL or Gravity.END
        contentDescription="LEVI memory usage"
    }
    fun memoryChanged(text: String) {
        launcherMemory.text = text.removePrefix("Memory · ").removePrefix("Memory usage · ")
        launcherMemory.contentDescription = "LEVI memory usage: $text"
        toolsSheet?.updateMemory(text)
        memoryStatus.text = text
        memoryStatus.contentDescription = "LEVI memory usage: ${text.removePrefix("Memory · ").removePrefix("Memory usage · ")}"
    }

    private fun open(name: String, top: Boolean = true, content: () -> Unit) {
        resetSheet()
        if (title.text == "Breathing break" && name != "Breathing break") stopBreak()
        composer.removeAllViews()
        composer.background=null
        layer.layoutParams = FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT)
        head.visibility = if (top) View.VISIBLE else View.GONE
        at.behind(true); title.text = name; typing = false; build = content; draw(); scroller.scrollTo(0, 0)
        if (!isOpen) {
            layer.visibility = View.VISIBLE
            if (Browser.motion) { layer.alpha = 0f; layer.animate().alpha(1f).setDuration(120).start() } else layer.alpha = 1f
        }
    }
    private fun draw() { column.removeAllViews(); column.pad(18, 8, 18, 28); build?.invoke() }
    fun close() { settingsChild = false; resetSheet(); composer.removeAllViews(); stopBreak(); at.behind(false); at.keyboard(false, layer); layer.visibility = View.GONE; column.removeAllViews(); build = null }
    fun back(): Boolean {
        if (!isOpen) return false
        if (settingsChild) {
            settingsChild=false
            at.keyboard(false, layer)
            settings()
        } else close()
        return true
    }
    fun refresh() { if (isOpen && !typing) draw() }
    fun skinChanged() {
        if (toolsSheet == null) layer.background = SkinBackdropDrawable(at)
        title.font(24f, 750, true)
        memoryStatus.font(12f, 600); memoryStatus.setTextColor(at.muted)
        ((head.getChildAt(0) as? LinearLayout)?.getChildAt(1) as? android.widget.ImageButton)?.let {
            it.imageTintList = android.content.res.ColorStateList.valueOf(at.ink)
            it.background = at.pressable(at.box(at.shade(R.color.solid), 12, 0))
        }
        if (isOpen && !typing) draw()
    }
    fun tabChanged() { if (isOpen && title.text == "Tabs") refresh() }
    private fun add(view: View) { column.addView(view, view.layoutParams ?: LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT)) }
    private fun head(text: String) = add(at.heading(text, 18f).margins(2, 12, 0, 8))
    private fun buttons(vararg views: View) = Flow(at).apply { views.forEach(::addView) }

    private var skinsOpen = false
    private var tip = 0

    fun mascot(): View {
        val (name, art) = when (Browser.skinId) {
            "a" -> "Patch" to R.drawable.mascot_a
            "c" -> "Nox" to R.drawable.mascot_c
            "d" -> "Dusk" to R.drawable.mascot_d
            "e" -> "Rivet" to R.drawable.mascot_e
            "f" -> "Coin" to R.drawable.mascot_f
            else -> "Floe" to R.drawable.mascot_b
        }
        val tips = listOf("Ask a question", "Explain a page", "Compare tabs", "Ask about text")
        val caption = at.label(tips[tip], 11f, 650, lines = 1).apply { gravity = Gravity.CENTER }
        val figure = android.widget.ImageView(at).apply { setImageResource(art); adjustViewBounds = true }
        return at.column {
            background = at.pressable(at.box(at.shade(R.color.solid), 16))
            pad(2, 2, 5, 6)
            addView(at.label("●  $name", 12f, 750, lines = 1).apply { gravity = Gravity.CENTER; setTextColor(INK); background = at.box(Browser.here.color, 12, 0) }.sized(MATCH_PARENT, 25))
            addView(figure.sized(MATCH_PARENT, 0, 1f))
            addView(caption.sized(MATCH_PARENT, 22))
            setOnClickListener {
                tip = (tip + 1) % tips.size
                caption.text = tips[tip]
                if (Browser.motion) figure.animate().translationY(-at.dp(5).toFloat()).setDuration(110).withEndAction { figure.animate().translationY(0f).setDuration(110).start() }.start()
            }
            asButton()
        }
    }

    private var showSetup = false

    fun launcher(): Unit = open("Choose a Space", false) {
        (launcherMemory.parent as? android.view.ViewGroup)?.removeView(launcherMemory)
        val top = at.row(at.heading("LEVI",22f), launcherMemory.sized(0,WRAP_CONTENT,1f).margins(left=8),
            at.iconButton(R.drawable.ic_stop,"Close") { close() })
        add(top.sized(MATCH_PARENT,WRAP_CONTENT))
        add(at.heading("Choose a Space",30f).margins(top=22,bottom=6))
        add(at.label("Separate tabs, history and sign-ins.",15f,quiet=true).margins(bottom=22))
        val list = at.column { background = at.phoneSurface(); pad(12,6) }
        for (space in Browser.spaces) {
            val n = Browser.tabsOf(space.id).count { it.url != null && !it.private }
            val detail = when(n) { 0 -> "No open pages"; 1 -> "1 tab"; else -> "$n tabs" }
            val initials = at.badge(space,44).apply { background=at.phoneSurface(24,space.color) }
            val words = at.column(at.label(space.name,17f,650,lines=1),
                at.label(if (at.protectedSpace(space.id)) "$detail · Locked" else detail,13f,quiet=true))
            val choose = at.row(initials,words.sized(0,WRAP_CONTENT,1f).margins(left=14)) {
                minimumHeight=at.dp(74)
                contentDescription="Open Space ${space.name}"
                setOnClickListener { close(); Browser.switch(space.id) }; asButton()
            }
            list.addView(at.row(choose.sized(0,WRAP_CONTENT,1f),
                at.iconButton(R.drawable.ic_edit,"Change ${space.name}") { edit(space) }))
            list.addView(View(at).apply { setBackgroundColor((at.ink and 0xffffff) or 0x16000000) }
                .sized(MATCH_PARENT,1).margins(left=58))
        }
        list.addView(at.item(R.drawable.ic_plus,"New Space") { edit(null) })
        add(list.sized(MATCH_PARENT,WRAP_CONTENT).margins(bottom=16))
        add(at.item(R.drawable.ic_levi,"Skins",leviSkin(Browser.skinId).name) {
            skinsOpen = !skinsOpen; draw()
        }.apply {
            background=at.pressable(at.phoneSurface())
            pad(16,12)
            addView(at.label(if(skinsOpen) "−" else "+",21f,650))
            contentDescription=if(skinsOpen) "Collapse skins" else "Expand skins"
        }.sized(MATCH_PARENT,WRAP_CONTENT).margins(bottom=12))
        if (skinsOpen) skinChoices()
        add(at.item(R.drawable.ic_settings,"Sites, links and updates") {
            showSetup = !showSetup; draw()
        }.apply {
            pad(16,10); background=at.pressable(at.phoneSurface())
            addView(at.label(if(showSetup) "−" else "+",21f,650))
        }.sized(MATCH_PARENT,WRAP_CONTENT).margins(bottom=12))
        if (showSetup) launcherSettings()
    }

    private fun skinChoices() {
        val skinGrid = at.column()
        val two = at.resources.configuration.screenWidthDp >= 350 && at.resources.configuration.fontScale <= 1.15f
        var line = at.row()
        for (skin in leviSkins) {
            val selected = Browser.skinId == skin.id
            val preview = at.row().apply {
                listOf(skin.page, skin.solid, skin.accent, skin.teal).forEach { hue ->
                    addView(View(at).apply { background = at.box(hue, 5, 0, skin.edge) }.sized(26, 12).margins(right = 4))
                }
            }.sized(MATCH_PARENT, 16)
            val name = at.label(skin.name, 14f, 750, lines = 1)
            val detail = at.label(skin.detail, 11.5f, quiet = true, lines = 2)
            val state = at.label(if (selected) "✓ Selected" else "Tap to preview", 11f, 650, quiet = !selected, lines = 1)
            val tile = at.column(preview, name.margins(top = 8), detail.margins(top = 2), state.margins(top = 5)) {
                background = at.pressable(at.box(at.shade(R.color.solid), 14, if (selected) 3 else 1))
                pad(10, 10, 10, 12); minimumHeight = at.dp(106)
                contentDescription = "Use skin ${skin.name}${if (selected) ", selected" else ""}"
                setOnClickListener { Browser.skinId = skin.id; Browser.save(); at.applySkin() }; asButton()
            }.sized(0, WRAP_CONTENT, 1f)
            if (!two || line.childCount == 2) line = at.row()
            if (line.childCount == 0) skinGrid.addView(line.sized(MATCH_PARENT,WRAP_CONTENT).margins(bottom=10))
            line.addView(if (line.childCount == 0) tile else tile.margins(left=10))
        }
        add(skinGrid.sized(MATCH_PARENT, WRAP_CONTENT).margins(bottom = 4))
        add(at.switch("Motion effects", "Animate LEVI controls", Browser.motion) { Browser.motion = it; Browser.save() })
    }

    private fun launcherSettings() {
        add(at.card {
            background = at.spacePanel(); pad(14,14,17,17)
            addView(at.heading("Sites and their Spaces", 17f))
            addView(at.label("Choose which Space opens a site from a link, bookmark or address.", 13f, quiet=true).margins(top=5,bottom=10))
            for (space in Browser.spaces) {
                Browser.workspaces.sites(space.id).forEach { site ->
                    addView(at.row(at.label("$site  ·  ${space.name}", 14f, 650).sized(0,WRAP_CONTENT,1f),
                        at.iconButton(R.drawable.ic_stop,"Remove $site") { Browser.workspaces.unroute(site); Browser.save(); draw() }))
                }
            }
            addView(at.button("Assign a site", at.shade(R.color.solid), R.drawable.ic_plus) { assignSite() })
        })
        add(at.card {
            addView(at.heading("Links from other apps",17f))
            addView(at.label("Select LEVI in Android’s default browser settings.",13f,quiet=true).margins(top=6,bottom=10))
            addView(at.button("Default apps") {
                runCatching { at.startActivity(android.content.Intent(android.provider.Settings.ACTION_MANAGE_DEFAULT_APPS_SETTINGS)) }
                    .onFailure { at.say("Open Android Settings → Apps → Default apps.") }
            })
        })
        add(at.card {
            addView(at.heading("Updates",17f))
            addView(at.label("LEVI ${BuildConfig.VERSION_NAME} for Android",13f,quiet=true).margins(top=6,bottom=10))
            addView(at.button("Check releases") { close(); Browser.open("https://github.com/Pragadeesh-asp/levi-browser/releases") })
        })
    }
    private fun assignSite(): Unit = open("Sites and their Spaces") {
        typing = true
        val field = input("", "example.org")
        add(field)
        head("Open this site in")
        for (space in Browser.spaces) add(at.button(space.name, space.color) {
            val host = Workspaces.host(field.text.toString())
            if (host == null) { field.error = "Enter a valid website."; return@button }
            Browser.workspaces.route(host, space.id)
            Browser.save(); at.keyboard(false,field); launcher()
        }.sized(MATCH_PARENT,WRAP_CONTENT).margins(bottom=8))
    }

    private fun navigate(url: String) {
        val current = Browser.tab
        val destination = if (current?.private == true) null else Browser.destination(url)
        if (destination != null && destination != Browser.space) Browser.openAssigned(url, destination)
        else (current ?: Browser.open(null)).go(url)
        at.showTab()
    }

    /* ---------- Address ---------- */
    fun address(): Unit = open("Address", false) {
        typing = true
        val tab = Browser.tab; val results = at.column(); val here = tab?.url.orEmpty()
        val field = EditText(at).apply {
            font(17f, 500); setText(here); hint = "Search or type an address"; setHintTextColor(at.muted); setSingleLine(); setSelectAllOnFocus(true); background = at.phoneSurface(26,at.shade(R.color.solid),true); pad(16, 12, 16, 12)
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI; imeOptions = EditorInfo.IME_ACTION_GO or EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING; contentDescription = "Address"
        }
        fun go(text: String) { if (text.isBlank()) return; close(); navigate(addressOf(text, Browser.search)) }
        fun suggest(text: String) {
            results.removeAllViews()
            val words = text.trim().lowercase(); val found = LinkedHashMap<String, String>()
            // Only from this phone: nothing is sent while you type.
            Browser.bookmarks.filter { it.spaceId == Browser.space }.forEach { if (words in it.title.lowercase() || words in it.url.lowercase()) found[it.url] = it.title }
            Browser.history.filter { it.spaceId == Browser.space }.forEach { if (words in it.title.lowercase() || words in it.url.lowercase()) found.putIfAbsent(it.url, it.title) }
            for ((url, name) in found.entries.take(8)) results.addView(at.item(R.drawable.ic_forward, name.ifEmpty { hostOf(url) }, hostOf(url) + url.substringAfter(hostOf(url), "").take(60)) { go(url) })
            if (here.isNotEmpty() && (text == here || text.isEmpty())) { results.addView(at.item(R.drawable.ic_tabs, "Copy this address") { at.copy(here); close() }, 0); results.addView(at.item(R.drawable.ic_send, "Share this page") { at.share(here); close() }, 1) }
        }
        field.setOnEditorActionListener { _, action, key -> if (action == EditorInfo.IME_ACTION_GO || key?.keyCode == KeyEvent.KEYCODE_ENTER && key.action == KeyEvent.ACTION_DOWN) { go(field.text.toString()); true } else false }
        field.addTextChangedListener(object : android.text.TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
            override fun onTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
            override fun afterTextChanged(s: android.text.Editable?) = suggest(s.toString())
        })
        composer.addView(at.row(field.sized(0, WRAP_CONTENT, 1f), at.iconButton(R.drawable.ic_stop, "Close") { close() }) { pad(14, 8, 6, 10) })
        val engines = android.widget.HorizontalScrollView(at).apply { isHorizontalScrollBarEnabled = false }
        val options = at.row()
        engines.addView(options)
        fun paintEngines() {
            options.removeAllViews()
            searches.forEach { (name, value) ->
                val selected = Browser.search == value
                options.addView(at.button(name, if (selected) Browser.here.color else at.shade(R.color.solid)) {
                    Browser.search = value; Browser.save(); paintEngines(); at.keyboard(true, field)
                }.apply {
                    font(13f, 700); pad(12,4,14,6); isSelected = selected
                }.sized(WRAP_CONTENT,42).margins(right=6))
            }
        }
        paintEngines()
        add(at.row(engines.sized(0, WRAP_CONTENT, 1f), at.button("Go →",at.shade(R.color.yellow)) { go(field.text.toString()) }.margins(left=6)).margins(bottom=10))
        add(results); suggest(if (here.isEmpty()) "" else here); at.keyboard(true, field)
    }

    /* ---------- The start page of a tab ---------- */
    private fun shortcutsHome(): Unit = open("Home shortcuts") {
        repeat(4) { i ->
            val mark = Browser.bookmarks.firstOrNull { it.spaceId == Browser.space && it.slot == i }
            add(at.item(R.drawable.ic_leaf,"Shortcut ${i+1}",mark?.title ?: "Choose a bookmark") { pinSite(i) })
        }
    }

    private fun pinSite(index: Int): Unit = open("Choose shortcut ${index+1}") {
        val marks = Browser.bookmarks.filter { it.spaceId == Browser.space }
        fun setPin(pin: Bookmark?) {
            marks.filter { it.slot == index }.forEach { it.slot = -1 }
            pin?.slot = index
            Browser.save()
            close()
            at.refresh()
        }
        if (marks.any { it.slot == index }) add(at.item(R.drawable.ic_stop,"Clear shortcut") { setPin(null) })
        if (marks.isEmpty()) add(at.label("Bookmark a website with the star first, or import bookmarks from Library.",15f))
        marks.forEach { mark ->
            add(at.item(R.drawable.ic_leaf,mark.title,hostOf(mark.url)) { setPin(mark) })
        }
        add(at.item(R.drawable.ic_library,"Open Library") { library() })
    }

    fun home(): View = at.column {
        pad(20, 12, 20, 28)
        val space = Browser.here; val tab = Browser.tab
        val compact = resources.configuration.screenHeightDp < 600
        val logo = at.row(at.heading("LEV",50f),at.heading("I",50f).apply {
            gravity = Gravity.CENTER
            setTextColor(INK)
            background = at.phoneSurface(13,at.shade(R.color.yellow))
            rotation = 5f
            pad(9,0)
        }.margins(left=3)) { gravity=Gravity.CENTER }
        addView(logo.sized(MATCH_PARENT,WRAP_CONTENT).margins(top=if(compact) 0 else 54))
        addView(at.label(if(tab?.private==true) "Private browsing" else space.name,15f,650,quiet=true,lines=1)
            .apply { gravity=Gravity.CENTER }.sized(MATCH_PARENT,WRAP_CONTENT).margins(top=6,bottom=24))
        val find = at.item(R.drawable.ic_find,"Search or enter address") { address() }.apply {
            background = at.pressable(at.phoneSurface(32,at.shade(R.color.solid),true))
            pad(18,8); minimumHeight=at.dp(58)
            addView(at.label("↗",19f,600))
        }
        addView(find.sized(MATCH_PARENT,WRAP_CONTENT).margins(bottom=26))
        if (tab?.private != true) {
            val pins = Browser.bookmarks.filter { it.spaceId == space.id }
            addView(at.row {
                gravity = Gravity.TOP
                repeat(4) { index ->
                    val pin = pins.firstOrNull { it.slot == index }
                    val name = pin?.title?.ifBlank { hostOf(pin.url) } ?: "Add site"
                    addView(at.column {
                        gravity = Gravity.CENTER_HORIZONTAL
                        addView(at.label(pin?.let { name.take(1).uppercase() } ?: "+",22f,750).apply {
                            gravity = Gravity.CENTER
                            setTextColor(INK)
                            background = at.phoneSurface(17,spaceColors[listOf(0,2,4,3)[index]],true)
                        }.sized(52,52))
                        addView(at.label(name,12f,650,lines=1).apply { gravity=Gravity.CENTER; pad(2,6) })
                        contentDescription = "Shortcut ${index+1}, $name"
                        setOnClickListener { if (pin == null) pinSite(index) else navigate(pin.url) }
                        setOnLongClickListener { pinSite(index); true }
                        asButton()
                    }.sized(0,WRAP_CONTENT,1f))
                }
            }.sized(MATCH_PARENT,WRAP_CONTENT).margins(bottom=12))
        }
        val quick = at.row { gravity=Gravity.TOP }
        fun shortcut(icon: Int, name: String, color: Int, act: () -> Unit) {
            quick.addView(at.column {
                gravity=Gravity.CENTER_HORIZONTAL
                val glyph = android.widget.ImageView(at).apply {
                    setImageResource(icon); setColorFilter(INK); background=at.phoneSurface(18,color); pad(13)
                }
                addView(glyph.sized(52,52))
                addView(at.label(name,12f,650,lines=2).apply { gravity=Gravity.CENTER }.margins(top=8))
                contentDescription=name; setOnClickListener { act() }; asButton()
            }.sized(0,WRAP_CONTENT,1f))
        }
        shortcut(R.drawable.ic_library,"Library",spaceColors[0]) { library() }
        shortcut(R.drawable.ic_tabs,"Tabs",spaceColors[2]) { tabs() }
        shortcut(R.drawable.ic_private,"Private",spaceColors[4]) { Browser.open(null,private=true); address() }
        shortcut(R.drawable.ic_privacy,"Privacy",spaceColors[3]) { privacy() }
        addView(quick.sized(MATCH_PARENT,WRAP_CONTENT).margins(bottom=28))
        if (tab?.private == true) addView(at.card(at.label("Private tab", 17f, 700), at.label("LEVI does not save what you do in this tab. You stay signed out, and websites can still see your visit.", 14.5f, quiet = true).margins(top = 4)))
        if (tab?.private == true) return@column
        val next = Browser.prompts.next(space.id); val limit = Browser.limits.of(space.id)
        if (limit != null || next != null) addView(at.card(fill = space.color) {
            fun words(text: String, size: Float, weight: Int) = at.label(text, size, weight, lines = 3).apply { setTextColor(INK) }
            addView(words(if (limit != null) "Claude’s limit is reached" + (limit.resetAt?.let { ". Ready again in ${timeLeft(it)}." } ?: ".") else "Your next prompt for Claude", 16f, 700))
            if (next != null) { addView(words(next.text, 15f, 400).margins(top = 4, bottom = 12)); addView(buttons(at.button("Open prompt") { Browser.openPrompt(next, space.id) }, at.button("All prompts") { prompts() })) }
        })
        if (Browser.blocker == null && !Browser.blockerOffered) addView(
            at.item(R.drawable.ic_leaf,"Block ads","Set up uBlock Origin") { extensions() }.apply {
                background=at.phoneSurface()
                pad(14,10)
                addView(at.iconButton(R.drawable.ic_stop,"Dismiss") {
                    Browser.blockerOffered=true; Browser.save(); at.refresh()
                })
            }.sized(MATCH_PARENT,WRAP_CONTENT).margins(bottom=16))
        addView(at.item(R.drawable.ic_leaf,"Customize shortcuts","Choose four bookmarks for this Space") { shortcutsHome() })
        val recent = Browser.history.filter { it.spaceId==space.id && Workspaces.web(it.url) }.take(3)
        if (recent.isNotEmpty()) {
            addView(at.heading("Recently visited",18f).margins(top=12,bottom=10))
            addView(at.column {
                background=at.phoneSurface()
                pad(10,6)
                recent.forEach { visit -> addView(at.item(R.drawable.ic_forward,
                    visit.title.ifBlank { hostOf(visit.url) }, hostOf(visit.url)) { navigate(visit.url) }) }
            }.sized(MATCH_PARENT,WRAP_CONTENT))
        }
    }
    private fun block(on: Boolean) {
        at.say(if (Browser.blocker == null) "Adding the ad blocker…" else if (on) "Ads are blocked." else "Ad blocking is off.")
        Browser.setBlocking(on) { problem -> Browser.screen?.run { say(problem ?: if (Browser.blocking) "Ads are blocked." else "Ad blocking is off."); refresh() } }
    }

    fun bookmark() {
        val tab = Browser.tab ?: return
        val url = tab.url ?: return
        if (tab.private || !Workspaces.web(url)) { at.say("Choose a regular web page to bookmark."); return }
        val from = tab.spaceId
        val mark = Bookmark(from, url, tab.title.ifBlank { hostOf(url) })
        open("Save bookmark") {
            add(at.card(at.heading(mark.title, 18f), at.label(url, 13f, quiet = true, lines = 2)))
            head("Where should this be available?")
            fun apply(all: Boolean) {
                val targets = Browser.spaces.filter { all || it.id == from }
                val count = targets.sumOf { Browser.mergeLinks(it.id, listOf(mark), false) }
                close(); at.refresh(); at.say(if (count == 0) "Already saved." else if (count == 1) "Saved in 1 Space." else "Saved in $count Spaces.")
            }
            add(at.button("This Space only", Browser.here.color) { apply(false) }.sized(MATCH_PARENT, WRAP_CONTENT))
            add(at.button("All current Spaces") { apply(true) }.sized(MATCH_PARENT, WRAP_CONTENT).margins(top=10))
            add(at.label("For future Spaces, use Tools → Space tools → Import data.", 13f, quiet=true).margins(top=10))
            if (Browser.bookmarked(url) != null) add(at.button("Remove from this Space") {
                Browser.bookmarks.removeAll { it.spaceId == from && it.url == url }
                Browser.save(); close(); at.refresh()
            }.margins(top=16))
        }
    }

    private fun webTabs(id: String) = Browser.tabsOf(id).filterNot { it.private }.mapNotNull { tab ->
        tab.url?.takeIf(Workspaces::web)?.let { Bookmark(id, it, tab.title.ifBlank { hostOf(it) }) }
    }

    fun spaceTools(): Unit = open("Space tools") {
        val id = Browser.space
        val live = Browser.tabsOf(id).filterNot { it.private }
        add(at.card {
            background = at.spacePanel(); pad(14,14,17,17)
            addView(at.heading(Browser.here.name + "  ·  LEVI Pulse", 20f))
            fun metric(name: String): android.widget.TextView {
                val value = at.label("…", 16f, 750, lines=1)
                val box = at.column(at.label(name,12f,650,quiet=true), value) {
                    background = at.box(at.shade(R.color.solid), 12, 2)
                    pad(10,8,12,10)
                }.sized(0,WRAP_CONTENT,1f)
                value.tag = box
                return value
            }
            val memory = metric("Space pages")
            val cpu = metric("App CPU")
            val charge = metric("Battery")
            val privacy = metric("Gecko blocks")
            addView(at.row(memory.tag as View,(cpu.tag as View).margins(left=8)).sized(MATCH_PARENT,WRAP_CONTENT).margins(top=10))
            addView(at.row(charge.tag as View,(privacy.tag as View).margins(left=8)).sized(MATCH_PARENT,WRAP_CONTENT).margins(top=8))
            val summary = at.label("", 12f, 650)
            addView(summary.margins(top=10))
            var previousTime = android.os.SystemClock.elapsedRealtime()
            var previousCpu = android.os.Process.getElapsedCpuTime()
            fun poll() {
                if (!summary.isAttachedToWindow || Browser.space != id || !at.hasWindowFocus()) return
                val elapsed = android.os.SystemClock.elapsedRealtime()
                val used = android.os.Process.getElapsedCpuTime()
                if (elapsed - previousTime > 500) cpu.text = "%.1f%%".format(100.0 * (used - previousCpu) / (elapsed - previousTime))
                previousTime = elapsed; previousCpu = used
                val battery = at.getSystemService(android.os.BatteryManager::class.java).getIntProperty(android.os.BatteryManager.BATTERY_PROPERTY_CAPACITY)
                charge.text = if (battery in 0..100) "$battery%" else "Unavailable"
                privacy.text = live.sumOf { it.blocked }.toString()
                summary.text = "${live.count { it.session == null && it.url != null }} asleep  ·  100% CPU = one core in the app process"
                Browser.measure { use ->
                    memory.text = if (use == null) "Unavailable" else sizeText(live.sumOf { use.tabs[it.id] ?: 0 })
                }
            }
            summary.post(object : Runnable {
                override fun run() {
                    if (!summary.isAttachedToWindow) return
                    poll()
                    summary.postDelayed(this, 3000)
                }
            })
        })
        val actions = Flow(at)
        fun tool(name: String, icon: Int, run: () -> Unit) {
            val width = at.resources.configuration.screenWidthDp
            val w = if (width < 340) width - 42 else (width - 40) / (if (width >= 600) 3 else 2) - 8
            actions.addView(at.button(name, at.shade(R.color.solid), icon, run).apply { font(13f,700); pad(8,6,10,8) }.sized(w, WRAP_CONTENT))
        }
        tool("Space Lock", R.drawable.ic_key) { lockSettings() }
        tool("Import data", R.drawable.ic_download) { transfer(true) }
        tool("Pulse", R.drawable.ic_meter) { memory() }
        tool("Privacy", R.drawable.ic_privacy) { privacy() }
        tool("Active tab limit", R.drawable.ic_tabs) { limits() }
        tool("Focus Mode", R.drawable.ic_leaf) { focus() }
        tool("Snapshots", R.drawable.ic_copy) { snapshots() }
        tool("Tab Islands", R.drawable.ic_split) { islands() }
        tool("LEVI Connect", R.drawable.ic_send) { connect() }
        tool("Space Transfer", R.drawable.ic_forward) { transfer(false) }
        tool("Extensions", R.drawable.ic_privacy) { extensions() }
        tool("Edit Space", R.drawable.ic_edit) { edit(Browser.here) }
        add(actions)
    }

    private fun extensions(): Unit = open("Extension compatibility") {
        add(at.card(at.heading("uBlock Origin"), at.label("Compatible with GeckoView. Installed from Mozilla Add-ons when enabled.",14f,quiet=true)))
        add(at.switch("Block ads", "Apply across Spaces", Browser.blocking) { block(it) })
        head("Chrome Web Store")
        add(at.label("Chrome extension packages cannot run in this Android build. LEVI uses GeckoView. Only the integrated add-ons are available here."))
    }

    private fun lockSettings(): Unit = open("Space Lock") {
        val space = Browser.here
        add(at.card {
            addView(at.heading(space.name))
            addView(at.label("Ask for Android device verification when entering this Space from another Space or copying its data. This also enables the browser lock. Anyone who knows the phone credential can unlock it.",14f,quiet=true).margins(top=8,bottom=12))
            addView(at.button(if (at.protectedSpace(space.id)) "Remove extra check" else "Require verification", space.color) { at.changeSpaceCheck(space.id) })
        })
        add(at.card {
            addView(at.heading(if (at.lockEnabled) "All Spaces locked on exit" else "Protect all Spaces"))
            addView(at.label("Android will ask for your device credential when LEVI opens or returns from the background. This protects the entire browser, including imports. It does not encrypt individual profiles.",14f,quiet=true).margins(top=8,bottom=12))
            addView(at.button(if (at.lockEnabled) "Disable Space Lock" else "Enable Space Lock", Browser.here.color) { at.changeDeviceLock() })
        })
    }

    private fun limits(): Unit = open("Active tab limit") {
        add(at.label("Keep recent tabs awake in this Space. Playing media, prompts and split view stay active."))
        val id = Browser.space
        for (n in Workspaces.limits) {
            val selected = Browser.workspaces.limit(id) == n
            val name = if (n == 0) "Automatic" else "$n active tabs"
            add(at.button(if (selected) "✓  $name" else name, if (selected) Browser.here.color else at.shade(R.color.solid)) {
                Browser.workspaces.setLimit(id,n); Browser.save(); Browser.trimTabs(); refresh()
            }.sized(MATCH_PARENT,WRAP_CONTENT).margins(top=10))
        }
    }

    private fun transfer(importing: Boolean): Unit = open(if (importing) "Import data" else "Space Transfer") {
        val id = Browser.space
        add(at.label(if (importing) "Copy into ${Browser.here.name} from another Space." else "Choose a destination for links from ${Browser.here.name}."))
        add(at.label("Duplicates are skipped. Private tabs, sign-ins and Android passwords stay separate.", 13f, quiet=true).margins(top=6,bottom=12))
        if (Browser.spaces.size == 1) add(at.button("New Space") { edit(null) })
        for (other in Browser.spaces.filterNot { it.id == id }) {
            val source = if (importing) other.id else id
            val target = if (importing) id else other.id
            add(at.card {
                addView(at.heading(other.name))
                fun copy(label: String, rows: List<Bookmark>, tabs: Boolean) {
                    addView(at.button("$label  ·  ${rows.size}") {
                        val check = listOf(source,target).firstOrNull { at.protectedSpace(it) }
                        if (check == null) pickLinks(source,target,rows,tabs)
                        else at.withCredential(check) { pickLinks(source,target,rows,tabs) }
                    }.apply { isEnabled = rows.isNotEmpty(); if (!isEnabled) alpha = .5f }.sized(MATCH_PARENT,WRAP_CONTENT).margins(top=8))
                }
                copy("Bookmarks", Browser.bookmarks.filter { it.spaceId == source && Workspaces.web(it.url) }, false)
                copy("Open tabs", webTabs(source), true)
            })
        }
    }
    private fun pickLinks(source: String, target: String, rows: List<Bookmark>, tabs: Boolean) {
        val selected = rows.toMutableSet()
        open("Copy to " + Browser.spaceName(target)) {
            typing = true
            add(at.button("Copy selected", Browser.here.color) {
                if (Browser.spaces.none { it.id == source } || selected.isEmpty()) { at.say("Choose at least one link."); return@button }
                val count = Browser.mergeLinks(target, selected.toList(), tabs)
                close(); at.refresh(); at.say(if (count == 1) "Copied 1 link." else "Copied $count links.")
            })
            add(at.button(if (selected.isEmpty()) "Select all" else "Clear selection") {
                if (selected.isEmpty()) selected.addAll(rows) else selected.clear()
                draw()
            }.margins(top=8))
            for (link in rows) add(at.switch(link.title, link.url, link in selected) { if (it) selected.add(link) else selected.remove(link) })
        }
    }

    private fun snapshots(): Unit = open("Space Snapshots") {
        val id = Browser.space
        val store = Browser.workspaces
        add(at.label("Keep ten local snapshots. Restore merges bookmarks and up to 500 regular web tabs without replacing existing ones."))
        add(at.button("Save snapshot", Browser.here.color) {
            store.capture(id, webTabs(id), Browser.bookmarks)
            Browser.saveAtOnce(); refresh()
        }.margins(top=10,bottom=12))
        for (item in store.snapshots(id)) {
            val pages = store.read(id, item, "tabs")
            val marks = store.read(id, item, "marks")
            add(at.card {
                addView(at.heading(java.text.DateFormat.getDateTimeInstance().format(Date(item.getLong("time")*1000)), 16f))
                addView(at.label("${pages.size} tabs  ·  ${marks.size} bookmarks", 14f, quiet=true))
                addView(buttons(at.button("Restore") {
                    val count = Browser.mergeLinks(id,pages,true) + Browser.mergeLinks(id,marks,false)
                    close(); at.refresh(); at.say("Restored $count links.")
                }, at.button("Delete") {
                    at.confirm("Delete snapshot?", "Your current tabs and bookmarks stay.", "Delete") { store.forget(id,item); Browser.save(); refresh() }
                }).margins(top=8))
            })
        }
    }

    private fun islands(): Unit = open("Tab Islands") {
        val groups = Browser.tabsOf(Browser.space).filter { !it.private && it.url != null }.groupBy { hostOf(it.url) }
        if (groups.isEmpty()) add(at.label("Open regular web pages to group tabs by website."))
        for ((host, pages) in groups) {
            head("$host  ·  ${pages.size}")
            pages.forEach { tabRow(it, null) }
        }
    }

    private fun connect(): Unit = open("LEVI Connect") {
        val url = Browser.tab?.takeUnless { it.private }?.url?.takeIf(Workspaces::web)
        if (url == null) { add(at.label("Open a regular website to share its link.")); return@open }
        add(at.label("Anyone who scans this code can read the entire URL. Avoid sharing sensitive links."))
        add(at.label(url, 13f, quiet=true).margins(top=10,bottom=14))
        val qr = runCatching {
            com.google.zxing.qrcode.QRCodeWriter().encode(url, com.google.zxing.BarcodeFormat.QR_CODE, 640, 640,
                mapOf(com.google.zxing.EncodeHintType.CHARACTER_SET to "UTF-8"))
        }.getOrNull()
        if (qr != null) {
            val pixels = IntArray(640*640) { if (qr[it % 640,it / 640]) android.graphics.Color.BLACK else android.graphics.Color.WHITE }
            add(android.widget.ImageView(at).apply {
                setImageBitmap(android.graphics.Bitmap.createBitmap(pixels,640,640,android.graphics.Bitmap.Config.ARGB_8888))
                contentDescription = "QR code for " + hostOf(url)
            }.sized(MATCH_PARENT,260))
        } else add(at.label("Link too long for a QR code."))
        add(at.button("Share link", Browser.here.color) { at.share(url) }.margins(top=10))
    }

    /* ---------- Menu ---------- */
    fun menu(): Unit = open("Tools", false) {
        val sheet = toolsSheet ?: ToolsSheet(at, { close() }, { settings() }, { memory() }).also {
            toolsSheet = it
            at.keyboard(false, layer)
            scroller.visibility = View.GONE
            composer.visibility = View.GONE
            layer.background = null
            layer.addView(it.sized(MATCH_PARENT, MATCH_PARENT))
            it.updateMemory(memoryStatus.text.toString())
        }
        sheet.body.removeAllViews()
        sheet.shortcuts({ spaceTools() }, { library() }, { close(); at.downloads() }, { ai() })
        val tab = Browser.tab; val page = tab?.url != null
        val quick = ArrayList<View>()
        if (tab != null && page) {
            quick += at.iconButton(R.drawable.ic_back, "Back") { close(); tab.session?.goBack() }.apply { isEnabled = tab.canBack; alpha = if (tab.canBack) 1f else .4f }
            quick += at.iconButton(R.drawable.ic_forward, "Forward") { close(); tab.session?.goForward() }.apply { isEnabled = tab.canForward; alpha = if (tab.canForward) 1f else .4f }
            quick += at.iconButton(if (tab.loading) R.drawable.ic_stop else R.drawable.ic_reload, if (tab.loading) "Stop loading" else "Reload") { close(); if (tab.loading) tab.session?.stop() else if (tab.session == null) at.showTab() else tab.session?.reload() }
            quick += at.iconButton(R.drawable.ic_send, "Share") { close(); tab.url?.let(at::share) }
            if (!tab.private) { val marked = Browser.bookmarked(tab.url) != null; quick += at.iconButton(R.drawable.ic_leaf, if (marked) "Edit bookmark" else "Add bookmark", at.shade(if (marked) R.color.yellow else R.color.solid)) { bookmark() } }
            sheet.body.addView(at.row {
                background = at.phoneSurface(20)
                quick.forEach { addView(it.sized(0,48,1f)) }
            }.sized(MATCH_PARENT,WRAP_CONTENT).margins(bottom=12))
        }
        var group = sheet.group()
        fun add(view: View) { group.addView(view.sized(MATCH_PARENT,WRAP_CONTENT)) }
        add(at.item(R.drawable.ic_plus, "New tab") { close(); Browser.open(null); address() })
        add(at.item(R.drawable.ic_private, "New private tab", "Nothing from it is saved") { close(); Browser.open(null, private = true); address() })
        add(at.item(R.drawable.ic_privacy,"Open Tor Browser","Separate app • LEVI tabs stay on their current connection") {
            val intent = at.packageManager.getLaunchIntentForPackage("org.torproject.torbrowser")
            if (intent == null) at.confirm("Get Tor Browser?","Open the Tor Project download page in LEVI?","Open") {
                close(); Browser.open("https://www.torproject.org/download/")
            } else runCatching { at.startActivity(intent) }.onFailure { at.say("Could not launch Tor Browser.") }
        })
        if (tab?.url?.startsWith("http") == true) add(at.item(R.drawable.ic_reader, if (tab.language.translated) "Show original" else "Translate to English") {
            close(); tab.language.ask()
        })
        if (page && tab != null) add(at.item(R.drawable.ic_forward,"Translate with Google","For public pages only") { close(); tab.language.web() })
        if (tab?.url?.startsWith("http") == true) add(at.item(R.drawable.ic_reader, "Reading mode", "Read the article without page clutter") { close(); reader() })
        if (Browser.splitTab != null) add(at.item(R.drawable.ic_split, "Close split view", "Return to one page") { Browser.splitWith(null); close() })
        else add(at.item(R.drawable.ic_split, "Split view", "Show another tab beside this page") { splitPicker() })
        if (tab != null && page) {
            add(at.item(R.drawable.ic_find, "Find in page") { close(); at.find() })
            add(at.item(R.drawable.ic_reader, "Change this website’s look", "Use a LEVI colour treatment on this site") { siteAppearance() })
            add(at.switch("Desktop website", "Ask for the version made for computers", tab.desktop) { tab.showDesktop(it); close() })
        }
        group = sheet.group()
        add(at.item(R.drawable.ic_download, "Import from another Space", "Copy bookmarks or open tabs") { transfer(true) })
        val waiting = Browser.prompts.open.size; val limit = Browser.limits.of(Browser.space)
        add(at.item(R.drawable.ic_list, "Prompts and limits", if (limit != null) "Claude’s limit is reached" + (limit.resetAt?.let { ", ready again in ${timeLeft(it)}" } ?: "") else if (waiting > 0) "$waiting waiting" else "Keep prompts for Claude until later") { prompts() })
        add(at.item(R.drawable.ic_key, "Passwords", "Use the password manager selected in Android") { close(); at.passwordSettings() })
        add(at.item(R.drawable.ic_download, "Import bookmarks", "From a Netscape HTML bookmark file") { close(); at.importBookmarks() })
        add(at.item(R.drawable.ic_send, "Export bookmarks", "Save this Space as an HTML file") { close(); at.exportBookmarks() })
        group = sheet.group()
        add(at.switch("Block ads", if (Browser.blocker == null) "Adds uBlock Origin from Mozilla’s add-on website" else "With uBlock Origin", Browser.blocking) { block(it) })
        add(at.item(R.drawable.ic_privacy, "Privacy and site data", "Tracking protection, permissions and clear data") { privacy() })
        add(at.item(R.drawable.ic_leaf, "Focus and breaks", if (Browser.focusUntil > now()) "${((Browser.focusUntil - now() + 59) / 60)} min left" else "Set distracting sites aside and rest") { focus() })
        add(at.item(R.drawable.ic_command, "Shortcuts", "Keyboard controls for a phone or tablet") { shortcuts() })
    }

    /* ---------- Tabs ---------- */
    fun previewReady(tab: Tab, bitmap: android.graphics.Bitmap) {
        if (!isOpen || title.text != "Tabs" || tab.private || tab.spaceId != Browser.space) return
        column.findViewWithTag<android.widget.ImageView>("preview-${tab.id}")?.apply {
            setImageBitmap(bitmap)
            visibility = View.VISIBLE
        }
    }

    fun tabs(): Unit = open("Tabs",false) {
        at.capturePreview()
        val space = Browser.here
        var incognito = Browser.tab?.private == true
        val search = input("", "Search tabs").apply {
            background=at.phoneSurface(24)
            pad(18,10)
            imeOptions = EditorInfo.IME_ACTION_DONE or EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING
            visibility=View.GONE
        }
        val grid = at.column()
        val normal = at.label("",14f,700,lines=1).apply { gravity=Gravity.CENTER; asButton() }
        val secret = at.label("Private",14f,700,lines=1).apply { gravity=Gravity.CENTER; asButton() }
        val switcher = at.row(normal.sized(0,40,1f),secret.sized(0,40,1f)) {
            pad(4); background=at.phoneSurface(28)
        }
        val find = at.iconButton(R.drawable.ic_find,"Search tabs") {
            val show = search.visibility != View.VISIBLE
            search.visibility = if(show) View.VISIBLE else View.GONE
            if (!show) search.setText("")
            at.keyboard(show,search)
        }
        val exit = at.iconButton(R.drawable.ic_stop,"Close") { close() }
        add(at.row(find,switcher.sized(0,48,1f),exit).sized(MATCH_PARENT,WRAP_CONTENT).margins(top=6,bottom=14))
        add(search.sized(MATCH_PARENT, WRAP_CONTENT).margins(bottom=12))
        add(grid.sized(MATCH_PARENT,WRAP_CONTENT))
        val create = at.iconButton(R.drawable.ic_plus,"New tab",at.shade(R.color.yellow)) {
            close(); Browser.open(null,private=incognito); address()
        }.apply { background=at.pressable(at.phoneSurface(26,at.shade(R.color.yellow))) }
        val summary = at.label("",14f,700,lines=1).apply { gravity=Gravity.CENTER }
        val done = at.label("Done",16f,750).apply {
            gravity=Gravity.CENTER; setOnClickListener { close() }; asButton()
        }
        composer.background=at.phoneSurface(0)
        composer.addView(at.row(create,summary.sized(0,WRAP_CONTENT,1f),done.sized(62,48)) { pad(18,8) })
        val perRow = (at.resources.configuration.screenWidthDp / (165 * at.resources.configuration.fontScale.coerceAtLeast(1f))).toInt().coerceIn(1,4)
        // Bound native view construction even for hundreds of restored tabs.
        val pageSize = perRow * 5
        var offset = 0
        fun render() {
            grid.removeAllViews()
            val query = search.text.toString().trim()
            val all = Browser.tabsOf(space.id)
            val regularCount = all.count { !it.private }
            normal.text = if (regularCount == 1) "1 tab" else "$regularCount tabs"
            secret.text = if (all.size == regularCount) "Private" else "Private · ${all.size-regularCount}"
            create.contentDescription = if (incognito) "New private tab" else "New tab"
            for (label in listOf(normal,secret)) {
                val active = (label === secret) == incognito
                label.isSelected=active
                label.background=if(active) at.phoneSurface(22,if(incognito) spaceColors[2] else space.color) else null
                label.setTextColor(if(active) INK else at.ink)
            }
            val matches = all.filter { it.private == incognito && (query.isBlank() || it.title.contains(query,true) || it.url.orEmpty().contains(query,true)) }
                .sortedByDescending { it.usedAt }
            if (offset >= matches.size) offset = (offset - pageSize).coerceAtLeast(0)
            summary.text = if(query.isNotBlank()) "${matches.size} found" else space.name + if(incognito) " · Private" else " Space"
            if (matches.isEmpty()) {
                val empty = when {
                    query.isNotBlank() -> "No matching tabs"
                    incognito -> "No private tabs"
                    else -> "No open tabs"
                }
                grid.addView(at.label(empty,20f,700).apply { gravity=Gravity.CENTER }.sized(MATCH_PARENT,WRAP_CONTENT).margins(top=90))
                if(query.isBlank()) grid.addView(at.label("Tap + to start browsing",14f,quiet=true).apply { gravity=Gravity.CENTER }.sized(MATCH_PARENT,WRAP_CONTENT).margins(top=8))
            }
            if (matches.size > pageSize) {
                val range = at.label("${offset + 1}–${minOf(offset + pageSize,matches.size)} of ${matches.size}",14f,700)
                    .apply { gravity=Gravity.CENTER }
                val prev = at.iconButton(R.drawable.ic_back, "Previous tabs") { offset -= pageSize; render() }
                    .apply { isEnabled = offset > 0; if (!isEnabled) alpha=.4f }
                val next = at.iconButton(R.drawable.ic_forward, "More tabs") { offset += pageSize; render() }
                    .apply { isEnabled = offset + pageSize < matches.size; if (!isEnabled) alpha=.4f }
                grid.addView(at.row(prev,range.sized(0,WRAP_CONTENT,1f),next).sized(MATCH_PARENT,WRAP_CONTENT).margins(bottom=10))
            }
            for (group in matches.drop(offset).take(pageSize).chunked(perRow)) {
                val row = at.row { gravity = Gravity.TOP }
                for (index in 0 until perRow) {
                    val tab = group.getOrNull(index)
                    val layout = LinearLayout.LayoutParams(0,WRAP_CONTENT,1f).apply { if (index>0) leftMargin = at.dp(10) }
                    if (tab == null) { row.addView(View(at),LinearLayout.LayoutParams(0,0,1f).apply { leftMargin=at.dp(10) }); continue }
                    val selected = tab === Browser.tab
                    val host = hostOf(tab.url).ifBlank { "New tab" }
                    val name = tab.title.ifBlank { host }
                    val state = when {
                        selected -> "Current"
                        tab.playing -> "Playing"
                        tab.session == null && tab.url != null -> "Sleeping"
                        tab.loading -> "Loading"
                        else -> ""
                    }
                    val dismiss = at.iconButton(R.drawable.ic_stop,"Close $name") {
                        Browser.close(tab)
                        if (isOpen) render()
                    }.sized(42,44)
                    val caption = at.label(if (tab.private) "Private tab" else name,13f,700,lines=1)
                    if (selected) {
                        caption.setTextColor(INK)
                        dismiss.imageTintList=android.content.res.ColorStateList.valueOf(INK)
                    }
                    val header = at.row(caption.sized(0,WRAP_CONTENT,1f),dismiss) { pad(11,0,0,0) }
                    val preview = FrameLayout(at).apply {
                        background = at.phoneSurface(13,at.shade(R.color.page))
                        clipToOutline = true
                        val fallback = when {
                            tab.private -> "Private"
                            tab.url == null -> "LEVI"
                            else -> host.take(1).uppercase()
                        }
                        addView(at.label(fallback,if (tab.private) 18f else 30f,750).apply {
                            gravity=Gravity.CENTER; setTextColor(INK)
                            background = at.spacePanel(if (tab.private) spaceColors[2] else space.color)
                        },FrameLayout.LayoutParams(MATCH_PARENT,MATCH_PARENT))
                        if(!tab.private) addView(android.widget.ImageView(at).apply {
                            tag = "preview-${tab.id}"
                            scaleType=android.widget.ImageView.ScaleType.CENTER_CROP
                            val image = PagePreviews.get(tab)
                            setImageBitmap(image)
                            visibility = if(image == null) View.GONE else View.VISIBLE
                        },FrameLayout.LayoutParams(MATCH_PARENT,MATCH_PARENT))
                        if(state.isNotEmpty()) addView(at.label(state,11f,700,lines=1).apply {
                            background=at.phoneSurface(16,if(selected) space.color else at.shade(R.color.yellow))
                            setTextColor(INK); pad(9,4)
                        },FrameLayout.LayoutParams(WRAP_CONTENT,WRAP_CONTENT,Gravity.BOTTOM or Gravity.START).apply {
                            setMargins(at.dp(7),0,0,at.dp(7))
                        })
                    }
                    val card = at.column {
                        background=at.pressable(at.box(if(selected) space.color else at.shade(R.color.solid),18,if(selected) 3 else 1))
                        pad(5,0,if(selected) 8 else 6,if(selected) 8 else 6)
                        addView(header.sized(MATCH_PARENT,44))
                        val height = ((at.resources.configuration.screenWidthDp-36)/perRow-22).coerceIn(125,240)
                        addView(preview.sized(MATCH_PARENT,height))
                        setOnClickListener { close(); Browser.show(tab) }; asButton()
                    }
                    row.addView(card,layout)
                }
                grid.addView(row.sized(MATCH_PARENT,WRAP_CONTENT).margins(bottom=12))
            }
        }
        fun mode(privateMode: Boolean) {
            if (privateMode == incognito) return
            incognito = privateMode
            offset = 0
            search.setText("")
            scroller.scrollTo(0,0)
            render()
        }
        normal.setOnClickListener { mode(false) }
        secret.setOnClickListener { mode(true) }
        val update = Runnable { if (search.isAttachedToWindow) { offset = 0; render() } }
        search.addTextChangedListener(object : android.text.TextWatcher {
            override fun beforeTextChanged(s:CharSequence?, start:Int, count:Int, after:Int) {}
            override fun onTextChanged(s:CharSequence?, start:Int, before:Int, count:Int) {}
            override fun afterTextChanged(s:android.text.Editable?) {
                search.removeCallbacks(update)
                search.postDelayed(update,180)
            }
        })
        typing = true
        render()
    }
    private fun tabRow(tab: Tab, use: String?) {
        val name = when { tab.url == null -> "New tab"; tab.title.isNotBlank() -> tab.title; else -> hostOf(tab.url) }; val shown = tab === Browser.tab
        val words = at.column(at.label(name, 15.5f, 650, lines = 2), at.label(listOfNotNull(hostOf(tab.url).ifEmpty { null }, "private".takeIf { tab.private }, "playing".takeIf { tab.playing }, use ?: "asleep".takeIf { tab.session == null && tab.url != null }).joinToString(" · "), 13.5f, quiet = true, lines = 2))
        if (shown) words.children().forEach { (it as android.widget.TextView).setTextColor(INK) }
        add(at.row(words.sized(0, WRAP_CONTENT, 1f), at.iconButton(R.drawable.ic_stop, "Close $name") { Browser.close(tab); refresh() }.also { if (shown) it.imageTintList = android.content.res.ColorStateList.valueOf(INK) }) {
            background = at.pressable(at.box(if (shown) Browser.here.color else at.shade(R.color.solid), 14, 3)); pad(16, 8, 9, 11); setOnClickListener { close(); Browser.show(tab) }; asButton()
        }.sized(MATCH_PARENT, WRAP_CONTENT).margins(bottom = 12))
    }
    private fun LinearLayout.children() = (0 until childCount).map(::getChildAt)

    fun split() = splitPicker()
    private fun splitPicker() {
        val active = Browser.tab ?: return
        val candidates = Browser.tabsOf(active.spaceId).filter { it !== active && it.private == active.private }
        if (candidates.isEmpty()) {
            at.confirm("Split view", "Open a second tab in this Space first. Split view keeps private tabs separate from regular tabs.", "New tab") {
                val other = Browser.open(null, active.spaceId, active.private, false); Browser.splitWith(other); close()
            }
            return
        }
        AlertDialog.Builder(at, at.dialogStyle)
            .setTitle("Show which tab beside this page?")
            .setItems(candidates.map { it.title.ifBlank { hostOf(it.url).ifBlank { "New tab" } } }.toTypedArray()) { _, index -> Browser.splitWith(candidates[index]); close() }
            .setNegativeButton("Cancel", null).show().leviAccent(at)
    }

    /* ---------- Reading mode ---------- */
    fun reader() {
        val tab = Browser.tab ?: return
        if (tab.url?.startsWith("http") != true) return
        val controls = at.row(at.button("A−") {}, at.label("19 px", 14f, 650).apply { gravity = Gravity.CENTER }, at.button("A+") {}).margins(bottom = 12)
        val body = at.column(controls, at.label("Reading page…", 14f, quiet = true))
        val sizeLabel = controls.getChildAt(1) as android.widget.TextView
        var size = at.getSharedPreferences("reader", android.content.Context.MODE_PRIVATE).getInt("size", 19).coerceIn(15, 29)
        val placeholder = body.getChildAt(1) as android.widget.TextView
        val content = android.widget.TextView(at).apply { textSize = size.toFloat(); setTextIsSelectable(true); setTextColor(at.ink); setLineSpacing(at.dp(5).toFloat(), 1.08f); typeface = at.resources.getFont(R.font.body) }
        fun setSize(next: Int) { size = next.coerceIn(15, 29); content.textSize = size.toFloat(); sizeLabel.text = "$size px"; at.getSharedPreferences("reader", android.content.Context.MODE_PRIVATE).edit().putInt("size", size).apply() }
        (controls.getChildAt(0) as android.widget.Button).setOnClickListener { setSize(size - 2) }
        (controls.getChildAt(2) as android.widget.Button).setOnClickListener { setSize(size + 2) }
        body.addView(at.row(at.button("Copy text", at.shade(R.color.solid), R.drawable.ic_copy) { if (content.text.isNotBlank()) { at.copy(content.text.toString()); at.say("Article text copied.") } }, at.button("Share", at.shade(R.color.solid), R.drawable.ic_send) { if (content.text.isNotBlank()) at.share(content.text.toString()) }).margins(bottom = 12))
        body.addView(at.heading("", 27f).apply { tag = "reader-title" }.margins(bottom = 6))
        body.addView(at.label("", 13f, quiet = true).apply { tag = "reader-source" }.margins(bottom = 14))
        body.addView(content)
        open("Reading mode") { add(body) }
        setSize(size)
        AiAssistant.readPage(tab) { article ->
            if (!isOpen || title.text != "Reading mode") return@readPage
            if (article == null) { placeholder.text = "LEVI could not find readable page text. Try opening the article itself, or check that the page finished loading."; return@readPage }
            placeholder.visibility = View.GONE
            (body.findViewWithTag<android.widget.TextView>("reader-title")).text = article.title
            (body.findViewWithTag<android.widget.TextView>("reader-source")).text = hostOf(article.url)
            content.text = article.text
            setSize(size)
        }
    }

    /* ---------- Privacy and site data ---------- */
    private fun privacy(): Unit = open("Privacy and site data") {
        add(at.card(at.heading("Protection is on", 20f), at.label("GeckoView blocks known trackers and dangerous websites. LEVI requests Global Privacy Control and isolates third-party cookies. Certificate and browser security checks stay enabled.", 14.5f, quiet = true).margins(top = 6)))
        add(at.item(R.drawable.ic_privacy, "Block ads and trackers", if (Browser.blocker == null) "Add free uBlock Origin from Mozilla" else if (Browser.blocking) "uBlock Origin is enabled" else "uBlock Origin is installed and paused") { block(!Browser.blocking) })
        add(at.item(R.drawable.ic_library, "Clear this Space’s history", "Bookmarks and other Spaces are kept") {
            at.confirm("Clear browsing history?", "This removes visited-page history from ${Browser.here.name}. It does not remove bookmarks or saved website sign-ins.", "Clear history") { Browser.history.removeAll { it.spaceId == Browser.space }; Browser.save(); privacy() }
        })
        add(at.item(R.drawable.ic_stop, "Sign out of websites in this Space", "Clear cookies and site storage on this phone") {
            at.confirm("Clear website data?", "This signs you out of websites and removes their saved data in ${Browser.here.name}. Bookmarks and history stay. Other Spaces are not changed.", "Clear site data") { Browser.clearSpace(Browser.space); at.say("Website data cleared for ${Browser.here.name}."); privacy() }
        })
        add(at.label("LEVI asks before websites use location, camera, microphone, notifications or open another app. Change Android app permissions in Settings, Apps, LEVI Browser.", 14f, quiet = true).margins(top = 16))
    }

    fun shortcuts(): Unit = open("Shortcuts") {
        add(at.label("Use a hardware keyboard with these shortcuts. Android’s own back gesture and touch selection continue to work on pages.", 14.5f, quiet = true).margins(bottom = 10))
        val groups = listOf(
            "Tabs" to listOf("Ctrl+T" to "New tab", "Ctrl+W" to "Close tab", "Ctrl+Tab" to "Next tab", "Ctrl+Shift+Tab" to "Previous tab", "Ctrl+1–8" to "Select tab", "Ctrl+9" to "Last tab", "Ctrl+Shift+N" to "New private tab"),
            "This page" to listOf("Alt+← / →" to "Back or forward", "Ctrl+R" to "Reload", "Ctrl+F" to "Find in page", "Ctrl+D" to "Add or remove bookmark", "Alt+R" to "Reading mode", "Alt+S" to "Split view"),
            "LEVI" to listOf("Ctrl+L" to "Address bar", "Alt+I" to "LEVI AI", "Ctrl+H" to "Bookmarks and history", "Ctrl+J" to "Downloads", "F1" to "Shortcuts")
        )
        groups.forEach { (name, rows) ->
            head(name)
            rows.forEach { (keys, description) -> add(at.row(at.label(keys, 13f, 700).sized(128, WRAP_CONTENT), at.label(description, 14.5f).sized(0, WRAP_CONTENT, 1f)) { pad(4, 5, 0, 5); minimumHeight = at.dp(42) })
        }
    }
    }

    private fun siteAppearance(): Unit = open("This website’s look") {
        val tab = Browser.tab ?: return@open
        val current = Browser.siteLook(tab)
        add(at.label("Choose a LEVI colour treatment for ${hostOf(tab.url)}. It is remembered for this site on this phone. Some websites set their own colours over the top; choose Original to undo the treatment.", 14f, quiet = true).margins(bottom = 12))
        val options = listOf(null to "Original website", "a" to "Sticker Lab · warm paper", "b" to "Frosted Brutal · lilac", "c" to "Night Glass · dark")
        options.forEach { (id, name) ->
            add(at.item(if (id == current) R.drawable.ic_check else R.drawable.ic_reader, name, if (id == current) "In use" else null) {
                Browser.setSiteLook(tab, id); at.say(if (id == null) "${hostOf(tab.url)} looks like itself again." else "LEVI’s $name colours are applied on ${hostOf(tab.url)}."); close()
            })
        }
    }

    /* ---------- Focus mode and break reminders ---------- */
    private fun focus(): Unit = open("Focus and breaks") {
        val active = Browser.focusUntil > now()
        add(at.card(at.heading(if (active) "Focus is on" else "Make room to focus", 20f), at.label(if (active) "${(Browser.focusUntil - now() + 59) / 60} minutes left. The pages stay where they are. A site you set aside shows a clear pause screen." else "Set aside distracting sites for a while. You can allow a blocked site for five minutes or end focus from its pause screen.", 14.5f, quiet = true).margins(top = 5)))
        head("Sites to set aside")
        val siteList = at.column(); add(siteList)
        fun paintSites() {
            siteList.removeAllViews()
            if (Browser.focusSites.isEmpty()) siteList.addView(at.label("No sites yet. Add one such as social.example.", 14f, quiet = true).margins(bottom = 8))
            Browser.focusSites.forEach { site -> siteList.addView(at.row(at.label(site, 15f, 600).sized(0, WRAP_CONTENT, 1f), at.iconButton(R.drawable.ic_stop, "Remove $site") { Browser.focusSites.remove(site); Browser.save(); paintSites() }) { pad(4, 2, 0, 4) }) }
        }
        paintSites()
        val field = input("", "example.com")
        val addSite = at.button("Add site", at.shade(R.color.solid), R.drawable.ic_plus) {
            val site = Browser.normalizeFocusSite(field.text.toString())
            if (site == null) at.say("Enter a site such as example.com.")
            else if (site in Browser.focusSites) at.say("$site is already on the list.")
            else { Browser.focusSites += site; Browser.save(); field.setText(""); paintSites() }
        }
        add(at.row(field.sized(0, WRAP_CONTENT, 1f), addSite.sized(WRAP_CONTENT, WRAP_CONTENT).margins(left = 8)).margins(bottom = 14))
        head("Focus timer")
        add(at.label("Choose how long to set the listed sites aside in every Space, including private tabs.", 14f, quiet = true).margins(bottom = 8))
        add(buttons(*listOf(25, 50, 90).map { minutes -> at.button("$minutes min", at.shade(R.color.yellow), R.drawable.ic_leaf) {
            if (Browser.focusSites.isEmpty()) at.say("Add at least one site before starting focus.")
            else { Browser.setFocus(minutes); close(); at.say("Focus started for $minutes minutes.") }
        } }.toTypedArray()))
        if (active) add(at.button("End focus now", at.shade(R.color.solid), R.drawable.ic_stop) { Browser.setFocus(0); at.say("Focus mode ended."); focus() }.margins(top = 8))
        head("Break reminders")
        add(at.label("Reminders count time while LEVI is open and not in a private tab.", 14f, quiet = true).margins(bottom = 8))
        add(buttons(*listOf(0, 25, 50, 90).map { minutes -> at.button(if (minutes == 0) "Never" else "${minutes} min", at.shade(if (Browser.breakEvery == minutes) R.color.teal else R.color.solid)) { Browser.setBreakReminder(minutes); at.say(if (minutes == 0) "Break reminders are off." else "Break reminder set for every $minutes minutes."); focus() }.apply { isSelected = Browser.breakEvery == minutes } }.toTypedArray()))
        add(at.button("Take a breathing break now", at.shade(R.color.yellow), R.drawable.ic_leaf) { breakNow() }.margins(top = 14))
    }

    fun breakNow() {
        val phase = at.heading("Breathe in", 28f).apply { gravity = Gravity.CENTER }
        val left = at.label("60 seconds · 1 of 5", 15f, quiet = true).apply { gravity = Gravity.CENTER }
        val card = at.column(phase.sized(MATCH_PARENT, 120), left.margins(bottom = 16), at.label("Let your shoulders drop. Look away from the screen.", 14f, quiet = true).apply { gravity = Gravity.CENTER }, at.button("Back to browsing", at.shade(R.color.yellow)) { close() }) { gravity = Gravity.CENTER; pad(10, 25, 10, 20) }
        open("Breathing break") { add(card) }
        val phases = listOf("Breathe in" to 4, "Hold" to 2, "Breathe out" to 6)
        var elapsed = 0
        lateinit var task: Runnable
        task = Runnable {
            if (!isOpen || title.text != "Breathing break") { stopBreak(); return@Runnable }
            if (elapsed >= 60) { stopBreak(); close(); at.say("Break complete. Take a moment before returning to the page."); return@Runnable }
            val offset = elapsed % 12
            var passed = 0
            phase.text = phases.first { (_, length) -> (passed + length).let { end -> val hit = offset < end; if (!hit) passed = end; hit } }.first
            left.text = "${60 - elapsed} seconds · ${elapsed / 12 + 1} of 5"
            elapsed++; timer.postDelayed(task, 1000)
        }
        breakRunnable = task; task.run()
    }
    private fun stopBreak() { breakRunnable?.let(timer::removeCallbacks); breakRunnable = null }

    /* ---------- Memory and storage ---------- */
    fun memory(): Unit = open("Memory and storage") {
        val body = at.column(at.label("Measuring…", quiet = true)); add(body)
        Browser.measure { use ->
            body.removeAllViews()
            if (use == null) { body.addView(at.label("The page engine did not answer. Open this page again in a moment.", quiet = true)); return@measure }
            val total = use.tabs.values.sum() + use.engine
            body.addView(at.card(at.heading(sizeText(total), 30f), at.label("${sizeText(use.tabs.values.sum())} for open pages, ${sizeText(use.engine)} for LEVI and the page engine itself", 14.5f, quiet = true), fill = at.shade(R.color.solid)))
            body.addView(at.button("Let other tabs sleep", at.shade(R.color.teal)) { val many = Browser.sleepOthers(0); at.say(if (many == 0) "No other tab is awake." else if (many == 1) "1 tab sleeps. It comes back as it was." else "$many tabs sleep. They come back as they were."); memory() }.margins(bottom = 12))
            for (space in Browser.spaces) {
                if (at.needsCheck(space.id)) continue
                val tabs = Browser.tabsOf(space.id).filter { it.url != null }; if (tabs.isEmpty()) continue
                body.addView(at.row(at.badge(space, 28), at.label("${space.name} · ${sizeText(tabs.sumOf { use.tabs[it.id] ?: 0 })}", 16f, 700).margins(left = 10)) { pad(2, 10, 0, 4) })
                for (tab in tabs.sortedByDescending { use.tabs[it.id] ?: 0 }) {
                    val size = use.tabs[tab.id]
                    val more = if (tab.session == null) "asleep, 0 MB" else if (size == null) "just opened" else sizeText(size) + if (tab.id in use.shared) ", its part of a shared process" else ""
                    body.addView(at.row(at.column(at.label(tab.title.ifBlank { hostOf(tab.url) }, 15f, 600, lines = 1), at.label(more, 13.5f, quiet = true)).sized(0, WRAP_CONTENT, 1f)) {
                        pad(4, 4); minimumHeight = at.dp(48)
                        if (tab.session != null && tab !== Browser.tab) addView(at.button("Sleep") { tab.sleep(); memory() }.apply { contentDescription = "Let ${tab.title} sleep" })
                    })
                }
            }
        }
        head("Storage on this phone")
        val disk = at.column(at.label("Measuring…", quiet = true)); add(disk)
        Browser.storage { sizes, cache ->
            disk.removeAllViews()
            for (space in Browser.spaces) disk.addView(at.row(at.badge(space, 28), at.label("${space.name} · ${sizeText(sizes[space.id] ?: 0)}", 15.5f, 600).margins(left = 10)) { pad(2, 6) })
            disk.addView(at.label("Shared by all Spaces: ${sizeText(cache)} of cached files. Android can free them under Settings, Apps, LEVI Browser.", 14f, quiet = true).margins(2, 4))
        }
    }

    /* ---------- Spaces ---------- */
    fun spaces() = launcher()

    /* ---------- LEVI AI ---------- */
    fun ai(): Unit = open("LEVI AI") {
        add(AiChatView(at, Browser.space, Browser.tab?.private == true) { aiSettings() }.sized(MATCH_PARENT, MATCH_PARENT))
    }

    private fun aiSettings(): Unit = open("AI settings") {
        var provider = AiAssistant.providers.firstOrNull { it.id == AiAssistant.status(at).provider } ?: AiAssistant.providers[0]
        val current = AiAssistant.status(at)
        val choice = Flow(at)
        val base = input(current.baseUrl, "https://service.example/v1")
        base.inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
        val key = input("", "Paste the API key").apply { inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD; imeOptions = EditorInfo.IME_ACTION_NEXT }
        if (current.hasKey) key.hint = "Saved. Paste a replacement, or choose Forget key below."
        val model = input(current.model, "Model name")
        val result = at.label("", 14f, quiet = true, lines = 4).apply { accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE }
        fun paintChoices() {
            choice.removeAllViews()
            AiAssistant.providers.forEach { item -> choice.addView(at.button(item.name, at.shade(if (item.id == provider.id) R.color.yellow else R.color.solid)) {
                provider = item
                if (base.text.isBlank() || current.provider != item.id) { base.setText(item.baseUrl); model.setText(item.model); key.setText("") }
                paintChoices()
            }.apply { isSelected = item.id == provider.id }) }
        }
        paintChoices()
        add(at.label("LEVI AI uses an OpenAI-compatible service you choose. Internet services must use HTTPS; only localhost services may use HTTP.", 14f, quiet = true).margins(bottom = 12))
        head("AI service"); add(choice)
        add(at.label("Service address", 14f, 650).margins(2, 12, 0, 5)); add(base)
        add(at.label("API key", 14f, 650).margins(2, 12, 0, 5)); add(key)
        add(at.label("The key is encrypted with Android Keystore and is not included in chat history.", 12.5f, quiet = true).margins(4, 4, 0, 4))
        add(at.label("Model", 14f, 650).margins(2, 12, 0, 5)); add(model)
        add(at.row(at.button("Save and test", at.shade(R.color.yellow)) {
            result.text = "Saving connection…"
            AiAssistant.save(at, provider.id, base.text.toString(), model.text.toString(), key.text.toString()) { issue ->
                if (issue != null) { result.text = issue; return@save }
                key.setText(""); result.text = "Connected. Checking available models…"
                AiAssistant.models(at) { names, failure ->
                    result.text = when { failure != null -> failure; names.isNullOrEmpty() -> "Connected. The service did not return a model list; the model name will still be used."; else -> "Connected. Models available: ${names.take(8).joinToString(", ")}${if (names.size > 8) "…" else ""}" }
                }
            }
        }, at.button("Forget key", at.shade(R.color.solid)) { AiAssistant.forgetKey(at); key.setText(""); result.text = "Saved key forgotten." }) { pad(0, 14, 0, 8) })
        add(result)
        add(at.label("Page text is sent only when you choose a page action. Chats and settings stay on this phone; private-tab chats are not saved.", 13.5f, quiet = true).margins(top = 14))
    }
    private fun edit(space: Space?) {
        if (space != null && at.needsCheck(space.id)) at.withCredential(space.id) { editForm(space) }
        else editForm(space)
    }
    private fun editForm(space: Space?): Unit = open(if (space == null) "New Space" else "Change Space") {
        typing = true
        val name = input(space?.name.orEmpty(), "Name, for example Work"); var color = space?.color ?: spaceColors[Browser.spaces.size % spaceColors.size]
        add(at.label("Name", 14.5f, 650).margins(2, 0, 0, 6)); add(name)
        add(at.label("Colour", 14.5f, 650).margins(2, 18, 0, 6))
        val picks = Flow(at); val names = listOf("Teal", "Coral", "Purple", "Yellow", "Blue", "Pink", "Lime", "Orange")
        fun paint() { picks.removeAllViews(); spaceColors.forEachIndexed { index, one -> picks.addView(at.iconButton(if (one == color) R.drawable.ic_check else android.R.color.transparent, names[index] + if (one == color) ", chosen" else "", one) { color = one; paint() }) } }
        paint(); add(picks)
        add(at.button(if (space == null) "Create" else "Save", at.shade(R.color.yellow)) {
            if (name.text.isBlank()) { name.error = "Write a name."; return@button }
            if (space == null) { val fresh = Browser.addSpace(name.text.toString()).also { it.color = color }; close(); Browser.switch(fresh.id) }
            else { space.name = name.text.toString().trim().take(40); space.color = color; Browser.save(); spaces(); at.refresh() }
        }.margins(top = 24))
        if (space == null) at.keyboard(true, name)
        if (space != null) {
            head("Data of this Space")
            add(at.button("Sign out everywhere") { at.confirm("Clear the data of ${space.name}?", "This deletes its cookies and website data, so you are signed out of every website in this Space. Tabs and bookmarks stay.", "Clear") { Browser.clearSpace(space.id); close(); at.say("The data of ${space.name} is deleted.") } })
            if (Browser.spaces.size > 1) add(at.button("Delete Space") { deleteChoices(space) }.margins(top=12))
        }
    }
    private fun deleteChoices(space: Space): Unit = open("Delete Space") {
        add(at.heading(space.name))
        add(at.label("Deleting removes this Space's tabs, snapshots, bookmarks, history and sign-ins. You can first copy regular web tabs and bookmarks. Passwords and private tabs will not be copied.",15f).margins(top=10,bottom=14))
        fun confirm(target: Space?) {
            val next = target ?: Browser.spaces.firstOrNull { it !== space } ?: return
            val summary = if (target == null) "Delete all data in this Space?" else "Copy web links to ${next.name} and delete this Space?"
            open("Confirm deletion") {
                add(at.card {
                    addView(at.heading(space.name))
                    addView(at.label("$summary This cannot be undone.").margins(top=10,bottom=16))
                    addView(at.button("Cancel") { launcher() }.sized(MATCH_PARENT,WRAP_CONTENT))
                    addView(at.button("Delete permanently",0xFFFF7A6B.toInt()) {
                        fun remove() {
                            if (space !in Browser.spaces || next !in Browser.spaces) return
                            if (target != null) {
                                Browser.mergeLinks(target.id,webTabs(space.id),true)
                                Browser.mergeLinks(target.id,Browser.bookmarks.filter { it.spaceId == space.id },false)
                            }
                            if (Browser.space == space.id) Browser.switch(next.id)
                            Browser.deleteSpace(space)
                            at.refresh()
                            launcher()
                        }
                        val check = listOf(space,next).firstOrNull { at.protectedSpace(it.id) }
                        if (check != null) at.withCredential(check.id) { remove() } else remove()
                    }.sized(MATCH_PARENT,WRAP_CONTENT).margins(top=10))
                })
            }
        }
        add(at.button("Delete without copying",0xFFFF7A6B.toInt()) { confirm(null) })
        head("Copy to another Space first")
        for (other in Browser.spaces.filterNot { it === space }) {
            add(at.button(other.name,other.color) { confirm(other) }.margins(top=8))
        }
        add(at.button("Cancel") { launcher() }.margins(top=16))
    }
    private fun input(text: String, hint: String, rows: Int = 1) = EditText(at).apply {
        font(16.5f); setText(text); this.hint = hint; setHintTextColor(at.muted); background = at.box(at.shade(R.color.solid), 14, 3); pad(15, 12, 18, 15)
        if (rows == 1) setSingleLine() else { minLines = rows; maxLines = 10; gravity = Gravity.TOP; inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_MULTI_LINE or InputType.TYPE_TEXT_FLAG_CAP_SENTENCES }
    }

    /* ---------- Prompts and limits ---------- */
    fun prompts(shared: String? = null) { if (shared != null) write(null, shared) else open("Prompts and limits") {
        add(at.label("LEVI fills in a prompt on claude.ai. You read it there and press Send yourself.", 15f, quiet = true).margins(2, 0, 0, 14))
        val list = Browser.prompts
        add(buttons(at.button("New prompt", at.shade(R.color.yellow), R.drawable.ic_plus) { write(null, "") }, at.button("Check limits") { close(); Browser.open("${Browser.CLAUDE}/settings/usage") }).margins(bottom = 14))
        for (space in Browser.spaces) {
            val limit = Browser.limits.of(space.id); val meters = Browser.limits.usage[space.id].orEmpty(); if (limit == null && meters.isEmpty()) continue
            add(at.card(at.row(at.badge(space, 28), at.label(space.name, 16f, 700).margins(left = 10))) {
                if (limit != null) {
                    addView(at.label(limit.resetAt?.let { "Limit reached. Ready again at ${clock(it)}, in ${timeLeft(it)}." } ?: "Limit reached: “${limit.message}”", 15f, 600).margins(top = 8))
                    addView(at.button("It is over") { Browser.limitOver(space.id, false) }.margins(top = 10))
                } else addView(at.label("No limit reached.", 15f).margins(top = 8))
                for (meter in meters) { addView(at.label("${meter.name}: ${meter.used}% used" + (meter.resetAt?.let { ", starts again ${clock(it)}" } ?: ""), 14f, quiet = true).margins(top = 10, bottom = 2)); addView(at.bar(meter.used, space.color)) }
            })
        }
        if (list.open.isEmpty()) add(at.card(at.label("No prompts are waiting", 16f, 700), at.label("Write the next thing you want to ask Claude. It stays here until you open it. You can also share text from another app to LEVI.", 14.5f, quiet = true).margins(top = 4)))
        list.open.forEachIndexed { index, prompt -> promptCard(prompt, index, list.open.size) }
        if (list.sent.isNotEmpty()) {
            head("Sent"); list.sent.sortedByDescending { it.changed }.forEach { promptCard(it, 0, 1) }
            add(at.button("Clear sent prompts") { list.clearSent(); Browser.queueChanged() })
        }
        head("When a limit is over")
        add(at.switch("Show when Claude’s limit ends", "LEVI reads the notice on open claude.ai pages. Nothing leaves this phone.", Browser.watchLimits) { Browser.watchLimits = it; Browser.save() })
        add(at.switch("Open the next prompt by itself", "Only while LEVI is open. You still press Send.", Browser.autoNext) { Browser.autoNext = it; Browser.save() })
    } }
    private fun clock(at: Long) = Date(at * 1000).let { (if (android.text.format.DateUtils.isToday(it.time)) "" else DateFormat.format("EEE ", it).toString()) + DateFormat.getTimeFormat(this.at).format(it) }
    private fun promptCard(prompt: Prompt, index: Int, all: Int) {
        val list = Browser.prompts; val short = prompt.text.replace('\n', ' ').take(40)
        fun act(icon: Int, name: String, run: () -> Unit) = at.iconButton(icon, "$name: $short") { run() }
        add(at.card(at.label(prompt.text, 15.5f, lines = 4), at.label((Browser.spaceName(prompt.spaceId) ?: "Any Space") + if (prompt.stage == Stage.opened) " · opened, not sent yet" else "", 13.5f, quiet = true).margins(top = 6)) {
            addView(at.row {
                if (prompt.stage == Stage.sent) addView(at.button("Use again") { list.stage(prompt.id, Stage.waiting); Browser.queueChanged() })
                else {
                    addView(at.button(if (prompt.stage == Stage.opened) "Show" else "Open", at.shade(R.color.yellow)) { close(); Browser.openPrompt(prompt) }.apply { contentDescription = "Open: $short" })
                    if (index > 0) addView(act(R.drawable.ic_up, "Move up") { list.move(prompt.id, -1); Browser.queueChanged() })
                    if (index < all - 1) addView(act(R.drawable.ic_chevron, "Move down") { list.move(prompt.id, 1); Browser.queueChanged() })
                    addView(act(R.drawable.ic_edit, "Change") { write(prompt, prompt.text) })
                }
                addView(act(R.drawable.ic_stop, "Delete") { list.remove(prompt.id); Browser.queueChanged() })
            }.margins(top = 10))
        })
    }
    private fun write(prompt: Prompt?, text: String): Unit = open(if (prompt == null) "New prompt" else "Change prompt") {
        typing = true
        var space = prompt?.spaceId; val field = input(text, "Write a prompt for later", 5); add(field)
        add(at.label("Space", 14.5f, 650).margins(2, 18, 0, 6)); val picks = Flow(at)
        fun paint() { picks.removeAllViews(); (listOf<Space?>(null) + Browser.spaces).forEach { one -> picks.addView(at.button(one?.name ?: "Any Space", if (one?.id == space) one?.color ?: at.shade(R.color.yellow) else at.shade(R.color.solid)) { space = one?.id; paint() }.apply { isSelected = one?.id == space }) } }
        paint(); add(picks)
        add(at.button(if (prompt == null) "Add to list" else "Save", at.shade(R.color.yellow)) {
            try { if (prompt == null) Browser.prompts.add(field.text.toString(), space) else Browser.prompts.edit(prompt.id, field.text.toString(), space); at.keyboard(false, field); prompts(); Browser.queueChanged() } catch (problem: QueueError) { field.error = problem.message }
        }.margins(top = 22))
        if (text.isEmpty()) at.keyboard(true, field)
    }

    /* ---------- Bookmarks, history and settings ---------- */
    fun library(): Unit = open("Bookmarks and history") {
        val marks = Browser.bookmarks.filter { it.spaceId == Browser.space }; val visits = Browser.history.filter { it.spaceId == Browser.space }
        fun line(icon: Int, title: String, url: String, remove: () -> Unit) = add(at.row(at.item(icon, title.ifBlank { hostOf(url) }, hostOf(url)) { close(); navigate(url) }.sized(0, WRAP_CONTENT, 1f), at.iconButton(R.drawable.ic_stop, "Remove $title") { remove(); Browser.save(); refresh() }))
        add(buttons(at.button("Import HTML", at.shade(R.color.solid), R.drawable.ic_download) { close(); at.importBookmarks() }, at.button("Export HTML", at.shade(R.color.solid), R.drawable.ic_send) { close(); at.exportBookmarks() }).margins(bottom = 10))
        head("Bookmarks"); if (marks.isEmpty()) add(at.label("Add one from the menu while a page is open.", 14.5f, quiet = true))
        marks.forEach { line(R.drawable.ic_leaf, it.title, it.url) { Browser.bookmarks.remove(it) } }
        head("History"); if (visits.isEmpty()) add(at.label("Pages you visit in this Space appear here.", 14.5f, quiet = true))
        else add(at.button("Clear history of this Space") { at.confirm("Clear the history?", "This removes the list of visited pages in ${Browser.here.name}. It cannot be undone.", "Clear") { Browser.history.removeAll { it.spaceId == Browser.space }; Browser.save(); refresh() } }.margins(bottom = 8))
        visits.take(150).forEach { line(R.drawable.ic_forward, it.title, it.url) { Browser.history.remove(it) } }
    }
    private val downloadTick = Runnable {
        if (isOpen && title.text == "Downloads") refresh()
    }

    fun downloadsPanel(): Unit = open("Downloads") {
        add(at.item(R.drawable.ic_download,"Open system Downloads") { at.systemDownloads() })
        val rows = TransferProgress.rows.filter { it.space == Browser.space && it.privateTab == Browser.tab?.takeIf { t -> t.private }?.id }
        if (rows.isEmpty()) add(at.label("No downloads in this session.",15f))
        rows.forEach { job ->
            val total = job.total ?: job.received.takeIf { job.result == true }
            val pct = total?.takeIf { it > 0 }?.let { (100.0*job.received/it).toInt().coerceIn(0,100) }
            val speed = if (System.nanoTime()-job.sampled > 2_000_000_000L) 0L else job.rate
            val state = when(job.result) {
                true -> "Saved"
                false -> "Failed"
                null -> "↓ ${sizeText(speed)}/s   ↑ N/A"
            }
            add(at.column {
                background=at.phoneSurface()
                pad(16,12)
                addView(at.label(job.name,16f,700,lines=2))
                addView(at.bar(pct ?: 0,Browser.here.color).apply { isIndeterminate = pct == null && job.result == null })
                addView(at.label("${sizeText(job.received)} of ${total?.let(::sizeText) ?: "unknown size"}  ${pct?.let { "$it%" }.orEmpty()}",14f))
                addView(at.label(state,14f,quiet=true))
            }.sized(MATCH_PARENT,WRAP_CONTENT).margins(bottom=10))
        }
        timer.removeCallbacks(downloadTick)
        if (rows.any { it.result == null }) timer.postDelayed(downloadTick,600)
    }

    private fun settings(): Unit = open("Settings") {
        fun section(name: String, vararg rows: View) {
            add(at.label(name,13f,700,quiet=true).apply { pad(8,10,0,7) })
            add(at.column {
                background=at.phoneSurface(22)
                pad(10,3)
                rows.forEachIndexed { i,row ->
                    if (i>0) addView(View(at).apply { setBackgroundColor(at.muted); alpha=.14f }.sized(MATCH_PARENT,1).margins(left=48))
                    addView(row.sized(MATCH_PARENT,WRAP_CONTENT))
                }
            }.sized(MATCH_PARENT,WRAP_CONTENT).margins(bottom=6))
        }
        fun entry(icon: Int, name: String, tint: Int, value: String="", run: ()->Unit) =
            at.row {
                pad(5,6)
                minimumHeight=at.dp(54)
                addView(android.widget.ImageView(at).apply {
                    setImageResource(icon); setColorFilter(INK); pad(7)
                    background=at.phoneSurface(11,spaceColors[tint])
                }.sized(34,34))
                addView(at.label(name,15f,650,lines=2).sized(0,WRAP_CONTENT,1f).margins(left=12))
                if(value.isNotEmpty()) addView(at.label(value,12f,550,quiet=true,lines=1).apply { maxWidth=at.dp(110) })
                addView(at.label("›",22f,600,quiet=true).margins(left=8))
                setOnClickListener {
                    run()
                    settingsChild = isOpen && title.text != "Settings"
                }
                asButton()
            }
        section("Browser",
            entry(R.drawable.ic_find,"Search engine",0,searches.firstOrNull { it.second == Browser.search }?.first.orEmpty()) { searchSettings() },
            entry(R.drawable.ic_leaf,"Appearance",2,leviSkin(Browser.skinId).name) { appearance() },
            entry(R.drawable.ic_home,"Home shortcuts",3) { shortcutsHome() },
            entry(R.drawable.ic_forward,"Default browser",4) { at.makeDefault() })
        section("Privacy and tools",
            entry(R.drawable.ic_privacy,"Privacy and site data",0) { privacy() },
            entry(R.drawable.ic_key,"Passwords and sign-in",3) { at.passwordSettings() },
            entry(R.drawable.ic_ask,"LEVI AI",2) { aiSettings() },
            entry(R.drawable.ic_reader,"Translation",4,"English") { languageSettings() },
            entry(R.drawable.ic_download,"Downloads",0) { downloadsPanel() },
            entry(R.drawable.ic_command,"Extensions",2) { extensions() })
        section("Advanced",
            entry(R.drawable.ic_settings,"Developer options",4) { developer() },
            entry(R.drawable.ic_download,"Look for an update",0) { close(); Browser.open("https://github.com/Pragadeesh-asp/levi-browser/releases") },
            entry(R.drawable.ic_library,"About LEVI",3,BuildConfig.VERSION_NAME) { about() })
    }

    private fun developer(): Unit = open("Developer options") {
        val config = Browser.runtime.settings
        add(at.switch("USB debugging","Inspect tabs from Firefox about:debugging on a trusted computer. Access can expose private page data. Resets on app restart.",config.remoteDebuggingEnabled) {
            config.setRemoteDebuggingEnabled(it)
        })
        add(at.label("GeckoView ${org.mozilla.geckoview.BuildConfig.MOZ_APP_VERSION}",14f))
    }

    private fun languageSettings(): Unit = open("Translation") {
        add(at.switch("Offer English translation","Use GeckoView on this device. Language models may need to download.",PageLanguage.offer) {
            PageLanguage.offer=it
        })
    }

    private fun appearance(): Unit = open("Appearance") {
        head("Browser skin")
        add(at.label("The same six LEVI skins as the Windows browser.", 14f, quiet = true).margins(2, 0, 0, 8))
        for (skin in leviSkins) {
            val selected = Browser.skinId == skin.id
            val preview = at.row().apply {
                val hues = listOf(skin.page, skin.solid, skin.accent, skin.teal)
                hues.forEach { hue -> addView(View(at).apply { background = at.box(hue, 5, 0, skin.edge) }.sized(17, 34).margins(right = 4)) }
            }.sized(86, 38)
            val words = at.column(at.label(skin.name, 15f, 700), at.label(skin.detail, 12.5f, quiet = true, lines = 2)).sized(0, WRAP_CONTENT, 1f).margins(left = 10)
            val mark = at.label(if (selected) "✓" else "", 19f, 800).apply { setTextColor(if (skin.dark) skin.accent else skin.ink); gravity = Gravity.CENTER }.sized(26, 40)
            add(at.row(preview, words, mark) {
                background = at.pressable(at.box(if (selected) skin.solid else at.shade(R.color.solid), 14, if (selected) 3 else 1, skin.edge))
                pad(10, 8, 8, 11); minimumHeight = at.dp(62); setOnClickListener { Browser.skinId = skin.id; Browser.save(); at.applySkin() }; asButton()
            }.sized(MATCH_PARENT, WRAP_CONTENT).margins(bottom = 8))
        }
        add(at.switch("Motion effects", "Animate panels and tab changes", Browser.motion) { Browser.motion = it; Browser.save(); refresh() })
    }

    private fun searchSettings(): Unit = open("Search engine") {
        val picks = Flow(at)
        searches.forEach { (name, url) -> picks.addView(at.button(name, at.shade(if (Browser.search == url) R.color.yellow else R.color.solid)) { Browser.search = url; Browser.save(); refresh() }.apply { isSelected = Browser.search == url }) }; add(picks)
    }

    private fun about(): Unit = open("About LEVI") {
        add(at.label("LEVI has no account and sends nothing to its makers. Tabs, prompts and limits stay on this phone. Known trackers are blocked; the page engine gets lists of dangerous websites from Mozilla.", 14.5f, quiet = true))
        head("Open source")
        add(at.label("Pages are shown by GeckoView ${org.mozilla.geckoview.BuildConfig.MOZ_APP_VERSION} from Mozilla (MPL 2.0, source at searchfox.org). Fonts: Bricolage Grotesque and Instrument Sans (SIL Open Font License). The ad blocker, when added, is uBlock Origin (GPLv3).", 14.5f, quiet = true))
    }
}

/** Puts views beside each other and starts a new line when they don't fit. */
class Flow(context: android.content.Context) : android.view.ViewGroup(context) {
    private val gap = context.dp(10)
    private fun place(width: Int, put: Boolean): Int {
        var x = 0; var y = 0; var line = 0
        for (at in 0 until childCount) {
            val child = getChildAt(at)
            if (x > 0 && x + child.measuredWidth > width) { x = 0; y += line + gap; line = 0 }
            if (put) child.layout(x, y, x + child.measuredWidth, y + child.measuredHeight)
            x += child.measuredWidth + gap; line = maxOf(line, child.measuredHeight)
        }
        return y + line
    }
    override fun onMeasure(wide: Int, high: Int) {
        val width = MeasureSpec.getSize(wide)
        for (at in 0 until childCount) getChildAt(at).let { child -> val own = child.layoutParams.width; child.measure(MeasureSpec.makeMeasureSpec(if (own > 0) own else width, if (own > 0) MeasureSpec.EXACTLY else MeasureSpec.AT_MOST), getChildMeasureSpec(high, 0, child.layoutParams.height)) }
        setMeasuredDimension(width, place(width, false))
    }
    override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) { place(r - l, true) }
}
