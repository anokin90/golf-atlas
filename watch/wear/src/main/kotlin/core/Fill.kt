package io.github.anokin90.golfatlas.core

import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.exp
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

// The likeliest score and putts for a hole, from what was felt and how the player usually goes. The same sums as swing.js
data class Guess(val s: Int, val n: Int, val u: Int, val p: Double)

object Fill {
    private val HOLED = arrayOf(doubleArrayOf(.0, .97, .005), doubleArrayOf(1.0, .84, .01), doubleArrayOf(1.8, .6, .02), doubleArrayOf(2.7, .4, .035), doubleArrayOf(4.6, .2, .075), doubleArrayOf(6.4, .11, .14), doubleArrayOf(8.2, .08, .19), doubleArrayOf(12.0, .035, .29), doubleArrayOf(18.0, .02, .42))
    private fun putting(d: Double?): DoubleArray {
        if (d == null) return doubleArrayOf(.02, .29, .53, .14, .02)
        var i = 1; while (i < HOLED.size - 1 && d > HOLED[i][0]) i++
        val a = HOLED[i - 1]; val b = HOLED[i]; val f = max(.0, min(1.0, (d - a[0]) / (b[0] - a[0]))); val one = a[1] + f * (b[1] - a[1]); val three = a[2] + f * (b[2] - a[2])
        return doubleArrayOf(.004, one, max(.01, 1 - one - three * 1.08 - .004), three, three * .08)
    }

    fun likely(par: Int, extra: Double = 1.0, shots: Int? = null, strokes: Int? = null, first: Double? = null, score: Int? = null, putt: Int? = null): Guess? {
        val q = putting(first); val mu = par - 2 + extra; val all = DoubleArray(20); var sum = 0.0; var best = -1e9; var bn = 0; var bu = 0
        for (n in 1..12) for (u in 0..4) {
            if (putt != null && u != putt || score != null && n + u != score) continue
            var l = -(n - mu) * (n - mu) / 1.8 + ln(q[u]); if (shots != null) l -= if (n > shots) (n - shots) * 2.0 else (shots - n) * 2.4
            if (strokes != null) l -= abs(u - strokes) * if (u > strokes) 1.8 else 1.1
            val w = exp(l); sum += w; all[n + u] += w; if (l > best) { best = l; bn = n; bu = u }
        }
        if (bn == 0) return null
        if (score == null) { var s = 0; for (i in all.indices) if (all[i] > all[s]) s = i; val k = likely(par, extra, shots, strokes, first, s, putt) ?: return null; return k.copy(p = (all[s] / sum * 100).roundToInt() / 100.0) }
        return Guess(score, bn, bu, (exp(best) / sum * 100).roundToInt() / 100.0)
    }

    // Shots before the green: places in order, a chip or more apart, plus any gap too long for one shot
    fun tally(marks: List<Pt>, tee: Pt?, green: Pt, longest: Double = 230.0, onGreen: (Pt) -> Boolean): Int {
        var m = marks.filter { !onGreen(it) && it.to(green) < 700 }
        if (tee != null) { val i = m.indexOfFirst { it.to(tee) < 30 }; if (i > 0) m = m.drop(i) else if (i < 0) m = listOf(tee) + m }
        val at = ArrayList<Pt>(); for (w in m) { if (at.isNotEmpty() && at.last().to(w) < 12) at[at.size - 1] = w else at.add(w) }
        return at.indices.sumOf { i -> max(1, ceil(at[i].to(at.getOrNull(i + 1) ?: green) / (longest * 1.2)).toInt()) }
    }
}
