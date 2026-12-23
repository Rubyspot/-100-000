package xyz.rubyspot.crispyj.surf

import com.pico.spatial.core.ecs.BoundingBox
import com.pico.spatial.core.ecs.resource.MeshIndexSizeType
import com.pico.spatial.core.ecs.resource.MeshResource
import com.pico.spatial.core.ecs.resource.MeshVertexAttribute
import com.pico.spatial.core.ecs.resource.MeshVertexAttributeType
import com.pico.spatial.core.ecs.resource.RawMesh
import com.pico.spatial.core.ecs.resource.RawMeshDescriptorBuilder
import com.pico.spatial.core.ecs.resource.RawMeshStreamAttribute
import com.pico.spatial.core.ecs.resource.RawMeshStreamLayout
import com.pico.spatial.core.math.Vector3
import java.nio.ByteBuffer

/**
 * A grid mesh (cols x rows vertices) whose positions and colours are rewritten every frame: one
 * interleaved stream of position (3 floats) and colour (4 normalized bytes), 16 bytes a vertex.
 */
class DynamicMesh(val cols: Int, val rows: Int, name: String, boundsCenter: Vector3, boundsHalf: Vector3) {
    val vertexCount = cols * rows
    val pos = FloatArray(vertexCount * 3)
    val rgba = ByteArray(vertexCount * 4)
    val mesh: MeshResource

    init {
        val indices = IntArray((cols - 1) * (rows - 1) * 6)
        var k = 0
        for (j in 0 until rows - 1) for (i in 0 until cols - 1) {
            val a = j * cols + i
            val b = a + 1
            val c = a + cols
            val d = c + 1
            indices[k++] = a
            indices[k++] = c
            indices[k++] = b
            indices[k++] = b
            indices[k++] = c
            indices[k++] = d
        }
        mesh =
            RawMeshDescriptorBuilder().use { builder ->
                builder
                    .streamLayout(RawMeshStreamLayout(bufferSlot = 0, stride = STRIDE))
                    .streamAttribute(RawMeshStreamAttribute(MeshVertexAttribute.POSITION, MeshVertexAttributeType.FLOAT3))
                    .streamAttribute(
                        RawMeshStreamAttribute(MeshVertexAttribute.COLOR, MeshVertexAttributeType.UBYTE4, isNormalized = true, recordByteOffset = 12)
                    )
                    .vertexCount(vertexCount)
                    .indexCount(indices.size)
                    .indexType(MeshIndexSizeType.UNSIGNED_INT)
                    .isDynamic(true)
                    .boundingBox(BoundingBox(boundsCenter, boundsHalf))
                    .addSubMesh(indexStart = 0, indexCount = indices.size, materialIndex = 0, name = name)
                    .build()
                    .use { descriptor ->
                        RawMesh.create(descriptor).use { raw ->
                            raw.populateVertexBuffer(bufferSlot = 0) { buf ->
                                write(buf)
                                true
                            }
                            raw.populateIndicesBuffer { buf ->
                                for (i in indices.indices) buf.putInt(i * 4, indices[i])
                                true
                            }
                            MeshResource.createWithRawMesh(raw, name)
                        }
                    }
            }
    }

    private fun write(buf: ByteBuffer) {
        for (v in 0 until vertexCount) {
            val o = v * STRIDE
            buf.putFloat(o, pos[v * 3])
            buf.putFloat(o + 4, pos[v * 3 + 1])
            buf.putFloat(o + 8, pos[v * 3 + 2])
            buf.put(o + 12, rgba[v * 4])
            buf.put(o + 13, rgba[v * 4 + 1])
            buf.put(o + 14, rgba[v * 4 + 2])
            buf.put(o + 15, rgba[v * 4 + 3])
        }
    }

    /** Sends [pos] and [rgba] to the mesh. */
    fun upload(): Boolean =
        mesh.updateRawMeshVertexBuffer(bufferSlot = 0) { buf ->
            write(buf)
            true
        }

    fun setColor(v: Int, r: Float, g: Float, b: Float, a: Float = 1f) {
        rgba[v * 4] = (r.coerceIn(0f, 1f) * 255f + 0.5f).toInt().toByte()
        rgba[v * 4 + 1] = (g.coerceIn(0f, 1f) * 255f + 0.5f).toInt().toByte()
        rgba[v * 4 + 2] = (b.coerceIn(0f, 1f) * 255f + 0.5f).toInt().toByte()
        rgba[v * 4 + 3] = (a.coerceIn(0f, 1f) * 255f + 0.5f).toInt().toByte()
    }

    companion object {
        const val STRIDE = 16
    }
}
