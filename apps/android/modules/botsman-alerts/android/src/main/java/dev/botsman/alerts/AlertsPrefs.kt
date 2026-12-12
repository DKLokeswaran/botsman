package dev.botsman.alerts

import android.content.Context
import org.json.JSONObject

// What the background connection keeps between starts: whether the owner wants it, the server and its alerts-only
// token, where the stream left off, and the names and wording its notifications use.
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

  fun connectTo(server: String, token: String, templates: String) {
    prefs.edit().putString("server", server).putString("token", token).putString("templates", templates).apply()
  }

  fun forget() {
    prefs.edit().remove("token").remove("epoch").remove("seq").apply()
  }

  fun savePosition(epoch: String, seq: Long) {
    prefs.edit().putString("epoch", epoch).putLong("seq", seq).apply()
  }

  fun saveNames(json: String) {
    prefs.edit().putString("names", json).apply()
  }

  // The notification text for an alert, from the wording and names the app sent. The wording also holds the text for
  // an unknown kind and the name for an unknown bot.
  fun alertBody(kind: String, botId: String): String {
    val wording = JSONObject(prefs.getString("templates", "{}") ?: "{}")
    val name = JSONObject(prefs.getString("names", "{}") ?: "{}").optString(botId, wording.optString(AlertsConnection.UNNAMED_BOT_KEY))
    val template = wording.optString(kind, wording.optString(AlertsConnection.UNKNOWN_KIND_KEY))
    return template.replace("{bot}", name)
  }
}
