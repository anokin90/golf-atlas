package io.github.anokin90.golfatlas.core

import org.json.JSONArray
import org.json.JSONObject

data class Swing(val t: Long, val lat: Double, val lon: Double, val peak: Double, val hole: Int)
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

    val par get() = idx.map { card.par[it] }
    fun label(k: Int) = if (card.par.size == 9 && idx.size == 18) k + 1 else idx[k] + 1
    val gross get() = scores.sumOf { it?.takeIf { v -> v > 0 } ?: 0 }
    val toPar get() = par.withIndex().sumOf { (k, p) -> scores[k]?.takeIf { it > 0 }?.minus(p) ?: 0 }
    val thru get() = scores.count { it != null }
    fun green(k: Int = hole) = card.greens.getOrNull(idx[k])
    fun tee(k: Int = hole) = card.lines.getOrNull(idx[k])?.firstOrNull()

    // Practice swings beside the ball are one shot, and the last one counts
    fun shots(c: Course?, k: Int = hole): List<Swing> { val o = ArrayList<Swing>(); for (s in swings) { if (s.hole != k) continue; val p = o.lastOrNull(); if (p != null && gap(c, p, s) < 12) o[o.size - 1] = s else o.add(s) }; return o }
    private fun gap(c: Course?, a: Swing, b: Swing): Double { val q = c ?: Course("", a.lat, a.lon, emptyList(), emptyList()); return q.at(a.lat, a.lon).to(q.at(b.lat, b.lon)) }

    // What the score probably is, from the shots felt and the putts. Offered, never filled in
    fun likely(c: Course?): Int? { val n = shots(c).size; return if (n > 0) n + (putts[hole] ?: 2) else null }

    // Walked to the next tee with this hole played: move on, once
    fun walkedOn(c: Course?, lat: Double, lon: Double): Boolean {
        if (c == null || hole + 1 >= idx.size || scores[hole] == null || stay == hole) return false
        val tee = tee(hole + 1) ?: return false; val g = green() ?: return false; val me = c.at(lat, lon)
        if (me.to(tee) >= 28 || me.to(tee) >= me.to(g)) return false
        hole++; return true
    }

    fun json(): JSONObject = JSONObject().put("courseId", courseId).put("course", course).put("state", state).put("date", date).put("card", cardJson()).put("hole", hole).put("scores", list(scores)).put("putts", list(putts))
        .put("swings", JSONArray(swings.map { JSONArray(listOf(it.t, it.lat, it.lon, it.peak, it.hole)) })).also { o -> link?.let { o.put("link", JSONArray(listOf(it.rid, it.code, it.pid))) } }

    // The card in the form the web app shares it
    fun cardJson(): JSONObject = JSONObject().put("n", card.name).put("par", JSONArray(card.par)).put("si", JSONArray(card.si)).put("m", JSONArray(card.metres)).put("sr", 0).put("sl", 0)
        .put("g", pts(card.greens)).put("t", pts(card.lines.map { it?.firstOrNull() })).put("idx", JSONArray(idx))

    companion object {
        private fun list(a: Array<Int?>) = JSONArray(a.map { it ?: JSONObject.NULL })
        private fun pts(a: List<Pt?>) = JSONArray(a.map { p -> if (p == null) JSONObject.NULL else JSONArray(listOf(Math.round(p.x), Math.round(p.y))) })

        fun read(o: JSONObject): Round {
            val c = o.getJSONObject("card"); val x = c.getJSONArray("idx"); val r = Round(o.getString("courseId"), o.getString("course"), o.optString("state"), o.getString("date"), Course.card(c), (0 until x.length()).map { x.getInt(it) })
            r.hole = o.optInt("hole").coerceIn(r.idx.indices); for ((n, a) in listOf("scores" to r.scores, "putts" to r.putts)) o.optJSONArray(n)?.let { for (i in a.indices) if (!it.isNull(i)) a[i] = it.getInt(i) }
            o.optJSONArray("swings")?.let { for (i in 0 until it.length()) { val s = it.getJSONArray(i); r.swings.add(Swing(s.getLong(0), s.getDouble(1), s.getDouble(2), s.getDouble(3), s.getInt(4))) } }
            o.optJSONArray("link")?.let { r.link = Link(it.getString(0), it.getString(1), it.getString(2)) }; return r
        }
    }
}
