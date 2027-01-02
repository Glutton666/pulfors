package expo.modules.splashtheme

import android.os.Build
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

class SplashThemeModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("SplashTheme")

    AsyncFunction("setStyle") Coroutine { name: String ->
      withContext(Dispatchers.Main) { setStyle(name) }
    }
  }

  private fun setStyle(name: String): Boolean {
    // Older versions draw the splash from the manifest theme only.
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return false
    val activity = appContext.currentActivity ?: return false
    val style = activity.resources.getIdentifier(name, "style", activity.packageName)
    if (style == 0) return false
    activity.splashScreen.setSplashScreenTheme(style)
    return true
  }
}
