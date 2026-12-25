package xyz.rubyspot.crispyj.surf

import android.util.Log
import com.pico.spatial.core.math.Vector3
import com.pico.spatial.tracking.hand.HandJoint
import com.pico.spatial.tracking.hand.HandPose
import com.pico.spatial.tracking.hand.HandTrackingProvider
import com.pico.spatial.tracking.hmd.HMDTrackingProvider
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.max
import kotlin.math.min
import xyz.rubyspot.crispyj.TAG

/**
 * Surfing with your hands, as on the website (surf/controls.js).
 *
 * Paddling: reach forward and pull each hand back past your hips, low, like a crawl stroke.
 * Riding: hold your arms out like wings and tilt them to lean (right hand lower leans right);
 * leaning your head adds to it; lowering both hands crouches.
 *
 * Positions are in the Stage's space. The direction the player faced at the start ([yaw0]) is
 * the board's forward, so pulls and leans are measured along it, whichever way the room faces.
 */
class SurfInput {
    var paddle = 0f // 0..~1.6
    var stroke = false
    var lean = 0f // -1.4..1.4
    var crouch = 0f
    var handsSeen = 0
    /** Head position (x, y, z) in the Stage. */
    val head = floatArrayOf(0f, 1.5f, 0f)
    private val headCenter = floatArrayOf(0f, 1.5f, 0f)
    private var centered = false

    /** Head yaw now and at the start (radians, 0 = facing -z, positive turns left). */
    var headYaw = 0f
        private set
    var yaw0 = 0f
        private set
    private var fwdX = 0f
    private var fwdZ = -1f

    private val hands = Array(2) { Hand() }
    private var handProvider: HandTrackingProvider? = null
    private var headProvider: HMDTrackingProvider? = null
    private var smoothLean = 0f
    private val strokeArm = FloatArray(2)

    /** Set by the game's autopilot (tests and the demo video). */
    var forcedPaddle: Float? = null
    var forcedLean: Float? = null
    var forcedCrouch: Float? = null

    private class Hand {
        var seen = false
        var lost = 9f
        val pos = FloatArray(3)
        val prev = FloatArray(3)
        val vel = FloatArray(3)
    }

    fun start() {
        runCatching { handProvider = HandTrackingProvider().also { Log.i(TAG, "hands: ${it.start()} ${it.supportState}") } }
            .onFailure { Log.w(TAG, "no hand tracking", it) }
        runCatching { headProvider = HMDTrackingProvider().also { Log.i(TAG, "head: ${it.start()}") } }
            .onFailure { Log.w(TAG, "no head tracking", it) }
    }

    fun stop() {
        runCatching { handProvider?.stop() }
        runCatching { headProvider?.stop() }
    }

    fun recenter() {
        centered = false
    }

    private fun palm(p: HandPose?): Vector3? {
        val joints: List<HandJoint> = p?.handJoints ?: return null
        if (joints.isEmpty()) return null
        val wrist = joints.firstOrNull { it.index == HandJoint.Index.WRIST }?.position
        val palm = joints.firstOrNull { it.index == HandJoint.Index.PALM }?.position
        return palm ?: wrist
    }

    fun update(dt: Float) {
        stroke = false
        runCatching { headProvider?.latestData?.hmdPose?.position }.getOrNull()?.let {
            if (it.x != 0f || it.y != 0f || it.z != 0f) {
                head[0] = it.x
                head[1] = it.y
                head[2] = it.z
            }
        }
        runCatching { headProvider?.latestData?.hmdPose?.rotation }.getOrNull()?.let { q ->
            if (q.w != 0f || q.x != 0f || q.y != 0f || q.z != 0f) {
                val f = q.rotateVector(Vector3(0f, 0f, -1f))
                if (abs(f.x) + abs(f.z) > 0.1f) headYaw = atan2(-f.x, -f.z)
            }
        }
        if (!centered) {
            head.copyInto(headCenter)
            yaw0 = headYaw
            fwdX = -kotlin.math.sin(yaw0)
            fwdZ = -kotlin.math.cos(yaw0)
            centered = true
        }
        val data = runCatching { handProvider?.latestData }.getOrNull()
        val poses = arrayOf(palm(data?.left), palm(data?.right))
        var tracked = 0
        for (i in 0..1) {
            val h = hands[i]
            val p = poses[i]
            if (p == null) {
                h.lost += dt
                if (h.lost > 0.3f) {
                    h.seen = false
                    h.vel.fill(0f)
                }
                continue
            }
            h.prev[0] = h.pos[0]
            h.prev[1] = h.pos[1]
            h.prev[2] = h.pos[2]
            h.pos[0] = p.x
            h.pos[1] = p.y
            h.pos[2] = p.z
            if (!h.seen) h.pos.copyInto(h.prev)
            h.seen = true
            h.lost = 0f
            if (dt > 0) for (k in 0..2) h.vel[k] = (h.pos[k] - h.prev[k]) / dt
            tracked++
        }
        handsSeen = tracked

        // Paddling: a hand down in the water (well below the eyes) pulling back toward the tail (+z).
        var power = 0f
        for (i in 0..1) {
            val h = hands[i]
            if (!h.seen) continue
            val below = head[1] - h.pos[1]
            val inWater = ((below - 0.28f) / 0.2f).coerceIn(0f, 1f)
            // Toward your back, along the way you faced at the start.
            val back = -(h.vel[0] * fwdX + h.vel[2] * fwdZ)
            val pull = max(0f, back - 0.35f) * inWater
            power += min(2.2f, pull) * 0.55f
            if (pull > 0.5f && strokeArm[i] <= 0) {
                stroke = true
                strokeArm[i] = 0.35f
            }
            strokeArm[i] -= dt
        }
        forcedPaddle?.let { power = it }
        paddle += (min(1.6f, power) - paddle) * min(1f, dt * 4)

        // Leaning: the tilt of the line between the hands, like wings.
        var l = 0f
        var c = 0f
        val L = hands[0]
        val R = hands[1]
        if (L.seen && R.seen) {
            // Across your shoulders: the start's right is (-fwdZ, fwdX).
            val dx = max(0.15f, abs((R.pos[0] - L.pos[0]) * -fwdZ + (R.pos[2] - L.pos[2]) * fwdX))
            val roll = atan2(L.pos[1] - R.pos[1], dx)
            l += roll / Math.toRadians(32.0).toFloat()
            val avg = (L.pos[1] + R.pos[1]) / 2
            c = ((head[1] - avg - 0.35f) / 0.3f).coerceIn(0f, 1f)
        } else if (L.seen || R.seen) {
            val h = if (L.seen) L else R
            val side = if (L.seen) -1f else 1f
            l += side * ((head[1] - 0.25f - h.pos[1]) / 0.3f).coerceIn(-1f, 1f) * 0.8f
        }
        if (centered) {
            val side = (head[0] - headCenter[0]) * -fwdZ + (head[2] - headCenter[2]) * fwdX
            l += (side / 0.14f).coerceIn(-1f, 1f) * 0.6f
        }
        forcedLean?.let { l = it }
        forcedCrouch?.let { c = it }
        l = l.coerceIn(-1.4f, 1.4f)
        smoothLean += (l - smoothLean) * min(1f, dt * 10)
        lean = if (forcedLean != null) l else smoothLean
        crouch = if (forcedCrouch != null) c else crouch + (c - crouch) * min(1f, dt * 6)
    }
}
