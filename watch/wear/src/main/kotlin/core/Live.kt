package io.github.anokin90.golfatlas.core

import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.security.SecureRandom
import kotlin.math.max

interface Store { fun get(k: String): String?; fun set(k: String, v: String?) }
class Refused(m: String) : Exception(m)

class Shared(val rid: String, val code: String, val v: JSONObject) {
    val people: List<Pair<String, JSONObject>> get() { val p = v.optJSONObject("players") ?: JSONObject(); return p.keys().asSequence().map { it to p.getJSONObject(it) }.sortedWith(compareBy({ it.second.optInt("o", 9) }, { it.first })).toList() }
}

// Shared rounds, over the same web addresses and access rules as live.js. Every call waits for its answer, so keep them off the main thread
class Live(cfg: JSONObject, private val store: Store) {
    private val key = cfg.optString("apiKey"); private val base = cfg.optString("databaseURL").trimEnd('/'); private val ns = cfg.optString("ns")
    private val auth = cfg.optString("authURL").ifEmpty { "https://identitytoolkit.googleapis.com/v1" }; private val tok = cfg.optString("tokenURL").ifEmpty { "https://securetoken.googleapis.com/v1" }
    val on = key.isNotEmpty() && base.isNotEmpty()
    private var uid = ""; private var token = ""; private var until = 0L
    private val out = LinkedHashMap<String, Any>()

    init { store.get("me")?.let { uid = JSONObject(it).getString("uid") }; store.get("out")?.let { val o = JSONObject(it); for (k in o.keys()) out[k] = o.get(k) } }
    private fun keep() = store.set("out", if (out.isEmpty()) null else synchronized(out) { JSONObject(out as Map<*, *>).toString() })
    val waiting get() = out.size

    private fun call(method: String, url: String, body: String?, type: String = "application/json"): String {
        val c = URL(url).openConnection() as HttpURLConnection; c.connectTimeout = 12000; c.readTimeout = 15000
        try {
            c.requestMethod = if (method == "PATCH") "POST" else method; if (method == "PATCH") c.setRequestProperty("X-HTTP-Method-Override", "PATCH")
            if (body != null) { c.doOutput = true; c.setRequestProperty("Content-Type", type); c.outputStream.use { it.write(body.toByteArray()) } }
            val s = c.responseCode; if (s >= 500 || s == 429) throw IOException("Server busy"); if (s >= 400) throw Refused("Not allowed")
            return c.inputStream.bufferedReader().readText()
        } finally { c.disconnect() }
    }

    @Synchronized private fun token(): String {
        if (token.isNotEmpty() && System.currentTimeMillis() < until) return token
        val me = store.get("me")?.let { JSONObject(it) }
        val v = JSONObject(if (me == null) call("POST", "$auth/accounts:signUp?key=$key", "{\"returnSecureToken\":true}") else call("POST", "$tok/token?key=$key", "grant_type=refresh_token&refresh_token=" + URLEncoder.encode(me.getString("refresh"), "UTF-8"), "application/x-www-form-urlencoded"))
        uid = v.optString("localId").ifEmpty { v.optString("user_id") }; token = v.optString("idToken").ifEmpty { v.optString("id_token") }
        until = System.currentTimeMillis() + (v.optString("expiresIn").ifEmpty { v.optString("expires_in") }.toLongOrNull() ?: 3600L) * 1000 - 120000
        store.set("me", JSONObject().put("uid", uid).put("refresh", v.optString("refreshToken").ifEmpty { v.optString("refresh_token") }).toString()); return token
    }

    private fun at(path: String): String { val t = token(); return "$base/$path.json?auth=$t" + if (ns.isEmpty()) "" else "&ns=$ns" }
    fun get(path: String): Any? = call("GET", at(path), null).trim().let { if (it == "null") null else if (it.startsWith("{")) JSONObject(it) else it }
    fun now(u: Map<String, Any>) { call("PATCH", at(""), JSONObject(u).toString()) }

    // Changes wait here until there is signal. One that the rules refuse is dropped, so it can't hold up the rest
    fun write(u: Map<String, Any>) { synchronized(out) { out.putAll(u) }; keep() }
    @Synchronized fun send() {
        val u = synchronized(out) { LinkedHashMap(out) }; if (u.isEmpty()) return
        fun done(k: String, v: Any) = synchronized(out) { if (out[k] === v || out[k] == v) out.remove(k) }
        try { now(u); u.forEach { (k, v) -> done(k, v) } } catch (e: Refused) { for ((k, v) in u) { try { now(mapOf(k to v)) } catch (_: Refused) {}; done(k, v) } }
        keep()
    }

    fun open(typed: String): Shared {
        val c = clean(typed); if (c.length != 6) throw Refused("A round code has 6 letters and numbers"); val d = get("doors/$c") as? JSONObject ?: throw Refused("No round has that code"); val to = d.getString("to")
        if (!to.startsWith("r")) throw Refused("That code is for a club day. Join it on your phone"); val rid = to.drop(1)
        try { now(mapOf("rounds/$rid/members/$uid" to c)) } catch (_: Refused) { throw Refused("That round has finished") }
        return Shared(rid, c, get("rounds/$rid") as? JSONObject ?: throw Refused("That round has finished"))
    }

