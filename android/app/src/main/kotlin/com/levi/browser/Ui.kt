package com.levi.browser

import android.app.Activity
import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.RadialGradient
import android.graphics.Rect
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

// Native Android translation of the six LEVI desktop skins. Keep component geometry shared;
// each skin changes its palette, type treatment, and background motif.

data class LeviSkin(
    val id: String, val name: String, val detail: String, val page: Int, val solid: Int,
    val ink: Int, val muted: Int, val edge: Int, val accent: Int, val teal: Int,
    val danger: Int, val titleStyle: Int = 0, val dark: Boolean = false,
)

private fun color(value: Long) = value.toInt()
val leviSkins = listOf(
    LeviSkin("b", "Frosted Brutal", "Frosted panels over your Space colour", color(0xFFEFEAF8), color(0xFFFFFFFF), color(0xFF121212), color(0xFF2A2733), color(0xFF121212), color(0xFFFFD84D), color(0xFF6ED3C5), color(0xFFA11B1B)),
    LeviSkin("a", "Sticker Lab", "Cream, bold outlines, hard shadows", color(0xFFF5F1E8), color(0xFFFFFFFF), color(0xFF121212), color(0xFF3A3631), color(0xFF121212), color(0xFFFFD84D), color(0xFF6ED3C5), color(0xFFA11B1B)),
    LeviSkin("c", "Night Glass", "Dark smoked glass, coloured shadows", color(0xFF0E0E13), color(0xFF15151C), color(0xFFF5F1E8), color(0xFFCFC9BC), color(0xFFF5F1E8), color(0xFFFFD84D), color(0xFF6ED3C5), color(0xFFFFA3A3), 1, true),
    LeviSkin("d", "Night Watch", "A sleeping city and its quiet hero", color(0xFF0B1020), color(0xFF131A33), color(0xFFEAF0FF), color(0xFFBCC7E6), color(0xFFEAF0FF), color(0xFFFFC53D), color(0xFF71D8D0), color(0xFFFFB0B4), 0, true),
    LeviSkin("e", "Last Dawn", "Ash, embers and warning tape", color(0xFF17100E), color(0xFF241915), color(0xFFFBEDE0), color(0xFFDCC5B4), color(0xFFFBEDE0), color(0xFFFFC53D), color(0xFFFF8A4C), color(0xFFFFB3A6), 2, true),
    LeviSkin("f", "Neon Arcade", "Violet, cyan and pink", color(0xFF120A24), color(0xFF1E1138), color(0xFFF6EEFF), color(0xFFD3C2EE), color(0xFF6FF3FF), color(0xFFFFE14D), color(0xFF6FF3FF), color(0xFFFFB0D6), 1, true),
)
fun leviSkin(id: String) = leviSkins.firstOrNull { it.id == id } ?: leviSkins[0]

