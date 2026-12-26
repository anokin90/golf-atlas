package io.github.anokin90.golfatlas

import android.app.Application
import android.content.Context
import android.content.Intent
import android.location.Location
import android.os.Handler
import android.os.Looper
import android.os.VibrationEffect
import android.os.Vibrator
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import io.github.anokin90.golfatlas.core.*
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.time.LocalDate
import java.util.concurrent.Executors
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.roundToInt

class App : Application() { override fun onCreate() { super.onCreate(); Model.start(this) } }

// Everything the screens show, kept for as long as the app runs. State changes only on the main thread; files and network on their own
object Model {
    private const val SITE = "https://anokin90.github.io/golf-atlas/"
    private lateinit var app: Application
    private val main = Handler(Looper.getMainLooper()); private val net = Executors.newSingleThreadExecutor()
    private val prefs by lazy { app.getSharedPreferences("golf", Context.MODE_PRIVATE) }
    private val store = object : Store { override fun get(k: String) = prefs.getString(k, null); override fun set(k: String, v: String?) { prefs.edit().putString(k, v).apply() } }
    private var live: Live? = null; private var all: List<Row> = emptyList(); private var demo = false

    var tick by mutableIntStateOf(0) // a round changes in place, so screens watch this
    var rows by mutableStateOf<List<Row>>(emptyList()); var note by mutableStateOf("Finding courses near you…")
    var round by mutableStateOf<Round?>(null); var course by mutableStateOf<Course?>(null); var here by mutableStateOf<Location?>(null)
    var past by mutableStateOf<List<Round>>(emptyList()); var online by mutableStateOf(false); var taught by mutableStateOf<List<Double>?>(null); var feel by mutableStateOf(true); var page by mutableIntStateOf(0)
    val sens get() = if (taught != null) .55 else prefs.getFloat("sens", 1f).toDouble()
    @Volatile var byGreen = false; private var mine = -1 // putts are only listened for by the green; mine: a hole the player scored by hand

    fun start(a: Application) {
        app = a; feel = prefs.getBoolean("feel", true)
        runCatching { store.get("past")?.let { s -> val j = JSONArray(s); past = (0 until j.length()).map { Round.read(j.getJSONObject(it)) } } }; runCatching { store.get("round")?.let { round = Round.read(JSONObject(it)) } }
        connect(); round?.let { load(it.courseId) {} }
        net.execute { val r = fetch("data/courses.json")?.let { runCatching { Course.rows(it) }.getOrNull() } ?: emptyList(); main.post { all = r; if (r.isEmpty()) note = "No course list yet. Open this once with a connection"; near() } }
        main.postDelayed(object : Runnable { override fun run() { sync(); main.postDelayed(this, 15000) } }, 15000)
    }

    fun wake() { if (live?.on != true) connect(); sync() }
    private fun connect() = net.execute { val c = fetch("cloud.json")?.let { runCatching { JSONObject(it) }.getOrNull() } ?: return@execute; val l = Live(c, store); main.post { live = l; online = l.on; sync() } }

    // Files come from the web app's site, and stay on the watch for when there is no signal
    private fun fetch(path: String): String? {
        val f = File(app.filesDir, path.replace('/', '-'))
        try {
            val c = URL(SITE + path).openConnection() as HttpURLConnection; c.connectTimeout = 12000; c.readTimeout = 20000
            if (c.responseCode == 200) { val t = c.inputStream.bufferedReader().readText(); if (t.startsWith("[") || t.startsWith("{")) { val n = File(f.path + ".new"); n.writeText(t); n.renameTo(f); return t } }
        } catch (_: Exception) {}
        return if (f.exists()) f.readText() else null
    }
    private fun load(id: String, then: () -> Unit) = net.execute { val c = fetch("data/geo/%02d.json".format(Course.shard(id)))?.let { runCatching { Course.find(it, id) }.getOrNull() }; main.post { course = c; then() } }

    fun near() { val h = here ?: return; if (all.isEmpty()) return; rows = all.map { it to Course.away(h.latitude, h.longitude, it) }.filter { it.second < 80 }.sortedBy { it.second }.take(6).map { it.first }; note = if (rows.isEmpty()) "No course within 80 km" else "" }
    fun away(r: Row): String { val h = here ?: return ""; val d = Course.away(h.latitude, h.longitude, r); return if (d < 1.5 && r.id == rows.firstOrNull()?.id) "You’re here" else if (d < 10) "%.1f km".format(d) else "${d.roundToInt()} km" }

