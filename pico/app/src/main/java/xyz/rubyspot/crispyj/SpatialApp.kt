package xyz.rubyspot.crispyj

import android.app.Application
import com.pico.spatial.ui.foundation.dsl.launch
import com.pico.spatial.ui.platform.stub.SpatialLaunchActivity

class SpatialApp : Application() {
    companion object {
        lateinit var instance: SpatialApp
            private set
    }

    override fun onCreate() {
        super.onCreate()
        instance = this
        launch(::mainApp)
    }
}

class LaunchActivity : SpatialLaunchActivity()
