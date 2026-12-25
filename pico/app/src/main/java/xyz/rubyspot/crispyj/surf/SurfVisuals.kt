package xyz.rubyspot.crispyj.surf

import com.pico.spatial.core.ecs.Entity
import com.pico.spatial.core.ecs.resource.BlendingMode
import com.pico.spatial.core.ecs.resource.MaterialCullingMode
import com.pico.spatial.core.ecs.resource.MeshModel
import com.pico.spatial.core.ecs.resource.MeshResource
import com.pico.spatial.core.ecs.resource.UnlitMaterial
import com.pico.spatial.core.math.Color4
import com.pico.spatial.core.math.Vector3
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sqrt
import xyz.rubyspot.crispyj.model
import xyz.rubyspot.crispyj.named

/** sRGB 0..1 to linear. */
private fun lin(c: Float) = c.coerceIn(0f, 1f).pow(2.2f)

private class Rgb(r: Float, g: Float, b: Float) {
    val r = lin(r)
    val g = lin(g)
    val b = lin(b)
}

/** Vertex colours need a material that shows them: unlit, white, both sides. */
fun vertexColorMaterial(): UnlitMaterial =
    UnlitMaterial.create(BlendingMode.OPAQUE).apply {
        setBaseColor(Color4(1f, 1f, 1f, 1f))
        setCullingMode(MaterialCullingMode.NONE)
    }

/**
 * The sunset sea: a sky dome, a wide flat sea that follows the player, and a mesh per wave rebuilt
 * every frame from [Wave]'s table and shaded per vertex (deep water, the green face, light through
 * the thin lip, foam, and the sunset on the water at grazing angles), in the look of /surf/.
 */
class SurfVisuals {
    companion object {
        const val COLS = 121 // columns along the crest, 1 m apart
        const val SEA_Y = -0.06f
        private val DEEP = Rgb(0.03f, 0.22f, 0.32f)
        private val FACE = Rgb(0.07f, 0.48f, 0.52f)
        private val GLOW = Rgb(0.42f, 0.9f, 0.62f)
        private val FOAM = Rgb(0.96f, 0.97f, 0.98f)
        private val SUNSET = Rgb(1.0f, 0.62f, 0.48f)
        private val HAZE = Rgb(0.98f, 0.7f, 0.62f)
        private val SKY_TOP = Rgb(0.28f, 0.2f, 0.48f)
        private val SKY_MID = Rgb(0.92f, 0.46f, 0.5f)
        private val SKY_LOW = Rgb(1.0f, 0.74f, 0.46f)
    }

    lateinit var root: Entity
    private val meshes = ArrayList<DynamicMesh>()
    private val waveEntities = ArrayList<Entity>()
    private lateinit var sea: Entity
    private lateinit var sky: Entity

    fun build(): Entity {
        root = Entity().named("surfVisuals")
        sky = model("surfSky", skyDome(900f), vertexColorMaterial())
        root.addChild(sky)
        sea = model("surfSea", seaDisk(), vertexColorMaterial())
        root.addChild(sea)
        repeat(2) {
            val m = DynamicMesh(COLS, Wave.N, "wave$it", Vector3(0f, 2f, 0f), Vector3(400f, 6f, 400f))
            meshes.add(m)
            val e = model("wave$it", m.mesh, vertexColorMaterial())
            e.enabled = false
            waveEntities.add(e)
            root.addChild(e)
        }
        return root
    }

    /** Rebuilds the visible waves around the player (wave coordinates). */
    fun update(px: Float, pz: Float, t: Float) {
        sky.tfAt(px, 0f, pz)
        sea.tfAt(Math.round(px / 2f) * 2f, SEA_Y, Math.round(pz / 2f) * 2f)
        // The two waves nearest the player.
        val near = Wave.waves.filter { it.active }.sortedBy { abs(pz - it.z) }.take(2)
        for (k in 0 until 2) {
            val e = waveEntities[k]
            if (k >= near.size) {
                e.enabled = false
                continue
            }
            e.enabled = true
            fill(meshes[k], near[k], Math.round(px).toFloat() - 50f, px, pz, t)
            meshes[k].upload()
        }
    }

