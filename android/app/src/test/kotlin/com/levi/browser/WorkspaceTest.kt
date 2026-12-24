package com.levi.browser

import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class WorkspaceTest {
    @Test fun siteRulesMoveBetweenSpacesAndSurviveRestart() {
        val store = Workspaces()
        val host = requireNotNull(Workspaces.host("https://www.Example.org/path"))
        assertEquals("example.org", host)
        assertNull(Workspaces.host("https://name:secret@example.org"))
        store.route(host, "a")
        store.route(host, "b")
        val saved = Workspaces(JSONObject(store.data.toString()))
        assertTrue(saved.sites("a").isEmpty())
        assertEquals(listOf(host), saved.sites("b"))
        saved.unroute(host)
        assertTrue(saved.sites("b").isEmpty())
    }
    private val page = Bookmark("a", "https://example.org/", "A")
    @Test fun restoreOnlyPublicLinksFromThisSpace() {
        val store = Workspaces()
        val mixed = listOf(page, Bookmark("b","https://other.example","Other"),
            Bookmark("a","file:///secret","File"), Bookmark("a","https://me:pass@example.org/","Auth"))
        store.capture("a", mixed, mixed)
        val restored = Workspaces(JSONObject(store.data.toString()))
        val snapshot = restored.snapshots("a").single()
        for (key in listOf("tabs","marks")) {
            assertEquals(page.url, restored.read("a",snapshot,key).single().url)
            assertTrue(restored.read("b",snapshot,key).isEmpty())
        }
        restored.forget("a", snapshot)
        assertTrue(restored.snapshots("a").isEmpty())
    }
    @Test fun mergeNeverOverwritesOrDuplicates() {
        assertEquals(listOf(page), Workspaces.missing(emptyList(),listOf(page,page)))
        assertTrue(Workspaces.missing(listOf(page.url),listOf(page)).isEmpty())
    }
    @Test fun capSnapshotsAndKeepLimitsIndependent() {
        val store = Workspaces()
        repeat(12) { store.capture("a", listOf(page), emptyList()) }
        assertEquals(10,store.snapshots("a").size)
        store.setLimit("a",4)
        assertEquals(4,store.limit("a"))
        assertEquals(0,store.limit("b"))
        assertThrows(IllegalArgumentException::class.java) { store.setLimit("a",-1) }
    }
}
