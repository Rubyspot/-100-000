package xyz.rubyspot.crispyj.surf

import android.util.Log
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.pico.spatial.core.ecs.ChannelAudioComponent
import com.pico.spatial.core.ecs.Entity
import com.pico.spatial.core.ecs.audio.AudioPlayerController
import com.pico.spatial.core.ecs.resource.AudioResource
import com.pico.spatial.core.ecs.resource.BlendingMode
import com.pico.spatial.core.ecs.resource.BoxOption
import com.pico.spatial.core.ecs.resource.MaterialCullingMode
import com.pico.spatial.core.ecs.resource.MeshResource
import com.pico.spatial.core.ecs.resource.UnlitMaterial
import com.pico.spatial.core.math.Color4
import com.pico.spatial.core.math.Vector3
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin
import kotlin.math.sqrt
import kotlin.random.Random
import xyz.rubyspot.crispyj.TAG
import xyz.rubyspot.crispyj.at
import xyz.rubyspot.crispyj.insideSphere
import xyz.rubyspot.crispyj.loadModel
import xyz.rubyspot.crispyj.model
import xyz.rubyspot.crispyj.named
import xyz.rubyspot.crispyj.pos
import xyz.rubyspot.crispyj.rgb
import xyz.rubyspot.crispyj.scaled
import xyz.rubyspot.crispyj.splat
import xyz.rubyspot.crispyj.tappable
import xyz.rubyspot.crispyj.turn
import xyz.rubyspot.crispyj.unlit

/** What the HUD panel shows (Compose state). */
object SurfHud {
    var total by mutableStateOf(0)
    var rideCash by mutableStateOf(0)
    var ridesLeft by mutableStateOf(3)
    var title by mutableStateOf("")
    var subtitle by mutableStateOf("")
    var jane by mutableStateOf("")
    var meter by mutableStateOf<Float?>(null)
    var balance by mutableFloatStateOf(0f)
    var riding by mutableStateOf(false)
    var results by mutableStateOf(false)
}

/**
 * Surf with Jane, ported from the website's surf/game.js: three waves at a sunset reef break,
 * paddle to catch one, pop up, then lean with your arms to ride the face, pick up $100 bills, snap
 * off the top and get barreled. The goal is $100,000.
 *
 * Physics run in wave coordinates (x along the crest, z toward the beach). The player never moves:
 * the whole sea is placed around their head every frame ([outer] and [inner]), turned by the
 * board's heading, as the website's camera rig is.
 */
object SurfGame {
    const val GOAL = 100000
    private const val RIDES = 3
    private const val PEAK_X = 0f
    private val LINEUP = floatArrayOf(11f, Wave.BREAK_Z - 2.5f)
    private val RAFT = floatArrayOf(8f, Wave.BREAK_Z + 5.5f)
    private const val G = 9.81f
    private const val EYE_PRONE = 0.36f
    private const val EYE_STAND = 1.5f

    private val LINES =
        mapOf(
            "hello" to listOf("Hey! Welcome to my break!", "Lie on your board. I'll call the waves."),
            "coming" to listOf("Here comes one, look behind you!", "Set coming! Get ready to paddle!", "This one's yours, get ready!"),
            "paddle" to listOf("Paddle, paddle, PADDLE!", "Dig in! Arms back, fast!"),
            "caught" to listOf("Yes! You got it!", "Go right! Go right!", "Look at you!"),
            "missed" to listOf("So close! Next one's yours.", "Paddle earlier, and harder!", "It slipped under you. Again!"),
            "wiped" to listOf("Ouch! Shake it off!", "That was a beating, you good?", "Everybody eats it. Again!"),
            "done" to listOf("What a ride!", "You're a natural!", "Crispy!"),
            "barrel" to listOf("You got BARRELED!"),
            "won" to listOf("A hundred thousand, it happened with ease!"),
            "lost" to listOf("Not bad for a beginner!"),
        )

    private enum class S { INTRO, LINEUP, PADDLE, POPUP, RIDE, KICK, WIPE, FADING, RESULTS }

    private var state = S.INTRO
    private var since = 0f
    private var elapsed = 0f
    private var running = false
    var onExit: (() -> Unit)? = null

    // Player.
    private var px = 0f
    private var pz = 0f
    private var py = 0f
    private var v = 0f
    private var phi = (Math.PI / 2).toFloat()
    private var wave: Wave.W? = null
    private var X = 0f
    private var wobble = 0f
    private var tilt = 0f
    private var carve = 0f
    private var minPhi = 0f
    private var prevHigh = false
    private var eye = EYE_PRONE
    private var eyeTarget = EYE_PRONE

