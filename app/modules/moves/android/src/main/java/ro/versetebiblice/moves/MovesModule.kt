package ro.versetebiblice.moves

import android.animation.ObjectAnimator
import android.content.Context
import android.view.View
import android.view.animation.LinearInterpolator
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.views.ExpoView
import kotlin.properties.Delegates

/** One long, even movement of a view: it turns, or goes sideways. Android's animator carries it on by itself, so the app does nothing at all for its frames. */
class MovesModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("Moves")
    View(MovesView::class) {
      Prop("turn") { view: MovesView, turn: Double? -> view.turn = turn ?: 0.0 }
      Prop("from") { view: MovesView, from: List<Double>? -> view.from = from ?: listOf(0.0, 0.0) }
      Prop("to") { view: MovesView, to: List<Double>? -> view.to = to ?: listOf(0.0, 0.0) }
      Prop("ms") { view: MovesView, ms: Double? -> view.ms = ms ?: 0.0 }
      Prop("gone") { view: MovesView, gone: Double? -> view.gone = gone ?: 0.0 }
      Prop("still") { view: MovesView, still: Boolean? -> view.still = still ?: false }
      OnViewDidUpdateProps { view: MovesView -> view.told() }
    }
  }
}

class MovesView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  /** Degrees in all, again and again; or from where to where: a part of its own width, and points. */
  var turn by its(0.0)
  var from by its(listOf(0.0, 0.0))
  var to by its(listOf(0.0, 0.0))
  /** How long it takes, how long ago it began, and whether it stands still there. */
  var ms by its(0.0)
  var gone by its(0.0)
  var still by its(false)
  private var new = true
  private var began = 0L
  private var move: ObjectAnimator? = null

  init {
    clipChildren = false
    clipToPadding = false // the seconds that ride at the end of the bar are larger than it
  }

  /** Something of the movement itself: only that begins it anew, not another colour of what moves. */
  private fun <T> its(first: T) = Delegates.observable(first) { _, was, now -> if (was != now) new = true }

  fun told() {
    if (!new) return
    new = false
    began = now() - gone.toLong()
    play()
  }
  /** What is in it has its place already, as in every view of the app: a LinearLayout, which this is underneath, would give it another. */
  override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) {}
  override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
    super.onSizeChanged(w, h, oldw, oldh)
    if (w != oldw) play()
  }
  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    play()
  }
  override fun onDetachedFromWindow() {
    super.onDetachedFromWindow()
    move?.cancel()
  }

  private fun now() = android.os.SystemClock.uptimeMillis()
  private fun play() {
    move?.cancel()
    move = null
    if (width == 0 || ms <= 0 || !isAttachedToWindow) return
    val x = { all: List<Double> -> (width * all[0] + resources.displayMetrics.density * all[1]).toFloat() }
    val at = if (still) gone.toLong() else now() - began
    if (turn == 0.0 && (still || at >= ms)) {
      val part = (at / ms).coerceIn(0.0, 1.0).toFloat()
      translationX = x(from) + (x(to) - x(from)) * part
      return
    }
    move = (if (turn != 0.0) ObjectAnimator.ofFloat(this, View.ROTATION, 0f, turn.toFloat()) else ObjectAnimator.ofFloat(this, View.TRANSLATION_X, x(from), x(to))).apply {
      duration = ms.toLong()
      interpolator = LinearInterpolator()
      if (turn != 0.0) repeatCount = ObjectAnimator.INFINITE
      if (at < 0) { translationX = x(from); startDelay = -at }
      start()
      if (at > 0) currentPlayTime = if (turn != 0.0) at % ms.toLong() else at
      if (still) pause()
    }
  }
}
