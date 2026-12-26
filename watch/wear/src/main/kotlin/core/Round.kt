package io.github.anokin90.golfatlas.core

import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.max

data class Swing(val t: Long, val lat: Double, val lon: Double, val peak: Double, val hole: Int, val putt: Boolean = false, val tempo: Double = 0.0, val bt: Double = 0.0, val dt: Double = 0.0)
data class Other(val name: String, val gross: Int, val toPar: Int, val thru: Int)
data class Link(val rid: String, val code: String, val pid: String)

// One player's round on the watch
class Round(val courseId: String, val course: String, val state: String, val date: String, val card: Card, val idx: List<Int>) {
    var hole = 0
    val scores = arrayOfNulls<Int>(idx.size)
    val putts = arrayOfNulls<Int>(idx.size)
    val swings = ArrayList<Swing>()
    var link: Link? = null
    var others: List<Other> = emptyList()
    var stay = -1
    var reached = -1 // the last hole whose green the player has been at
    var extra = 1.26 // shots over regulation this player usually needs to reach a green
    var bag: List<Pair<String, Int>> = emptyList()

    val par get() = idx.map { card.par[it] }
    fun label(k: Int) = if (card.par.size == 9 && idx.size == 18) k + 1 else idx[k] + 1
    val gross get() = scores.sumOf { it?.takeIf { v -> v > 0 } ?: 0 }
    val toPar get() = par.withIndex().sumOf { (k, p) -> scores[k]?.takeIf { it > 0 }?.minus(p) ?: 0 }
    val thru get() = scores.count { it != null }
    fun green(k: Int = hole) = card.greens.getOrNull(idx[k])
    fun tee(k: Int = hole) = card.lines.getOrNull(idx[k])?.firstOrNull()

    // Practice swings beside the ball are one shot, and the last one counts
    fun shots(c: Course?, k: Int = hole): List<Swing> { val o = ArrayList<Swing>(); for (s in swings) { if (s.hole != k || s.putt) continue; val p = o.lastOrNull(); if (p != null && gap(c, p, s) < 12) o[o.size - 1] = s else o.add(s) }; return o }
    private fun gap(c: Course?, a: Swing, b: Swing): Double { val q = c ?: Course("", a.lat, a.lon, emptyList(), emptyList()); return q.at(a.lat, a.lon).to(q.at(b.lat, b.lon)) }

    // Putts felt since the last full swing
    fun strokes(c: Course?, k: Int = hole): List<Swing> { val t = shots(c, k).lastOrNull()?.t ?: 0; return swings.filter { it.hole == k && it.putt && it.t > t } }

    // A new swing or putt. A practice stroke gives way to the real one. Returns the one it replaced
    fun felt(s: Swing, again: Boolean = false): Swing? { val p = swings.lastOrNull(); val o = if (again && s.putt && p != null && p.putt && p.hole == s.hole) swings.removeAt(swings.size - 1) else null; swings.add(s); return o }

    // Take back the last shot or putt felt on this hole, with its practice swings
    fun drop(c: Course?): List<Swing> { val last = swings.lastOrNull { it.hole == hole } ?: return emptyList(); val out = if (last.putt) listOf(last) else swings.filter { it.hole == hole && !it.putt && gap(c, it, last) < 12 }; swings.removeAll(out.toSet()); return out }

    // The likeliest score and putts for a hole that is not fully scored, once the player has reached its green or left it
    fun fill(c: Course?, k: Int = hole): Guess? {
        if (scores[k] != null && putts[k] != null || (scores[k] ?: 1) < 0) return null; val sh = shots(c, k); val st = strokes(c, k); val g = green(k)
        if (scores[k] == null && (sh.isEmpty() || k == hole && reached != k && st.isEmpty())) return null
        val n = if (sh.isEmpty()) null else if (c != null && g != null) Fill.tally(sh.map { c.at(it.lat, it.lon) }, tee(k), c.green(g).first, max(230, bag.maxOfOrNull { it.second } ?: 0).toDouble()) { c.on(g, it) } else sh.size
        val first = if (st.size > 1) max(.5, gap(c, st.first(), st.last())) else null
        return Fill.likely(par[k], extra, n, st.size.takeIf { it > 0 }, first, scores[k], putts[k])
    }
    fun accept(c: Course?, k: Int = hole): Boolean { val g = fill(c, k) ?: return false; if (scores[k] == null) scores[k] = g.s; if (putts[k] == null) putts[k] = g.u; return true }
    fun toCheck(c: Course?) = idx.indices.filter { it != hole && scores[it] == null && fill(c, it) != null }

