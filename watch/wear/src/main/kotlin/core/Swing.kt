package io.github.anokin90.golfatlas.core

import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sqrt

// Feels a golf swing in the turn of the wrist. The same rules as swing.js, tested on the same recordings.
data class Hit(val t: Double, val peak: Double, val back: Double, val down: Double, val tempo: Double)

class Detector(var sens: Double = 1.0) {
    companion object {
        const val PEAK = 10.0; const val DOWN = 1.2; const val BACK = .8; const val MIN_DOWN = .06; const val MAX_DOWN = .7
        const val MIN_BACK = .25; const val MAX_BACK = 2.0; const val REST = 2.5

        // Three of the player's own swings set how firm the detector is. The slowest counts, with a margin
        fun teach(peaks: List<Double>) = if (peaks.size < 3) 1.0 else (max(.55, min(1.6, peaks.min() * .6 / PEAK)) * 100).roundToInt() / 100.0
    }

    private class Q(val t: Double, val x: Double, val y: Double, val z: Double, val m: Double)

    private val b = ArrayList<Q>()
    private var last = -99.0
    private var top = 0.0
    private var at = -1.0
    private var sx = 0.0
    private var sy = 0.0
    private var sz = 0.0

    // t in seconds, turning speed in radians a second about each axis
    fun push(t: Double, x: Double, y: Double, z: Double): Hit? {
        val p = b.lastOrNull()
        if (p != null && t <= p.t) return null
        if (p != null && t - p.t > .5) { b.clear(); top = 0.0; sx = x; sy = y; sz = z }
        sx += .6 * (x - sx); sy += .6 * (y - sy); sz += .6 * (z - sz)
        val m = sqrt(sx * sx + sy * sy + sz * sz)
        b.add(Q(t, sx, sy, sz, m)); while (b[0].t < t - 3.2) b.removeAt(0)
        if (t - last < REST) return null
        if (m > top) { top = m; at = t; return null }
        // Past the fastest point and clearly slowing down: look back over what just happened
        if (top >= PEAK * sens && m < top * .6) { val g = check(at, top); top = 0.0; if (g != null) { last = g.t; return g } }
        else if (m < 1.5) top = 0.0
        return null
    }

    private fun check(t0: Double, peak: Double): Hit? {
        val i = b.indexOfFirst { it.t == t0 }; if (i < 3) return null
        val ux = b[i].x / peak; val uy = b[i].y / peak; val uz = b[i].z / peak
        fun along(q: Q) = q.x * ux + q.y * uy + q.z * uz
        var j = i; var down = 0.0
        while (j > 0 && along(b[j]) > peak * .06) { down += along(b[j]) * (b[j].t - b[j - 1].t); j-- }
        val td = b[i].t - b[j].t; if (down < DOWN * sens || td < MIN_DOWN || td > MAX_DOWN) return null
        var back = 0.0; var start = j; var fwd = 0.0; var n = j
        while (n > 0 && b[j].t - b[n].t < MAX_BACK) { val v = along(b[n]) * (b[n].t - b[n - 1].t); if (v < 0) { back -= v; if (-along(b[n]) > .4) start = n } else fwd += v; n-- }
        val tb = b[j].t - b[start].t; if (back < BACK * sens || tb < MIN_BACK || fwd > back * .7) return null
        return Hit(t0, peak, back, down, tb / max(td, .05))
    }
}
