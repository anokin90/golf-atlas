import io.github.anokin90.golfatlas.core.*
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Assume.assumeTrue
import org.junit.Test
import java.io.File
import kotlin.math.abs

class CoreTest {
    private val vectors = generateSequence(File("").absoluteFile) { it.parentFile }.map { File(it, "vectors") }.first { File(it, "swing.json").exists() }

    @Test fun feelsTheSameSwingsAsTheWebApp() {
        val a = JSONArray(File(vectors, "swing.json").readText()); assertTrue(a.length() > 10)
        for (i in 0 until a.length()) { val o = a.getJSONObject(i); val d = Detector(o.optDouble("sens", 1.0)); val got = ArrayList<Hit>(); val s = o.getJSONArray("samples")
            for (j in 0 until s.length()) { val q = s.getJSONArray(j); d.push(q.getDouble(0), q.getDouble(1), q.getDouble(2), q.getDouble(3))?.let(got::add) }
            val want = o.getJSONArray("swings"); assertEquals(o.getString("name"), want.length(), got.size)
            got.forEachIndexed { j, h -> val w = want.getJSONObject(j); assertEquals(o.getString("name"), w.getDouble("t"), h.t, 1e-6); assertEquals(o.getString("name"), w.getDouble("peak"), h.peak, .06) } }
        assertEquals(1.0, Detector.teach(listOf(12.0, 14.0)), 0.0); assertEquals(.72, Detector.teach(listOf(12.0, 14.0, 13.0)), 1e-9); assertEquals(.55, Detector.teach(listOf(5.0, 6.0, 7.0)), 1e-9)
    }

    @Test fun fillsInHolesTheSameWay() {
        val o = JSONObject(File(vectors, "fill.json").readText()); val ps = o.getJSONArray("putts")
        for (i in 0 until ps.length()) { val c = ps.getJSONObject(i); val d = Putting(); val got = ArrayList<Stroke>(); val s = c.getJSONArray("samples"); for (j in 0 until s.length()) { val q = s.getJSONArray(j); d.push(q.getDouble(0), q.getDouble(1), q.getDouble(2), q.getDouble(3))?.let(got::add) }
            val w = c.getJSONArray("strokes"); assertEquals(c.getString("name"), w.length(), got.size); got.forEachIndexed { j, h -> assertEquals(w.getJSONObject(j).getDouble("t"), h.t, 1e-6); assertEquals(c.getString("name"), w.getJSONObject(j).getBoolean("again"), h.again) } }
        val lk = o.getJSONArray("likely"); fun JSONObject.i(k: String) = if (isNull(k)) null else getInt(k)
        for (i in 0 until lk.length()) { val q = lk.getJSONObject(i); val g = Fill.likely(q.getInt("par"), q.getDouble("extra"), q.i("shots"), q.i("strokes"), if (q.isNull("first")) null else q.getDouble("first"), q.i("score"), q.i("putt")); if (q.isNull("out")) assertNull("$q", g) else { val w = q.getJSONArray("out"); assertEquals("$q", listOf(w.getInt(0), w.getInt(1), w.getInt(2)), listOf(g!!.s, g.n, g.u)); if (q.isNull("shots").not() || q.isNull("score").not()) assertEquals("$q", w.getDouble(3), g.p, .011) } }
        val tl = o.getJSONArray("tally"); for (i in 0 until tl.length()) { val q = tl.getJSONObject(i); val a = q.getJSONArray("at"); val gr = q.getJSONArray("green"); val g = Pt(gr.getDouble(0), gr.getDouble(1)); assertEquals("$q", q.getInt("n"), Fill.tally((0 until a.length()).map { Pt(a.getJSONArray(it).getDouble(0), a.getJSONArray(it).getDouble(1)) }, Pt(0.0, 0.0), g) { it.to(g) < 12 }) }
        val ln = o.getJSONArray("learn"); for (i in 0 until ln.length()) { val q = ln.getJSONArray(i); assertEquals(q.getDouble(3), Detector.learn(q.getDouble(0), q.getInt(1), q.getInt(2)), 1e-9) }
    }

