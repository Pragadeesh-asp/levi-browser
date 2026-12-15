package com.levi.browser

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.AtomicFile
import org.json.JSONObject
import java.io.File

/** Tells you when a Claude limit is over, also while LEVI is closed. It reads only LEVI's own files. */
class LimitAlarm : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val space = intent.getStringExtra(SPACE) ?: return
        if (Browser.started) return Browser.limitOver(space, true)
        fun read(name: String) = runCatching { JSONObject(String(AtomicFile(File(context.filesDir, "levi/$name")).readFully())) }.getOrNull()
        if (Limits.from(read("usage-limits.json")).of(space) == null) return
        val name = read("state.json")?.optJSONArray("spaces").rows { if (it.optString("id") == space) it.optString("name") else null }.firstOrNull() ?: return
        notify(context, space, name, PromptList.from(read("prompts.json")).apply { wakeAll() }.next(space) != null)
    }
    companion object {
        const val SPACE = "space"
        const val NEXT = "next"
        private const val CHANNEL = "limits"
        private const val FLAGS = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        fun set(context: Context, atUnix: Long, space: String) {
            val wake = PendingIntent.getBroadcast(context, space.hashCode(), Intent(context, LimitAlarm::class.java).putExtra(SPACE, space), FLAGS)
            context.getSystemService(AlarmManager::class.java).setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, (atUnix + 5) * 1000, wake)
        }
        fun notify(context: Context, space: String, name: String, waiting: Boolean) {
            val notes = context.getSystemService(NotificationManager::class.java)
            notes.createNotificationChannel(NotificationChannel(CHANNEL, "Claude limits", NotificationManager.IMPORTANCE_DEFAULT))
            val open = Intent(context, MainActivity::class.java).putExtra(SPACE, space).putExtra(NEXT, waiting).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            notes.notify(space.hashCode(), Notification.Builder(context, CHANNEL).setSmallIcon(R.drawable.ic_bell)
                .setContentTitle("Claude is ready again in $name")
                .setContentText(if (waiting) "Tap to open your next prompt. You press Send." else "The limit is over.")
                .setContentIntent(PendingIntent.getActivity(context, space.hashCode(), open, FLAGS)).setAutoCancel(true).build())
        }
    }
}
