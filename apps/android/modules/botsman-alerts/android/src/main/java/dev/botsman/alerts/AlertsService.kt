package dev.botsman.alerts

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONObject

// A foreground service that holds the alerts stream open and posts a notification for each alert. After a drop it
// reconnects and sends where it left off, so the server replays what it missed. It pings with JSON messages, like the
// other apps, and counts the socket as lost when no pong comes back in time.
class AlertsService : Service() {
  private val client = OkHttpClient.Builder().build()
  private val handler = Handler(Looper.getMainLooper())
  private lateinit var prefs: AlertsPrefs
  private var socket: WebSocket? = null
  private var retryMs = AlertsConnection.FIRST_RETRY_MS
  private var running = false
  private var pinging: Runnable? = null
  private var pongDue: Runnable? = null

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    prefs = AlertsPrefs(this)
    createChannels(this)
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    showOngoing()
    if (!running) {
      running = true
      connect()
    }
    return START_STICKY
  }

  override fun onDestroy() {
    running = false
    connected = false
    handler.removeCallbacksAndMessages(null)
    socket?.close(1000, null)
    super.onDestroy()
  }

  private fun showOngoing() {
    val notification = Notification.Builder(this, CONNECTION_CHANNEL)
      .setSmallIcon(R.drawable.botsman_notification)
      .setContentTitle(appName())
      .setContentText("Connected for alerts")
      .setContentIntent(openApp(this, null))
      .setOngoing(true)
      .build()
    if (Build.VERSION.SDK_INT >= 34) startForeground(ONGOING_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
    else startForeground(ONGOING_ID, notification)
  }

  private fun connect() {
    val server = prefs.server
    val token = prefs.token
    if (server == null || token == null) return stopSelf()
    val url = server.replaceFirst("http", "ws") + AlertsConnection.PATH
    socket = client.newWebSocket(Request.Builder().url(url).build(), Listener(token))
  }

  private fun retry() {
    connected = false
    stopPinging()
    if (!running) return
    handler.postDelayed({ if (running) connect() }, retryMs)
    retryMs = minOf(retryMs * 2, AlertsConnection.LONGEST_RETRY_MS)
  }

  // Pings on a timer. A socket that misses a pong is cancelled, which reports a failure and so a retry.
  private fun startPinging(webSocket: WebSocket) {
    stopPinging()
    val lost = Runnable { webSocket.cancel() }
    val ping = object : Runnable {
      override fun run() {
        webSocket.send(AlertsClientMessage.Ping.toJson().toString())
        handler.postDelayed(lost, AlertsConnection.PONG_WITHIN_MS)
        handler.postDelayed(this, AlertsConnection.PING_EVERY_MS)
      }
    }
    pinging = ping
    pongDue = lost
    handler.postDelayed(ping, AlertsConnection.PING_EVERY_MS)
  }

  private fun stopPinging() {
    pinging?.let(handler::removeCallbacks)
    pongDue?.let(handler::removeCallbacks)
    pinging = null
    pongDue = null
  }

  private inner class Listener(private val token: String) : WebSocketListener() {
    override fun onOpen(webSocket: WebSocket, response: Response) {
      val hello = AlertsClientMessage.Hello(token, prefs.epoch, prefs.seq)
      webSocket.send(hello.toJson().toString())
      handler.post { startPinging(webSocket) }
    }

    // A frame that can't be read is skipped and the socket stays open, as on Windows.
    override fun onMessage(webSocket: WebSocket, text: String) {
      val message = runCatching { AlertsServerMessage.fromJson(JSONObject(text)) }.getOrNull() ?: return
      when (message) {
        is AlertsServerMessage.Ready -> onReady()
        is AlertsServerMessage.Alert -> onAlert(message)
        is AlertsServerMessage.Waiting -> removeSettled(message.approvalIds)
        is AlertsServerMessage.Reset -> onPosition(message.epoch, message.seq)
        is AlertsServerMessage.Error -> onRefused(message)
        is AlertsServerMessage.Pong -> handler.post { pongDue?.let(handler::removeCallbacks) }
        else -> {}
      }
    }

    // OkHttp answers the server's close, and then reports onClosed, only when asked to.
    override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
      webSocket.close(1000, null)
    }

    override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
      handler.post { retry() }
    }

    override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
      handler.post { retry() }
    }
  }

  // The server took the token and the connection is caught up.
  private fun onReady() {
    connected = true
    retryMs = AlertsConnection.FIRST_RETRY_MS
  }

  private fun onPosition(epoch: String, seq: Long) {
    connected = true
    retryMs = AlertsConnection.FIRST_RETRY_MS
    prefs.savePosition(epoch, seq)
  }

  private fun onAlert(message: AlertsServerMessage.Alert) {
    onPosition(message.epoch, message.seq)
    if (appInFront) return
    notifyAlert(message.alert)
  }

  // The device was signed out, so its token no longer works. The connection stops until the owner signs in again.
  private fun onRefused(message: AlertsServerMessage.Error) {
    if (message.error != "unauthorized") return
    running = false
    prefs.forget()
    stopSelf()
  }

  // The app's own name for the connection's notification, so a preview app's says Botsman Preview.
  private fun appName(): String = applicationInfo.loadLabel(packageManager).toString()

  // Shows the alert's own title and body, and all of the body once expanded. An approval's notification is tagged with
  // the approval, so it can be found again once the approval is settled. The server sends a waiting approval again after
  // it restarts, which leaves a notification still showing as it is.
  private fun notifyAlert(alert: Alert) {
    val notification = Notification.Builder(this, ALERTS_CHANNEL)
      .setSmallIcon(R.drawable.botsman_notification)
      .setContentTitle(alert.title)
      .setContentText(alert.body)
      .setStyle(Notification.BigTextStyle().bigText(alert.body))
      .setContentIntent(openApp(this, alert.botId))
      .setAutoCancel(true)
      .setOnlyAlertOnce(true)
      .build()
    val tag = if (alert.kind == AlertKind.APPROVAL) APPROVAL_TAG + alert.refId else null
    getSystemService(NotificationManager::class.java).notify(tag, alert.id.hashCode(), notification)
  }

  // Takes down the notification of every approval that no longer waits for the owner.
  private fun removeSettled(waitingIds: List<String>) {
    val manager = getSystemService(NotificationManager::class.java)
    val waitingTags = waitingIds.map { APPROVAL_TAG + it }.toSet()
    manager.activeNotifications
      .filter { it.tag?.startsWith(APPROVAL_TAG) == true && it.tag !in waitingTags }
      .forEach { manager.cancel(it.tag, it.id) }
  }

  companion object {
    const val ALERTS_CHANNEL = "alerts"
    const val CONNECTION_CHANNEL = "connection"
    private const val ONGOING_ID = 1
    private const val APPROVAL_TAG = "approval:"

    @Volatile var connected = false
    @Volatile var appInFront = false

    fun start(context: Context) {
      context.startForegroundService(Intent(context, AlertsService::class.java))
    }

    fun stop(context: Context) {
      context.stopService(Intent(context, AlertsService::class.java))
    }

    // Alerts make a sound; the ongoing connection notice stays silent and small.
    fun createChannels(context: Context) {
      val manager = context.getSystemService(NotificationManager::class.java)
      manager.createNotificationChannel(NotificationChannel(ALERTS_CHANNEL, "Alerts", NotificationManager.IMPORTANCE_HIGH))
      manager.createNotificationChannel(NotificationChannel(CONNECTION_CHANNEL, "Background connection", NotificationManager.IMPORTANCE_MIN))
    }

    // Opens the app, on a bot's chat when one is given.
    fun openApp(context: Context, botId: String?): PendingIntent {
      val uri = if (botId == null) Uri.parse("botsman://") else Uri.parse("botsman://chat/" + Uri.encode(botId))
      val intent = Intent(Intent.ACTION_VIEW, uri).setPackage(context.packageName).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
      return PendingIntent.getActivity(context, botId?.hashCode() ?: 0, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }
  }
}
