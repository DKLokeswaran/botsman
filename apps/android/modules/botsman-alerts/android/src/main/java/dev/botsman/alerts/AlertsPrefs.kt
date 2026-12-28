package dev.botsman.alerts

import android.content.Context

// What the background connection keeps between starts: whether the owner wants it, the server and its alerts-only
// token, and where the stream left off.
class AlertsPrefs(context: Context) {
  private val prefs = context.getSharedPreferences("botsman_alerts", Context.MODE_PRIVATE)

  var enabled: Boolean
    get() = prefs.getBoolean("enabled", true)
    set(value) = prefs.edit().putBoolean("enabled", value).apply()

  val server: String? get() = prefs.getString("server", null)
  val token: String? get() = prefs.getString("token", null)
  val epoch: String get() = prefs.getString("epoch", "") ?: ""
  // Saved as an Int before it became a Long; such a value is read once and saved as a Long from then on.
  val seq: Long get() = runCatching { prefs.getLong("seq", 0L) }.getOrElse { prefs.getInt("seq", 0).toLong() }

  fun connectTo(server: String, token: String) {
    prefs.edit().putString("server", server).putString("token", token).apply()
  }

  fun forget() {
    prefs.edit().remove("token").remove("epoch").remove("seq").apply()
  }

  fun savePosition(epoch: String, seq: Long) {
    prefs.edit().putString("epoch", epoch).putLong("seq", seq).apply()
  }
}