    private fun fill(m: DynamicMesh, w: Wave.W, x0: Float, px: Float, pz: Float, t: Float) {
        val n = Wave.N
        val tab = Wave.table
        for (c in 0 until COLS) {
            val x = x0 + c
            val b = Wave.stageAt(w, x)
            val amp = Wave.ampAt(w, x, b) * (1 - Wave.sstep(40f, 60f, abs(x - px)))
            val k = 0.55f + 0.45f * amp
            val f = Wave.rowOf(b)
            val r0 = f.toInt()
            val r1 = min(tab.size - 1, r0 + 1)
            val ft = f - r0
            val A = tab[r0]
            val B = tab[r1]
            for (i in 0 until n) {
                val xr = A[i * 3] + (B[i * 3] - A[i * 3]) * ft
                val yf = A[i * 3 + 1] + (B[i * 3 + 1] - A[i * 3 + 1]) * ft
                val thin = (A[i * 3 + 2] + (B[i * 3 + 2] - A[i * 3 + 2]) * ft) * amp
                val v = i * COLS + c
                val y = max(yf * w.h * amp, -0.04f)
                val z = w.z + xr * k
                m.pos[v * 3] = x
                m.pos[v * 3 + 1] = y + Wave.chopY(x, z, t) * (1 - amp * 0.7f)
                m.pos[v * 3 + 2] = z
                // Foam, as in the website's wave shader.
                val hgt = y / w.h
                val lift = (hgt * 1.4f - 0.3f).coerceIn(0f, 1f) * Wave.sstep(-2f, 1.5f, xr) * (1 - Wave.sstep(0.9f, 1.3f, b))
                val bore = Wave.sstep(0.92f, 1.3f, b) * Wave.sstep(-4f, 0f, xr) * (1 - Wave.sstep(7f, 12f, xr))
                val trail = Wave.sstep(1.05f, 1.7f, b) * Wave.sstep(-32f, -1f, xr) * (if (xr <= 2f) 1f else 0f) * 0.75f
                val lipEdge = thin * Wave.sstep(0.62f, 0.95f, b) * 0.7f
                val spill = Wave.sstep(0.42f, 0.55f, b) * Wave.sstep(0.85f, 0.98f, hgt) * 0.4f
                val ahead = Wave.sstep(1f, 1.6f, b) * Wave.sstep(9f, 4f, xr) * (if (xr >= 4f) 1f else 0f) * 0.5f
                val foam = ((bore + trail + lipEdge + spill + ahead) * (hgt * 4f + 0.4f).coerceIn(0f, 1f)).coerceIn(0f, 1f)
                // Water colour, then light and foam.
                var r = DEEP.r + (FACE.r - DEEP.r) * lift
                var g = DEEP.g + (FACE.g - DEEP.g) * lift
                var bl = DEEP.b + (FACE.b - DEEP.b) * lift
                val glow = (thin * 0.9f + lift * 0.25f).coerceIn(0f, 1f)
                r += (GLOW.r - r) * glow * 0.6f
                g += (GLOW.g - g) * glow * 0.6f
                bl += (GLOW.b - bl) * glow * 0.6f
                // Sunset on the water, stronger far away and on the flat back.
                val dist = sqrt((x - px) * (x - px) + (z - pz) * (z - pz))
                val sheen = (0.15f + 0.6f * Wave.sstep(10f, 120f, dist)) * (1 - lift)
                r += (SUNSET.r - r) * sheen * 0.5f
                g += (SUNSET.g - g) * sheen * 0.5f
                bl += (SUNSET.b - bl) * sheen * 0.5f
                r += (FOAM.r - r) * foam
                g += (FOAM.g - g) * foam
                bl += (FOAM.b - bl) * foam
                m.setColor(v, r, g, bl)
            }
        }
    }

