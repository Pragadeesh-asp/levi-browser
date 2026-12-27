package com.levi.browser

import android.animation.ValueAnimator
import android.graphics.Outline
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.view.ViewOutlineProvider
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import kotlin.math.abs

/** A modal surface inside the browser's existing inset-aware and lock-protected root. */
class ToolsSheet(
    private val at: MainActivity,
    private val dismiss: () -> Unit,
    settings: () -> Unit,
    memory: () -> Unit
) : FrameLayout(at) {
    val body = at.column { pad(16,0,16,8) }
    private val list = ScrollView(at).apply { addView(body); isVerticalScrollBarEnabled = true }
    private val panel = at.column { background = SkinBackdropDrawable(at); isClickable = true }
    private val more = at.label("Show all",14f,700,lines=1).apply {
        gravity=Gravity.CENTER
        background=at.pressable(at.phoneSurface(24))
        pad(14,0)
        setOnClickListener { expand(!expanded) }; asButton()
    }
    private val grip = FrameLayout(at)
    private val meter = at.label("",12f,600,quiet=true,lines=1)
    private var expanded = false
    private var amount = 0f
    private var animation: ValueAnimator? = null
    private var start = 0f
    private var dragging = false
    private val slop = ViewConfiguration.get(at).scaledTouchSlop

    init {
        setBackgroundColor(0x650D1020)
        setOnClickListener { dismiss() }
        importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
        val radius = at.dp(30)
        panel.outlineProvider = object : ViewOutlineProvider() {
            override fun getOutline(v: View, outline: Outline) {
                outline.setRoundRect(0,0,v.width,v.height+radius,radius.toFloat())
            }
        }
        panel.clipToOutline = true
        grip.addView(View(at).apply {
            background = at.phoneSurface(3,at.ink)
            alpha=.38f
        },LayoutParams(at.dp(42),at.dp(5),Gravity.CENTER))
        val heading = at.row(at.heading("Tools",24f).sized(0,WRAP_CONTENT,1f),
            more.sized(WRAP_CONTENT,38),at.iconButton(R.drawable.ic_stop,"Close") { dismiss() }) {
            pad(20,0,8,6)
        }
        val handle = at.column {
            addView(grip.sized(MATCH_PARENT,22))
            addView(heading.sized(MATCH_PARENT,WRAP_CONTENT))
            setOnClickListener { expand(!expanded) }
            setOnTouchListener { v,event -> drag(v,event) }
        }
        panel.addView(handle.sized(MATCH_PARENT,WRAP_CONTENT))
        panel.addView(list.sized(MATCH_PARENT,0,1f))
        val footer = at.row(
            at.iconButton(R.drawable.ic_meter,"Memory and storage") { memory() },
            meter.sized(0,WRAP_CONTENT,1f)
        ) { pad(8,0,12,0); background=at.phoneSurface(0); setOnClickListener { memory() } }
        footer.addView(at.row(at.iconButton(R.drawable.ic_settings,"Settings") { settings() },
            at.label("Settings",15f,700,lines=1)) {
            setOnClickListener { settings() }; asButton(); pad(0,0,6,0)
        })
        panel.addView(footer.sized(MATCH_PARENT,WRAP_CONTENT))
        addView(panel,LayoutParams(MATCH_PARENT,MATCH_PARENT,Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL))
        if (Browser.motion) {
            panel.translationY = at.resources.displayMetrics.heightPixels.toFloat()
            panel.post { if (isAttachedToWindow) panel.animate().translationY(0f).setDuration(220).start() }
        }
    }

    fun group(): LinearLayout = at.column {
        background = at.phoneSurface(20)
        pad(12,3)
    }.sized(MATCH_PARENT,WRAP_CONTENT).margins(bottom=12).also { body.addView(it) }

    fun shortcuts(spaces: () -> Unit, library: () -> Unit, downloads: () -> Unit, ai: () -> Unit) {
        fun tile(icon: Int, name: String, color: Int, action: () -> Unit) = at.column {
            gravity = Gravity.CENTER_HORIZONTAL
            addView(at.iconButton(icon,name,color,action).apply {
                background = at.phoneSurface(16,color,true)
                tooltipText = null
                isClickable = false
                isFocusable = false
                importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
            })
            addView(at.label(name,12f,700,lines=2).apply { gravity = Gravity.CENTER; pad(0,5,0,0) })
            contentDescription = if (name == "Library") "Bookmarks and history" else name
            if (name == "LEVI AI") {
                tooltipText = if (AiAssistant.status(at).ready) "Ask about pages or start a chat"
                    else "Connect an AI service, then ask questions"
            }
            setOnClickListener { action() }
            asButton()
        }.sized(0,WRAP_CONTENT,1f)
        body.addView(at.row(
            tile(R.drawable.ic_settings,"Space tools",0xff6fd3c6.toInt(),spaces),
            tile(R.drawable.ic_library,"Library",0xffbba6ff.toInt(),library),
            tile(R.drawable.ic_download,"Downloads",0xff8bc5ff.toInt(),downloads),
            tile(R.drawable.ic_ask,"LEVI AI",0xffffd84d.toInt(),ai)
        ).sized(MATCH_PARENT,WRAP_CONTENT).margins(top=4,bottom=16))
    }

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        val h = MeasureSpec.getSize(heightMeasureSpec)
        val w = MeasureSpec.getSize(widthMeasureSpec)
        val peek = maxOf((h*.69f).toInt(),at.dp(460)).coerceAtMost(h-at.dp(12))
        val full = maxOf(peek,h-at.dp(18))
        panel.layoutParams.apply {
            height = (peek + (full-peek)*amount).toInt().coerceAtLeast(0)
            width = minOf(w,at.dp(590))
        }
        super.onMeasure(widthMeasureSpec,heightMeasureSpec)
    }

    private fun expand(full: Boolean) {
        expanded=full
        more.text=if(full) "Show less" else "Show all"
        animation?.cancel()
        animation=ValueAnimator.ofFloat(amount,if(full) 1f else 0f).apply {
            duration=if(Browser.motion) 190L else 0L
            addUpdateListener { amount=it.animatedValue as Float; requestLayout() }
            start()
        }
    }

    private fun drag(handle: View,event: MotionEvent): Boolean {
        val delta=event.rawY-start
        when(event.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                start=event.rawY; dragging=false; panel.animate().cancel()
            }
            MotionEvent.ACTION_MOVE -> {
                if(abs(delta)>slop) dragging=true
                if(dragging) panel.translationY=delta.coerceAtLeast(0f)
            }
            MotionEvent.ACTION_UP,MotionEvent.ACTION_CANCEL -> {
                if(event.actionMasked==MotionEvent.ACTION_UP) {
                    if(!dragging) handle.performClick()
                    else if(delta>at.dp(65)) { dismiss(); return true }
                    else if(delta < -slop) expand(true)
                }
                if(Browser.motion) panel.animate().translationY(0f).setDuration(130).start()
                else panel.translationY=0f
            }
        }
        return true
    }

    fun updateMemory(text: String) {
        meter.text=text.removePrefix("Memory · ").removePrefix("Memory usage · ").substringBefore(" · ")
    }

    override fun onDetachedFromWindow() {
        animation?.cancel()
        panel.animate().cancel()
        super.onDetachedFromWindow()
    }
}
