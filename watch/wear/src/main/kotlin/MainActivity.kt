package io.github.anokin90.golfatlas

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.wear.ambient.AmbientLifecycleObserver
import androidx.wear.compose.foundation.lazy.ScalingLazyColumn
import androidx.wear.compose.foundation.lazy.ScalingLazyListScope
import androidx.wear.compose.foundation.lazy.rememberScalingLazyListState
import androidx.wear.compose.foundation.pager.HorizontalPager
import androidx.wear.compose.foundation.pager.rememberPagerState
import androidx.wear.compose.material3.*
import io.github.anokin90.golfatlas.core.Card as GolfCard
import io.github.anokin90.golfatlas.core.Round
import io.github.anokin90.golfatlas.core.Row as CourseRow
import io.github.anokin90.golfatlas.core.Shared

val Flag = Color(0xFFFFD60A); val Sea = Color(0xFF0A7482); val Quiet = Color(0xFFB4BCBE)
private fun one(v: Double) = "%.1f".format(v)
private fun signed(v: Int) = if (v > 0) "+$v" else if (v < 0) "−${-v}" else "E"

class MainActivity : ComponentActivity() {
    private val ask = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { g -> if (g[Manifest.permission.ACCESS_FINE_LOCATION] == true) locate() else Model.note = "Allow precise location for Golf atlas in the watch’s settings to find courses" }

    override fun onCreate(b: Bundle?) {
        super.onCreate(b); lifecycle.addObserver(AmbientLifecycleObserver(this, object : AmbientLifecycleObserver.AmbientLifecycleCallback {})) // stays on the wrist, dimmed
        val d = intent.getStringExtra("demo"); if (d != null) Model.showcase(d)
        else ask.launch(listOfNotNull(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION, if (Build.VERSION.SDK_INT >= 33) Manifest.permission.POST_NOTIFICATIONS else null).toTypedArray())
        setContent { MaterialTheme(colorScheme = ColorScheme(primary = Flag, onPrimary = Color.Black, primaryContainer = Sea, onPrimaryContainer = Color.White)) { Main() } }
    }
    override fun onNewIntent(i: Intent) { super.onNewIntent(i); i.getStringExtra("demo")?.let(Model::showcase) }
    override fun onResume() { super.onResume(); if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED) locate(); Model.wake() }
    override fun onPause() { super.onPause(); if (Model.round == null) follow(false) }
    private fun locate() { if (Model.round == null) follow(true, 5000) else startForegroundService(Intent(this, PlayService::class.java)) }
}

private sealed interface At { data object Home : At; data class Pick(val r: CourseRow) : At; data object Join : At; data class Past(val r: Round) : At }

@Composable private fun Main() {
    var at by remember { mutableStateOf<At>(At.Home) }
    Box(Modifier.fillMaxSize().background(Color.Black)) {
        if (Model.round != null) { LaunchedEffect(Unit) { at = At.Home }; Play() } else when (val a = at) {
            At.Home -> Home { at = it }
            else -> SwipeToDismissBox(onDismissed = { at = At.Home }) { behind -> if (behind) Home {} else when (a) { is At.Pick -> Pick(a.r); is At.Past -> Page { past(a.r) }; else -> Join() } }
        }
    }
}

@Composable private fun Page(f: ScalingLazyListScope.() -> Unit) = ScalingLazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(horizontal = 12.dp, vertical = 30.dp), verticalArrangement = Arrangement.spacedBy(6.dp), horizontalAlignment = Alignment.CenterHorizontally, content = f)
@Composable private fun Small(t: String, c: Color = Quiet) = Text(t, color = c, fontSize = 13.sp, textAlign = TextAlign.Center)
@Composable private fun Big(t: String) = Text(t, fontSize = 17.sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center)
@Composable private fun Tap(t: String, sub: String? = null, strong: Boolean = false, f: () -> Unit) {
    val s: (@Composable RowScope.() -> Unit)? = sub?.let { { Text(it, maxLines = 1, overflow = TextOverflow.Ellipsis) } }
    if (strong) Button(f, Modifier.fillMaxWidth(), secondaryLabel = s) { Text(t, maxLines = 2) } else FilledTonalButton(f, Modifier.fillMaxWidth(), secondaryLabel = s) { Text(t, maxLines = 2, overflow = TextOverflow.Ellipsis) }
}