    @Test fun measuresTheSameDistancesAsTheWebApp() {
        val o = JSONObject(File(vectors, "course.json").readText()); val sh = o.getJSONArray("shards"); for (i in 0 until sh.length()) assertEquals(sh.getJSONArray(i).getInt(1), Course.shard(sh.getJSONArray(i).getString(0)))
        val cs = o.getJSONArray("courses"); var n = 0
        for (i in 0 until cs.length()) { val e = cs.getJSONObject(i).getJSONObject("entry"); val c = Course.find(JSONArray().put(e).toString(), e.getString("i"))!!; val q = cs.getJSONObject(i).getJSONArray("checks")
            for (j in 0 until q.length()) { val w = q.getJSONObject(j); val y = c.yards(c.cards[0].greens[w.getInt("h")]!!, c.at(w.getDouble("lat"), w.getDouble("lon"))); n++
                assertTrue("$w $y", abs(w.getInt("mid") - y.middle) <= 1 && abs(w.optInt("front") - (y.front ?: 0)) <= 1 && abs(w.optInt("back") - (y.back ?: 0)) <= 1) } }
        assertTrue(n > 90); val g = o.getJSONArray("cards"); for (i in 0 until g.length()) { val w = g.getJSONObject(i); val (p, s) = Course.guess(w.getInt("h"), w.getInt("p")); assertEquals(w.getJSONArray("par").toString(), JSONArray(p).toString()); assertEquals(w.getJSONArray("si").toString(), JSONArray(s).toString()) }
        val row = Course.rows("""[["a","A","VIC","X",-37.9,145.0,18,72,null,null,12,""],["b","B","VIC","X",null,null,9,0,null,null,1,""]]"""); assertEquals(1, row.size); assertTrue(row[0].mapped); assertEquals(1.1, Course.away(-37.91, 145.0, row[0]), .05)
    }

    private val course = Course("c", -33.9, 151.2, emptyList(), emptyList())
    private fun lat(y: Double) = -33.9 + y / 110600
    private fun round() = Round("c", "Watch Links", "NSW", "2026-12-26", Card("W", listOf(4, 3, 5), listOf(1, 3, 2), listOf(380, 150, 470), listOf(Pt(10.0, 20.0), Pt(0.0, 560.0), null), listOf(listOf(Pt(0.0, -360.0)), listOf(Pt(0.0, 80.0)), null)), listOf(0, 1, 2))

    @Test fun keepsARound() {
        val r = round(); r.swings += listOf(Swing(1, lat(-360.0), 151.2, 15.0, 0), Swing(2, lat(-358.0), 151.2, 15.0, 0), Swing(3, lat(-150.0), 151.2, 15.0, 0)); assertEquals(2, r.shots(course).size); assertEquals(2L, r.shots(course)[0].t); assertNull("not before the green", r.fill(course)); assertFalse(r.walkedOn(course, lat(22.0), 151.2)); assertEquals(4, r.fill(course)!!.s); assertEquals(2, r.fill(course)!!.n)
        r.felt(Swing(4, lat(18.0), 151.2, 1.4, 0, true)); r.felt(Swing(5, lat(18.0), 151.2, 1.4, 0, true), true); assertEquals(1, r.strokes(course).size); r.felt(Swing(6, lat(20.0), 151.2, 1.4, 0, true)); assertEquals(2, r.strokes(course).size); assertEquals(2, r.fill(course)!!.u); assertEquals(listOf(6L), r.drop(course).map { it.t }); assertEquals(1, r.strokes(course).size)
        val was = r.swings.toList(); r.drop(course); assertEquals(listOf(3L), r.drop(course).map { it.t }); assertEquals("practice swings go too", listOf(1L, 2L), r.drop(course).map { it.t }); r.swings.addAll(was)
        r.scores[0] = 4; assertEquals(4, r.fill(course)!!.s); r.putts[0] = 1; assertNull(r.fill(course)); r.scores[0] = null; r.putts[0] = null
        val z = Round.read(r.json()); assertTrue("walks on without a score", z.walkedOn(course, lat(78.0), 151.2)); assertEquals(1, z.hole); assertEquals(listOf(0), z.toCheck(course)); assertTrue(z.accept(course, 0)); assertEquals(3, z.scores[0]); assertEquals(emptyList<Int>(), z.toCheck(course))
        r.bag = Round.clubs("Driver|210;7 iron|140;bad;x|0"); assertEquals(2, r.bag.size); assertEquals("7 iron", r.club(150)); assertEquals("Driver", r.club(300)); assertNull(r.club(10)); r.scores[0] = 5; r.putts[0] = 2; assertFalse("not while on the green", r.walkedOn(course, lat(22.0), 151.2)); assertTrue(r.walkedOn(course, lat(78.0), 151.2)); assertEquals(1, r.hole); assertNull(r.fill(course))
        r.scores[1] = -1; assertEquals(5, r.gross); assertEquals(1, r.toPar); assertEquals(2, r.thru); r.link = Link("x", "ABC234", "p0"); val q = Round.read(JSONObject(r.json().toString()))
        assertEquals(r.json().toString(), q.json().toString()); assertEquals(1, q.hole); assertEquals(listOf(5, -1, null), q.scores.toList()); assertNull(q.green(2)); assertEquals(Pt(0.0, -360.0), q.tee(0)); assertEquals(r.swings, q.swings); assertEquals(r.bag, q.bag); assertEquals(0, q.reached); assertEquals("ABC234", q.link!!.code)
    }

