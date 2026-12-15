package com.levi.browser

import android.text.InputType
import android.text.format.DateFormat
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
    private val head = at.row(title.sized(0, WRAP_CONTENT, 1f), at.iconButton(R.drawable.ic_stop, "Close") { close() }) { pad(20, 10, 10, 4) }
    private val scroller = ScrollView(at).apply { addView(column); isFillViewport = true; clipToPadding = false }
    val layer = at.column(head, scroller.sized(MATCH_PARENT, 0, 1f)) { setBackgroundColor(at.shade(R.color.page)); isClickable = true; visibility = View.GONE }
    private var build: (() -> Unit)? = null
    private var typing = false
    private val isOpen get() = layer.visibility == View.VISIBLE

    private fun open(name: String, top: Boolean = true, content: () -> Unit) {
        layer.layoutParams = FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT)
        head.visibility = if (top) View.VISIBLE else View.GONE
        at.behind(true); title.text = name; typing = false; build = content; draw(); scroller.scrollTo(0, 0)
        if (!isOpen) { layer.visibility = View.VISIBLE; layer.alpha = 0f; layer.animate().alpha(1f).setDuration(120).start() }
    }
    private fun draw() { column.removeAllViews(); column.pad(18, 8, 18, 28); build?.invoke() }
    fun close() { at.behind(false); at.keyboard(false, layer); layer.visibility = View.GONE; column.removeAllViews(); build = null }
    fun back(): Boolean { if (!isOpen) return false; close(); return true }
    fun refresh() { if (isOpen && !typing) draw() }
    fun tabChanged() { if (isOpen && title.text == "Tabs") refresh() }
    private fun add(view: View) { column.addView(view, view.layoutParams ?: LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT)) }
    private fun head(text: String) = add(at.heading(text, 18f).margins(2, 12, 0, 8))
    private fun buttons(vararg views: View) = Flow(at).apply { views.forEach(::addView) }

    /* ---------- Address ---------- */
    fun address(): Unit = open("Address", false) {
        typing = true
        val tab = Browser.tab; val results = at.column(); val here = tab?.url.orEmpty()
        val field = EditText(at).apply {
            font(17f, 500); setText(here); hint = "Search or type an address"; setHintTextColor(at.muted); setSingleLine(); setSelectAllOnFocus(true); background = at.box(at.shade(R.color.solid), 14, 3); pad(16, 12, 19, 15)
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI; imeOptions = EditorInfo.IME_ACTION_GO or EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING; contentDescription = "Address"
        }
        fun go(text: String) { if (text.isBlank()) return; close(); (Browser.tab ?: Browser.open(null)).let { it.go(addressOf(text, Browser.search)); at.showTab() } }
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
        add(at.row(field.sized(0, WRAP_CONTENT, 1f), at.iconButton(R.drawable.ic_stop, "Close") { close() }) { pad(0, 4, 0, 10) })
        add(results); suggest(if (here.isEmpty()) "" else here); at.keyboard(true, field)
    }

    /* ---------- The start page of a tab ---------- */
    fun home(): View = at.column {
        pad(22, 34, 22, 28)
        val space = Browser.here; val tab = Browser.tab
        addView(at.row(at.badge(space, 52), at.heading(if (tab?.private == true) "Private tab" else space.name, 28f).margins(left = 14)) { })
        if (tab?.private == true) addView(at.label("LEVI does not save what you do in this tab. You stay signed out, and websites can still see your visit.", 15f, quiet = true).margins(top = 12))
        addView(at.label("Search or type an address", 17f, quiet = true).apply { background = at.pressable(at.box(at.shade(R.color.solid), 14, 4)); pad(18, 15, 22, 19); setOnClickListener { address() }; asButton() }.sized(MATCH_PARENT, WRAP_CONTENT).margins(top = 24, bottom = 20))
        if (tab?.private == true) return@column
        val next = Browser.prompts.next(space.id); val limit = Browser.limits.of(space.id)
        if (limit != null || next != null) addView(at.card(fill = space.color) {
            fun words(text: String, size: Float, weight: Int) = at.label(text, size, weight, lines = 3).apply { setTextColor(INK) }
            addView(words(if (limit != null) "Claude’s limit is reached" + (limit.resetAt?.let { ". Ready again in ${timeLeft(it)}." } ?: ".") else "Your next prompt for Claude", 16f, 700))
            if (next != null) { addView(words(next.text, 15f, 400).margins(top = 4, bottom = 12)); addView(buttons(at.button("Open prompt") { Browser.openPrompt(next, space.id) }, at.button("All prompts") { prompts() })) }
        })
        if (Browser.blocker == null && !Browser.blockerOffered) addView(at.card(at.label("Block ads?", 17f, 700), at.label("LEVI adds uBlock Origin, a free and open-source ad blocker, from Mozilla’s add-on website (about 4 MB).", 14.5f, quiet = true).margins(top = 4, bottom = 12)) {
            addView(buttons(at.button("Block ads", at.shade(R.color.teal)) { block(true) }, at.button("Not now") { Browser.blockerOffered = true; Browser.save(); at.refresh() }))
        })
        val marks = Browser.bookmarks.filter { it.spaceId == space.id }
        if (marks.isNotEmpty()) addView(at.heading("Bookmarks").margins(2, 6, 0, 4))
        marks.take(12).forEach { mark -> addView(at.item(R.drawable.ic_leaf, mark.title, hostOf(mark.url)) { Browser.tab?.go(mark.url); at.showTab() }) }
        if (marks.isEmpty()) addView(at.label("Each Space keeps its own tabs, bookmarks and sign-ins, so you can use one account per Space.", 14.5f, quiet = true).margins(2, 4))
    }
    private fun block(on: Boolean) {
        at.say(if (Browser.blocker == null) "Adding the ad blocker…" else if (on) "Ads are blocked." else "Ad blocking is off.")
        Browser.setBlocking(on) { problem -> Browser.screen?.run { say(problem ?: if (Browser.blocking) "Ads are blocked." else "Ad blocking is off."); refresh() } }
    }

    /* ---------- Menu ---------- */
    fun menu(): Unit = open("Menu") {
        val tab = Browser.tab; val page = tab?.url != null
        val quick = ArrayList<View>()
        if (tab != null && page) {
            quick += at.iconButton(R.drawable.ic_back, "Back", at.shade(R.color.solid)) { close(); tab.session?.goBack() }.apply { isEnabled = tab.canBack; alpha = if (tab.canBack) 1f else .4f }
            quick += at.iconButton(R.drawable.ic_forward, "Forward", at.shade(R.color.solid)) { close(); tab.session?.goForward() }.apply { isEnabled = tab.canForward; alpha = if (tab.canForward) 1f else .4f }
            quick += at.iconButton(if (tab.loading) R.drawable.ic_stop else R.drawable.ic_reload, if (tab.loading) "Stop loading" else "Reload", at.shade(R.color.solid)) { close(); if (tab.loading) tab.session?.stop() else if (tab.session == null) at.showTab() else tab.session?.reload() }
            quick += at.iconButton(R.drawable.ic_send, "Share", at.shade(R.color.solid)) { close(); at.share(tab.url!!) }
            if (!tab.private) { val marked = Browser.bookmarked(tab.url) != null; quick += at.iconButton(R.drawable.ic_leaf, if (marked) "Remove bookmark" else "Add bookmark", at.shade(if (marked) R.color.yellow else R.color.solid)) { Browser.toggleBookmark(tab); refresh() } }
            add(at.row { quick.forEach { addView(it.margins(right = 10)) }; pad(0, 2, 0, 12) })
        }
        add(at.item(R.drawable.ic_plus, "New tab") { close(); Browser.open(null); address() })
        add(at.item(R.drawable.ic_private, "New private tab", "Nothing from it is saved") { close(); Browser.open(null, private = true); address() })
        val waiting = Browser.prompts.open.size; val limit = Browser.limits.of(Browser.space)
        add(at.item(R.drawable.ic_list, "Prompts and limits", if (limit != null) "Claude’s limit is reached" + (limit.resetAt?.let { ", ready again in ${timeLeft(it)}" } ?: "") else if (waiting > 0) "$waiting waiting" else "Keep prompts for Claude until later") { prompts() })
        add(at.item(R.drawable.ic_meter, "Memory and storage", "What each tab and Space uses") { memory() })
        add(at.item(R.drawable.ic_library, "Bookmarks and history") { library() })
        add(at.item(R.drawable.ic_download, "Downloads") { close(); at.downloads() })
        if (tab != null && page) {
            add(at.item(R.drawable.ic_find, "Find in page") { close(); at.find() })
            add(at.switch("Desktop website", "Ask for the version made for computers", tab.desktop) { tab.showDesktop(it); close() })
        }
        add(at.switch("Block ads", if (Browser.blocker == null) "Adds uBlock Origin from Mozilla’s add-on website" else "With uBlock Origin", Browser.blocking) { block(it) })
        add(at.item(R.drawable.ic_settings, "Settings") { settings() })
    }

    /* ---------- Tabs ---------- */
    fun tabs(): Unit = open("Tabs") {
        val tabs = Browser.tabsOf(Browser.space)
        add(at.row(at.badge(Browser.here, 30), at.label("${Browser.here.name} · ${if (tabs.size == 1) "1 tab" else "${tabs.size} tabs"}", 15f, 600).margins(left = 10)) { pad(2, 0, 0, 12) })
        add(buttons(at.button("New tab", at.shade(R.color.yellow), R.drawable.ic_plus) { close(); Browser.open(null); address() }, at.button("Spaces") { spaces() }, at.button("Memory") { memory() }).margins(bottom = 14))
        for (tab in tabs) tabRow(tab, null)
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
    fun spaces(): Unit = open("Spaces") {
        add(at.label("Each Space has its own tabs, bookmarks and sign-ins.", 15f, quiet = true).margins(2, 0, 0, 14))
        for (space in Browser.spaces) {
            val shown = space.id == Browser.space; val tabs = Browser.tabsOf(space.id).count { it.url != null }; val limit = Browser.limits.of(space.id)
            val words = at.column(at.label(space.name, 17f, 700, lines = 1), at.label(listOfNotNull(if (tabs == 1) "1 tab" else "$tabs tabs", limit?.let { "Claude’s limit" + (it.resetAt?.let { end -> " ends in ${timeLeft(end)}" } ?: " is reached") }).joinToString(" · "), 13.5f, quiet = true))
            if (shown) words.children().forEach { (it as android.widget.TextView).setTextColor(INK) }
            add(at.row(at.badge(space, 40), words.sized(0, WRAP_CONTENT, 1f).margins(left = 14), at.iconButton(R.drawable.ic_edit, "Change ${space.name}") { edit(space) }.also { if (shown) it.imageTintList = android.content.res.ColorStateList.valueOf(INK) }) {
                background = at.pressable(at.box(if (shown) space.color else at.shade(R.color.solid))); pad(14, 10, 9, 13); setOnClickListener { close(); Browser.switch(space.id) }; asButton()
            }.sized(MATCH_PARENT, WRAP_CONTENT).margins(bottom = 12))
        }
        add(at.button("New Space", at.shade(R.color.yellow), R.drawable.ic_plus) { edit(null) }.margins(top = 4))
    }
    private fun edit(space: Space?): Unit = open(if (space == null) "New Space" else "Change Space") {
        typing = true
        val name = input(space?.name.orEmpty(), "Name, for example Work"); var color = space?.color ?: spaceColors[Browser.spaces.size % spaceColors.size]
        add(at.label("Name", 14.5f, 650).margins(2, 0, 0, 6)); add(name)
        add(at.label("Colour", 14.5f, 650).margins(2, 18, 0, 6))
        val picks = Flow(at); val names = listOf("Blue", "Yellow", "Teal", "Coral", "Purple", "Pink")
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
            if (Browser.spaces.size > 1) add(at.button("Delete Space") { at.confirm("Delete ${space.name}?", "This deletes its tabs, bookmarks, history and sign-ins. It cannot be undone.", "Delete") { Browser.deleteSpace(space); spaces(); at.refresh() } }.margins(top = 12))
        }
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
    private fun library(): Unit = open("Bookmarks and history") {
        val marks = Browser.bookmarks.filter { it.spaceId == Browser.space }; val visits = Browser.history.filter { it.spaceId == Browser.space }
        fun line(icon: Int, title: String, url: String, remove: () -> Unit) = add(at.row(at.item(icon, title.ifBlank { hostOf(url) }, hostOf(url)) { close(); (Browser.tab ?: Browser.open(null)).go(url); at.showTab() }.sized(0, WRAP_CONTENT, 1f), at.iconButton(R.drawable.ic_stop, "Remove $title") { remove(); Browser.save(); refresh() }))
        head("Bookmarks"); if (marks.isEmpty()) add(at.label("Add one from the menu while a page is open.", 14.5f, quiet = true))
        marks.forEach { line(R.drawable.ic_leaf, it.title, it.url) { Browser.bookmarks.remove(it) } }
        head("History"); if (visits.isEmpty()) add(at.label("Pages you visit in this Space appear here.", 14.5f, quiet = true))
        else add(at.button("Clear history of this Space") { at.confirm("Clear the history?", "This removes the list of visited pages in ${Browser.here.name}. It cannot be undone.", "Clear") { Browser.history.removeAll { it.spaceId == Browser.space }; Browser.save(); refresh() } }.margins(bottom = 8))
        visits.take(150).forEach { line(R.drawable.ic_forward, it.title, it.url) { Browser.history.remove(it) } }
    }
    private fun settings(): Unit = open("Settings") {
        head("Search with"); val picks = Flow(at)
        searches.forEach { (name, url) -> picks.addView(at.button(name, at.shade(if (Browser.search == url) R.color.yellow else R.color.solid)) { Browser.search = url; Browser.save(); refresh() }.apply { isSelected = Browser.search == url }) }; add(picks)
        head("LEVI")
        add(at.item(R.drawable.ic_home, "Open links from other apps in LEVI", "Makes LEVI the browser of this phone") { at.makeDefault() })
        add(at.item(R.drawable.ic_download, "Look for an update", "This is version ${BuildConfig.VERSION_NAME}") { close(); Browser.open("https://github.com/Pragadeesh-asp/levi-browser/releases") })
        head("Privacy")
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
