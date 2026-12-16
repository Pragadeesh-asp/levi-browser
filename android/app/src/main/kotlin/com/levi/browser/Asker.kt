package com.levi.browser

import android.Manifest
import android.app.AlertDialog
import android.app.DatePickerDialog
import android.app.TimePickerDialog
import android.content.Intent
import android.graphics.Color
import android.text.InputType
import android.widget.EditText
import android.widget.LinearLayout
import org.mozilla.geckoview.AllowOrDeny
import org.mozilla.geckoview.GeckoResult
import org.mozilla.geckoview.GeckoSession
import org.mozilla.geckoview.GeckoSession.PermissionDelegate
import org.mozilla.geckoview.GeckoSession.PermissionDelegate.ContentPermission
import org.mozilla.geckoview.GeckoSession.PromptDelegate
import org.mozilla.geckoview.GeckoSession.PromptDelegate.PromptResponse
import java.util.Calendar
import java.util.Locale

/** Questions that websites ask: messages, choices, files, and the use of the camera or the place. */
object Asker : PromptDelegate, PermissionDelegate {
    private class Question(val result: GeckoResult<PromptResponse>, val prompt: PromptDelegate.BasePrompt) {
        fun answer(response: () -> PromptResponse) { if (!prompt.isComplete) result.complete(response()) }
    }
    /** Shows a question. Leaving it open in any way answers "no". */
    private fun ask(prompt: PromptDelegate.BasePrompt, build: MainActivity.(AlertDialog.Builder, Question) -> Unit): GeckoResult<PromptResponse> {
        val screen = Browser.screen ?: return GeckoResult.fromValue(prompt.dismiss())
        val question = Question(GeckoResult(), prompt)
        val dialog = AlertDialog.Builder(screen, screen.dialogStyle)
        prompt.title?.takeIf { it.isNotBlank() }?.let(dialog::setTitle)
        screen.build(dialog, question)
        dialog.setOnDismissListener { question.answer { prompt.dismiss() } }
        val shown = dialog.show().apply { leviAccent(screen) }
        prompt.setDelegate(object : PromptDelegate.PromptInstanceDelegate { override fun onPromptDismiss(prompt: PromptDelegate.BasePrompt) { shown.dismiss() } })
        return question.result
    }
    private fun answer(allow: Boolean) = if (allow) AllowOrDeny.ALLOW else AllowOrDeny.DENY

