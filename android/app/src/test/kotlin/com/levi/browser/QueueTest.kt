package com.levi.browser

import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class QueueTest {
    @Test fun `a prompt waits, opens and is sent`() {
        val list = PromptList()
        list.add("  First\r\nline  ", null); list.add("Second", "beta"); list.add("Third", "alpha")
        assertEquals("First\nline", list.rows[0].text)
        assertEquals("First\nline", list.next("alpha")?.text)
        list.stage(list.rows[0].id, Stage.opened)
        assertEquals("Third", list.next("alpha")?.text)
        list.stage(list.rows[0].id, Stage.sent)
        list.move(list.rows[2].id, -1)
        assertEquals(listOf("Third", "Second"), list.open.map { it.text })
        val again = PromptList.from(JSONObject(list.toJson().toString()))
        assertEquals(list.rows, again.rows)
        assertThrows(QueueError::class.java) { list.add(" \n ", null) }
    }
    @Test fun `only the last sent prompts are kept`() {
        val list = PromptList()
        repeat(25) { list.add("$it", null); list.stage(list.rows.last().id, Stage.sent) }
        assertEquals(20, list.sent.size)
    }
    @Test fun `a limit ends once and its old notice is no news`() {
        val limits = Limits()
        assertTrue(limits.reached("alpha", "Limit reached. Resets 4pm", 2000, 1000))
        assertFalse(limits.reached("alpha", "Limit reached. Resets 4pm", 2000, 1010))
        assertTrue(limits.over(1999).isEmpty()); assertEquals(1, limits.over(2000).size)
        limits.end("alpha", 2000)
        assertFalse(limits.reached("alpha", "Limit reached. Resets 4pm", 90_000, 2100))
        assertTrue(limits.reached("alpha", "Limit reached. Resets 9pm", 9000, 2100))
        assertTrue(limits.reached("beta", "No time given: limit reached", null, 1000))
        assertTrue(limits.over(999 + LIMIT_AGE).none { it.spaceId == "beta" }); assertTrue(limits.over(1000 + LIMIT_AGE).any { it.spaceId == "beta" })
    }
    @Test fun `a full bar is a limit`() {
        val limits = Limits()
        assertFalse(limits.measured("alpha", listOf(Meter("Session", 40, now() + 60))))
        assertTrue(limits.measured("alpha", listOf(Meter("Session", 100, now() + 600))))
        assertEquals(limits.signals, Limits.from(JSONObject(limits.toJson().toString())).signals)
    }
    @Test fun `addresses and searches`() {
        val search = "https://s/?q={query}"
        assertEquals("https://example.com", addressOf("example.com", search))
        assertEquals("http://192.168.0.1:8080/x", addressOf("192.168.0.1:8080/x", search))
        assertEquals("http://localhost:3000", addressOf("localhost:3000", search))
        assertEquals("https://s/?q=what+is+a.b", addressOf("what is a.b", search))
        assertEquals("https://s/?q=me%40mail.com", addressOf("me@mail.com", search))
        assertEquals("https://s/?q=javascript%3Aalert%281%29", addressOf("javascript:alert(1)", search))
        assertFalse(isClaude("https://claude.ai.evil.com/", "https://claude.ai"))
    }
    @Test fun `files keep the name the website gives`() {
        assertEquals("hello.txt", fileName("http://a.com/x", "attachment; filename=\"hello.txt\""))
        assertEquals("na\u00efve plan.pdf", fileName("http://a.com/x", "attachment; filename=\"x.pdf\"; filename*=UTF-8''na%C3%AFve%20plan.pdf"))
        assertEquals("passwd", fileName("http://a.com/x", "attachment; filename=../../etc/passwd"))
        assertEquals("a b.zip", fileName("https://a.com/files/a%20b.zip?token=1", null))
        assertEquals(null, fileName("https://a.com", null)); assertEquals(null, fileName("https://a.com/get?id=1", "attachment"))
    }
    @Test fun `memory goes to the tab that uses it`() {
        val use = memoryOfTabs(listOf(
            EngineProcess("main", 500, emptyList()),
            EngineProcess("web", 300, listOf(EnginePage("https://a.com/#x", "s1"), EnginePage("https://b.com/", "s1"))),
            EngineProcess("web", 100, listOf(EnginePage("https://a.com/", "s2"))), EngineProcess("gpu", 50, emptyList())),
            listOf(Triple("1", "https://a.com/", "s1"), Triple("2", "https://b.com", "s1"), Triple("3", "https://a.com", "s2")))
        assertEquals(mapOf("1" to 150L, "2" to 150L, "3" to 100L), use.tabs)
        assertEquals(setOf("1", "2"), use.shared); assertEquals(550L, use.engine)
        assertEquals("2h 14m", timeLeft(8040, 0)); assertEquals("1m", timeLeft(0, 50)); assertEquals("1d 1h", timeLeft(90_000, 0))
    }
}
