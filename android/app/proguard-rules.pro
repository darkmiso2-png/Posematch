# Pozy Android ProGuard / R8 rules (release minifyEnabled true)

# Preserve Capacitor plugin classes, plugin methods, permission & activity callbacks
-keep @com.getcapacitor.annotation.CapacitorPlugin class app.pozy.posematch.** { *; }
-keepclassmembers class app.pozy.posematch.** {
    @com.getcapacitor.PluginMethod <methods>;
    @com.getcapacitor.annotation.PermissionCallback <methods>;
    @com.getcapacitor.annotation.ActivityCallback <methods>;
}

# Preserve MediaPipe Tasks Vision JNI bindings
-keep class com.google.mediapipe.** { *; }
-dontwarn com.google.mediapipe.**