    override fun onAlertPrompt(session: GeckoSession, prompt: PromptDelegate.AlertPrompt) = ask(prompt) { box, _ -> box.setMessage(prompt.message).setPositiveButton("OK", null) }
    override fun onButtonPrompt(session: GeckoSession, prompt: PromptDelegate.ButtonPrompt) = ask(prompt) { box, question ->
        box.setMessage(prompt.message)
            .setPositiveButton("OK") { _, _ -> question.answer { prompt.confirm(PromptDelegate.ButtonPrompt.Type.POSITIVE) } }
            .setNegativeButton("Cancel") { _, _ -> question.answer { prompt.confirm(PromptDelegate.ButtonPrompt.Type.NEGATIVE) } }
    }
    override fun onTextPrompt(session: GeckoSession, prompt: PromptDelegate.TextPrompt) = ask(prompt) { box, question ->
        val field = field(prompt.defaultValue.orEmpty())
        box.setMessage(prompt.message).setView(inset(field)).setNegativeButton("Cancel", null)
            .setPositiveButton("OK") { _, _ -> question.answer { prompt.confirm(field.text.toString()) } }
    }
    override fun onAuthPrompt(session: GeckoSession, prompt: PromptDelegate.AuthPrompt) = ask(prompt) { box, question ->
        val onlyPassword = prompt.authOptions.flags and PromptDelegate.AuthPrompt.AuthOptions.Flags.ONLY_PASSWORD != 0
        val name = field(prompt.authOptions.username.orEmpty(), "User name")
        val secret = field(prompt.authOptions.password.orEmpty(), "Password").apply { inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD }
        box.setMessage(prompt.message ?: "Sign in to ${hostOf(prompt.authOptions.uri)}").setView(inset(*(if (onlyPassword) arrayOf(secret) else arrayOf(name, secret)))).setNegativeButton("Cancel", null)
            .setPositiveButton("Sign in") { _, _ -> question.answer { if (onlyPassword) prompt.confirm(secret.text.toString()) else prompt.confirm(name.text.toString(), secret.text.toString()) } }
    }
    private fun MainActivity.field(text: String, hint: String = "") = EditText(this).apply { setText(text); this.hint = hint; setSingleLine(); setSelection(text.length) }
    private fun MainActivity.inset(vararg fields: EditText) = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(20), dp(8), dp(20), 0); fields.forEach(::addView) }

    override fun onChoicePrompt(session: GeckoSession, prompt: PromptDelegate.ChoicePrompt) = ask(prompt) { box, question ->
        // Groups become plain headings in one list.
        val rows = ArrayList<Pair<String, PromptDelegate.ChoicePrompt.Choice?>>()
        fun add(choices: Array<PromptDelegate.ChoicePrompt.Choice>, depth: String) {
            for (choice in choices) {
                val inside = choice.items
                if (choice.separator) continue
                if (inside != null) { rows += "— ${choice.label} —" to null; add(inside, "    ") } else rows += depth + choice.label + (if (choice.disabled) " (not available)" else "") to choice.takeIf { !it.disabled }
            }
        }
        add(prompt.choices, "")
        val names = rows.map { it.first }.toTypedArray<CharSequence>()
        if (prompt.type == PromptDelegate.ChoicePrompt.Type.MULTIPLE) {
            val on = BooleanArray(rows.size) { rows[it].second?.selected == true }
            box.setMultiChoiceItems(names, on) { _, at, checked -> on[at] = checked }.setNegativeButton("Cancel", null)
                .setPositiveButton("OK") { _, _ -> question.answer { prompt.confirm(rows.filterIndexed { at, row -> on[at] && row.second != null }.map { it.second!!.id }.toTypedArray()) } }
        } else box.setSingleChoiceItems(names, rows.indexOfFirst { it.second?.selected == true }) { dialog, at ->
            rows[at].second?.let { choice -> question.answer { prompt.confirm(choice.id) }; dialog.dismiss() }
        }
    }
    override fun onColorPrompt(session: GeckoSession, prompt: PromptDelegate.ColorPrompt) = ask(prompt) { box, question ->
        val field = field(prompt.defaultValue ?: "#000000", "#000000")
        box.setTitle(prompt.title?.ifBlank { null } ?: "Colour").setMessage("Write the colour as #rrggbb.").setView(inset(field)).setNegativeButton("Cancel", null)
            .setPositiveButton("OK") { _, _ -> runCatching { Color.parseColor(field.text.toString().trim()) }.onSuccess { color -> question.answer { prompt.confirm(String.format(Locale.ROOT, "#%06x", color and 0xffffff)) } } }
    }
    override fun onDateTimePrompt(session: GeckoSession, prompt: PromptDelegate.DateTimePrompt): GeckoResult<PromptResponse> {
        val type = PromptDelegate.DateTimePrompt.Type.DATE
        // Months and weeks are typed the way the page wants them: 2026-12 or 2026-W51.
        if (prompt.type == PromptDelegate.DateTimePrompt.Type.MONTH || prompt.type == PromptDelegate.DateTimePrompt.Type.WEEK) return ask(prompt) { box, question ->
            val month = prompt.type == PromptDelegate.DateTimePrompt.Type.MONTH
            val field = field(prompt.defaultValue.orEmpty(), if (month) "2026-12" else "2026-W51")
            box.setMessage(if (month) "Year and month" else "Year and week").setView(inset(field)).setNegativeButton("Cancel", null)
                .setPositiveButton("OK") { _, _ -> question.answer { prompt.confirm(field.text.toString().trim()) } }
        }
        val screen = Browser.screen ?: return GeckoResult.fromValue(prompt.dismiss())
        val question = Question(GeckoResult(), prompt); val old = prompt.defaultValue.orEmpty(); val at = Calendar.getInstance()
        Regex("(\\d{4})-(\\d{2})-(\\d{2})").find(old)?.destructured?.let { (year, month, day) -> at.set(year.toInt(), month.toInt() - 1, day.toInt()) }
        Regex("(\\d{2}):(\\d{2})").find(old)?.destructured?.let { (hour, minute) -> at.set(Calendar.HOUR_OF_DAY, hour.toInt()); at.set(Calendar.MINUTE, minute.toInt()) }
        fun time(before: String) = TimePickerDialog(screen, screen.dialogStyle, { _, hour, minute -> question.answer { prompt.confirm(before + String.format(Locale.ROOT, "%02d:%02d", hour, minute)) } },
            at.get(Calendar.HOUR_OF_DAY), at.get(Calendar.MINUTE), android.text.format.DateFormat.is24HourFormat(screen)).apply { setOnDismissListener { question.answer { prompt.dismiss() } } }.also { it.show(); it.leviAccent(screen) }
        if (prompt.type == PromptDelegate.DateTimePrompt.Type.TIME) { time(""); return question.result }
        var chosen = false
        DatePickerDialog(screen, screen.dialogStyle, { _, year, month, day ->
            chosen = true
            val date = String.format(Locale.ROOT, "%04d-%02d-%02d", year, month + 1, day)
            if (prompt.type == type) question.answer { prompt.confirm(date) } else time("${date}T")
        }, at.get(Calendar.YEAR), at.get(Calendar.MONTH), at.get(Calendar.DAY_OF_MONTH)).apply { setOnDismissListener { if (!chosen) question.answer { prompt.dismiss() } } }.also { it.show(); it.leviAccent(screen) }
        return question.result
    }
    override fun onFilePrompt(session: GeckoSession, prompt: PromptDelegate.FilePrompt): GeckoResult<PromptResponse> {
        val screen = Browser.screen ?: return GeckoResult.fromValue(prompt.dismiss())
        val question = Question(GeckoResult(), prompt)
        val types = prompt.mimeTypes.orEmpty().filter { it.contains('/') }
        val pick = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(types.singleOrNull() ?: "*/*")
            .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, prompt.type == PromptDelegate.FilePrompt.Type.MULTIPLE).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        if (types.size > 1) pick.putExtra(Intent.EXTRA_MIME_TYPES, types.toTypedArray())
        screen.result(pick) { data ->
            val files = data?.clipData?.let { clip -> (0 until clip.itemCount).map { clip.getItemAt(it).uri } } ?: listOfNotNull(data?.data)
            question.answer { if (files.isEmpty()) prompt.dismiss() else prompt.confirm(Browser.app, files.toTypedArray()) }
        }
        return question.result
    }
    /** A window that opens by itself, without a tap, stays closed. */
    override fun onPopupPrompt(session: GeckoSession, prompt: PromptDelegate.PopupPrompt): GeckoResult<PromptResponse> {
        Browser.screen?.say("LEVI blocked a pop-up.")
        return GeckoResult.fromValue(prompt.confirm(AllowOrDeny.DENY))
    }
    override fun onRedirectPrompt(session: GeckoSession, prompt: PromptDelegate.RedirectPrompt): GeckoResult<PromptResponse> = GeckoResult.fromValue(prompt.confirm(AllowOrDeny.DENY))
    override fun onBeforeUnloadPrompt(session: GeckoSession, prompt: PromptDelegate.BeforeUnloadPrompt) = ask(prompt) { box, question ->
        box.setTitle("Leave this page?").setMessage("What you wrote may not be saved.")
            .setPositiveButton("Leave") { _, _ -> question.answer { prompt.confirm(AllowOrDeny.ALLOW) } }.setNegativeButton("Stay") { _, _ -> question.answer { prompt.confirm(AllowOrDeny.DENY) } }
    }
    override fun onRepostConfirmPrompt(session: GeckoSession, prompt: PromptDelegate.RepostConfirmPrompt) = ask(prompt) { box, question ->
        box.setTitle("Send the form again?").setMessage("Loading this page again repeats what you sent, such as an order.")
            .setPositiveButton("Send again") { _, _ -> question.answer { prompt.confirm(AllowOrDeny.ALLOW) } }.setNegativeButton("Cancel") { _, _ -> question.answer { prompt.confirm(AllowOrDeny.DENY) } }
    }
    override fun onSharePrompt(session: GeckoSession, prompt: PromptDelegate.SharePrompt): GeckoResult<PromptResponse> {
        Browser.screen?.share(listOfNotNull(prompt.text, prompt.uri).joinToString("\n")) ?: return GeckoResult.fromValue(prompt.dismiss())
        return GeckoResult.fromValue(prompt.confirm(PromptDelegate.SharePrompt.Result.SUCCESS))
    }

    /* ---------- Permissions ---------- */
    override fun onAndroidPermissionsRequest(session: GeckoSession, permissions: Array<String>?, callback: PermissionDelegate.Callback) {
        val screen = Browser.screen ?: return callback.reject()
        screen.permissions(permissions.orEmpty().toList()) { if (it) callback.grant() else callback.reject() }
    }
    private fun question(text: String, answer: (Boolean) -> Unit) {
        val screen = Browser.screen ?: return answer(false)
        var said = false
        AlertDialog.Builder(screen, screen.dialogStyle).setMessage(text)
            .setPositiveButton("Allow") { _, _ -> said = true; answer(true) }.setNegativeButton("Don’t allow", null)
            .setOnDismissListener { if (!said) { said = true; answer(false) } }.show().leviAccent(screen)
    }
    override fun onContentPermissionRequest(session: GeckoSession, perm: ContentPermission): GeckoResult<Int>? {
        val host = hostOf(perm.uri)
        val text = when (perm.permission) {
            PermissionDelegate.PERMISSION_GEOLOCATION -> "Let $host see where you are?"
            PermissionDelegate.PERMISSION_PERSISTENT_STORAGE -> "Let $host keep data on this phone for longer?"
            PermissionDelegate.PERMISSION_MEDIA_KEY_SYSTEM_ACCESS -> "Let $host play protected video?"
            PermissionDelegate.PERMISSION_STORAGE_ACCESS -> "Let ${hostOf(perm.thirdPartyOrigin)} use its cookies on $host?"
            PermissionDelegate.PERMISSION_LOCAL_DEVICE_ACCESS, PermissionDelegate.PERMISSION_LOCAL_NETWORK_ACCESS -> "Let $host reach this phone or other devices in your network?"
            PermissionDelegate.PERMISSION_AUTOPLAY_INAUDIBLE -> return GeckoResult.fromValue(ContentPermission.VALUE_ALLOW)
            // Sound that starts by itself, VR, and notifications (which need LEVI to run all the time) stay off.
            else -> return GeckoResult.fromValue(ContentPermission.VALUE_DENY)
        }
        val result = GeckoResult<Int>()
        question(text) { result.complete(if (it) ContentPermission.VALUE_ALLOW else ContentPermission.VALUE_DENY) }
        return result
    }
    override fun onMediaPermissionRequest(session: GeckoSession, uri: String, video: Array<PermissionDelegate.MediaSource>?, audio: Array<PermissionDelegate.MediaSource>?, callback: PermissionDelegate.MediaCallback) {
        val screen = Browser.screen ?: return callback.reject()
        val camera = video?.firstOrNull { it.source == PermissionDelegate.MediaSource.SOURCE_CAMERA }; val sound = audio?.firstOrNull { it.source == PermissionDelegate.MediaSource.SOURCE_MICROPHONE }
        if (camera == null && sound == null) return callback.reject()
        question("Let ${hostOf(uri)} use the ${listOfNotNull("camera".takeIf { camera != null }, "microphone".takeIf { sound != null }).joinToString(" and ")}?") { yes ->
            if (!yes) callback.reject()
            else screen.permissions(listOfNotNull(Manifest.permission.CAMERA.takeIf { camera != null }, Manifest.permission.RECORD_AUDIO.takeIf { sound != null })) { if (it) callback.grant(camera, sound) else callback.reject() }
        }
    }
}
