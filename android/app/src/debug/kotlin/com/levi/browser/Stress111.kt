package com.levi.browser

import java.io.File
import android.os.SystemClock.elapsedRealtime

/** Debug builds only. An adb run-as fixture in app-private files starts the trial. */
class Stress111 : Runnable {
    private val file = File(Browser.app.filesDir,"stress111")
    private val log = File(Browser.app.filesDir,"results111")
    private val pages = mutableListOf<Tab>()
    override fun run() {
        val urls = file.readLines().filter { it.isNotBlank() }
        if (urls.size != 111 || !urls.all(Workspaces::web) || !file.delete()) return
        val space = Browser.addSpace("Trial 111")
        log.writeText("start "+elapsedRealtime()+"\n")
        fun step(i: Int) {
            if (i == 123) {
                log.appendText("done "+elapsedRealtime()+" "+Browser.tabsOf(space.id).size+"\n")
                return
            }
            val start = elapsedRealtime()
            val j = if (i < 111) i else (i-111)*8
            val tab = if (i < 111) Browser.open(urls[j],space.id).also { pages.add(it) }
                else pages[j].also { Browser.show(it) }
            tab.trialData = null
            fun poll() {
                val ms = elapsedRealtime()-start
                val data = tab.trialData
                val status = data?.optInt("status") ?: 0
                val size = data?.optInt("length") ?: 0
                val ok = tab.url == urls[j] && status in 200..299 && size >= 500 && data?.optBoolean("rejected") == false && tab.failed == null
                if (!ok && tab.failed == null && ms < 15000) {
                    runCatching { tab.pagePort?.postMessage(org.json.JSONObject().put("type","trial111")) }
                    Browser.main.postDelayed({ poll() },250)
                    return
                }
                log.appendText("$i $j $ok $ms "+Browser.tabsOf(space.id).count { it.session != null }+" $status $size\n")
                Browser.main.postDelayed({ step(i+1) },50)
            }
            poll()
        }
        Browser.main.postDelayed({ step(0) },4000)
    }
}
