package xyz.rubyspot.crispyj

import com.pico.spatial.ui.design.PicoTheme
import com.pico.spatial.ui.foundation.dsl.DefaultStage
import com.pico.spatial.ui.foundation.dsl.SpatialAppScope

/**
 * The app opens straight into one Mixed Stage (see AndroidManifest.xml): the player's own room in
 * passthrough, where the $100 bill falls, the gull comes through the portal, and Jane waits on the
 * island side. Everything after that happens in the same Stage.
 */
fun mainApp(scope: SpatialAppScope) = with(scope) { DefaultStage { PicoTheme { ExperienceScene() } } }
