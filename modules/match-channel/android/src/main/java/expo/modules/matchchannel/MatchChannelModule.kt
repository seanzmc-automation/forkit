package expo.modules.matchchannel

import android.app.NotificationManager
import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

// Expo serializes both the app's old bell and a personal ringtone as "custom".
// Only expose whether this is our original resource. Keep the URI on the device.
class MatchChannelModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("ForkItMatchChannel")

    AsyncFunction("usesBundledBell") { id: String ->
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return@AsyncFunction false
      val context = appContext.reactContext ?: return@AsyncFunction false
      val manager = context.getSystemService(NotificationManager::class.java)
      val channel = manager?.getNotificationChannel(id) ?: return@AsyncFunction false
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && channel.hasUserSetSound()) {
        return@AsyncFunction false
      }
      channel.sound?.toString() == "android.resource://${context.packageName}/raw/dinner_bell"
    }
  }
}