/** Drawn behind LEVI's own pages and chrome; website views remain untouched. */
class SkinBackdropDrawable(private val context: Context) : Drawable() {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    override fun draw(canvas: Canvas) {
        val bounds = bounds; val skin = leviSkin(Browser.skinId)
        if (bounds.width() <= 0 || bounds.height() <= 0) return
        canvas.drawColor(skin.page)
        val w = bounds.width().toFloat(); val h = bounds.height().toFloat(); val density = context.resources.displayMetrics.density
        fun glow(x: Float, y: Float, radius: Float, tint: Int, alpha: Int) {
            paint.shader = RadialGradient(x, y, radius, intArrayOf(Color.argb(alpha, Color.red(tint), Color.green(tint), Color.blue(tint)), Color.TRANSPARENT), null, android.graphics.Shader.TileMode.CLAMP)
            canvas.drawCircle(x, y, radius, paint); paint.shader = null
        }
        when (skin.id) {
            "b" -> {
                glow(w * .06f, h * .16f, w * 1.1f, Browser.here.color, 196)
                glow(w * .93f, h * .48f, w * .88f, color(0xFFB7A6FF), 162)
                glow(w * .47f, h * .93f, w * .77f, color(0xFFFFD84D), 164)
            }
            "a" -> { paint.color = color(0xFF26121212); val step = (context.dp(18)).toFloat(); var y = step / 2; while (y < h) { var x = step / 2; while (x < w) { canvas.drawCircle(x, y, density, paint); x += step }; y += step } }
            "c" -> { glow(w * .08f, h * .06f, w * .65f, Browser.here.color, 70); glow(w, h, w * .55f, color(0xFF684BFF), 44) }
            "d" -> {
                paint.color = color(0x66EAF0FF); val step = context.dp(42).toFloat()
                for (i in 0..14) { val x = ((i * 73) % maxOf(1, w.toInt())).toFloat(); val y = ((i * 131) % maxOf(1, (h * .7f).toInt())).toFloat(); canvas.drawCircle(x, y, density * if (i % 4 == 0) 1.7f else 1f, paint) }
                paint.shader = LinearGradient(0f, h * .78f, 0f, h, color(0x00202B57), color(0xFF121A3A), android.graphics.Shader.TileMode.CLAMP)
                val skyline = android.graphics.Path().apply { moveTo(0f, h); lineTo(0f, h * .83f); lineTo(w * .1f, h * .83f); lineTo(w * .1f, h * .76f); lineTo(w * .2f, h * .76f); lineTo(w * .2f, h * .86f); lineTo(w * .34f, h * .86f); lineTo(w * .34f, h * .72f); lineTo(w * .43f, h * .72f); lineTo(w * .43f, h * .84f); lineTo(w * .61f, h * .84f); lineTo(w * .61f, h * .75f); lineTo(w * .72f, h * .75f); lineTo(w * .72f, h * .85f); lineTo(w, h * .85f); lineTo(w, h); close() }
                canvas.drawPath(skyline, paint); paint.shader = null
            }
            "e" -> { glow(w * .82f, h * .82f, w * .58f, color(0xFFFF6B35), 88); paint.color = color(0x66FFC53D); val stripe = context.dp(13).toFloat(); var x = -h; while (x < w) { val p = android.graphics.Path().apply { moveTo(x, h); lineTo(x + stripe, h); lineTo(x + h * .2f + stripe, h * .8f); lineTo(x + h * .2f, h * .8f); close() }; canvas.drawPath(p, paint); x += stripe * 2 } }
            "f" -> { glow(w * .7f, h * .58f, w * .48f, color(0xFFFF4FD8), 80); paint.color = color(0x336FF3FF); val step = context.dp(28).toFloat(); var x = 0f; while (x < w) { canvas.drawRect(x, 0f, x + density, h, paint); x += step }; var y = h * .68f; while (y < h) { canvas.drawRect(0f, y, w, y + density, paint); y += step } }
        }
    }
    override fun setAlpha(alpha: Int) { paint.alpha = alpha; invalidateSelf() }
    override fun setColorFilter(filter: android.graphics.ColorFilter?) { paint.colorFilter = filter; invalidateSelf() }
    @Deprecated("Drawable opacity is not used by the browser chrome") override fun getOpacity() = android.graphics.PixelFormat.OPAQUE
}

const val INK = 0xFF121212.toInt()
fun Context.dp(value: Number) = (value.toFloat() * resources.displayMetrics.density + .5f).toInt()
fun Context.shade(id: Int): Int {
    val skin = leviSkin(Browser.skinId)
    return when (id) {
        R.color.page -> skin.page; R.color.solid -> skin.solid; R.color.ink -> skin.ink; R.color.muted -> skin.muted
        R.color.edge -> skin.edge; R.color.yellow -> skin.accent; R.color.teal -> skin.teal; R.color.danger -> skin.danger
        else -> getColor(id)
    }
}
val Context.ink get() = shade(R.color.ink)
val Context.muted get() = shade(R.color.muted)
val Context.dialogStyle get() = if (leviSkin(Browser.skinId).dark) R.style.DialogDark else R.style.DialogLight
fun android.app.AlertDialog.leviAccent(context: Context) {
    listOf(android.app.AlertDialog.BUTTON_POSITIVE, android.app.AlertDialog.BUTTON_NEGATIVE, android.app.AlertDialog.BUTTON_NEUTRAL)
        .forEach { getButton(it)?.setTextColor(context.shade(R.color.yellow)) }
}

