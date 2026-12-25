package xyz.rubyspot.crispyj

import android.util.Log
import com.pico.spatial.core.ecs.AnimationResourceLibraryComponent
import com.pico.spatial.core.ecs.CollisionComponent
import com.pico.spatial.core.ecs.Entity
import com.pico.spatial.core.ecs.GaussianSplattingComponent
import com.pico.spatial.core.ecs.InteractableComponent
import com.pico.spatial.core.ecs.LoadType
import com.pico.spatial.core.ecs.ModelComponent
import com.pico.spatial.core.ecs.TransformComponent
import com.pico.spatial.core.ecs.resource.BlendingMode
import com.pico.spatial.core.ecs.resource.GaussianSplattingResource
import com.pico.spatial.core.ecs.resource.Material
import com.pico.spatial.core.ecs.resource.MaterialCullingMode
import com.pico.spatial.core.ecs.resource.MeshModel
import com.pico.spatial.core.ecs.resource.MeshResource
import com.pico.spatial.core.ecs.resource.PhysicsMaterialResource
import com.pico.spatial.core.ecs.resource.ShapeResource
import com.pico.spatial.core.ecs.resource.TextureResource
import com.pico.spatial.core.ecs.resource.UnlitMaterial
import com.pico.spatial.core.math.Color4
import com.pico.spatial.core.math.EulerAngles
import com.pico.spatial.core.math.Vector2
import com.pico.spatial.core.math.Vector3
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.sin

const val TAG = "CrispyJ"

/** The entity's transform, added if it has none yet. */
val Entity.tf: TransformComponent
    get() =
        components[TransformComponent::class.java]
            ?: TransformComponent().also { components.set(it) }

var Entity.pos: Vector3
    get() = tf.position
    set(v) {
        tf.setPosition(v)
    }

fun Entity.at(x: Float, y: Float, z: Float): Entity = apply { pos = Vector3(x, y, z) }

/** Euler angles in degrees: pitch about x, yaw about y, roll about z. */
fun Entity.turn(pitch: Float = 0f, yaw: Float = 0f, roll: Float = 0f): Entity = apply {
    tf.setEulerAngles(EulerAngles(pitch, yaw, roll))
}

fun Entity.scaled(s: Float): Entity = apply { tf.setScaleVector(Vector3(s)) }

fun Entity.named(name: String): Entity = apply { setName(name) }

fun group(name: String, vararg children: Entity): Entity =
    Entity().named(name).also { g -> children.forEach { g.addChild(it) } }

/** A model entity from a mesh and a material. */
fun model(name: String, mesh: MeshResource, material: Material): Entity =
    Entity().named(name).also { it.components.set(ModelComponent(mesh, material)) }

fun unlit(color: Color4, blending: BlendingMode = BlendingMode.OPAQUE): UnlitMaterial =
    UnlitMaterial.create(blending).apply { setBaseColor(color) }

fun unlitTexture(path: String, cull: MaterialCullingMode = MaterialCullingMode.BACK): UnlitMaterial =
    UnlitMaterial.create(BlendingMode.OPAQUE).apply {
        setBaseColorTexture(TextureResource.load(path, LoadType.FROM_ASSETS))
        setCullingMode(cull)
    }

fun rgb(hex: Int, alpha: Float = 1f): Color4 =
    Color4(
        ((hex shr 16) and 0xff) / 255f,
        ((hex shr 8) and 0xff) / 255f,
        (hex and 0xff) / 255f,
        alpha,
    )

/** A Gaussian splat from the APK's assets (.spz or .ply). */
fun splat(name: String, assetPath: String): Entity =
    Entity().named(name).also { e ->
        val res = GaussianSplattingResource.load(assetPath, LoadType.FROM_ASSETS)
        e.components.set(GaussianSplattingComponent().apply { gaussianSplattingResource = res })
    }

/** A glTF/USD model from the APK's assets. */
fun loadModel(assetPath: String): Entity = Entity.load("asset://$assetPath")