@Composable private fun Home(go: (At) -> Unit) = Page {
    item { Big("Golf atlas") }
    if (Model.note.isNotEmpty()) item { Small(Model.note) }
    Model.rows.forEach { r -> item(r.id) { Tap(r.name, Model.away(r) + if (r.mapped) "" else ", no map") { go(At.Pick(r)) } } }
    if (Model.online) item { Tap("Join with a code") { go(At.Join) } }
    if (Model.past.isNotEmpty()) item { Small("Finished") }
    Model.past.forEach { r -> item { Tap(r.course, "${r.gross} (${signed(r.toPar)}), ${r.thru} holes") { go(At.Past(r)) } } }
}

@Composable private fun Pick(r: CourseRow) {
    var cards by remember { mutableStateOf<List<GolfCard>>(emptyList()) }; LaunchedEffect(r.id) { Model.cards(r) { cards = it } }
    Page { item { Big(r.name) }; if (cards.isEmpty()) item { CircularProgressIndicator() }; cards.forEach { c -> item { Tap(if (cards.size > 1) c.name else "Start round", "${c.par.size} holes, par ${c.par.sum()}", cards.size == 1) { Model.begin(r, c) } } } }
}

@Composable private fun Join() {
    var code by remember { mutableStateOf("") }; var found by remember { mutableStateOf<Shared?>(null) }; var err by remember { mutableStateOf("") }; var busy by remember { mutableStateOf(false) }
    val bad = { e: String -> err = e; busy = false }; val find = { if (!busy && code.isNotBlank()) { busy = true; err = ""; Model.open(code, { found = it; busy = false }, bad) } }
    Page {
        val s = found
        if (s != null) { item { Big("Who are you?") }; s.people.forEach { (pid, p) -> item { Tap(p.optString("name")) { if (!busy) { busy = true; Model.sit(s, pid, bad) } } } } }
        else {
            item { Small("Type the code from your phone’s live round") }
            item { BasicTextField(code, { code = it.take(9) }, Modifier.fillMaxWidth().background(Color(0xFF24292A), RoundedCornerShape(14.dp)).padding(12.dp).semantics { contentDescription = "Round code" }, textStyle = TextStyle(Color.White, 22.sp, FontWeight.Bold, textAlign = TextAlign.Center), singleLine = true, cursorBrush = SolidColor(Flag), keyboardOptions = KeyboardOptions(KeyboardCapitalization.Characters, autoCorrectEnabled = false, imeAction = ImeAction.Done), keyboardActions = KeyboardActions(onDone = { find() })) }
            item { Tap(if (busy) "Looking…" else "Join", strong = true) { find() } }
        }
        if (err.isNotEmpty()) item { Small(err, Color(0xFFFFB074)) }
    }
}

// The way a round started on the watch reaches the phone
private fun ScalingLazyListScope.phone(r: Round) {
    val l = r.link
    if (l != null) { item { Small("Code for your phone") }; item { Text(l.code.take(3) + " " + l.code.drop(3), fontSize = 24.sp, fontWeight = FontWeight.Bold) }; item { Small("On the phone: Friends, then Join a round") } }
    else if (Model.online) item { var t by remember { mutableStateOf("Send to phone") }; Tap(t) { if (t != "Sending…") { t = "Sending…"; Model.sendToPhone(r) { t = it } } } }
    else item { Small("Sending to your phone needs live scoring switched on in the web app") }
}
private fun ScalingLazyListScope.past(r: Round) { Model.tick; item { Big(r.course) }; item { Text("${r.gross}, ${signed(r.toPar)}", fontSize = 26.sp, fontWeight = FontWeight.Bold) }; phone(r) }

