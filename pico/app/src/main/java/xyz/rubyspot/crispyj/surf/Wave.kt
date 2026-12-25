package xyz.rubyspot.crispyj.surf

import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * The breaking waves, ported from the website's surf/wave.js (same shapes, timing and physics).
 *
 * Wave coordinates as on the website: x along the crest, z toward the beach (+z), y up. A wave's
 * cross-section comes from a table of shapes, from a soft swell through a steep green face, a
 * pitching lip, a barrel, a collapse and a bore of whitewater. Each column along the crest has its
 * own stage b (0..2): the wave breaks at its peak and peels both ways at [PEEL] m/s.
 */
object Wave {
    const val H = 3.0f // full face height, m
    const val C = 7.0f // wave speed toward the beach, m/s
    const val PEEL = 7.0f // how fast the break runs along the crest, m/s
    const val X_BACK = -34f
    const val X_FRONT = 34f
    const val BREAK_Z = 0f
    const val N = 112 // points along a cross-section
    private const val ROWS = 41 // stages, b = 0..2
    const val B_MAX = 2f

    private val BACK = listOf(-34f to 0f, -24f to 0.02f, -16f to 0.12f, -10f to 0.34f, -6f to 0.62f, -3f to 0.86f, -1.2f to 0.97f)
    private val FRONT = listOf(12f to -0.035f, 20f to -0.01f, 34f to 0f)
    private val KEYS: List<Pair<Float, List<Pair<Float, Float>>>> =
        listOf(
            0f to listOf(-34f to 0f, -22f to 0.01f, -14f to 0.07f, -8f to 0.25f, -4f to 0.45f, 0f to 0.55f, 4f to 0.45f, 8f to 0.25f, 14f to 0.06f, 22f to 0f, 34f to 0f),
            0.5f to BACK + listOf(0f to 1.0f, 0.8f to 0.9f, 1.4f to 0.66f, 2.0f to 0.38f, 2.9f to 0.16f, 4.3f to 0.04f, 6.5f to -0.02f) + FRONT,
            0.75f to BACK + listOf(0f to 1.06f, 1.1f to 1.1f, 2.1f to 1.02f, 2.7f to 0.86f, 2.6f to 0.76f, 2.0f to 0.78f, 1.3f to 0.7f, 0.95f to 0.5f, 1.05f to 0.28f, 1.7f to 0.1f, 3.2f to 0.02f, 6f to -0.03f) + FRONT,
            1.0f to BACK + listOf(0f to 1.05f, 1.5f to 1.12f, 3.2f to 0.98f, 4.5f to 0.6f, 5.1f to 0.16f, 5.0f to 0.04f, 4.5f to 0.18f, 3.8f to 0.5f, 2.8f to 0.74f, 1.7f to 0.78f, 0.9f to 0.56f, 0.85f to 0.3f, 1.4f to 0.1f, 2.8f to 0f, 4.2f to -0.05f, 6.5f to 0.02f, 9f to 0f) + FRONT,
            1.35f to BACK.take(5) + listOf(-4f to 0.66f, -1.5f to 0.8f, 0.5f to 0.86f, 2.2f to 0.82f, 4f to 0.6f, 5.8f to 0.36f, 7.6f to 0.14f, 9.5f to 0.03f) + FRONT,
            2.0f to listOf(-34f to 0f, -20f to 0f, -10f to 0.06f, -5f to 0.2f, -2f to 0.4f, 0f to 0.48f, 1.6f to 0.46f, 3.2f to 0.34f, 5f to 0.15f, 7.5f to 0.04f, 11f to 0f, 20f to -0.005f, 34f to 0f),
        )

    /** table[r][i*3 + 0..2] = (X ahead of the crest in m, height in wave heights, thinness). */
    val table: Array<FloatArray> = buildTable()

