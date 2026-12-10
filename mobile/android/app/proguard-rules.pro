# Add project specific ProGuard rules here.
# By default, the flags in this file are appended to flags specified
# in /usr/local/Cellar/android-sdk/24.3.3/tools/proguard/proguard-android.txt
# You can edit the include path and order by changing the proguardFiles
# directive in build.gradle.

# React Native Core
-keepclassmembers class * {
    @com.facebook.react.bridge.ReactMethod *;
    @com.facebook.react.uimanager.annotations.ReactProp *;
    @com.facebook.react.uimanager.annotations.ReactPropGroup *;
}
-keep class * implements com.facebook.react.bridge.JavaScriptModule { *; }
-keep class * implements com.facebook.react.bridge.NativeModule { *; }
-keep class com.facebook.react.bridge.ReactMarker { *; }
-keep class com.facebook.react.bridge.ReactMarkerHeader { *; }

# React Native Reanimated & TurboModules
-keep class com.swmansion.reanimated.** { *; }
-keep class com.facebook.react.turbomodule.** { *; }

# Firebase (App, Auth, Messaging)
-keep class com.google.firebase.** { *; }
-keep class io.invertase.firebase.** { *; }
-dontwarn io.invertase.firebase.**

# Google Sign-In
-keep class com.google.android.gms.auth.api.signin.** { *; }
-keep class com.reactnativegooglesignin.** { *; }

# Keychain
-keep class com.oblador.keychain.** { *; }

# SQLite Storage
-keep class io.sqlc.** { *; }
-keep class org.pgsqlite.** { *; }

# Document Picker, NetInfo, FS & Image Crop Picker
-keep class com.reactnativecommunity.rndocumentpicker.** { *; }
-keep class com.reactnativecommunity.netinfo.** { *; }
-keep class com.rnfs.** { *; }
-keep class com.reactnative.ivpusic.imagepicker.** { *; }

# React Navigation Screens & SVG
-keep class com.swmansion.rnscreens.** { *; }
-keep class com.horcrux.svg.** { *; }