fun TextView.font(size: Float, weight: Int = 400, title: Boolean = false) = apply {
    val skin = leviSkin(Browser.skinId)
    typeface = when {
        title && skin.titleStyle == 1 -> Typeface.create("sans-serif-black", Typeface.NORMAL)
        title && skin.titleStyle == 2 -> Typeface.MONOSPACE
        title -> context.resources.getFont(R.font.display)
        else -> context.resources.getFont(R.font.body)
    }
    if (skin.titleStyle == 0 || !title) fontVariationSettings = "'wght' $weight"
    setTypeface(typeface, if (weight >= 650 && (title || skin.titleStyle != 2)) Typeface.BOLD else Typeface.NORMAL)
    textSize = size; setTextColor(context.ink); includeFontPadding = true
}

/** A box with an outline, and a hard shadow under it when `lift` is more than 0. */
fun Context.box(fill: Int, radius: Number = 14, lift: Number = 3, edge: Int = shade(R.color.edge)): Drawable {
    fun shape(color: Int, line: Int) = GradientDrawable().apply { setColor(color); cornerRadius = dp(radius).toFloat(); setStroke(dp(2), line) }
    val low = dp(lift)
    if (low == 0) return shape(fill, edge)
    return LayerDrawable(arrayOf(InsetDrawable(shape(edge, edge), low, low, 0, 0), InsetDrawable(shape(fill, edge), 0, 0, low, low))).apply { paddingMode = LayerDrawable.PADDING_MODE_STACK }
}
/** Keep the outline and offset ink shadow of the Windows Space cards. */
fun Context.spacePanel(tile: Int? = null): Drawable {
    if (tile == null && Browser.skinId != "b") return box(shade(R.color.solid), 18, 4)
    val colors = if (tile == null) intArrayOf(
        mix(Browser.here.color, .52f), 0xFFF0ECFA.toInt(), 0xFFFFEB8D.toInt()
    ) else intArrayOf(tile, tile, mix(tile, .39f), mix(tile, .39f))
    val surface = GradientDrawable(if (tile == null) GradientDrawable.Orientation.TL_BR else GradientDrawable.Orientation.TOP_BOTTOM, colors).apply {
        if (tile != null && android.os.Build.VERSION.SDK_INT >= 29) setColors(colors, floatArrayOf(0f,.495f,.505f,1f))
        cornerRadius = dp(if (tile == null) 19 else 14).toFloat()
        setStroke(dp(2),shade(R.color.edge))
    }
    val low = dp(3)
    val edge = shade(R.color.edge)
    return LayerDrawable(arrayOf(InsetDrawable(box(edge, if (tile == null) 19 else 14, 0),low,low,0,0),
        InsetDrawable(surface,0,0,low,low))).apply { paddingMode = LayerDrawable.PADDING_MODE_STACK }
}
/** Quiet surfaces for the phone start page and bottom controls. */
fun Context.phoneSurface(radius: Int = 22, fill: Int = 0, stroke: Boolean = false): Drawable {
    val skin = leviSkin(Browser.skinId)
    return GradientDrawable().apply {
        cornerRadius = dp(radius).toFloat()
        setColor(if (fill != 0) fill else Color.argb(if (skin.dark) 232 else 192,
            Color.red(skin.solid),Color.green(skin.solid),Color.blue(skin.solid)))
        if (stroke) setStroke(dp(1), (skin.ink and 0xFFFFFF) or 0x22000000)
    }
}

private fun mix(color: Int, ratio: Float): Int {
    fun channel(c: Int) = (255 - (255-c)*ratio).toInt()
    return Color.rgb(channel(Color.red(color)), channel(Color.green(color)), channel(Color.blue(color)))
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
