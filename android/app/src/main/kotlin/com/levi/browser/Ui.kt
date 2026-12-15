package com.levi.browser

import android.app.Activity
import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Typeface
import android.graphics.drawable.Drawable
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.InsetDrawable
import android.graphics.drawable.LayerDrawable
import android.graphics.drawable.RippleDrawable
import android.text.TextUtils
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.view.accessibility.AccessibilityNodeInfo
import android.widget.Button
import android.widget.ImageButton
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.Switch
import android.widget.TextView

// LEVI's look in plain Android views: thick outlines, flat colours and a hard shadow.

const val INK = 0xFF121212.toInt()
fun Context.dp(value: Number) = (value.toFloat() * resources.displayMetrics.density + .5f).toInt()
fun Context.shade(id: Int) = getColor(id)
val Context.ink get() = shade(R.color.ink)
val Context.muted get() = shade(R.color.muted)

private var titleFace: Typeface? = null
private var bodyFace: Typeface? = null
fun TextView.font(size: Float, weight: Int = 400, title: Boolean = false) = apply {
    if (titleFace == null) { titleFace = context.resources.getFont(R.font.display); bodyFace = context.resources.getFont(R.font.body) }
    typeface = if (title) titleFace else bodyFace
    fontVariationSettings = "'wght' $weight"; textSize = size; setTextColor(context.ink); includeFontPadding = true
}

/** A box with an outline, and a hard shadow under it when `lift` is more than 0. */
fun Context.box(fill: Int, radius: Number = 14, lift: Number = 3, edge: Int = shade(R.color.edge)): Drawable {
    fun shape(color: Int, line: Int) = GradientDrawable().apply { setColor(color); cornerRadius = dp(radius).toFloat(); setStroke(dp(2), line) }
    val low = dp(lift)
    if (low == 0) return shape(fill, edge)
    return LayerDrawable(arrayOf(InsetDrawable(shape(edge, edge), low, low, 0, 0), InsetDrawable(shape(fill, edge), 0, 0, low, low))).apply { paddingMode = LayerDrawable.PADDING_MODE_STACK }
}
fun Context.pressable(shape: Drawable): Drawable = RippleDrawable(ColorStateList.valueOf(0x33808080), shape, shape).apply { paddingMode = LayerDrawable.PADDING_MODE_STACK }

fun Context.column(vararg children: View, build: LinearLayout.() -> Unit = {}) = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; children.forEach { addView(it, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT)) }; build() }
fun Context.row(vararg children: View, build: LinearLayout.() -> Unit = {}) = LinearLayout(this).apply { gravity = Gravity.CENTER_VERTICAL; children.forEach { addView(it) }; build() }
fun <T : View> T.sized(width: Number, height: Number, weight: Float = 0f) = apply {
    fun size(value: Number) = if (value.toInt() <= 0) value.toInt() else context.dp(value)
    layoutParams = LinearLayout.LayoutParams(size(width), size(height), weight)
}
fun <T : View> T.margins(left: Number = 0, top: Number = 0, right: Number = 0, bottom: Number = 0) = apply {
    val old = layoutParams as? LinearLayout.LayoutParams ?: LinearLayout.LayoutParams(WRAP_CONTENT, WRAP_CONTENT)
    old.setMargins(context.dp(left), context.dp(top), context.dp(right), context.dp(bottom)); layoutParams = old
}
fun View.pad(left: Number, top: Number = left, right: Number = left, bottom: Number = top) = setPadding(context.dp(left), context.dp(top), context.dp(right), context.dp(bottom))