    // Session.
    private var rides = 0
    private var total = 0f
    private var rideCash = 0f
    private var combo = 0
    private var barrel = 0f
    private var barrelSaid = false
    private var nextWaveAt = 3f
    private var waveSaid: Wave.W? = null
    private var lastSay = -99f
    private var wipeRoll = 0f
    private var fadeV = 0f
    private var fadeGoal = 0f
    private var fadeSpeed = 1f
    private var fadeDone: (() -> Unit)? = null
    private var calibrated = false
    private val calib = floatArrayOf(0f, 1.5f, 0f)
    /** The way the player faced at the start (radians): the board's forward. */
    private var calibYaw = 0f
    /** No hands seen for a while: the game paddles for you and your head steers. */
    private var assist = false
    private var noHands = 0f
    private var autopilot = false

    // Scene.
    lateinit var root: Entity
        private set
    private lateinit var outer: Entity
    private lateinit var inner: Entity
    private val visuals = SurfVisuals()
    private val input = SurfInput()
    private lateinit var board: Entity
    private lateinit var raft: Entity
    private lateinit var fade: Entity
    private lateinit var fadeMat: UnlitMaterial
    private lateinit var again: Entity
    private lateinit var back: Entity
    var hud: Entity? = null
    private val bills = ArrayList<Bill>()
    private var music: AudioPlayerController? = null

    private class Bill(val e: Entity, var x: Float = 0f, var ahead: Float = 0f, var got: Boolean = false, var gone: Float = 0f, var ph: Float = 0f, var y: Float = 0f, var z: Float = 0f, var missed: Boolean = false)

    fun build(): Entity {
        root = Entity().named("surf")
        root.enabled = false
        outer = Entity().named("surfOuter")
        inner = Entity().named("surfInner")
        outer.addChild(inner)
        root.addChild(outer)
        inner.addChild(visuals.build())

        // Your board: Crispy J pink with a yellow stripe.
        board = Entity().named("board")
        board.addChild(model("deck", MeshResource.createBox(BoxOption(Vector3(0.52f, 0.065f, 1.95f)).setCornerRadius(0.03f)), unlit(rgb(0xff4fa3))))
        board.addChild(model("stripe", MeshResource.createBox(Vector3(0.53f, 0.068f, 0.06f), 0f), unlit(rgb(0xffd23f))).at(0f, 0f, -0.35f))
        inner.addChild(board)

        // Jane on her pink float, where she calls the waves.
        raft = Entity().named("raft")
        raft.addChild(model("float", MeshResource.createCylinder(0.25f, 1.0f), unlit(rgb(0xff7cc0))))
        runCatching { raft.addChild(splat("janeSurf", "jane/surf.spz").at(0f, 0.12f, 0f)) }.onFailure { Log.e(TAG, "jane surf", it) }
        inner.addChild(raft)

        // $100 bills down the line.
        val proto = runCatching { loadModel("models/bill.glb") }.getOrNull()
        repeat(18) { i ->
            val e = (proto?.clone() ?: model("bill$i", MeshResource.createPlane(0.156f, 0.066f, 0f), unlit(rgb(0x9fc79a)))).named("surfBill$i")
            e.scaled(2.2f)
            e.enabled = false
            inner.addChild(e)
            bills.add(Bill(e, ph = i * 1.3f))
        }

        // A tint over the eyes for fades and under the water.
        fadeMat = UnlitMaterial.create(BlendingMode.TRANSPARENT).apply {
            setBaseColor(Color4(0.16f, 0.06f, 0.19f, 1f))
            setCullingMode(MaterialCullingMode.NONE)
            setDepthTest(false)
            setOpacity(0f)
        }
        fade = model("surfFade", insideSphere(0.35f, -180f, 180f, 16, 8), fadeMat)
        root.addChild(fade)

        // Buttons beside you: yellow ring = again, pink = back to the island.
        again = button("again", 0xffd23f)
        back = button("back", 0xff4fa3)
        root.addChild(again)
        root.addChild(back)
        return root
    }

