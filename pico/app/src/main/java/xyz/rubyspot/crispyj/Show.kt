package xyz.rubyspot.crispyj

import android.util.Log
import com.pico.spatial.core.ecs.ChannelAudioComponent
import com.pico.spatial.core.ecs.Entity
import com.pico.spatial.core.ecs.PortalComponent
import com.pico.spatial.core.ecs.PortalCrossableComponent
import com.pico.spatial.core.ecs.PortalWorldComponent
import com.pico.spatial.core.ecs.SceneUpdateContext
import com.pico.spatial.core.ecs.System
import com.pico.spatial.core.ecs.audio.AudioPlayerController
import com.pico.spatial.core.ecs.resource.AudioResource
import com.pico.spatial.core.ecs.resource.MaterialCullingMode
import com.pico.spatial.core.ecs.resource.MeshResource
import com.pico.spatial.core.ecs.resource.PortalMaterial
import com.pico.spatial.core.math.Vector3
import kotlin.math.PI
import kotlin.math.atan2
import kotlin.math.sin
import kotlin.math.sqrt
import xyz.rubyspot.crispyj.surf.SurfGame

/**
 * The opening, as on rubyspot.xyz:
 * 1. In the player's room (passthrough) a portal opens and "Seagulls Love Too" starts.
 * 2. A $100 bill flutters down from the ceiling.
 * 3. A seagull flies out of the portal, takes the bill and turns back through it.
 * 4. The portal grows over the player and the island room takes the place of the real one; the
 *    player glides 2.4 m into it toward Jane, who turns from sing to surf to heart.
 * 5. A play button comes up beside her: the 180 music video ([VideoDome]).
 *
 * Stage coordinates: origin on the floor where the app started, y up, -z straight ahead.
 */
object Show {
    // ----- tuning (metres, seconds, degrees) -----
    private const val EYE = 1.5f
    private val PORTAL_AT = Vector3(0f, 1.3f, -1.05f)
    private const val PORTAL_R = 0.55f
    private val BILL_FROM = Vector3(0.22f, 2.5f, -0.75f)
    private val BILL_HOVER = Vector3(0.22f, 1.15f, -0.75f)
    private const val BILL_FALL_SEC = 4f
    private const val GULL_SIZE = 0.68f
    /** Added to the gull's heading: the model's nose is assumed to point along +z. */
    private const val GULL_YAW_OFFSET = 0f
    private const val FLY_DIST = 2.4f
    private const val FLY_SPEED = 0.3f
    private const val POSE_HOLD = 3f
    private const val FLOOR = 0.07f

    // Room scan landmarks in the scan's own (x, z), from main.js; upright they are (x, 0, -z).
    private val ENTRANCE = floatArrayOf(2.25f, 0.2f)
    private val TARGET = floatArrayOf(-0.47f, -3.0f)
    private const val TARGET_STOP = 1.4f
    private val JANE_SPOT = floatArrayOf(-0.68f, -1.93f)

    // ----- state -----
    private enum class Phase { LOADING, BILL, GULL_OUT, GULL_BACK, ENTER, FLY, POSES, READY, VIDEO, AFTER, SURF }

    private var phase = Phase.LOADING
    private var t = 0f // seconds in the current phase
    private var clock = 0f

    lateinit var root: Entity
        private set

    private lateinit var portal: Entity
    private lateinit var world: Entity // the island side; a portal world until the player is in
    private lateinit var scan: Entity // the room scan and everything placed in its coordinates
    private lateinit var bill: Entity
    private lateinit var gull: Entity
    private lateinit var playButton: Entity
    private lateinit var surfButton: Entity
    private val poses = ArrayList<Entity>()
    private var pose = 0
    private var song: AudioPlayerController? = null
    private val video = VideoDome()

    // Flight, in the scan's upright x, z.
    private val dir: FloatArray
    private val arrival: FloatArray
    private val start: FloatArray
    private val alignYaw: Float