    private fun catmull(pts: List<Pair<Float, Float>>, per: Int): List<FloatArray> {
        val out = ArrayList<FloatArray>()
        for (i in 0 until pts.size - 1) {
            val p0 = pts[max(0, i - 1)]
            val p1 = pts[i]
            val p2 = pts[i + 1]
            val p3 = pts[min(pts.size - 1, i + 2)]
            for (s in 0 until per) {
                val t = s.toFloat() / per
                val t2 = t * t
                val t3 = t2 * t
                fun f(a: Float, b: Float, c: Float, d: Float) =
                    0.5f * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3)
                out.add(floatArrayOf(f(p0.first, p1.first, p2.first, p3.first), f(p0.second, p1.second, p2.second, p3.second)))
            }
        }
        out.add(floatArrayOf(pts.last().first, pts.last().second))
        return out
    }

    /** Resamples to N points, denser near the crest where the lip curls. */
    private fun resample(poly: List<FloatArray>): FloatArray {
        fun wgt(x: Float) = 1 + 3 * exp(-(((x - 1.5f) / 6f) * ((x - 1.5f) / 6f)))
        val acc = FloatArray(poly.size)
        for (i in 1 until poly.size) {
            val a = poly[i - 1]
            val b = poly[i]
            acc[i] = acc[i - 1] + hypot(b[0] - a[0], (b[1] - a[1]) * H) * wgt((a[0] + b[0]) / 2)
        }
        val total = acc.last()
        val out = FloatArray(N * 2)
        var j = 0
        for (i in 0 until N) {
            val s = i.toFloat() / (N - 1) * total
            while (j < acc.size - 2 && acc[j + 1] < s) j++
            val t = (s - acc[j]) / max(1e-6f, acc[j + 1] - acc[j])
            out[i * 2] = poly[j][0] + (poly[j + 1][0] - poly[j][0]) * t
            out[i * 2 + 1] = poly[j][1] + (poly[j + 1][1] - poly[j][1]) * t
        }
        return out
    }

    private fun thinness(row: FloatArray): FloatArray {
        val out = FloatArray(N)
        for (i in 0 until N) {
            val xi = row[i * 2]
            val yi = row[i * 2 + 1] * H
            if (xi < -4 || xi > 9) continue
            var best = 9f
            for (j in 0 until N) {
                if (abs(j - i) < 5) continue
                val d = hypot(row[j * 2] - xi, row[j * 2 + 1] * H - yi)
                if (d < best) best = d
            }
            out[i] = 1 - sstep(0.25f, 2.4f, best)
        }
        return out
    }

    private fun buildTable(): Array<FloatArray> {
        val keyRows = KEYS.map { it.first to resample(catmull(it.second, 10)) }
        return Array(ROWS) { r ->
            val b = r.toFloat() / (ROWS - 1) * B_MAX
            var k = 0
            while (k < keyRows.size - 2 && keyRows[k + 1].first < b) k++
            val a = keyRows[k]
            val c = keyRows[k + 1]
            var t = ((b - a.first) / (c.first - a.first)).coerceIn(0f, 1f)
            t = t * t * (3 - 2 * t)
            val row = FloatArray(N * 2) { a.second[it] + (c.second[it] - a.second[it]) * t }
            val thin = thinness(row)
            FloatArray(N * 3).also { o ->
                for (i in 0 until N) {
                    o[i * 3] = row[i * 2]
                    o[i * 3 + 1] = row[i * 2 + 1]
                    o[i * 3 + 2] = thin[i]
                }
            }
        }
    }

    fun sstep(e0: Float, e1: Float, x: Float): Float {
        val t = ((x - e0) / (e1 - e0)).coerceIn(0f, 1f)
        return t * t * (3 - 2 * t)
    }

    class W {
        var active = false
        var t0 = 0f
        var z0 = 0f
        var xPeak = 0f
        var tBreak = 0f
        var z = -999f
        var peel = 0f
        var pre = 0f
        var fade = 0f
        var h = H
        var broke = false
        var crashed = false
    }

    val waves = Array(3) { W() }

    fun stageAt(w: W, x: Float): Float {
        val ax = abs(x - w.xPeak)
        if (w.peel <= 0) return w.pre * (1 - 0.4f * sstep(0f, 90f, ax))
        val d = ax - w.peel
        if (d > 0) return 0.5f * (1 - 0.38f * sstep(0f, 90f, d))
        val q = -d
        return if (q < 7) 0.55f + 0.45f * q / 7 else if (q < 21) 1 + 0.35f * (q - 7) / 14 else min(B_MAX, 1.35f + 0.65f * (q - 21) / 30)
    }

    fun ampAt(w: W, x: Float, b: Float): Float {
        val ax = abs(x - w.xPeak)
        return w.fade * (1 - sstep(80f, 210f, ax)) * (if (b > 1.35f) 1 - 0.4f * (b - 1.35f) / 0.65f else 1f)
    }

    /** Fractional row of the table for stage b. */
    fun rowOf(b: Float): Float = (b / B_MAX * (ROWS - 1)).coerceIn(0f, (ROWS - 1).toFloat())

    private fun rowHeight(row: FloatArray, x: Float): Float {
        for (i in 0 until N - 1) {
            val xa = row[i * 3]
            val xb = row[(i + 1) * 3]
            if (x >= xa && x <= xb) {
                val k = (x - xa) / max(1e-6f, xb - xa)
                return row[i * 3 + 1] + (row[(i + 1) * 3 + 1] - row[i * 3 + 1]) * k
            }
        }
        return 0f
    }

    class Sample {
        var y = 0f
        var slope = 0f
        var b = 0f
        var amp = 0f
        var hFrac = 0f
    }

    private val sample = Sample()

    /** The face a board rides (the shape before it pitches: rows up to b = 0.5). */
    fun surfaceOn(w: W, x: Float, X: Float): Sample {
        val b = stageAt(w, x)
        val amp = ampAt(w, x, b)
        val k = 0.55f + 0.45f * amp
        val f = rowOf(min(b, 0.5f))
        val r0 = f.toInt()
        val t = f - r0
        val r1 = min(table.size - 1, r0 + 1)
        val xs = X / k
        fun hAt(xx: Float) = rowHeight(table[r0], xx) * (1 - t) + rowHeight(table[r1], xx) * t
        val y = hAt(xs) * w.h * amp
        val y2 = hAt(xs + 0.25f) * w.h * amp
        sample.y = y
        sample.slope = (y2 - y) / (0.25f * k)
        sample.b = b
        sample.amp = amp
        sample.hFrac = y / (if (w.h == 0f) 1f else w.h)
        return sample
    }

    // Small swell everywhere: direction (deg, 90 = toward the beach), wavelength, amplitude, steepness.
    private class Chop(deg: Float, l: Float, val a: Float, val st: Float) {
        val dx = cos(Math.toRadians(deg.toDouble())).toFloat()
        val dz = sin(Math.toRadians(deg.toDouble())).toFloat()
        val k = (2 * Math.PI / l).toFloat()
        val w = sqrt(9.81f * k)
    }

    private val CHOP =
        listOf(Chop(84f, 41f, 0.16f, 0.10f), Chop(104f, 23f, 0.10f, 0.12f), Chop(62f, 12f, 0.05f, 0.12f), Chop(128f, 6.5f, 0.025f, 0.10f), Chop(40f, 3.6f, 0.012f, 0.07f))

    fun chopY(x: Float, z: Float, t: Float): Float {
        var y = 0f
        for (c in CHOP) y += c.a * sin(c.k * (c.dx * x + c.dz * z) - c.w * t)
        return y
    }

    fun heightAt(x: Float, z: Float, t: Float): Float {
        var y = chopY(x, z, t)
        for (w in waves) {
            if (!w.active) continue
            val X = z - w.z
            if (X < X_BACK || X > X_FRONT) continue
            y += surfaceOn(w, x, X).y
        }
        return y
    }

    fun spawn(t: Float, xPeak: Float = 0f, lead: Float = 150f): W {
        val w = waves.firstOrNull { !it.active } ?: waves.maxBy { it.z }
        w.active = true
        w.t0 = t
        w.z0 = BREAK_Z - lead
        w.xPeak = xPeak
        w.h = H
        w.tBreak = t + lead / C
        w.z = w.z0
        w.peel = 0f
        w.pre = 0f
        w.fade = 0f
        w.broke = false
        return w
    }

    fun update(t: Float) {
        for (w in waves) {
            if (!w.active) continue
            w.z = w.z0 + C * (t - w.t0)
            w.peel = max(0f, PEEL * (t - w.tBreak))
            w.broke = t >= w.tBreak
            w.pre = 0.5f * sstep(BREAK_Z - 120, BREAK_Z, w.z)
            w.fade = sstep(w.z0, w.z0 + 45, w.z) * (1 - sstep(BREAK_Z + 105, BREAK_Z + 170, w.z))
            if (w.z > BREAK_Z + 175) w.active = false
        }
    }

    fun reset() = waves.forEach { it.active = false }
}