    private fun button(name: String, color: Int): Entity {
        val e = Entity().named(name).tappable(0.08f)
        e.addChild(model("${name}Disc", MeshResource.createPlane(0.12f, 0.12f, 0.06f), unlit(rgb(color))))
        e.addChild(model("${name}Ring", MeshResource.createTorus(0.075f, 0.008f), unlit(rgb(0xffffff))).turn(pitch = 90f))
        return e
    }

    /** Tests: run the game's rules and physics with no scene, steered by the autopilot. */
    var headless = false
    var headlessAutopilot = true

    fun start() {
        if (headless) {
            autopilot = headlessAutopilot
            assist = false
            noHands = 0f
            input.forcedPaddle = null
            Wave.reset()
            elapsed = 0f
            rides = 0
            total = 0f
            calibrated = true
            toLineup(first = true)
            state = S.INTRO
            since = 0f
            running = true
            return
        }
        autopilot = runCatching {
            val c = Class.forName("android.os.SystemProperties")
            c.getMethod("get", String::class.java, String::class.java).invoke(null, "debug.crispyj.autopilot", "0") as String == "1"
        }.getOrDefault(false)
        input.start()
        Wave.reset()
        elapsed = 0f
        rides = 0
        total = 0f
        calibrated = false
        assist = false
        noHands = 0f
        input.forcedPaddle = null
        toLineup(first = true)
        state = S.INTRO
        since = 0f
        SurfHud.results = false
        message("SURF WITH JANE", "Lie on your board. A wave is coming")
        root.enabled = true
        running = true
        music =
            runCatching {
                root.components.set(ChannelAudioComponent(0.45f))
                root.playAudio(AudioResource.load("surfMusic", "audio/on-my-own.mp3")).apply { setLoop(true) }
            }.getOrNull()
        Log.i(TAG, "surf start, autopilot=$autopilot")
    }

    fun stop() {
        running = false
        input.stop()
        music?.stop()
        music = null
        root.enabled = false
        Wave.reset()
    }

    fun onTap(e: Entity): Boolean {
        if (!running) return false
        if (e === back) {
            stop()
            onExit?.invoke()
            return true
        }
        if (e === again && state == S.RESULTS) {
            fadeTo(1f, 0.4f) {
                start()
                fadeTo(0f, 0.6f)
            }
            return true
        }
        return false
    }

    var logger: ((String) -> Unit)? = null

    private fun log(m: String) {
        logger?.invoke(m) ?: runCatching { Log.i(TAG, "surf: $m") }
    }

    private fun message(t: String, s: String = "") {
        SurfHud.title = t
        SurfHud.subtitle = s
    }

    private fun say(key: String) {
        val l = LINES[key] ?: return
        SurfHud.jane = l[Random.nextInt(l.size)]
        lastSay = elapsed
    }

    private fun toLineup(first: Boolean = false) {
        px = LINEUP[0]
        pz = LINEUP[1]
        v = 0f
        phi = (Math.PI / 2).toFloat()
        wave = null
        wobble = 0f
        tilt = 0f
        carve = 0f
        X = 0f
        rideCash = 0f
        combo = 0
        barrel = 0f
        barrelSaid = false
        eyeTarget = EYE_PRONE
        state = S.LINEUP
        since = elapsed
        waveSaid = null
        bills.forEach {
            it.e.enabled = false
            it.got = true
        }
        nextWaveAt = elapsed + if (first) 3f else 2.5f
        message("")
    }

    private fun incoming(): Wave.W? {
        var best: Wave.W? = null
        for (w in Wave.waves) if (w.active && w.z < pz + 0.5f && (best == null || w.z > best.z)) best = w
        return best
    }

    private fun waterPush(s: Wave.Sample) = Wave.C * 0.86f * s.hFrac.coerceIn(0f, 1.1f)

    private fun ride(dt: Float): Wave.Sample {
        val w = wave!!
        val s = Wave.surfaceOn(w, px, X)
        val slope = s.slope
        val down = -slope
        val crouch = input.crouch
        val wob = 0.32f + 0.5f * ((s.hFrac - 0.8f) * 3).coerceIn(0f, 1f) + 0.25f * (v / 12).coerceIn(0f, 1f)
        wobble += -wobble * 1.8f * dt + (Random.nextFloat() * 2 - 1) * wob * (1 - 0.45f * crouch) * sqrt(dt) * 1.1f
        tilt = input.lean + wobble
        val turn = tilt.coerceIn(-1.25f, 1.25f) * 1.55f * (v / 6).coerceIn(0.35f, 1.15f)
        if (state == S.RIDE) phi = (phi + turn * dt).coerceIn(-1.25f, 1.55f)
        carve = abs(turn)
        val sinP = sin(phi)
        val cosP = cos(phi)
        val a = G * (down / sqrt(1 + slope * slope)) * sinP * 0.92f + crouch * 0.55f - (0.019f + (1 - crouch) * 0.005f) * v * v - 0.15f - carve * 0.35f
        v = (v + a * dt).coerceIn(0f, 15.5f)
        X += (v * sinP + waterPush(s) - Wave.C) * dt
        px += v * cosP * dt
        pz = w.z + X
        // The sample is shared; take what we need before anything else samples.
        return s
    }