    init {
        val dx = TARGET[0] - ENTRANCE[0]
        val dz = TARGET[1] - ENTRANCE[1]
        val len = sqrt(dx * dx + dz * dz)
        val fx = dx / len
        val fz = dz / len
        arrival = floatArrayOf(TARGET[0] - fx * TARGET_STOP, TARGET[1] - fz * TARGET_STOP)
        start = floatArrayOf(arrival[0] - fx * FLY_DIST, arrival[1] - fz * FLY_DIST)
        dir = floatArrayOf(fx, -fz) // upright
        // Turn about y that takes the flight direction to straight ahead (-z).
        alignYaw = Math.toDegrees(PI - atan2(dir[0], dir[1]).toDouble()).toFloat()
    }

    /** Builds the scene. Runs on the main thread from the SpatialView's initial block. */
    fun build(): Entity {
        root = Entity().named("show")

        // ----- the island side (seen only through the portal at first) -----
        world = Entity().named("world")
        world.components.set(PortalWorldComponent())
        val align = Entity().named("align").turn(yaw = alignYaw)
        world.addChild(align)
        scan = Entity().named("scan")
        align.addChild(scan)

        runCatching { scan.addChild(splat("room", "world/room.spz").at(0f, FLOOR, 0f)) }
            .onFailure { Log.e(TAG, "room splat", it) }
        // Dark floor under the scan (Ilia, Nov 18: "just cover floor underneath").
        scan.addChild(
            model("underfloor", MeshResource.createPlane(5.3f, 12.98f, 0f), unlit(rgb(0x22170c)))
                .at(-0.76f, -0.005f, -0.26f)
                .turn(pitch = -90f)
        )
        // Ilia's 360 render all round, horizon at eye height, turned with the room.
        runCatching {
            align.addChild(
                model("outside", insideSphere(60f, -180f, 180f), unlitTexture("world/outside.jpg", MaterialCullingMode.NONE))
                    .at(0f, EYE, 0f)
            )
        }.onFailure { Log.e(TAG, "outside", it) }

        // Jane at her spot, turned toward the end of the flight.
        val spotX = JANE_SPOT[0]
        val spotZ = -JANE_SPOT[1]
        val faceYaw = Math.toDegrees(atan2(arrival[0] - spotX, -arrival[1] - spotZ).toDouble()).toFloat()
        val jane = Entity().named("jane").at(spotX, 0f, spotZ).turn(yaw = faceYaw)
        scan.addChild(jane)
        for (name in listOf("sing", "surf", "heart")) {
            runCatching { splat(name, "jane/$name.spz") }
                .onSuccess {
                    it.enabled = poses.isEmpty()
                    jane.addChild(it)
                    poses.add(it)
                }
                .onFailure { Log.e(TAG, "jane $name", it) }
        }
        placeScanAt(start)

        // The gull lives on the island side and may cross into the room.
        gull =
            runCatching { loadModel("models/seagull.glb") }
                .getOrElse {
                    Log.e(TAG, "gull", it)
                    Entity()
                }
                .named("gull")
                .scaled(GULL_SIZE)
        gull.components.set(PortalCrossableComponent())
        gull.at(0.3f, 1.5f, -4f)
        gull.loopAnimation("fly")
        world.addChild(gull)

        // ----- the portal in the player's room -----
        portal =
            model("portal", MeshResource.createPlane(2 * PORTAL_R, 2 * PORTAL_R, PORTAL_R), PortalMaterial())
                .at(PORTAL_AT.x, PORTAL_AT.y, PORTAL_AT.z)
                .scaled(0.001f)
        portal.components.set(PortalComponent(targetEntity = world, allowEntityCrossing = true))
        // A warm rim so the portal reads as a door of light.
        val rim =
            model("rim", MeshResource.createTorus(PORTAL_R, 0.012f), unlit(rgb(0xffc61a)))
                .turn(pitch = 90f)
        portal.addChild(rim)

        // ----- the bill -----
        bill =
            runCatching { loadModel("models/bill.glb") }
                .getOrElse {
                    Log.e(TAG, "bill", it)
                    model("bill", MeshResource.createPlane(0.156f, 0.066f, 0f), unlit(rgb(0x9fc79a)))
                }
                .named("bill")
        bill.enabled = false

        // ----- the play button -----
        playButton = Entity().named("play").tappable(0.12f)
        playButton.addChild(
            model("playDisc", MeshResource.createPlane(0.2f, 0.2f, 0.1f), unlit(rgb(0xffc61a)))
        )
        playButton.addChild(
            model("playTri", playTriangle(0.08f), unlit(rgb(0xff4fa3))).at(0.006f, 0f, 0.004f)
        )
        playButton.enabled = false

        // After the video: a little surfboard to tap for the surf game.
        surfButton = Entity().named("surfToy").tappable(0.14f)
        surfButton.addChild(
            model("surfToyDeck", MeshResource.createBox(com.pico.spatial.core.ecs.resource.BoxOption(Vector3(0.07f, 0.012f, 0.26f)).setCornerRadius(0.006f)), unlit(rgb(0xff4fa3)))
                .turn(pitch = 70f, roll = 20f)
        )
        surfButton.addChild(
            model("surfToyStripe", MeshResource.createBox(Vector3(0.072f, 0.014f, 0.012f), 0f), unlit(rgb(0xffd23f)))
                .turn(pitch = 70f, roll = 20f)
        )
        surfButton.enabled = false
        SurfGame.onExit = { endSurf() }

        root.addChild(world)
        root.addChild(portal)
        root.addChild(bill)
        root.addChild(playButton)
        root.addChild(surfButton)
        root.addChild(video.build())
        root.addChild(SurfGame.build())

        // Music in the room until the video.
        song =
            runCatching {
                root.components.set(ChannelAudioComponent(0.55f))
                root.playAudio(AudioResource.load("song", "audio/seagulls-love-too.mp3")).apply {
                    setLoop(true)
                }
            }
                .onFailure { Log.e(TAG, "song", it) }
                .getOrNull()

        go(Phase.BILL)
        return root
    }

