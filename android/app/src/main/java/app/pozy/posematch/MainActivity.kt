package app.pozy.posematch

import android.content.Intent
import android.os.Bundle
import androidx.activity.enableEdgeToEdge
import com.getcapacitor.BridgeActivity

class MainActivity : BridgeActivity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        registerPlugin(PozyNativeMediaPlugin::class.java)
        registerPlugin(PozyShareIntentPlugin::class.java)
        registerPlugin(PozyNativeCameraPlugin::class.java)
        registerPlugin(PozyNativeVisionPlugin::class.java)
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
    }

    override fun onNewIntent(intent: Intent) {
        setIntent(intent)
        super.onNewIntent(intent)
    }
}
