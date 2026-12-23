package xyz.rubyspot.crispyj

import android.util.Log
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import com.pico.spatial.ui.foundation.content.SpatialView
import com.pico.spatial.ui.foundation.dsl.registerSystem
import com.pico.spatial.ui.foundation.dsl.unregisterSystem
import com.pico.spatial.ui.foundation.gesture.TargetEntity
import com.pico.spatial.ui.foundation.gesture.detectSpatialTapGesture
import xyz.rubyspot.crispyj.surf.SurfGame
import xyz.rubyspot.crispyj.surf.SurfHudPanel

private const val SURF_HUD = "surfHud"

/** The whole experience lives in one SpatialView of the Stage. */
@Composable
fun ExperienceScene() {
    val context = LocalContext.current
    DisposableEffect(Unit) {
        registerSystem<ShowSystem>()
        onDispose { unregisterSystem<ShowSystem>() }
    }
    SpatialView(
        modifier =
            Modifier.pointerInput(Unit) {
                detectSpatialTapGesture(context = context, targetedToEntity = TargetEntity.any()) {
                    Show.onTap(it.targetEntity)
                }
            },
        initial = { content, attachments ->
            runCatching {
                content.addEntity(Show.build())
                // The surf game's HUD panel lives in the Stage, shown only while surfing.
                attachments.entity(SURF_HUD)?.let { hud ->
                    SurfGame.hud = hud
                    SurfGame.root.addChild(hud)
                }
            }
                .onFailure { Log.e(TAG, "build", it) }
        },
        attachments = { AttachmentPanel(id = SURF_HUD) { SurfHudPanel() } },
    )
}
