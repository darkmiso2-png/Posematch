package app.pozy.posematch

import android.content.Intent
import android.graphics.Color
import android.os.Bundle
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import com.getcapacitor.BridgeActivity

class MainActivity : BridgeActivity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        installSplashScreen()
        registerPlugin(PozyNativeMediaPlugin::class.java)
        registerPlugin(PozyShareIntentPlugin::class.java)
        registerPlugin(PozyNativeCameraPlugin::class.java)
        registerPlugin(PozyNativeVisionPlugin::class.java)
        super.onCreate(savedInstanceState)
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.dark(Color.TRANSPARENT)
        )
        bridge?.webView?.setBackgroundColor(0xFF0E1014.toInt())
    }

    override fun onNewIntent(intent: Intent) {
        setIntent(intent)
        super.onNewIntent(intent)
    }
}
