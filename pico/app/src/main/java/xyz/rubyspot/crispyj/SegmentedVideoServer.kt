package xyz.rubyspot.crispyj

import android.content.Context
import android.util.Log
import java.io.BufferedOutputStream
import java.io.InputStream
import java.io.OutputStream
import java.net.HttpURLConnection
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.URL
import kotlin.concurrent.thread
import org.json.JSONObject

/**
 * Serves the website's segmented 8K video (an init segment plus 78 fragments on
 * raw.githubusercontent.com, each under GitHub's 100 MB file limit) to the player as ONE
 * fragmented MP4 on http://127.0.0.1, with byte ranges, by fetching the matching parts of the
 * segments on demand. Init + fragments joined in order is a valid fragmented MP4.
 */
class SegmentedVideoServer(private val base: String, files: List<Pair<String, Long>>) {
    private val names: List<String> = files.map { it.first }
    private val starts: LongArray = LongArray(files.size + 1)
    private val total: Long
    private val server = ServerSocket(0, 8, InetAddress.getByName("127.0.0.1"))

    val url: String
        get() = "http://127.0.0.1:${server.localPort}/video.mp4"

    companion object {
        /** From a list like res/raw/video_light_8k.json: {"base": url, "files": [[name, bytes]]}. */
        fun fromJson(text: String): SegmentedVideoServer {
            val json = JSONObject(text)
            val files = json.getJSONArray("files")
            return SegmentedVideoServer(
                json.getString("base"),
                (0 until files.length()).map {
                    files.getJSONArray(it).getString(0) to files.getJSONArray(it).getLong(1)
                },
            )
        }

        fun fromRaw(context: Context, rawRes: Int): SegmentedVideoServer =
            fromJson(context.resources.openRawResource(rawRes).bufferedReader().readText())
    }

    init {
        for (i in files.indices) starts[i + 1] = starts[i] + files[i].second
        total = starts.last()
        thread(name = "video-server", isDaemon = true) {
            while (!server.isClosed) {
                val s = runCatching { server.accept() }.getOrNull() ?: break
                thread(name = "video-conn", isDaemon = true) { serve(s) }
            }
        }
    }

    fun close() = runCatching { server.close() }

    private fun serve(socket: Socket) =
        socket.use { s ->
            runCatching {
                val input = s.getInputStream()
                val head = readHead(input) ?: return@runCatching
                val lines = head.split("\r\n")
                val method = lines.first().substringBefore(' ')
                var from = 0L
                var to = total - 1
                var ranged = false
                lines.firstOrNull { it.lowercase().startsWith("range:") }?.let { r ->
                    val spec = r.substringAfter('=').trim()
                    val a = spec.substringBefore('-')
                    val b = spec.substringAfter('-')
                    if (a.isNotEmpty()) from = a.toLong()
                    if (b.isNotEmpty()) to = minOf(b.toLong(), total - 1)
                    if (a.isEmpty() && b.isNotEmpty()) {
                        from = total - b.toLong()
                        to = total - 1
                    }
                    ranged = true
                }
                val out = BufferedOutputStream(s.getOutputStream(), 1 shl 16)
                val len = to - from + 1
                val status = if (ranged) "206 Partial Content" else "200 OK"
                val sb = StringBuilder("HTTP/1.1 $status\r\n")
                sb.append("Content-Type: video/mp4\r\nAccept-Ranges: bytes\r\n")
                sb.append("Content-Length: $len\r\n")
                if (ranged) sb.append("Content-Range: bytes $from-$to/$total\r\n")
                sb.append("Connection: close\r\n\r\n")
                out.write(sb.toString().toByteArray())
                if (method != "HEAD") copyRange(from, to, out)
                out.flush()
            }
                .onFailure { runCatching { Log.i(TAG, "video-server connection ended: ${it.message}") } }
        }

    private fun readHead(input: InputStream): String? {
        val buf = StringBuilder()
        while (true) {
            val c = input.read()
            if (c < 0) return null
            buf.append(c.toChar())
            if (buf.endsWith("\r\n\r\n")) return buf.toString()
            if (buf.length > 16384) return null
        }
    }

    /** Writes bytes [from]..[to] of the joined file, fetching each segment's part in turn. */
    private fun copyRange(from: Long, to: Long, out: OutputStream) {
        var pos = from
        var i = starts.indexOfLast { it <= pos }.coerceIn(0, names.size - 1)
        val buf = ByteArray(1 shl 16)
        while (pos <= to && i < names.size) {
            val segFrom = pos - starts[i]
            val segTo = minOf(to, starts[i + 1] - 1) - starts[i]
            val conn = URL(base + names[i]).openConnection() as HttpURLConnection
            conn.connectTimeout = 15000
            conn.readTimeout = 30000
            conn.setRequestProperty("Range", "bytes=$segFrom-$segTo")
            conn.inputStream.use { inp ->
                var left = segTo - segFrom + 1
                while (left > 0) {
                    val n = inp.read(buf, 0, minOf(buf.size.toLong(), left).toInt())
                    if (n < 0) break
                    out.write(buf, 0, n)
                    left -= n
                    pos += n
                }
            }
            conn.disconnect()
            i++
        }
    }
}