    // Runs when watch/phone.js is playing the phone: LIVE_DIR is the folder it was given
    @Test fun sharesARoundWithThePhone() {
        val dir = System.getenv("LIVE_DIR") ?: ""; assumeTrue(dir.isNotEmpty()); fun wait(what: String, f: () -> Boolean) { val t = System.currentTimeMillis(); while (!f()) { if (System.currentTimeMillis() - t > 60000) fail("timed out: $what"); Thread.sleep(150) } }
        val mem = HashMap<String, String?>(); val store = object : Store { override fun get(k: String) = mem[k]; override fun set(k: String, v: String?) { mem[k] = v } }
        wait("code") { File(dir, "code").exists() }; val cfg = JSONObject(File(dir, "cloud.json").readText()); val live = Live(cfg, store); assertTrue(live.on); assertFalse(Live(JSONObject("{\"apiKey\":\"\",\"databaseURL\":\"\"}"), store).on)
        try { live.open("AB"); fail() } catch (e: Refused) { assertTrue(e.message!!.contains("6 letters")) }; try { live.open("ZZZZZZ"); fail() } catch (e: Refused) { assertTrue(e.message!!.contains("No round")) }
        val s = live.open(File(dir, "code").readText().lowercase()); assertEquals(listOf("Ann", "Bob"), s.people.map { it.second.getString("name") }); val r = live.seat(s, "p0"); assertEquals("Test Links", r.course); assertEquals(9, r.idx.size); assertEquals(Pt(0.0, 380.0), r.green(0)); assertEquals(Pt(30.0, 400.0), r.tee(1)); assertEquals(listOf(Other("Bob", 5, 1, 1)), r.others); assertEquals(listOf("Driver" to 210, "7 iron" to 140), r.bag); assertEquals(.99, r.extra, 1e-6)
        r.scores[0] = 4; r.putts[0] = 2; live.score(r, 0); assertEquals(2, live.waiting); val w = Swing(System.currentTimeMillis(), -33.9, 151.2, 17.0, 0, false, 3.1, .86, .28); live.swing(r, w); live.write(mapOf("rounds/${s.rid}/scores/p0/h5" to 99))
        // A restart before anything was sent
        val again = Live(cfg, store); assertEquals(4, again.waiting); again.send(); assertEquals(0, again.waiting); wait("the phone’s score") { again.pull(r); r.scores[1] == 6 }; assertEquals(4, r.scores[0]); assertNull(r.scores[5]); r.scores[2] = 3; again.score(r, 2); again.pull(r); assertEquals("unsent score kept", 3, r.scores[2]); again.send(); again.pull(r); assertEquals(3, r.scores[2])
        val h = round(); h.scores[0] = 5; h.putts[0] = 2; h.scores[1] = 3; val c = again.host(h, "Ann"); again.send(); assertEquals(0, again.waiting); File(dir, "watch-code").writeText(c); Thread.sleep(1500)
    }
}