    // Score for the player you are on the phone. The phone keeps the place; the watch only helps
    fun seat(s: Shared, pid: String): Round {
        val m = s.v.getJSONObject("meta"); val course = JSONObject(m.getString("course")); val c = JSONObject(m.getString("card")); val x = c.getJSONArray("idx")
        val r = Round(course.optString("id"), course.optString("name"), course.optString("st"), m.getString("date"), Course.card(c), (0 until x.length()).map { x.getInt(it) }); r.link = Link(s.rid, s.code, pid); merge(r, s.v)
        s.v.optJSONObject("players")?.optJSONObject(pid)?.let { p -> r.bag = Round.clubs(p.optString("bag")); if (p.has("dh")) r.extra = .45 + max(.0, p.getDouble("dh")) * .045 }
        r.hole = r.scores.indexOfFirst { it == null }.coerceAtLeast(0); return r
    }

    // Put a round that began on the watch online, so the phone can join it as this player
    fun host(r: Round, name: String): String {
        token(); val rid = java.lang.Long.toString(System.currentTimeMillis(), 36) + code(6).lowercase(); val c = code(6); val b = "rounds/$rid/"
        now(mapOf("doors/$c" to JSONObject().put("to", "r$rid").put("by", uid).put("t", System.currentTimeMillis()),
            b + "meta" to JSONObject().put("by", uid).put("code", c).put("course", JSONObject().put("id", r.courseId).put("name", r.course).put("st", r.state).toString().take(300)).put("card", r.cardJson().toString()).put("date", r.date).put("t", System.currentTimeMillis()),
            b + "members/$uid" to c, b + "players/p0" to JSONObject().put("name", name.take(40).ifEmpty { "Player 1" }).put("o", 0)))
        r.link = Link(rid, c, "p0"); r.idx.indices.forEach { score(r, it) }; r.swings.forEach { swing(r, it) }; return c
    }

    fun score(r: Round, k: Int) { val l = r.link ?: return; val u = HashMap<String, Any>(); r.scores[k]?.let { u["rounds/${l.rid}/scores/${l.pid}/h$k"] = it }; r.putts[k]?.let { u["rounds/${l.rid}/putts/${l.pid}/h$k"] = it }; if (u.isNotEmpty()) write(u) }
    fun swing(r: Round, s: Swing) { val l = r.link ?: return; write(mapOf("rounds/${l.rid}/swings/${l.pid}/s${s.t}" to JSONObject().put("t", s.t / 1000.0).put("lat", s.lat).put("lon", s.lon).put("peak", Math.round(s.peak * 10) / 10.0).also { o -> if (s.putt) o.put("putt", true); if (s.tempo > 0) o.put("tempo", s.tempo).put("bt", s.bt).put("dt", s.dt) })) }
    fun drop(r: Round, s: Swing) { val l = r.link ?: return; write(mapOf("rounds/${l.rid}/swings/${l.pid}/s${s.t}" to JSONObject.NULL)) }
    fun pull(r: Round): Boolean { val l = r.link ?: return false; return merge(r, get("rounds/${l.rid}") as? JSONObject ?: return false) }

    // A score still waiting to be sent from this watch wins over what came in
    fun merge(r: Round, v: JSONObject): Boolean {
        val l = r.link ?: return false; var ch = false; val all = v.optJSONObject("scores"); val mine = all?.optJSONObject(l.pid)
        for (k in r.idx.indices) { if (synchronized(out) { out.containsKey("rounds/${l.rid}/scores/${l.pid}/h$k") }) continue; val n = if (mine?.has("h$k") == true) mine.getInt("h$k") else null; if (r.scores[k] != n) { r.scores[k] = n; ch = true } }
        val pt = v.optJSONObject("putts")?.optJSONObject(l.pid); for (k in r.idx.indices) if (r.putts[k] == null && pt?.has("h$k") == true) { r.putts[k] = pt.getInt("h$k"); ch = true }
        val o = Shared(l.rid, l.code, v).people.filter { it.first != l.pid }.map { (pid, p) -> val s = all?.optJSONObject(pid); val got = r.par.withIndex().mapNotNull { (k, par) -> s?.optInt("h$k")?.takeIf { it > 0 }?.let { it to par } }; Other(p.getString("name"), got.sumOf { it.first }, got.sumOf { it.first - it.second }, got.size) }
        if (o != r.others) { r.others = o; ch = true }; return ch
    }

    companion object {
        private const val ABC = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; private val rnd = SecureRandom()
        fun code(n: Int) = (1..n).map { ABC[rnd.nextInt(ABC.length)] }.joinToString("")
        fun clean(c: String) = c.uppercase().filter { it in 'A'..'Z' || it in '0'..'9' }
    }
}