    private fun endRide(ok: Boolean, reason: String = "") {
        if (ok) rideCash += Math.round(rideCash * 0.1f)
        total += rideCash
        rides++
        if (ok) {
            message("RIDE COMPLETE", "${money(rideCash)} this wave")
            log("ride complete ${Math.round(rideCash)}")
            say("done")
            state = S.KICK
        } else {
            message("WIPEOUT!", reason)
            log("wipeout: $reason")
            say("wiped")
            state = S.WIPE
            wipeRoll = (if (Random.nextBoolean()) -1 else 1) * (1.5f + Random.nextFloat())
        }
        since = elapsed
    }

    private fun finishOrNext() {
        if (rides >= RIDES) {
            state = S.RESULTS
            since = elapsed
            val won = total >= GOAL
            message(money(total), if (won) "You made \$100,000!" else "Goal ${money(GOAL.toFloat())}. Tap the yellow ring to go again")
            say(if (won) "won" else "lost")
            SurfHud.results = true
        } else toLineup()
    }

    private fun layoutBills(w: Wave.W, x0: Float) {
        var x = x0 + 16
        bills.forEachIndexed { i, b ->
            b.x = x
            b.ahead = 2.6f + 1.5f * sin(i * 0.7f + 0.6f)
            b.got = false
            b.gone = 0f
            b.missed = false
            b.e.enabled = true
            x += 6.5f + if (i % 4 == 3) 7 else 0
        }
    }

    fun money(v: Float): String = "$" + String.format("%,d", Math.round(v))

    private fun fadeTo(target: Float, sec: Float, done: (() -> Unit)? = null) {
        fadeGoal = target
        fadeSpeed = 1 / max(0.05f, sec)
        fadeDone = done
    }

    private fun ease(t: Float): Float {
        val u = t.coerceIn(0f, 1f)
        return u * u * (3 - 2 * u)
    }

    private fun runAutopilot() {
        val w = incoming()
        input.forcedPaddle = if (state == S.PADDLE || (state == S.LINEUP && w != null && pz - w.z < 14)) 1.3f else null
        if (state == S.RIDE && wave != null) {
            val h = Wave.surfaceOn(wave!!, px, X).hFrac
            val want = if (h < 0.45f) -0.6f else if (h > 0.75f) 0.7f else 0f
            // Head down the face when the curl catches up (the website rider fell there near the end).
            val aim = 0.35f + max(0f, 1.3f - X) * 0.7f
            input.forcedLean = (want - wobble + (aim - phi) * 0.8f).coerceIn(-1f, 1f)
            input.forcedCrouch = 0.6f
        } else {
            input.forcedLean = null
            input.forcedCrouch = null
        }
    }

    /**
     * Hands-free play (controllers in hand, or tracking lost): after 4 s without hands the game
     * paddles for you when a wave comes, and leaning your head steers.
     */
    private fun runAssist(dt: Float) {
        noHands = if (input.handsSeen == 0) noHands + dt else 0f
        val was = assist
        assist = noHands > 4f || (assist && input.handsSeen == 0)
        if (assist && !was) {
            SurfHud.jane = "No hands? I'll paddle for you. Lean your head to steer!"
            log("assist on")
        }
        if (!assist) {
            input.forcedPaddle = null
            return
        }
        val w = incoming()
        input.forcedPaddle = if (state == S.PADDLE || (state == S.LINEUP && w != null && pz - w.z < 14)) 1.3f else null
    }