    /** Taps from the SpatialView. */
    fun onTap(target: Entity?) {
        var e = target
        while (e != null) {
            if (e === playButton && playButton.enabled) {
                startVideo()
                return
            }
            if (e === surfButton && surfButton.enabled) {
                startSurf()
                return
            }
            if (SurfGame.onTap(e)) return
            if (video.handleTap(e)) return
            e = e.getParent()
        }
    }

    private fun go(next: Phase) {
        Log.i(TAG, "phase $phase -> $next")
        phase = next
        t = 0f
    }

    /** Puts the scan so that its upright point (x, z) is under the player. */
    private fun placeScanAt(p: FloatArray) {
        scan.at(-p[0], 0f, p[1])
    }

    fun update(dt: Float) {
        if (!::root.isInitialized) return
        t += dt
        clock += dt
        when (phase) {
            Phase.LOADING -> Unit
            Phase.BILL -> {
                val open = smooth(t / 1.5f)
                portal.scaled(0.001f + open)
                bill.enabled = true
                val k = smooth(t / BILL_FALL_SEC)
                // Flutter: side sway and a rocking tilt that settle as it slows.
                val sway = (1 - k) * 0.12f * sin(clock * 3.1f)
                bill.pos = lerp(BILL_FROM, BILL_HOVER, k) + Vector3(sway, 0f, 0.4f * sway)
                bill.turn(pitch = 70f * (1 - k) * sin(clock * 3.1f + 1f), yaw = 30f * clock, roll = 25f * sin(clock * 2.3f))
                if (t > BILL_FALL_SEC - 1.2f) go(Phase.GULL_OUT)
            }
            Phase.GULL_OUT -> {
                hoverBill()
                // Out through the portal, swooping down onto the bill.
                val a = Vector3(0.3f, 1.5f, -4f)
                val c = Vector3(-0.1f, 1.45f, -0.6f)
                val k = smooth(t / 2.6f)
                flyGull(bezier(a, c, BILL_HOVER + Vector3(0f, 0.08f, 0f), k))
                if (k >= 1f) {
                    // Take the bill.
                    bill.removeFromParent()
                    gull.addChild(bill.at(0f, -0.04f / GULL_SIZE, 0.18f / GULL_SIZE).scaled(1f / GULL_SIZE))
                    go(Phase.GULL_BACK)
                }
            }
            Phase.GULL_BACK -> {
                // Tight U-turn to the player's right, then back in through the portal.
                val a = BILL_HOVER + Vector3(0f, 0.08f, 0f)
                val c = Vector3(0.75f, 1.35f, -0.1f)
                val b = Vector3(0.2f, 1.45f, -4f)
                val k = smooth(t / 2.8f)
                flyGull(bezier(a, c, b, k))
                if (k >= 1f) go(Phase.ENTER)
            }
            Phase.ENTER -> {
                // The portal swells over the player and comes to them.
                val k = smooth(t / 2.2f)
                portal.scaled(1f + 5f * k)
                portal.pos = lerp(PORTAL_AT, Vector3(0f, EYE, 0.1f), k)
                if (k >= 1f) {
                    // Inside: the island is the world now.
                    world.components.remove(PortalWorldComponent::class.java)
                    portal.enabled = false
                    gull.enabled = false
                    go(Phase.FLY)
                }
            }
            Phase.FLY -> {
                val k = smooth(t / (FLY_DIST / FLY_SPEED))
                placeScanAt(
                    floatArrayOf(lerp(start[0], arrival[0], k), lerp(start[1], arrival[1], k))
                )
                if (k >= 1f) go(Phase.POSES)
            }
            Phase.POSES -> {
                // sing -> surf -> heart, POSE_HOLD seconds each, with a little pop.
                val want = (t / POSE_HOLD).toInt().coerceAtMost(poses.size - 1)
                if (want != pose && poses.isNotEmpty()) {
                    poses[pose].enabled = false
                    pose = want
                    poses[pose].enabled = true
                }
                val pop = 1f + 0.04f * sin(((t % POSE_HOLD) / 0.35f).coerceAtMost(1f) * PI.toFloat())
                if (poses.isNotEmpty()) poses[pose].scaled(pop)
                if (pose >= poses.size - 1) {
                    showPlayButton()
                    go(Phase.READY)
                }
            }
            Phase.READY -> {
                val bob = 0.012f * sin(clock * 2f)
                playButton.pos = Vector3(0.28f, EYE - 0.2f + bob, -0.62f)
                playButton.scaled(smooth(t / 0.5f))
            }
            Phase.VIDEO -> {
                if (video.update(dt)) endVideo()
            }
            Phase.AFTER -> {
                playButton.pos = Vector3(0.28f, EYE - 0.2f + 0.012f * sin(clock * 2f), -0.62f)
                surfButton.pos = Vector3(0.5f, EYE - 0.25f + 0.012f * sin(clock * 2f + 1f), -0.55f)
                surfButton.turn(yaw = 20f * sin(clock * 0.8f))
            }
            Phase.SURF -> SurfGame.update(dt)
        }
    }

