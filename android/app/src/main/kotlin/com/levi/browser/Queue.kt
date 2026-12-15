package com.levi.browser

import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

// The list of prompts that wait, and Claude's limits. Both files look the same as on the desktop.
// Nothing in here knows about Android, so it can be tested on any computer.

const val MAX_PROMPTS = 200
const val MAX_TEXT = 20_000
private const val KEPT_SENT = 20

/** Claude counts in windows of five hours, so a limit without a time is forgotten after that. */
const val LIMIT_AGE = 5 * 3600L

fun now() = System.currentTimeMillis() / 1000
fun newId(): String = UUID.randomUUID().toString()
inline fun <T> JSONArray?.rows(make: (JSONObject) -> T?): List<T> =
    if (this == null) emptyList() else (0 until length()).mapNotNull { optJSONObject(it)?.let(make) }
fun JSONObject.text(name: String): String? = if (isNull(name)) null else optString(name)

class QueueError(message: String) : Exception(message)

enum class Stage { waiting, opened, sent }

data class Prompt(val id: String, val text: String, val spaceId: String?, val stage: Stage, val made: Long, val changed: Long)

class PromptList(var rows: List<Prompt> = emptyList()) {
    val open get() = rows.filter { it.stage != Stage.sent }
    val sent get() = rows.filter { it.stage == Stage.sent }

    fun clean(raw: String): String {
        val text = raw.replace("\r\n", "\n").replace('\r', '\n').filter { it == '\t' || it == '\n' || it.code > 31 && it.code != 127 }.trim()
        if (text.isEmpty()) throw QueueError("Write the prompt first.")
        if (text.length > MAX_TEXT) throw QueueError("A prompt can have $MAX_TEXT characters at most.")
        return text
    }
    fun add(raw: String, spaceId: String?) {
        if (open.size >= MAX_PROMPTS) throw QueueError("The list holds $MAX_PROMPTS prompts. Delete some first.")
        rows = rows + Prompt(newId(), clean(raw), spaceId, Stage.waiting, now(), now())
    }
    fun edit(id: String, raw: String, spaceId: String?) { val text = clean(raw); change(id) { it.copy(text = text, spaceId = spaceId) } }
    fun stage(id: String, stage: Stage) {
        change(id) { it.copy(stage = stage) }
        val keep = sent.sortedByDescending { it.changed }.take(KEPT_SENT).map { it.id }.toSet()
        rows = rows.filter { it.stage != Stage.sent || it.id in keep }
    }
    fun remove(id: String) { rows = rows.filter { it.id != id } }
    fun clearSent() { rows = open }
    /** Moves a prompt past the next one that still waits. */
    fun move(id: String, step: Int) {
        val shown = open; val at = shown.indexOfFirst { it.id == id }; val other = shown.getOrNull(at + step) ?: return
        if (at < 0) return
        rows = rows.map { when (it.id) { id -> other; other.id -> shown[at]; else -> it } }
    }
    /** The next prompt for a Space: its own, or one that may go to any. */
    fun next(spaceId: String) = rows.firstOrNull { it.stage == Stage.waiting && (it.spaceId == null || it.spaceId == spaceId) }
    /** A page that was closed has forgotten the text, so the prompt waits again. */
    fun wakeAll() { rows = rows.map { if (it.stage == Stage.opened) it.copy(stage = Stage.waiting) else it } }
    private fun change(id: String, edit: (Prompt) -> Prompt) { rows = rows.map { if (it.id == id) edit(it).copy(changed = now()) else it } }

    fun toJson(): JSONObject = JSONObject().put("schema", 1).put("prompts", JSONArray(rows.map {
        JSONObject().put("id", it.id).put("text", it.text).put("spaceId", it.spaceId ?: JSONObject.NULL).put("state", it.stage.name)
            .put("createdAtUnix", it.made).put("changedAtUnix", it.changed)
    }))
    companion object {
        fun from(json: JSONObject?) = PromptList(json?.optJSONArray("prompts").rows { row ->
            val text = row.text("text")?.take(MAX_TEXT); val id = row.text("id")
            if (text.isNullOrBlank() || id.isNullOrBlank()) null
            else Prompt(id, text, row.text("spaceId"), Stage.entries.firstOrNull { it.name == row.optString("state") } ?: Stage.waiting, row.optLong("createdAtUnix"), row.optLong("changedAtUnix"))
        })
    }
}