    fun update(dt: Float) {
        if (!running) return
        elapsed += dt
        val t = elapsed
        if (autopilot) runAutopilot() else runAssist(dt)
        input.update(dt)
        if (!calibrated && t > 0.3f) {
            // Where your head is at the start becomes the rider's eyes.
            calib[0] = input.head[0]
            calib[1] = input.head[1]
            calib[2] = input.head[2]
            calibYaw = input.headYaw
            calibrated = true
            input.recenter()
            placeButtons()
        }

        // One wave at a time, on a rhythm.
        if ((state == S.LINEUP || state == S.INTRO) && t >= nextWaveAt && Wave.waves.none { it.active && it.z < pz - 3 }) {
            Wave.spawn(t, PEAK_X, 70f)
            nextWaveAt = Float.MAX_VALUE
        }
        Wave.update(t)

        val w = incoming()
        when (state) {
            S.INTRO, S.LINEUP, S.PADDLE -> {
                if (state == S.INTRO) {
                    if (t - lastSay > 9) say("hello")
                    if (t - since > 9) {
                        state = S.LINEUP
                        since = t
                    }
                }
                phi = (Math.PI / 2).toFloat()
                val thrust = input.paddle * 2.5f
                v = max(0f, v + (thrust - v * 0.85f) * dt)
                var push = 0f
                var xx = 99f
                var s: Wave.Sample? = null
                var hFrac = 0f
                var slope = 0f
                var b = 0f
                if (w != null) {
                    xx = pz - w.z
                    if (xx > -34 && xx < 34) {
                        s = Wave.surfaceOn(w, px, xx)
                        hFrac = s.hFrac
                        slope = s.slope
                        b = s.b
                        if (slope < 0 && xx > 0) v += G * -slope * 0.12f * dt
                        push = waterPush(s) * 0.65f
                    }
                }
                pz += (v + push) * dt
                if (w == null || xx > 40) pz += (LINEUP[1] - pz) * min(1f, dt * 0.25f)
                if (w != null && w !== waveSaid && xx < 34 && xx > 0) {
                    waveSaid = w
                    say("coming")
                }
                if (w != null && xx < 16 && xx > 0.3f) {
                    if (state != S.PADDLE) {
                        state = S.PADDLE
                        since = t
                        message("PADDLE!", "Pull your arms back, low and fast")
                        say("paddle")
                    }
                    val rel = (v + push) / Wave.C
                    SurfHud.meter = if (s != null && hFrac > 0.12f) (rel / 0.8f).coerceIn(0f, 1f) else (v / 3.2f).coerceIn(0f, 1f) * 0.6f
                    if (s != null && xx < 6 && hFrac > 0.25f && rel > 0.8f && b < 0.98f) {
                        wave = w
                        X = xx
                        v = max(v + push, 7.2f)
                        state = S.POPUP
                        since = t
                        SurfHud.meter = null
                        message("STAND UP!")
                        log("caught at x=$px")
                        say("caught")
                        layoutBills(w, px)
                    }
                    if (s != null && b > 1.0f && xx < 7) {
                        // The whitewater got you before you got going.
                        message("WASHED", "Paddle sooner, sit a little further out")
                        state = S.LINEUP
                        since = t
                        nextWaveAt = t + 3f
                    }
                } else if (state == S.PADDLE && w != null && xx <= 0.3f) {
                    state = S.LINEUP
                    since = t
                    SurfHud.meter = null
                    message("MISSED IT", "Paddle sooner, and harder")
                    log("missed")
                    say("missed")
                    nextWaveAt = t + 2.5f
                } else if (state == S.PADDLE && w == null) {
                    state = S.LINEUP
                    nextWaveAt = t + 2
                }
                if (state == S.LINEUP && w == null && nextWaveAt == Float.MAX_VALUE) nextWaveAt = t + 2
            }
            S.POPUP -> {
                val k = ease((t - since) / 0.85f)
                eyeTarget = EYE_PRONE + (EYE_STAND - EYE_PRONE) * k
                phi = (Math.PI / 2).toFloat() + (0.55f - (Math.PI / 2).toFloat()) * k
                ride(dt)
                if (t - since > 0.85f) {
                    state = S.RIDE
                    since = t
                    message("GO RIGHT!", "Tilt your arms like wings to lean")
                }
            }
            S.RIDE -> {
                val s = ride(dt)
                val hFrac = s.hFrac
                eyeTarget = EYE_STAND - 0.32f * input.crouch
                val ww = wave!!
                val b = Wave.stageAt(ww, px)
                if (hFrac > 0.12f) rideCash += dt * 700 * (v / 8)
                // Tube time: just ahead of the curl, under the lip.
                if (b > 0.6f && b < 1.0f && X > 0.8f) {
                    barrel += dt
                    rideCash += dt * 9000
                    if (!barrelSaid && barrel > 0.4f) {
                        barrelSaid = true
                        message("BARREL!", "Stay in, stay low")
                        say("barrel")
                    }
                }
                // A snap off the top.
                val high = hFrac > 0.7f
                if (high) minPhi = min(minPhi, phi)
                if (prevHigh && !high && minPhi < -0.15f && phi > 0.25f) {
                    val bonus = 4000 + Math.round(v * 200)
                    rideCash += bonus
                    message("SNAP!", "+" + money(bonus.toFloat()))
                }
                if (!high) minPhi = phi
                prevHigh = high
                // Bills.
                for (bl in bills) {
                    if (bl.got || !bl.e.enabled) continue
                    if (abs(bl.x - px) < 1.0f && abs(bl.z - pz) < 1.25f && abs(bl.y - (py + 0.9f)) < 1.4f) {
                        bl.got = true
                        combo = min(5, combo + 1)
                        rideCash += 1000f * combo
                        message("+" + money(1000f * combo), if (combo > 1) "x$combo combo" else "")
                    } else if (!bl.missed && bl.x < px - 2f) {
                        bl.missed = true
                        combo = 0
                    }
                }
                when {
                    // The wave runs out of push near the end of the line; reaching that far counts as a ride.
                    ww.z > Wave.BREAK_Z + 95 || px > PEAK_X + 140 -> endRide(true)
                    abs(tilt) > 1.38f -> endRide(false, "Lost your balance")
                    b >= 1.0f && X < 6 -> endRide(false, "The whitewater got you")
                    b > 0.9f && X < 0.9f -> endRide(false, "The lip landed on you")
                    X < 0.15f -> endRide(false, "Pulled over the falls")
                    v < 1.6f && t - since > 2 -> endRide(false, "Lost the wave")
                }
            }
            S.KICK -> {
                v *= exp(-dt * 0.8f)
                pz += sin(phi) * v * dt * 0.3f
                px += cos(phi) * v * dt
                if (t - since > 3) {
                    state = S.FADING
                    fadeTo(1f, 0.5f) {
                        finishOrNext()
                        fadeTo(0f, 0.6f)
                    }
                }
            }
            S.WIPE -> {
                if (t - since > 2.6f) {
                    state = S.FADING
                    fadeTo(1f, 0.4f) {
                        finishOrNext()
                        fadeTo(0f, 0.7f)
                    }
                }
            }
            S.RESULTS -> v *= exp(-dt)
            S.FADING -> Unit
        }

        // Fade.
        if (fadeV != fadeGoal) {
            fadeV = if (fadeGoal > fadeV) min(fadeGoal, fadeV + dt * fadeSpeed) else max(fadeGoal, fadeV - dt * fadeSpeed)
            if (fadeV == fadeGoal) fadeDone?.let {
                fadeDone = null
                it()
            }
        }

        if (headless) py = Wave.heightAt(px, pz, t) else place(dt, t)
        hudState()
    }

