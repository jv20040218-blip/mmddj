package com.yuntavern.client

import android.content.Context
import android.view.ViewGroup
import kotlin.math.roundToInt

/**
 * Reflow the WebView into a smaller logical viewport, then fit it to the available
 * display area. Android applies the inverse child transform to touch coordinates.
 * Fixed elements and nested frames use the same viewport as the rest of the page.
 */
class PageZoomLayout(context: Context) : ViewGroup(context) {
    var zoomPercent: Int = 150
        set(value) {
            val bounded = value.coerceIn(80, 200)
            if (field == bounded) return
            field = bounded
            requestLayout()
        }

    init {
        clipChildren = true
        clipToPadding = true
    }

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        val width = MeasureSpec.getSize(widthMeasureSpec)
        val height = MeasureSpec.getSize(heightMeasureSpec)
        setMeasuredDimension(width, height)
        val factor = zoomPercent / 100f
        val childWidth = (width / factor).roundToInt().coerceAtLeast(1)
        val childHeight = (height / factor).roundToInt().coerceAtLeast(1)
        for (i in 0 until childCount) {
            getChildAt(i).measure(
                MeasureSpec.makeMeasureSpec(childWidth, MeasureSpec.EXACTLY),
                MeasureSpec.makeMeasureSpec(childHeight, MeasureSpec.EXACTLY)
            )
        }
    }

    override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) {
        for (i in 0 until childCount) {
            val child = getChildAt(i)
            child.pivotX = 0f
            child.pivotY = 0f
            child.layout(0, 0, child.measuredWidth, child.measuredHeight)
            // Absorb sub-pixel rounding at the outer edge, including after IME resize.
            child.scaleX = width.toFloat() / child.measuredWidth
            child.scaleY = height.toFloat() / child.measuredHeight
        }
    }
}