@Composable private fun Play() {
    val p = rememberPagerState(Model.page) { 3 }; LaunchedEffect(Model.page) { if (p.currentPage != Model.page) p.animateScrollToPage(Model.page) }; LaunchedEffect(p.settledPage) { Model.page = p.settledPage }
    HorizontalPagerScaffold(p) { HorizontalPager(p) { i -> Model.tick; val r = Model.round; if (r != null) when (i) { 0 -> Distances(r); 1 -> Score(r); else -> More(r) } } }
}

@Composable private fun Distances(r: Round) = Column(Modifier.fillMaxSize().padding(horizontal = 20.dp, vertical = 14.dp), Arrangement.SpaceBetween, Alignment.CenterHorizontally) {
    val y = Model.yards; Text("Hole ${r.label(r.hole)}, par ${r.par[r.hole]}", fontSize = 15.sp, fontWeight = FontWeight.SemiBold); val club = y?.let { r.club(it.middle) }
    if (y != null) Column(horizontalAlignment = Alignment.CenterHorizontally) {
        val on = Model.onGreen; if (on) Small("On the green") else if (y.back != null) Side("Back", y.back); Text("${y.middle}", Modifier.semantics { contentDescription = "${y.middle} metres to the middle" }, color = Flag, fontSize = 60.sp, lineHeight = 62.sp, fontWeight = FontWeight.ExtraBold); if (on) Small("to the middle") else if (y.front != null) Side("Front", y.front); if (club != null) Text(club, fontSize = 15.sp, maxLines = 1)
    } else Small(if (r.green() == null || Model.course == null) "No map for this hole" else if (Model.here == null) "Finding you…" else "You’re not near this hole")
    val d = Model.lastShot; val n = r.shots(Model.course).size
    CompactButton({ Model.page = 1 }, colors = ButtonDefaults.filledTonalButtonColors()) { val k = r.fill(Model.course); Text(if (k != null && r.scores[r.hole] == null) "Score ${k.s}?" else if (d != null) "Last shot $d m" else if (n > 0) "$n ${if (n == 1) "shot" else "shots"} felt" else r.scores[r.hole]?.let { "Score $it" } ?: "Score", maxLines = 1) }
}
@Composable private fun Side(n: String, v: Int) = Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) { Text(n, color = Quiet, fontSize = 17.sp); Text("$v", fontSize = 17.sp, fontWeight = FontWeight.Bold) }