    // The club that goes nearest to this far. The longest one if nothing reaches
    fun club(d: Int): String? = if (d < 25) null else bag.minByOrNull { kotlin.math.abs(it.second - d) }?.first

    // Walked to the next tee with this hole played: move on, once
    fun walkedOn(c: Course?, lat: Double, lon: Double): Boolean {
        if (c == null) return false; val g = green() ?: return false; val me = c.at(lat, lon); if (me.to(c.green(g).first) < 30) reached = hole
        if (hole + 1 >= idx.size || stay == hole) return false
        val tee = tee(hole + 1) ?: return false; if (scores[hole] == null && fill(c) == null) return false
        if (me.to(tee) >= 28 || me.to(tee) >= me.to(g)) return false
        hole++; return true
    }

    fun json(): JSONObject = JSONObject().put("courseId", courseId).put("course", course).put("state", state).put("date", date).put("card", cardJson()).put("hole", hole).put("scores", list(scores)).put("putts", list(putts))
        .put("swings", JSONArray(swings.map { JSONArray(listOf(it.t, it.lat, it.lon, it.peak, it.hole, if (it.putt) 1 else 0, it.tempo, it.bt, it.dt)) })).put("reached", reached).put("extra", extra).put("bag", bagText()).also { o -> link?.let { o.put("link", JSONArray(listOf(it.rid, it.code, it.pid))) } }

    private fun bagText() = bag.joinToString(";") { "${it.first}|${it.second}" }

    // The card in the form the web app shares it
    fun cardJson(): JSONObject = JSONObject().put("n", card.name).put("par", JSONArray(card.par)).put("si", JSONArray(card.si)).put("m", JSONArray(card.metres)).put("sr", 0).put("sl", 0)
        .put("g", pts(card.greens)).put("t", pts(card.lines.map { it?.firstOrNull() })).put("idx", JSONArray(idx))

    companion object {
        fun clubs(t: String) = t.split(';').mapNotNull { val (n, d) = it.split('|').takeIf { p -> p.size == 2 } ?: return@mapNotNull null; d.toIntOrNull()?.takeIf { m -> m > 0 }?.let { m -> n to m } }
        private fun list(a: Array<Int?>) = JSONArray(a.map { it ?: JSONObject.NULL })
        private fun pts(a: List<Pt?>) = JSONArray(a.map { p -> if (p == null) JSONObject.NULL else JSONArray(listOf(Math.round(p.x), Math.round(p.y))) })

        fun read(o: JSONObject): Round {
            val c = o.getJSONObject("card"); val x = c.getJSONArray("idx"); val r = Round(o.getString("courseId"), o.getString("course"), o.optString("state"), o.getString("date"), Course.card(c), (0 until x.length()).map { x.getInt(it) })
            r.hole = o.optInt("hole").coerceIn(r.idx.indices); for ((n, a) in listOf("scores" to r.scores, "putts" to r.putts)) o.optJSONArray(n)?.let { for (i in a.indices) if (!it.isNull(i)) a[i] = it.getInt(i) }
            o.optJSONArray("swings")?.let { for (i in 0 until it.length()) { val s = it.getJSONArray(i); r.swings.add(Swing(s.getLong(0), s.getDouble(1), s.getDouble(2), s.getDouble(3), s.getInt(4), s.optInt(5) == 1, s.optDouble(6, .0), s.optDouble(7, .0), s.optDouble(8, .0))) } }; r.reached = o.optInt("reached", -1); r.extra = o.optDouble("extra", 1.26); r.bag = clubs(o.optString("bag"))
            o.optJSONArray("link")?.let { r.link = Link(it.getString(0), it.getString(1), it.getString(2)) }; return r
        }
    }
}
