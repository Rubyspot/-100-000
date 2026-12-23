package xyz.rubyspot.crispyj

import android.util.Log
import com.pico.spatial.core.ecs.Entity
import com.pico.spatial.core.ecs.VideoPlayerComponent
import com.pico.spatial.core.ecs.resource.BlendingMode
import com.pico.spatial.core.ecs.resource.MaterialCullingMode
import com.pico.spatial.core.ecs.resource.MeshResource
import com.pico.spatial.core.ecs.resource.VideoMaterial
import com.pico.spatial.core.ecs.video.CypressMediaPlayer
import com.pico.spatial.core.ecs.video.CypressMediaPlayerCallback
import com.pico.spatial.core.ecs.video.CypressMediaPlayerErrorCode
import com.pico.spatial.core.ecs.video.VideoDimensionMode
import com.pico.spatial.core.math.Color4

/**
 * Ilia's 2:34 music video, 180 degrees, side by side (8000x4000 HEVC, 60 fps): the website's
 * lighter 8K copy, streamed through [SegmentedVideoServer] onto the inside of a half sphere around
 * the player, with black behind it. A small
 * button under the picture closes it; it also closes by itself at the end.
 */
class VideoDome {
    companion object {
        private const val RADIUS = 20f
    }

    private lateinit var root: Entity
    private lateinit var closeButton: Entity
    private var player: CypressMediaPlayer? = null
    private var server: SegmentedVideoServer? = null
    private var finished = false
    private var started = false

    fun build(): Entity {
        root = Entity().named("video").apply { enabled = false }
        // Black all round, so the room doesn't show behind the half sphere.
        root.addChild(model("videoBack", insideSphere(RADIUS + 1f, -180f, 180f, 24, 12), unlit(Color4(0f, 0f, 0f, 1f))))
        closeButton = Entity().named("videoClose").tappable(0.06f)
        closeButton.addChild(
            model("closeDisc", MeshResource.createPlane(0.09f, 0.09f, 0.045f), unlit(rgb(0xffffff, 0.85f), BlendingMode.TRANSPARENT))
        )
        closeButton.addChild(model("closeBar1", MeshResource.createPlane(0.05f, 0.008f, 0f), unlit(rgb(0x222222))).at(0f, 0f, 0.002f).turn(roll = 45f))
        closeButton.addChild(model("closeBar2", MeshResource.createPlane(0.05f, 0.008f, 0f), unlit(rgb(0x222222))).at(0f, 0f, 0.002f).turn(roll = -45f))
        root.addChild(closeButton)
        return root
    }

    fun start(eyeHeight: Float) {
        finished = false
        started = false
        root.at(0f, eyeHeight, 0f)
        // Under the picture, to the right, within reach (as on the website: 45 degrees right,
        // 0.4 m under the eyes).
        closeButton.at(0.28f, -0.45f, -0.35f).turn(pitch = -35f, yaw = -40f)
        val p = CypressMediaPlayer()
        player = p
        p.registerCypressMediaPlayerCallback(
            object : CypressMediaPlayerCallback {
                override fun onPrepared() {
                    Log.i(TAG, "video prepared ${p.getVideoWidth()}x${p.getVideoHeight()}, ${p.getDuration()} ms")
                    p.play()
                    started = true
                }

                override fun onStarted() = Unit

                override fun onPaused() = Unit

                override fun onStopped() = Unit

                override fun onCompleted() {
                    finished = true
                }

                override fun onSeekToCompleted() = Unit

                override fun onVideoSizeChanged(width: Int, height: Int) = Unit

                override fun onError(error: CypressMediaPlayerErrorCode) {
                    Log.e(TAG, "video error $error")
                    // Some backends report the end of the stream as an error.
                    if (started) finished = true
                }
            }
        )
        val source = server ?: SegmentedVideoServer.fromRaw(SpatialApp.instance, R.raw.video_light_8k).also { server = it }
        p.setDataSource(source.url)
        val screen = Entity().named("videoScreen")
        screen.components.set(
            VideoPlayerComponent(
                p,
                insideSphere(RADIUS, -90f, 90f),
                VideoMaterial(BlendingMode.OPAQUE, VideoDimensionMode.SIDE_BY_SIDE, MaterialCullingMode.NONE, Color4.BLACK),
            )
        )
        root.addChild(screen)
        root.enabled = true
        p.prepareAsync()
    }

    /** True once the video has ended (or was closed). */
    fun update(dt: Float): Boolean = finished

    fun handleTap(e: Entity): Boolean {
        if (e === closeButton && root.enabled) {
            finished = true
            return true
        }
        return false
    }

    fun stop() {
        player?.let {
            it.stop()
            it.close()
        }
        player = null
        root.findEntity("videoScreen")?.let {
            it.removeFromParent()
            it.destroy()
        }
        root.enabled = false
    }
}