@Composable private fun Score(r: Round) {
    val c = Model.course; val g = r.fill(c); val s = r.scores[r.hole]; val par = r.par[r.hole]; val v = s ?: g?.s; val u = r.putts[r.hole]; val n = r.shots(c).size
    // Starts at the very top, so the score, the putts and Save all show at once on a round face
    ScalingLazyColumn(Modifier.fillMaxSize(), rememberScalingLazyListState(0), PaddingValues(start = 12.dp, end = 12.dp, top = 12.dp, bottom = 44.dp), verticalArrangement = Arrangement.spacedBy(3.dp), horizontalAlignment = Alignment.CenterHorizontally, autoCentering = null) {
        item { Row(verticalAlignment = Alignment.CenterVertically) { Turn("‹", "Previous hole", r.hole > 0) { Model.turn(-1) }; Text("Hole ${r.label(r.hole)}, par $par", fontSize = 15.sp, fontWeight = FontWeight.Bold); Turn("›", "Next hole", r.hole + 1 < r.idx.size) { Model.turn(1) } } }
        item { Row(Modifier.fillMaxWidth(), Arrangement.SpaceEvenly, Alignment.CenterVertically) { Step("−", "One less") { Model.setScore((v ?: par + 1) - 1) }; Text(if (v == null) "–" else if (v < 0) "P" else if (s == null) "$v?" else "$v", fontSize = 40.sp, fontWeight = FontWeight.ExtraBold, color = if (v == null) Quiet else if (s == null) Flag else Color.White); Step("+", "One more") { Model.setScore((v ?: par - 1) + 1) } } }
        item { Small("Putts") }
        item { Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(4.dp)) { for (k in 0..4) { val on = u == k; val maybe = u == null && g?.u == k; Box(Modifier.weight(1f).height(34.dp).clip(RoundedCornerShape(10.dp)).background(if (on) Flag else Color(0xFF2C3233)).then(if (maybe) Modifier.border(2.dp, Flag, RoundedCornerShape(10.dp)) else Modifier).clickable { Model.setPutts(k) }, Alignment.Center) { Text(if (maybe) "$k?" else "$k", color = if (on) Color.Black else if (maybe) Flag else Color.White, fontWeight = FontWeight.Bold) } } } }
        if (v != null) item { val last = r.hole + 1 >= r.idx.size; if (!last || g != null) Button({ Model.next(); if (!last) Model.page = 0 }, Modifier.fillMaxWidth(.8f).height(42.dp)) { Text(if (s == null) (if (last) "Save $v" else "Save $v, next hole") else if (last) "Save" else "Next hole", Modifier.fillMaxWidth(), textAlign = TextAlign.Center, maxLines = 1) } }
        if (Model.feel) { item { Small("Shots felt") }; item { Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) { Turn("−", "Take the last shot away", n > 0) { Model.dropShot() }; Text("$n", fontSize = 22.sp, fontWeight = FontWeight.Bold); Turn("+", "Add a shot from here", Model.here != null) { Model.addShot() } } } }
    }
}
@Composable private fun Step(t: String, say: String, f: () -> Unit) = Box(Modifier.size(46.dp).clip(CircleShape).background(Sea).clickable(onClick = f).semantics { contentDescription = say }, Alignment.Center) { Text(t, fontSize = 28.sp, fontWeight = FontWeight.Bold) }
@Composable private fun Turn(t: String, say: String, on: Boolean, f: () -> Unit) = Box(Modifier.size(40.dp).clip(CircleShape).clickable(on, onClick = f).semantics { contentDescription = say }, Alignment.Center) { Text(t, fontSize = 26.sp, color = if (on) Color.White else Color(0xFF555B5C)) }

@Composable private fun More(r: Round) {
    var sure by remember { mutableStateOf(false) }; val a = Model.taught
    Page {
        item { Text("${r.gross}, ${signed(r.toPar)}", fontSize = 24.sp, fontWeight = FontWeight.Bold) }; item { Small("after ${r.thru} ${if (r.thru == 1) "hole" else "holes"}") }
        r.others.forEach { o -> item { Row(Modifier.fillMaxWidth().padding(horizontal = 10.dp), Arrangement.SpaceBetween) { Text(o.name); Text("${signed(o.toPar)} (${o.thru})", fontWeight = FontWeight.Bold) } } }
        phone(r)
        item { SwitchButton(Model.feel, { Model.feel(it) }, Modifier.fillMaxWidth()) { Text("Feel my swings") } }
        if (a != null) { item { Big("Swing ${a.size + 1} of 3") }; item { Small("Make your normal swing. A buzz means it was felt") }; item { Tap("Stop") { Model.taught = null } } } else if (Model.feel) item { Tap("Teach it my swing") { Model.teach() } }
        val open = r.toCheck(Model.course); if (open.isNotEmpty()) item { Small("Filled in for you. Tap to check") }; open.forEach { k -> item { val g = r.fill(Model.course, k); Tap("Hole ${r.label(k)}: ${g?.s}, ${g?.u} ${if (g?.u == 1) "putt" else "putts"}") { Model.go(k); Model.page = 1 } } }
        Model.tempo?.let { (t, b, d) -> item { Small("Your tempo is ${one(t)} to 1. Back ${"%.2f".format(b)} s, down ${"%.2f".format(d)} s") } }
        item { if (sure) Tap(if (open.isEmpty()) "Yes, finish" else "Save them and finish", strong = true) { Model.finish() } else Tap("Finish round") { sure = true } }
    }
}