    fun located(l: Location) {
        if (demo) return; here = l; val r = round; if (r == null) { byGreen = false; near(); return }
        val g = r.green(); val c = course; byGreen = g != null && c != null && l.accuracy < 40 && c.at(l.latitude, l.longitude).to(c.green(g).first) < 35
        if (l.accuracy < 25 && r.walkedOn(course, l.latitude, l.longitude)) { save(); buzz(120) }
    }

    /* ---------- a round ---------- */
    fun cards(r: Row, then: (List<Card>) -> Unit) = load(r.id) { val k = course?.cards.orEmpty(); then(k.ifEmpty { val (p, s) = Course.guess(r.holes, r.par); listOf(Card("${p.size} holes, pars are a guess", p, s, emptyList(), emptyList(), emptyList())) }) }
    fun begin(r: Row, c: Card) { round = Round(r.id, r.name, r.state, LocalDate.now().toString(), c, c.par.indices.toList()); play() }
    private fun play() { page = 0; save(); if (!demo) app.startForegroundService(Intent(app, PlayService::class.java)) }

    private fun <T> online(ok: (T) -> Unit, bad: (String) -> Unit, f: (Live) -> T) = net.execute {
        val l = live; val r = runCatching { if (l == null || !l.on) throw Refused("Sharing isn’t switched on yet"); f(l) }
        main.post { r.fold(ok) { bad(if (it is Refused) it.message ?: "" else "No connection. Try again when you have signal") } }
    }
    fun open(code: String, ok: (Shared) -> Unit, bad: (String) -> Unit) = online(ok, bad) { it.open(code) }
    fun sit(s: Shared, pid: String, bad: (String) -> Unit) = online({ r: Round -> round = r; load(r.courseId) {}; play() }, bad) { it.seat(s, pid) }
    fun sendToPhone(r: Round, bad: (String) -> Unit) = online({ _: Unit -> save(); keepPast() }, bad) { it.host(r, ""); it.send() }

    fun finish() { val r = round ?: return; r.accept(course); r.toCheck(course).forEach { r.accept(course, it) }; r.link?.let { live?.let { l -> r.idx.indices.forEach { k -> l.score(r, k) } } }; if (r.thru > 0) { past = (listOf(r) + past).take(8); keepPast() }; round = null; save(); app.stopService(Intent(app, PlayService::class.java)); near(); live?.let { l -> net.execute { runCatching { l.send() } } } }
    private fun keepPast() { tick++; if (!demo) store.set("past", JSONArray(past.map { it.json() }).toString()) }
    private fun save() { tick++; if (!demo) store.set("round", round?.json()?.toString()) }

    fun setScore(v: Int) { val r = round ?: return; r.scores[r.hole] = v.coerceIn(1, 30); mine = r.hole; told(r) }
    fun setPutts(v: Int) { val r = round ?: return; r.putts[r.hole] = v; told(r) }
    // Keep what is showing and move on. A score the player changed also tunes how firm the swing detector is
    fun next() {
        val r = round ?: return; r.accept(course); val s = r.scores[r.hole]; val u = r.putts[r.hole]; val n = r.shots(course).size
        if (mine == r.hole && feel && n > 0 && s != null && u != null && s > u) prefs.edit().putFloat("sens", Detector.learn(sens, s - u, n).toFloat()).apply()
        mine = -1; told(r); if (r.hole + 1 < r.idx.size) turn(1)
    }
    fun go(k: Int) { val r = round ?: return; turn(k - r.hole) }
    // A shot it missed, or one that wasn't
    fun addShot() { val r = round ?: return; val h = here ?: return; val s = Swing(System.currentTimeMillis(), h.latitude, h.longitude, .0, r.hole); r.felt(s); live?.swing(r, s); send(); save() }
    fun dropShot() { val r = round ?: return; val a = r.drop(course); live?.let { l -> a.forEach { l.drop(r, it) } }; send(); save() }
    private fun send() { val l = live ?: return; if (round?.link != null) net.execute { runCatching { l.send() } } }
    private fun told(r: Round) { save(); if (r.link != null) live?.let { l -> l.score(r, r.hole); net.execute { runCatching { l.send() } } } }
    fun turn(by: Int) { val r = round ?: return; val n = r.hole + by; if (n in r.idx.indices) { if (by < 0) r.stay = n; r.hole = n; save() } }
    private fun sync() { val l = live ?: return; val r = round; val k = r?.link; if (!l.on) return; net.execute { runCatching { l.send(); if (k != null) { val v = l.get("rounds/${k.rid}") as? JSONObject; if (v != null) main.post { if (round === r && l.merge(r, v)) save() } } } } }

