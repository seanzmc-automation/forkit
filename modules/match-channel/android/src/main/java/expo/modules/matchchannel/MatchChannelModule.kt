package expo.modules.matchchannel

import android.app.NotificationManager
import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

// Expo serializes both the app's own sounds and a personal ringtone as "custom".
// Only expose whether this is one of our original resources. Keep the URI on the device.
class MatchChannelModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("ForkItMatchChannel")

    AsyncFunction("usesBundledSound") { id: String ->
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return@AsyncFunction false
      val context = appContext.reactContext ?: return@AsyncFunction false
      val manager = context.getSystemService(NotificationManager::class.java)
      val channel = manager?.getNotificationChannel(id) ?: return@AsyncFunction false
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && channel.hasUserSetSound()) {
        return@AsyncFunction false
      }
      val bundled = "android.resource://${context.packageName}/raw"
      channel.sound?.toString() in listOf("$bundled/dinner_bell", "$bundled/match_chime")
    }
  }
}