    private fun Entity.tfAt(x: Float, y: Float, z: Float) {
        val tf = components[com.pico.spatial.core.ecs.TransformComponent::class.java] ?: return
        tf.setPosition(Vector3(x, y, z))
    }

    /** A sunset dome: purple overhead, pink, then gold at the horizon; dark sea colour below. */
    private fun skyDome(r: Float): MeshResource {
        val segU = 64
        val segV = 32
        val pos = ArrayList<Vector3>()
        val col = ArrayList<Color4>()
        for (j in 0..segV) {
            val lat = (0.5f - j.toFloat() / segV) * PI.toFloat()
            val s = sin(lat)
            for (i in 0..segU) {
                val lon = i.toFloat() / segU * 2 * PI.toFloat()
                pos.add(Vector3(r * cos(lat) * sin(lon), r * s, -r * cos(lat) * cos(lon)))
                // The sun sits low ahead of the wave (toward -z in wave coordinates).
                val sunward = max(0f, -cos(lon)) * exp(-abs(s) * 8f)
                val c =
                    if (s >= 0) {
                        val a = s.pow(0.45f)
                        mix(mix(SKY_LOW, SKY_MID, (a * 2f).coerceAtMost(1f)), SKY_TOP, ((a - 0.5f) * 2f).coerceIn(0f, 1f))
                    } else floatArrayOf(HAZE.r * 0.5f, HAZE.g * 0.4f, HAZE.b * 0.45f)
                col.add(Color4((c[0] + sunward * 0.6f).coerceAtMost(1f), (c[1] + sunward * 0.35f).coerceAtMost(1f), c[2], 1f))
            }
        }
        return gridMesh(pos, col, segU + 1, segV + 1, "surfSky")
    }

    private fun mix(a: Rgb, b: Rgb, t: Float) = floatArrayOf(a.r + (b.r - a.r) * t, a.g + (b.g - a.g) * t, a.b + (b.b - a.b) * t)

    private fun mix(a: FloatArray, b: Rgb, t: Float) = floatArrayOf(a[0] + (b.r - a[0]) * t, a[1] + (b.g - a[1]) * t, a[2] + (b.b - a[2]) * t)

    /** A flat sea 1.5 km round, deep blue near, sunset haze at the horizon. */
    private fun seaDisk(): MeshResource {
        val radii = ArrayList<Float>()
        var r = 0f
        var s = 1.5f
        radii.add(0f)
        while (r < 1500f) {
            r += s
            radii.add(r)
            if (r > 30f) s *= 1.12f
        }
        val seg = 72
        val pos = ArrayList<Vector3>()
        val col = ArrayList<Color4>()
        for (rr in radii) for (i in 0..seg) {
            val a = i.toFloat() / seg * 2 * PI.toFloat()
            pos.add(Vector3(rr * cos(a), 0f, rr * sin(a)))
            val h = Wave.sstep(40f, 1200f, rr)
            val sunward = max(0f, -sin(a)) * h
            col.add(
                Color4(
                    DEEP.r + (HAZE.r - DEEP.r) * h * 0.8f + sunward * 0.25f,
                    DEEP.g + (HAZE.g - DEEP.g) * h * 0.7f + sunward * 0.1f,
                    DEEP.b + (HAZE.b - DEEP.b) * h * 0.6f,
                    1f,
                )
            )
        }
        return gridMesh(pos, col, seg + 1, radii.size, "surfSea")
    }

    private fun gridMesh(pos: List<Vector3>, col: List<Color4>, cols: Int, rows: Int, name: String): MeshResource {
        val idx = ArrayList<Int>()
        for (j in 0 until rows - 1) for (i in 0 until cols - 1) {
            val a = j * cols + i
            val b = a + 1
            val c = a + cols
            val d = c + 1
            idx.addAll(listOf(a, c, b, b, c, d))
        }
        return MeshResource.createWithMeshModel(MeshModel(positions = pos, triangleIndices = idx, colors = col), null, name)
    }
}
