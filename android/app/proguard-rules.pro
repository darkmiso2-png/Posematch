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

# Preserve Flogger stack-walking & dynamic Android backend lookup used by MediaPipe Graph.<clinit>()
-keep class com.google.common.flogger.** { *; }
-dontwarn com.google.common.flogger.**

# Preserve Protobuf Lite classes & generated messages accessed by MediaPipe via reflection/Unsafe
-keep class com.google.protobuf.** { *; }
-keep class * extends com.google.protobuf.GeneratedMessageLite { *; }
-dontwarn com.google.protobuf.**
