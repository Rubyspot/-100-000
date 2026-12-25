package xyz.rubyspot.crispyj

import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assume.assumeTrue
import org.junit.Test

/**
 * Network test: fetches byte ranges of the joined video through the local server, including ranges
 * that cross segment boundaries, and compares them with the segments fetched directly.
 * Runs only with RUN_NETWORK_TESTS=1.
 */
class SegmentedVideoServerTest {
    private val base = "https://raw.githubusercontent.com/Rubyspot/-100-000/video-8k/full/light/"

    private fun files(): List<Pair<String, Long>> {
        val text = File("src/main/res/raw/video_light_8k.json").readText()
        return Regex("\\[\\s*\"([^\"]+)\",\\s*(\\d+)\\s*]").findAll(text).map { it.groupValues[1] to it.groupValues[2].toLong() }.toList()
    }

    private fun get(url: String, from: Long, to: Long): Pair<Int, ByteArray> {
        val c = URL(url).openConnection() as HttpURLConnection
        c.setRequestProperty("Range", "bytes=$from-$to")
        return c.responseCode to c.inputStream.use { it.readBytes() }
    }

    @Test
    fun rangesMatchTheSegments() {
        assumeTrue(System.getenv("RUN_NETWORK_TESTS") == "1")
        val list = files()
        val server = SegmentedVideoServer(base, list)
        try {
            val init = list[0].second
            val seg0 = list[1].second
            // Across init -> seg000.
            val (code, a) = get(server.url, init - 100, init + 99)
            assertEquals(206, code)
            val expect = get(base + list[0].first, init - 100, init - 1).second + get(base + list[1].first, 0, 99).second
            assertArrayEquals(expect, a)
            // Across seg000 -> seg001.
            val start = init + seg0 - 5000
            val b = get(server.url, start, start + 9999).second
            val expect2 = get(base + list[1].first, seg0 - 5000, seg0 - 1).second + get(base + list[2].first, 0, 4999).second
            assertArrayEquals(expect2, b)
            // The very first bytes: an MP4 'ftyp' box.
            val head = get(server.url, 0, 15).second
            assertEquals("ftyp", String(head, 4, 4))
        } finally {
            server.close()
        }
    }
}