    /** For tests: the session so far. */
    val summary: String
        get() = "state=$state rides=$rides total=${Math.round(total)} x=${"%.1f".format(px)} v=${"%.1f".format(v)}"

    val totalCash: Int
        get() = Math.round(total)

    val trace: String
        get() = wave?.let { "X=${"%.2f".format(X)} wz=${"%.1f".format(it.z)} b=${"%.2f".format(Wave.stageAt(it, px))} phi=${"%.2f".format(phi)} v=${"%.1f".format(v)} px=${"%.1f".format(px)} st=$state" } ?: "st=$state"

    val ridesDone: Int
        get() = rides

    /** Puts the sea, the board, Jane and the bills around the player's head. */
    private fun place(dt: Float, t: Float) {
        val prone = state == S.INTRO || state == S.LINEUP || state == S.PADDLE
        py = Wave.heightAt(px, pz, t)
        eye += (eyeTarget - eye) * min(1f, dt * if (state == S.POPUP) 12f else 3f)
        var eyeY = py + eye + if (prone) 0.02f else 0f
        var under = 0f
        if (state == S.WIPE) {
            val k = ease((t - since) / 0.7f)
            eyeY = py + eye - k * (eye + 1.1f)
            under = 0.55f * ease((t - since - 0.35f) / 0.5f)
        }
        // The board's heading (the website's holder): phi 0 runs along +x, 90 deg to the beach.
        val yaw = atan2(-cos(phi), -sin(phi))
        val yawDeg = Math.toDegrees(yaw.toDouble()).toFloat()
        outer.pos = Vector3(calib[0], calib[1] - eyeY, calib[2])
        outer.turn(yaw = Math.toDegrees(calibYaw.toDouble()).toFloat() - yawDeg, roll = if (state == S.WIPE) wipeRoll * 30f * ease((t - since) / 0.9f) else 0f)
        inner.pos = Vector3(-px, 0f, -pz)
        visuals.update(px, pz, t)

        // Board under you: lying on it, then standing over it.
        val lz = if (prone) -0.42f else 0.05f
        val lean = if (state == S.RIDE || state == S.POPUP) tilt.coerceIn(-1.3f, 1.3f) * 0.3f else 0f
        board.pos = Vector3(px + lz * sin(yaw), py + 0.07f, pz + lz * cos(yaw))
        board.turn(yaw = yawDeg, roll = Math.toDegrees(-lean.toDouble()).toFloat())
        board.enabled = state != S.WIPE || t - since < 0.3f

        // The float bobs where it's moored.
        val ry = Wave.heightAt(RAFT[0], RAFT[1], t)
        raft.pos = Vector3(RAFT[0], ry - 0.05f, RAFT[1])
        raft.turn(pitch = 3f * sin(t * 0.9f), yaw = -149f, roll = 3.4f * sin(t * 0.7f + 1))

        // Bills ride the face.
        val ww = wave
        for (b in bills) {
            if (!b.e.enabled || ww == null) continue
            if (b.got) b.gone += dt
            if (b.got && b.gone > 0.45f) {
                b.e.enabled = false
                continue
            }
            val s = Wave.surfaceOn(ww, b.x, b.ahead)
            b.z = ww.z + b.ahead
            b.y = s.y + 0.95f + 0.08f * sin(t * 2 + b.ph) + b.gone * 3
            b.e.pos = Vector3(b.x, b.y, b.z)
            b.e.turn(pitch = 11f * sin(t * 1.5f + b.ph), yaw = Math.toDegrees((t * 1.2f + b.ph).toDouble()).toFloat(), roll = 14f)
            b.e.scaled(2.2f * if (b.got) max(0.01f, 1 - b.gone / 0.45f) * (1 + b.gone * 2) else 1f)
        }

        // Tint: the fade, or the sea over your head.
        fade.pos = Vector3(calib[0], calib[1], calib[2])
        val tint = max(fadeV, under)
        if (state == S.WIPE) fadeMat.setBaseColor(Color4(0.04f, 0.23f, 0.29f, 1f)) else fadeMat.setBaseColor(Color4(0.16f, 0.06f, 0.19f, 1f))
        fadeMat.setOpacity(tint)
        fade.enabled = tint > 0.001f
    }