data class Limit(val spaceId: String, val message: String, val seen: Long, val resetAt: Long?) {
    val end get() = resetAt ?: (seen + LIMIT_AGE)
}
data class Meter(val name: String, val used: Int, val resetAt: Long?)

class Limits(var signals: List<Limit> = emptyList(), var usage: Map<String, List<Meter>> = emptyMap()) {
    private val ended = HashMap<String, Pair<String, Long>>()
    fun of(spaceId: String) = signals.firstOrNull { it.spaceId == spaceId }

    /** True when this is news. A page left open keeps its old notice after the limit is over. */
    fun reached(spaceId: String, message: String, resetAt: Long?, at: Long = now()): Boolean {
        val old = ended[spaceId]
        if (message.isBlank() || message.length > 200 || of(spaceId)?.message == message) return false
        if (old?.first == message && at - old.second < 12 * 3600) return false
        if (resetAt != null && (resetAt <= at || resetAt > at + 40 * 86_400)) return false
        signals = signals.filter { it.spaceId != spaceId } + Limit(spaceId, message, at, resetAt)
        return true
    }
    fun measured(spaceId: String, meters: List<Meter>): Boolean {
        usage = usage + (spaceId to meters.take(8))
        val full = meters.firstOrNull { it.used >= 100 && it.resetAt != null } ?: return false
        return of(spaceId) == null && reached(spaceId, "${full.name}: limit reached", full.resetAt)
    }
    fun end(spaceId: String, at: Long = now()) {
        of(spaceId)?.let { ended[spaceId] = it.message to at }
        signals = signals.filter { it.spaceId != spaceId }; usage = usage - spaceId
    }
    fun forget(spaceId: String) { signals = signals.filter { it.spaceId != spaceId }; usage = usage - spaceId }
    fun over(at: Long = now()) = signals.filter { at >= it.end }

    fun toJson(): JSONObject = JSONObject().put("schema", 1)
        .put("signals", JSONArray(signals.map { JSONObject().put("spaceId", it.spaceId).put("message", it.message).put("seenAtUnix", it.seen).put("resetAtUnix", it.resetAt ?: JSONObject.NULL) }))
        .put("usage", JSONArray(usage.map { (space, meters) -> JSONObject().put("spaceId", space).put("meters", JSONArray(meters.map { JSONObject().put("name", it.name).put("used", it.used).put("resetAtUnix", it.resetAt ?: JSONObject.NULL) })) }))
    companion object {
        fun meters(rows: JSONArray?) = rows.rows { row ->
            val name = row.text("name")?.take(60); val used = row.optDouble("used", -1.0)
            if (name.isNullOrBlank() || used.isNaN() || used < 0) null else Meter(name, used.toInt().coerceIn(0, 100), row.optLong("resetAtUnix").takeIf { it > 0 })
        }
        fun from(json: JSONObject?) = Limits(
            json?.optJSONArray("signals").rows { row -> row.text("spaceId")?.let { Limit(it, row.optString("message").take(200), row.optLong("seenAtUnix"), row.optLong("resetAtUnix").takeIf { end -> end > 0 }) } },
            json?.optJSONArray("usage").rows { row -> row.text("spaceId")?.let { it to meters(row.optJSONArray("meters")) } }.toMap(),
        )
    }
}

/** "2h 14m" until a time. */
fun timeLeft(until: Long, at: Long = now()): String {
    val minutes = ((until - at + 59) / 60).coerceAtLeast(1)
    val days = minutes / 1440; val hours = minutes % 1440 / 60
    return if (days > 0) "${days}d ${hours}h" else if (hours > 0) "${hours}h ${(minutes % 60).toString().padStart(2, '0')}m" else "${minutes}m"
}