    private fun hoverBill() {
        bill.pos = BILL_HOVER + Vector3(0.02f * sin(clock * 1.7f), 0.015f * sin(clock * 2.3f), 0f)
        bill.turn(pitch = 8f * sin(clock * 1.3f), yaw = 30f * clock, roll = 6f * sin(clock))
    }

    private var lastGull = Vector3(0f, 0f, 0f)

    private fun flyGull(p: Vector3) {
        val v = p - lastGull
        if (v.length() > 1e-4f) {
            val yaw = Math.toDegrees(atan2(v.x, v.z).toDouble()).toFloat() + GULL_YAW_OFFSET
            gull.turn(yaw = yaw, roll = (-v.x * 60f / (v.length() + 1e-4f)).coerceIn(-35f, 35f))
        }
        gull.pos = p
        lastGull = p
    }

    private fun showPlayButton() {
        playButton.enabled = true
        playButton.scaled(0.001f)
    }

    private fun startVideo() {
        Log.i(TAG, "play")
        playButton.enabled = false
        song?.pause()
        world.enabled = false
        video.start(eyeHeight = EYE)
        go(Phase.VIDEO)
    }

    private fun endVideo() {
        video.stop()
        world.enabled = true
        song?.resume()
        playButton.enabled = true
        surfButton.enabled = true
        go(Phase.AFTER)
    }

    private fun startSurf() {
        Log.i(TAG, "surf")
        playButton.enabled = false
        surfButton.enabled = false
        world.enabled = false
        song?.pause()
        SurfGame.start()
        go(Phase.SURF)
    }

    private fun endSurf() {
        world.enabled = true
        song?.resume()
        playButton.enabled = true
        surfButton.enabled = true
        go(Phase.AFTER)
    }
}

/** Calls [Show.update] every frame. */
class ShowSystem : System() {
    override fun update(context: SceneUpdateContext) {
        Show.update(context.deltaTime.coerceIn(0f, 0.1f))
    }
}