fun Context.label(text: CharSequence, size: Float = 15f, weight: Int = 400, quiet: Boolean = false, lines: Int = 0) = TextView(this).font(size, weight).apply {
    this.text = text; if (quiet) setTextColor(context.muted)
    if (lines > 0) { maxLines = lines; ellipsize = TextUtils.TruncateAt.END }
}
fun Context.heading(text: String, size: Float = 19f) = TextView(this).font(size, 750, true).apply {
    this.text = text
    if (android.os.Build.VERSION.SDK_INT >= 28) isAccessibilityHeading = true
}
fun Context.button(text: String, fill: Int = shade(R.color.solid), icon: Int = 0, act: () -> Unit) = Button(this).font(15f, 650).apply {
    this.text = text; isAllCaps = false; minWidth = 0; minimumWidth = 0; minHeight = dp(48); minimumHeight = dp(48); stateListAnimator = null
    val light = fill != shade(R.color.solid)
    if (light) setTextColor(INK)
    background = pressable(box(fill, 12)); pad(16, 8, 19, 11); gravity = Gravity.CENTER
    if (icon != 0) { setCompoundDrawablesRelativeWithIntrinsicBounds(getDrawable(icon)!!.mutate().apply { setTint(if (light) INK else ink); setBounds(0, 0, dp(20), dp(20)) }, null, null, null); compoundDrawablePadding = dp(8) }
    setOnClickListener { act() }
}
fun Context.iconButton(icon: Int, name: String, fill: Int = 0, act: () -> Unit) = ImageButton(this).apply {
    setImageResource(icon); imageTintList = ColorStateList.valueOf(if (fill != 0 && fill != shade(R.color.solid)) INK else ink); contentDescription = name
    if (android.os.Build.VERSION.SDK_INT >= 26) tooltipText = name
    background = if (fill != 0) pressable(box(fill, 12, 0)) else RippleDrawable(ColorStateList.valueOf(0x44808080), null, null)
    sized(48, 48); setOnClickListener { act() }
}
fun Context.card(vararg children: View, fill: Int = shade(R.color.solid), build: LinearLayout.() -> Unit = {}) = column(*children) { background = box(fill); pad(16, 14, 19, 17); build() }.margins(bottom = 14).also { it.layoutParams.width = MATCH_PARENT }
/** One line to press: an icon, a name and, when there is something to say, a second line. */
fun Context.item(icon: Int, title: String, more: String? = null, act: () -> Unit): LinearLayout {
    val words = column(label(title, 16f, 600, lines = 2)) { if (more != null) addView(label(more, 13.5f, quiet = true, lines = 2)) }.sized(0, WRAP_CONTENT, 1f)
    val picture = android.widget.ImageView(this).apply { setImageResource(icon); imageTintList = ColorStateList.valueOf(ink); importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO }.sized(24, 24).margins(right = 14)
    return row(picture, words) { minimumHeight = dp(54); pad(6, 8); background = RippleDrawable(ColorStateList.valueOf(0x33808080), null, GradientDrawable().apply { setColor(-1); cornerRadius = dp(10).toFloat() }); setOnClickListener { act() }; asButton() }
}
fun Context.switch(title: String, more: String, on: Boolean, act: (Boolean) -> Unit): View {
    val knob = Switch(this).apply { isChecked = on; contentDescription = title; minimumHeight = dp(48); setOnCheckedChangeListener { _, value -> act(value) } }
    return row(column(label(title, 16f, 600), label(more, 13.5f, quiet = true)).sized(0, WRAP_CONTENT, 1f), knob) { pad(0, 6); setOnClickListener { knob.toggle() }; importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO }
}
fun Context.bar(percent: Int, color: Int) = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply {
    max = 100; progress = percent; progressTintList = ColorStateList.valueOf(color); progressBackgroundTintList = ColorStateList.valueOf(muted); contentDescription = "$percent%"
}.sized(MATCH_PARENT, 12)
fun View.asButton() {
    accessibilityDelegate = object : View.AccessibilityDelegate() {
        override fun onInitializeAccessibilityNodeInfo(host: View, info: AccessibilityNodeInfo) { super.onInitializeAccessibilityNodeInfo(host, info); info.className = Button::class.java.name }
    }
}
/** The first letter of a Space on its colour. */
fun Context.badge(space: Space, size: Int = 36) = TextView(this).font(size * .44f, 750, true).apply {
    text = space.name.trim().take(1).uppercase(); setTextColor(INK); gravity = Gravity.CENTER; includeFontPadding = false
    background = box(space.color, 10, 0, if (size > 40) shade(R.color.edge) else INK); importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
}.sized(size, size)

fun Activity.keyboard(show: Boolean, view: View) {
    val keys = getSystemService(android.view.inputmethod.InputMethodManager::class.java)
    if (show) { view.requestFocus(); view.post { keys.showSoftInput(view, 0) } } else keys.hideSoftInputFromWindow(view.windowToken, 0)
}
fun View.away() { (parent as? ViewGroup)?.removeView(this) }
