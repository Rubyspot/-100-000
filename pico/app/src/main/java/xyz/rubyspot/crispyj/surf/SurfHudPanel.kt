package xyz.rubyspot.crispyj.surf

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.pico.spatial.ui.design.Text

private val Yellow = Color(0xFFFFD23F)
private val Pink = Color(0xFFFF4FA3)
private val Mint = Color(0xFF7FF0C8)
private val Plum = Color(0xCC2A1030)

/** The surf game's HUD: money, rides left, the big message, Jane's line and the meters. */
@Composable
fun SurfHudPanel() {
    Column(
        modifier = Modifier.width(900.dp).padding(16.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth().background(Plum, RoundedCornerShape(24.dp)).padding(horizontal = 28.dp, vertical = 12.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(SurfGame.money(SurfHud.total.toFloat()), color = Yellow, fontSize = 44.sp, fontWeight = FontWeight.Bold)
            Text("goal \$100,000", color = Color.White, fontSize = 24.sp)
            Text("waves left ${SurfHud.ridesLeft}", color = Color.White, fontSize = 24.sp)
        }
        if (SurfHud.title.isNotEmpty()) {
            Text(SurfHud.title, color = if (SurfHud.title.startsWith("WIPE") || SurfHud.title.startsWith("MISSED")) Pink else Yellow, fontSize = 64.sp, fontWeight = FontWeight.Bold)
        }
        if (SurfHud.subtitle.isNotEmpty()) Text(SurfHud.subtitle, color = Color.White, fontSize = 30.sp)
        if (SurfHud.rideCash > 0) Text("this wave " + SurfGame.money(SurfHud.rideCash.toFloat()), color = Mint, fontSize = 30.sp)
        SurfHud.meter?.let { m ->
            Text("MATCH THE WAVE", color = Color.White, fontSize = 22.sp)
            Box(Modifier.width(520.dp).height(22.dp).background(Color(0x66FFFFFF), RoundedCornerShape(11.dp))) {
                Box(Modifier.width((520 * m.coerceIn(0f, 1f)).dp).height(22.dp).background(if (m >= 1f) Mint else Yellow, RoundedCornerShape(11.dp)))
            }
        }
        if (SurfHud.riding) {
            // Balance: the dot runs to the pink ends as you lean; past them you fall.
            Box(Modifier.width(520.dp).height(22.dp).background(Color(0x66FFFFFF), RoundedCornerShape(11.dp))) {
                Box(Modifier.width(60.dp).height(22.dp).background(Pink, RoundedCornerShape(11.dp)).align(Alignment.CenterStart))
                Box(Modifier.width(60.dp).height(22.dp).background(Pink, RoundedCornerShape(11.dp)).align(Alignment.CenterEnd))
                val off = (SurfHud.balance / 1.38f).coerceIn(-1f, 1f) * 240f
                Box(Modifier.align(Alignment.Center).padding(start = (240f + off).coerceAtLeast(0f).dp, end = (240f - off).coerceAtLeast(0f).dp).width(40.dp).height(22.dp).background(Yellow, RoundedCornerShape(11.dp)))
            }
        }
        if (SurfHud.jane.isNotEmpty()) {
            Text("Jane: \u201c${SurfHud.jane}\u201d", color = Color.White, fontSize = 28.sp, modifier = Modifier.background(Color(0x99FF4FA3), RoundedCornerShape(18.dp)).padding(horizontal = 20.dp, vertical = 8.dp))
        }
        if (SurfHud.results) Text("Yellow ring: again    Pink ring: back to the island", color = Color.White, fontSize = 24.sp)
    }
}