    /* ---------- distances ---------- */
    private val spot: Pt? get() { val c = course ?: return null; val h = here ?: return null; return if (h.accuracy < 60) c.at(h.latitude, h.longitude) else null }
    val onGreen: Boolean get() { val g = round?.green() ?: return false; val me = spot ?: return false; return course?.on(g, me) == true }
    val yards: Yards? get() { val g = round?.green() ?: return null; val me = spot ?: return null; return if (me.to(g) < 900) course?.yards(g, me) else null }
    val lastShot: Int? get() { val c = course ?: return null; val s = round?.shots(c)?.lastOrNull() ?: return null; val me = spot ?: return null; return c.at(s.lat, s.lon).to(me).roundToInt().takeIf { it > 5 } }

    /* ---------- swings ---------- */
    fun feel(on: Boolean) { feel = on; prefs.edit().putBoolean("feel", on).apply() }
    fun teach() { feel(true); taught = emptyList() }
    fun hit(g: Hit, t: Long) = main.post {
        val peak = g.peak; buzz(40); val a = taught; if (a != null) { val b = a + peak; if (b.size == 3) { prefs.edit().putFloat("sens", Detector.teach(b).toFloat()).apply(); taught = null; buzz(200) } else taught = b; return@post }
        val r = round ?: return@post; val h = here ?: return@post; if (h.accuracy > 40 || System.currentTimeMillis() - h.time > 60000) return@post
        val s = Swing(t, h.latitude, h.longitude, peak, r.hole, false, cents(g.tempo), cents(g.bt), cents(g.dt)); r.felt(s); live?.swing(r, s); save()
    }
    fun putt(t: Long, again: Boolean) = main.post {
        val r = round ?: return@post; val h = here ?: return@post; if (taught != null || h.accuracy > 40 || r.swings.none { it.hole == r.hole && !it.putt }) return@post
        val s = Swing(t, h.latitude, h.longitude, .0, r.hole, true); val old = r.felt(s, again); live?.let { l -> old?.let { l.drop(r, it) }; l.swing(r, s) }; save()
    }
    private fun cents(v: Double) = (v * 100).roundToInt() / 100.0
    // Going back and coming down, over this round's full swings
    val tempo: Triple<Double, Double, Double>? get() { val a = round?.swings?.filter { it.tempo > 0 } ?: return null; if (a.isEmpty()) return null; val b = a.map { it.bt }.average(); val d = a.map { it.dt }.average(); return Triple(b / max(d, .05), b, d) }
    private fun buzz(ms: Long) { app.getSystemService(Vibrator::class.java)?.vibrate(VibrationEffect.createOneShot(ms, VibrationEffect.DEFAULT_AMPLITUDE)) }

    // Fills the screens for a picture, using the real course files, and saves nothing: --es demo map, score, more or home
    private fun place(la: Double, lo: Double) = Location("demo").apply { latitude = la; longitude = lo; accuracy = 4f; time = System.currentTimeMillis() }
    fun showcase(what: String) {
        demo = true; round = null; here = place(-37.9695, 145.0325)
        if (all.isEmpty()) { main.postDelayed({ showcase(what) }, 500); return }
        near(); if (what == "home") return
        val row = all.first { it.name.startsWith("Royal Melbourne") }
        cards(row) { k -> course?.let { pose(it, row, k[0], what) } }
    }
    private fun pose(c: Course, row: Row, k: Card, what: String) {
        begin(row, k); val r = round ?: return; val g = r.green(4) ?: return; val t = r.tee(4) ?: return
        fun at(p: Pt): Location = place(c.lat + p.y / 110600, c.lon + p.x / (111320 * cos(c.lat * PI / 180)))
        r.hole = 4; for (i in 0..3) r.scores[i] = r.par[i] + i % 2
        val a = at(t); r.swings.add(Swing(1, a.latitude, a.longitude, 17.0, 4, false, 3.1, .86, .28)); r.bag = listOf("Driver" to 205, "7 iron" to 140, "5 iron" to 160, "3 wood" to 185, "Pitching wedge" to 105); r.others = listOf(Other("Bob", 19, 3, 4)); r.link = Link("x", "BN3FUD", "p0")
        val f = if ((what == "score" || what == "green")) { val b = at(Pt(g.x, g.y - 25)); r.scores[2] = null; r.swings.add(Swing(2, b.latitude, b.longitude, 13.0, 4)); r.swings.add(Swing(3, a.latitude, a.longitude, 13.0, 2)); r.reached = 4; 1.0 } else .25
        here = at(Pt(t.x + (g.x - t.x) * f, t.y + (g.y - t.y) * f)); page = mapOf("score" to 1, "more" to 2)[what] ?: 0; tick++
    }
}