/** Makes [e] a target for taps: an invisible sphere collider of [radius] around its origin. */
fun Entity.tappable(radius: Float): Entity = apply {
    components.set(InteractableComponent())
    components.set(
        CollisionComponent(
            collisionShape = listOf(ShapeResource.createSphere(radius)),
            physicsMaterial = PhysicsMaterialResource(),
        )
    )
}

/** Plays the named animation of a loaded glTF (searching the whole tree), looping. */
fun Entity.loopAnimation(name: String): Boolean {
    val queue = ArrayDeque<Entity>().apply { add(this@loopAnimation) }
    while (queue.isNotEmpty()) {
        val e = queue.removeFirst()
        val lib = e.components[AnimationResourceLibraryComponent::class.java]
        val anim = lib?.get(name) ?: lib?.getAllAnimationResource()?.firstOrNull()
        if (anim != null) {
            e.playAnimation(anim.repeat(100000))
            return true
        }
        queue.addAll(e.getChildren())
    }
    Log.w(TAG, "no animation '$name' found")
    return false
}

/**
 * The inside of a sphere slice, seen from its centre: longitudes [lonFrom]..[lonTo] and latitudes
 * -90..90 degrees, with u running left to right and v from top (0) to bottom (1), as in an
 * equirectangular picture. Longitude 0 is straight ahead (-z); positive is to the right (+x).
 */
fun insideSphere(radius: Float, lonFrom: Float, lonTo: Float, segU: Int = 96, segV: Int = 64): MeshResource {
    val positions = ArrayList<Vector3>()
    val uvs = ArrayList<Vector2>()
    val normals = ArrayList<Vector3>()
    for (j in 0..segV) {
        val v = j.toFloat() / segV
        val lat = (0.5f - v) * PI.toFloat()
        for (i in 0..segU) {
            val u = i.toFloat() / segU
            val lon = Math.toRadians((lonFrom + (lonTo - lonFrom) * u).toDouble()).toFloat()
            val p = Vector3(radius * cos(lat) * sin(lon), radius * sin(lat), -radius * cos(lat) * cos(lon))
            positions.add(p)
            normals.add(-p.normalize())
            uvs.add(Vector2(u, v))
        }
    }
    val idx = ArrayList<Int>()
    val row = segU + 1
    for (j in 0 until segV) for (i in 0 until segU) {
        val a = j * row + i
        val b = a + 1
        val c = a + row
        val d = c + 1
        // Counter-clockwise as seen from the centre.
        idx.addAll(listOf(a, b, c, b, d, c))
    }
    return MeshResource.createWithMeshModel(
        MeshModel(positions = positions, triangleIndices = idx, normals = normals, uv0 = uvs),
        null,
        "insideSphere",
    )
}

/** A flat triangle in the x-y plane pointing to +x, facing +z (the play symbol). */
fun playTriangle(size: Float): MeshResource {
    val h = size / 2
    val positions = listOf(Vector3(-h * 0.8f, -h, 0f), Vector3(h, 0f, 0f), Vector3(-h * 0.8f, h, 0f))
    val n = Vector3(0f, 0f, 1f)
    return MeshResource.createWithMeshModel(
        MeshModel(positions = positions, triangleIndices = listOf(0, 1, 2), normals = listOf(n, n, n)),
        null,
        "playTriangle",
    )
}

fun smooth(t: Float): Float {
    val x = t.coerceIn(0f, 1f)
    return x * x * (3 - 2 * x)
}

fun lerp(a: Float, b: Float, t: Float) = a + (b - a) * t

fun lerp(a: Vector3, b: Vector3, t: Float) = Vector3(lerp(a.x, b.x, t), lerp(a.y, b.y, t), lerp(a.z, b.z, t))

/** Quadratic Bezier. */
fun bezier(a: Vector3, c: Vector3, b: Vector3, t: Float): Vector3 = lerp(lerp(a, c, t), lerp(c, b, t), t)