/* ---------- Addresses and memory ---------- */

/** What someone typed is an address or a search. */
fun addressOf(raw: String, search: String): String {
    val text = raw.trim()
    if (Regex("^(https?|about|moz-extension|view-source|data|blob):", RegexOption.IGNORE_CASE).containsMatchIn(text)) return text
    val local = Regex("^(localhost|\\d{1,3}(\\.\\d{1,3}){3}|\\[[0-9a-f:]+])(:\\d{1,5})?([/?#].*)?$", RegexOption.IGNORE_CASE)
    if (local.matches(text)) return "http://$text"
    if (!text.contains(' ') && Regex("^[^/?#@]+\\.[\\p{L}\\-0-9]{2,}(:\\d{1,5})?([/?#].*)?$").matches(text) && !text.endsWith(".")) return "https://$text"
    return search.replace("{query}", java.net.URLEncoder.encode(text, "UTF-8"))
}
fun hostOf(url: String?): String = runCatching { java.net.URI(url).host }.getOrNull()?.removePrefix("www.") ?: url.orEmpty()
fun isClaude(url: String?, claude: String) = url != null && (url == claude || url.startsWith("$claude/"))

class EnginePage(val url: String, val space: String)
class EngineProcess(val type: String, val memory: Long, val pages: List<EnginePage>)
class MemoryUse(val tabs: Map<String, Long>, val shared: Set<String>, val engine: Long)

private fun plain(url: String?) = url.orEmpty().substringBefore('#').trimEnd('/')
/** Which tab uses how much. Tabs that live in one process share its memory evenly. */
fun memoryOfTabs(processes: List<EngineProcess>, tabs: List<Triple<String, String?, String>>): MemoryUse {
    val use = HashMap<String, Long>(); val shared = HashSet<String>(); val home = HashSet<String>(); var engine = 0L
    for (process in processes) {
        val inside = tabs.filter { (id, url, space) -> id !in home && process.pages.any { it.space == space && plain(it.url) == plain(url) } }
        if (inside.isEmpty() || process.type == "main") { engine += process.memory; continue }
        for ((id) in inside) { home += id; use[id] = process.memory / inside.size; if (inside.size > 1) shared += id }
    }
    return MemoryUse(use, shared, engine)
}
/** The name a website gives a file. Android's own guess changes "notes.txt" to "notes.bin" when the website calls it plain data. */
fun fileName(address: String, disposition: String?): String? {
    fun decoded(text: String) = runCatching { java.net.URLDecoder.decode(text.replace("+", "%2B"), "UTF-8") }.getOrDefault(text)
    val named = disposition?.let { line ->
        Regex("filename\\*\\s*=\\s*[\\w-]+'[^']*'([^;]+)", RegexOption.IGNORE_CASE).find(line)?.let { decoded(it.groupValues[1].trim().trim('"')) }
            ?: Regex("filename\\s*=\\s*(?:\"([^\"]*)\"|([^;]+))", RegexOption.IGNORE_CASE).find(line)?.let { it.groupValues[1].ifEmpty { it.groupValues[2] }.trim() }
    }?.substringAfterLast('/')?.substringAfterLast('\\')
    if (!named.isNullOrBlank()) return named
    return decoded(address.substringBefore('?').substringBefore('#').substringAfterLast('/')).takeIf { Regex(".+\\.[A-Za-z0-9]{1,8}").matches(it) && address.startsWith("http") && address.count { it == '/' } > 2 }
}
fun sizeText(bytes: Long): String = when {
    bytes >= 1L shl 30 -> "%.1f GB".format(java.util.Locale.US, bytes / 1073741824.0)
    bytes >= 1L shl 20 -> "${bytes shr 20} MB"
    bytes > 0 -> "${(bytes shr 10).coerceAtLeast(1)} KB"
    else -> "0 MB"
}
