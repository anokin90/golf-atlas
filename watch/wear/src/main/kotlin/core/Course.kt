package io.github.anokin90.golfatlas.core

import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.roundToInt

// A place on the course, in metres east and north of its middle
data class Pt(val x: Double, val y: Double) { fun to(o: Pt) = hypot(x - o.x, y - o.y) }

data class Row(val id: String, val name: String, val state: String, val lat: Double, val lon: Double, val holes: Int, val par: Int, val mapped: Boolean)

data class Yards(val front: Int?, val middle: Int, val back: Int?)

class Card(val name: String, val par: List<Int>, val si: List<Int>, val metres: List<Int>, val greens: List<Pt?>, val lines: List<List<Pt>?>)

class Course(val id: String, val lat: Double, val lon: Double, private val greens: List<List<Pt>>, val cards: List<Card>) {
    private val mids = greens.map(::centre)

    fun at(la: Double, lo: Double) = Pt((lo - lon) * 111320 * cos(lat * PI / 180), (la - lat) * 110600)

    // The drawn green nearest this point, or just the point if none is close
    fun green(p: Pt): Pair<Pt, List<Pt>> {
        var b = -1; var d = 45.0
        greens.forEachIndexed { i, g -> val v = if (inside(p, g)) 0.0 else p.to(mids[i]); if (v < d) { d = v; b = i } }
        return if (b < 0) p to listOf(p) else mids[b] to greens[b]
    }

    fun on(green: Pt, q: Pt): Boolean { val (mid, edge) = green(green); return if (edge.size > 2) inside(q, edge) || q.to(mid) < 5 else q.to(mid) < 14 }

    fun yards(green: Pt, me: Pt): Yards {
        val (mid, edge) = green(green); val d = if (edge.size > 2) edge.map { it.to(me) } else null
        return Yards(d?.min()?.roundToInt(), mid.to(me).roundToInt(), d?.max()?.roundToInt())
    }

    companion object {
        fun shard(id: String): Int { var h = 0L; for (c in id) h = (h * 31 + c.code) and 0xffffffffL; return (h % 48).toInt() }

        fun rows(text: String): List<Row> { val a = JSONArray(text); return (0 until a.length()).mapNotNull { i -> val r = a.getJSONArray(i); if (r.isNull(4) || r.isNull(5)) null else Row(r.getString(0), r.getString(1), r.optString(2), r.getDouble(4), r.getDouble(5), r.optInt(6), r.optInt(7), r.optInt(10) and 12 != 0) } }

        fun away(la: Double, lo: Double, r: Row) = hypot((lo - r.lon) * 111.32 * cos(la * PI / 180), (la - r.lat) * 110.6)

        // One course out of a data file that holds several
        fun find(shardText: String, id: String): Course? { val a = JSONArray(shardText); return (0 until a.length()).map { a.getJSONObject(it) }.firstOrNull { it.getString("i") == id }?.let(::read) }

        fun read(o: JSONObject): Course {
            val c = o.getJSONArray("c"); val g = o.optJSONArray("g") ?: JSONArray(); val k = o.optJSONArray("k") ?: JSONArray()
            return Course(o.getString("i"), c.getDouble(0), c.getDouble(1), (0 until g.length()).map { unpack(g.getJSONArray(it)) }, (0 until k.length()).map { card(k.getJSONObject(it)) })
        }

        // Works for the course files and for the card inside a shared round
        fun card(k: JSONObject): Card {
            val par = ints(k.optJSONArray("p") ?: k.getJSONArray("par")); val s = ints(k.optJSONArray("s") ?: k.optJSONArray("si")); val g = k.optJSONArray("g"); val l = k.optJSONArray("l"); val t = k.optJSONArray("t")
            return Card(k.optString("n").ifEmpty { "Card" }, par, if (s.any { it > 0 }) s else guess(par.size, 0).second, ints(k.optJSONArray("m")), par.indices.map { pt(g?.optJSONArray(it)) },
                par.indices.map { i -> l?.optJSONArray(i)?.let { a -> (0 until a.length()).mapNotNull { j -> pt(a.optJSONArray(j)) } } ?: pt(t?.optJSONArray(i))?.let { listOf(it) } })
        }

        private fun pt(a: JSONArray?) = if (a == null || a.length() < 2 || a.isNull(0)) null else Pt(a.getDouble(0), a.getDouble(1))
        private fun ints(a: JSONArray?) = if (a == null) emptyList() else (0 until a.length()).map { a.optInt(it) }
        private fun unpack(a: JSONArray): List<Pt> { val o = ArrayList<Pt>(); var x = 0.0; var y = 0.0; var i = 0; while (i + 1 < a.length()) { x += a.getDouble(i); y += a.getDouble(i + 1); o.add(Pt(x, y)); i += 2 }; return o }

        private fun centre(p: List<Pt>): Pt { var a = 0.0; var x = 0.0; var y = 0.0; p.forEachIndexed { i, q -> val n = p[(i + 1) % p.size]; val c = q.x * n.y - n.x * q.y; a += c; x += (q.x + n.x) * c; y += (q.y + n.y) * c }; return if (a != 0.0) Pt(x / 3 / a, y / 3 / a) else p[0] }
        private fun inside(q: Pt, p: List<Pt>): Boolean { var r = false; var j = p.size - 1; for (i in p.indices) { if ((p[i].y > q.y) != (p[j].y > q.y) && q.x < (p[j].x - p[i].x) * (q.y - p[i].y) / (p[j].y - p[i].y) + p[i].x) r = !r; j = i }; return r }

        // A starting card for a course nobody has mapped, the same one the web app offers
        fun guess(holes: Int, par: Int): Pair<List<Int>, List<Int>> {
            val n = if (holes in 1..17) holes else 18
            val p = listOf(4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 4, 3, 5, 4, 4, 3, 4, 5).take(n).toMutableList(); val order = listOf(12, 3, 17, 8, 4, 13, 0, 9, 7, 16, 1, 10, 5, 14).filter { it < n }; var guard = 0
            while (par > 0 && p.sum() != par && guard++ < 60) { val down = p.sum() > par; val edge = order.map { p[it] }.let { if (down) it.max() else it.min() }; val i = order.firstOrNull { (if (down) p[it] > 3 else p[it] < 5) && p[it] == edge } ?: break; p[i] += if (down) -1 else 1 }
            return p to (if (n == 9 || n == 18) listOf(7, 11, 15, 3, 9, 1, 17, 13, 5, 8, 12, 16, 4, 10, 2, 18, 14, 6).take(n) else (1..n).toList())
        }
    }
}