    /** A point [right] m to the right, [up] m up and [ahead] m ahead of the start pose. */
    private fun fromHead(right: Float, up: Float, ahead: Float): Vector3 {
        val s = sin(calibYaw)
        val c = cos(calibYaw)
        // Forward is (-s, 0, -c), right is (c, 0, -s).
        return Vector3(calib[0] + right * c - ahead * s, calib[1] + up, calib[2] - right * s - ahead * c)
    }

    private fun placeButtons() {
        val yawDeg = Math.toDegrees(calibYaw.toDouble()).toFloat()
        // In reach, low on the right (again) and further right (back).
        again.pos = fromHead(0.12f, -0.42f, 0.45f)
        again.turn(pitch = -40f, yaw = yawDeg)
        back.pos = fromHead(0.42f, -0.38f, 0.3f)
        back.turn(pitch = -35f, yaw = yawDeg - 45f)
        hud?.let {
            it.pos = fromHead(0f, 0.05f, 1.4f)
            it.turn(yaw = yawDeg)
        }
    }

    private fun hudState() {
        SurfHud.total = Math.round(total + if (state == S.RIDE || state == S.POPUP) rideCash else 0f)
        SurfHud.rideCash = if (state == S.RIDE || state == S.POPUP || state == S.KICK) Math.round(rideCash) else 0
        SurfHud.ridesLeft = RIDES - rides
        SurfHud.riding = state == S.RIDE
        SurfHud.balance = tilt
        if (!headless) again.enabled = state == S.RESULTS
        if (state != S.PADDLE) SurfHud.meter = null
    }
}
