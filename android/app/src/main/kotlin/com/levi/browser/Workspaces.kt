package com.levi.browser

import org.json.JSONArray
import org.json.JSONObject

/** Stored in the app's existing atomic state file. Only public web links are eligible. */
class Workspaces(val data: JSONObject = JSONObject()) {
    private fun entry(id: String) = data.optJSONObject(id) ?: JSONObject().also { data.put(id, it) }
    fun sites(id: String): List<String> {
        val array = data.optJSONObject(id)?.optJSONArray("sites") ?: return emptyList()
        return (0 until array.length()).map { array.getString(it) }
    }
    fun unroute(host: String) {
        for (id in data.keys()) if (host in sites(id)) entry(id).put("sites",JSONArray(sites(id) - host))
    }
    fun route(host: String, id: String) {
        unroute(host)
        entry(id).put("sites", JSONArray(sites(id) + host))
    }
    fun limit(id: String) = data.optJSONObject(id)?.optInt("limit")?.takeIf { it in limits } ?: 0
    fun setLimit(id: String, value: Int) {
        require(value in limits)
        entry(id).put("limit", value)
    }
    fun snapshots(id: String): List<JSONObject> {
        val list = data.optJSONObject(id)?.optJSONArray("snapshots") ?: return emptyList()
        return (0 until list.length()).mapNotNull { list.optJSONObject(it) }
    }
    fun capture(id: String, tabs: List<Bookmark>, marks: List<Bookmark>) {
        fun encode(items: List<Bookmark>) = JSONArray(items.filter { it.spaceId == id && web(it.url) }
            .map { JSONObject().put("url", it.url).put("title", it.title) })
        val next = JSONObject().put("time", now()).put("tabs", encode(tabs.take(500))).put("marks", encode(marks))
        entry(id).put("snapshots", JSONArray(listOf(next) + snapshots(id).take(9)))
    }
    fun forget(id: String, item: JSONObject) {
        entry(id).put("snapshots", JSONArray(snapshots(id).filterNot { it === item }))
    }
    fun read(id: String, item: JSONObject, key: String): List<Bookmark> {
        if (snapshots(id).none { it === item }) return emptyList()
        val list = item.optJSONArray(key) ?: return emptyList()
        return (0 until list.length()).mapNotNull { index ->
            val row = list.optJSONObject(index) ?: return@mapNotNull null
            val url = row.optString("url")
            if (web(url)) Bookmark(id, url, row.optString("title")) else null
        }
    }
    companion object {
        val limits = listOf(0, 4, 8, 16)
        fun host(input: String): String? {
            val address = input.trim().let { if ("://" in it) it else "https://$it" }
            if (!web(address)) return null
            return java.net.URI(address).host.lowercase().removePrefix("www.").takeIf { it.contains('.') }
        }
        fun web(url: String): Boolean = runCatching {
            val uri = java.net.URI(url)
            uri.scheme?.lowercase() in listOf("http", "https") && !uri.host.isNullOrEmpty() && uri.userInfo == null
        }.getOrDefault(false)
        fun missing(existing: List<String>, links: List<Bookmark>): List<Bookmark> {
            val seen = existing.toHashSet()
            return links.filter { web(it.url) && seen.add(it.url) }
        }
    }
}
