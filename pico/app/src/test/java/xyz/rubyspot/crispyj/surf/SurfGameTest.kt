package xyz.rubyspot.crispyj.surf

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Plays a whole session with the autopilot, with no scene: three waves caught and ridden. */
class SurfGameTest {
    @Test
    fun autopilotPlaysThreeWaves() {
        val log = ArrayList<String>()
        SurfGame.headless = true
        SurfGame.logger = { log.add(it) }
        SurfGame.start()
        val dt = 1f / 72f
        var t = 0f
        while (t < 240f && SurfGame.ridesDone < 3) {
            SurfGame.update(dt)
            t += dt
            if (SurfGame.ridesDone == 0 && (Math.round(t * 72) % 36 == 0)) println("t=${"%.1f".format(t)} " + SurfGame.trace)
        }
        // Let the last fade finish.
        repeat(200) { SurfGame.update(dt) }
        println(log.joinToString("\n"))
        println(SurfGame.summary)
        assertEquals(3, SurfGame.ridesDone)
        assertTrue("caught every wave", log.count { it.startsWith("caught") } >= 3)
        assertTrue("some money", SurfGame.totalCash > 5000)
    }

    @Test
    fun noHandsStillCatchesAWave() {
        val log = ArrayList<String>()
        SurfGame.headless = true
        SurfGame.headlessAutopilot = false
        SurfGame.logger = { log.add(it) }
        SurfGame.start()
        var t = 0f
        while (t < 40f && log.none { it.startsWith("caught") }) {
            SurfGame.update(1f / 72f)
            t += 1f / 72f
        }
        SurfGame.headlessAutopilot = true
        println(log.joinToString("\n"))
        assertTrue("assist turned on", log.contains("assist on"))
        assertTrue("caught a wave without hands", log.any { it.startsWith("caught") })
    }

    @Test
    fun waveFaceIsSteepBeforeItBreaks() {
        Wave.reset()
        val w = Wave.spawn(0f, 0f, 70f)
        // Just before it reaches the reef.
        Wave.update(9.5f)
        val s = Wave.surfaceOn(w, 11f, 1.0f)
        println("z=${w.z} b=${s.b} y=${s.y} slope=${s.slope}")
        assertTrue(s.y > 1.0f)
        assertTrue(s.slope < -0.3f)
    }
}
