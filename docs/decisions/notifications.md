# Alerts when the apps are closed

While an app is open, its screens use their own WebSocket. Alerts need something that keeps running when the UI doesn't.

## The connection

Every app holds the alerts stream the same way, with the settings in `ALERTS_CONNECTION` in `protocol`: the `/api/alerts` path, a JSON ping every 25 seconds, the socket counted as lost when no pong comes back within 10 seconds, and a retry delay that starts at 1 second and doubles up to 30 seconds. The Windows and Android connections get these as constants generated from the alerts schema. The stream's place is a 64-bit number on every app. Each alert carries its notification's title and body, worded by the server, so every app shows the alert as it comes and none keeps wording or bot names of its own. See [what an alert says](#what-an-alert-says).

### Approvals that still wait

A notification for an approval shows only while the approval waits for the owner. It goes away once the approval is answered on any device, expires, or is cancelled, such as when the bot is stopped.

- The server sends `waiting`, the ids of every approval that still waits, on each connect and whenever an approval is settled. Each app takes down its notification for any approval the list leaves out. The list is the whole state, so an app that was away when an approval was settled still catches up.
- When the server replays missed alerts, it leaves out approvals that have been settled.
- When the server can't replay, it sends `reset`, then an alert for each approval that still waits. That happens after a server restart, when the missed alerts are gone, on a device's first connect, and when a device is further behind than the alerts the server keeps. An approval past its wait raises none, nor does one that came while approval alerts were off, nor any while they are off. Alerts of other kinds missed this way are not sent again.
- An approval's alert carries the approval's id, and each app uses it to show one notification per approval. On Windows and Android, a notification the owner swiped away comes back after a server restart if its approval still waits.
- An app from before `waiting` ignores it, so its notifications stay until the owner clears them. After a server restart, such an app or an open dashboard page can show a waiting approval a second time.

Other kinds of alert stay until the owner clears them, because nothing settles them.

## Android

The default is a small Kotlin foreground service that holds an alerts WebSocket. UnifiedPush comes after v1, as a second option.

| | Foreground service | UnifiedPush |
| --- | --- | --- |
| User effort | Install and sign in | Install a distributor such as ntfy, pick it, and usually exempt it from battery limits |
| Permanent notification | In our app | Usually yes, in ntfy's app |
| Server work | None beyond the alerts stream | A sender, and a ntfy server if self-hosting |
| Google Play | Needs a declaration and review | Nothing to declare for this |

The foreground service wins on effort, and it needs no third party. ntfy's own instant delivery runs on a foreground service with a permanent notification, so UnifiedPush mostly moves the notification to another app.

FCM isn't used. A self-hosted server can't push to a published app without the app's Firebase key, so each self-hoster would need their own Firebase project and app build.

### Service details

- Type `specialUse`. Android 15's ban on starting foreground services at boot doesn't list it, and its 6-hour limit applies to `dataSync` and `mediaProcessing`.
- It restarts after a reboot, through a boot receiver.
- After any reconnect, it catches up on missed alerts, so a killed service delays alerts rather than losing them, unless the server restarted in between. Then only [approvals that still wait](#approvals-that-still-wait) arrive. The server then sends `ready`, so the connection's state shows connected even when nothing was missed.
- It answers when the server closes the connection. OkHttp leaves that to the app, and without an answer it notices a stopped server only when a ping fails.
- It signs in with an alerts token, which opens only the alerts stream and works while the phone's device session stays signed in. Signing the phone out from another device ends it within a minute. The service never holds the refresh token, so it can't race the app's own renewals.
- It is on by default and starts when the owner signs in. The Alerts page has a Keep connected switch, the connection's state, and a checklist: notifications allowed, battery unrestricted, and a link to dontkillmyapp.com for makers known to stop background apps.
- Its notifications show the alert's title and body, and the whole body once expanded. Their icon is the [notification icon](#notification-icons). It posts nothing while the app is in front, and a tap opens that bot's chat. An approval's notification is tagged with the approval's id, which is how the service finds it again to take it down, even after the service itself restarts.
- It keeps the server address, the alerts token, and its place in the stream in the app's private storage, so it can start again after a reboot without the app.
- The ntfy author measured 0 to 1% battery over 17 hours for a similar connection, on one phone.

### Phone makers

Pixel, Nokia, and HTC are rated best by dontkillmyapp.com, and Xiaomi, OnePlus, Huawei, and Samsung worst. Samsung promised in 2024 to honour foreground services on One UI 6 and later, which is unverified. For the worst brands, the site lists no solution on the developer's side, so users have to change settings. The app links to the steps for the phone's brand.

### Google Play

Botsman installs as a direct APK for now, so none of this applies yet. For a Play release:

- Apps targeting Android 14 or later must declare each foreground service type in Play Console. A `specialUse` service also explains its use in the manifest, and reviewers read that.
- A service must be core to the app, started by the user or visible to them, stoppable, and impossible to defer without harm. It must also run "only for as long as necessary", which is the hard rule for an always-on connection.
- A "Keep connected in background" setting helps meet the rest.

If Play rejects it, the Play build ships with UnifiedPush only, and other builds keep the service. Both sit behind one interface for this reason.

## Windows

The alerts socket runs in Tauri's Rust side, and the tray shows notifications. Tauri's `backgroundThrottling` setting doesn't work on Windows, and reports disagree on whether a hidden WebView2 window gets throttled. Rust avoids the question.

It works like the Android service: the same alerts-only token, the alert's own title and body, and its place in the stream, kept in `alerts.json` in the app's config folder, which the window and the connection change one at a time, and which is replaced whole on each change so a read never sees half of one. It notifies only while the window is hidden or not focused. Closing the window hides it to the tray, and the tray's Quit ends the app. Only one copy runs: starting Botsman again, for example from the Start menu, shows the running window. The Alerts page has Keep connected and Start with Windows, which opens the app hidden in the tray. A click on a notification opens that bot's chat.

Each notification carries a link, `botsman://chat/<bot id>`, and Windows opens the link itself on a click. So a click works while the notification is on screen, later from the notification center, and after the app has quit, which starts it. Tauri's notification plugin reports a click only while the notification is on screen, and can't remove a notification on Windows, so the app posts its notifications through the Windows API instead. A chat link only opens a chat, and any other `botsman://` link just brings the window forward, so a link on a web page can't do more than that.

The installer registers the link scheme, and registers the app for notifications with its name, its icon, and an activator id that nothing answers to. Windows needs an activator id to keep an unpackaged app's notifications in the notification center, and [Microsoft documents](https://github.com/MicrosoftDocs/windows-dev-docs/blob/0444d723df84bdeb4acb8d146167d28bad3c0197/hub/apps/develop/notifications/app-notifications/toast-desktop-apps.md) an unanswered one for apps whose notifications open links. A preview app uses the scheme `botsman-preview`, so its notifications never open the real app.

An approval's notification is in the `approvals` group with the approval's id as its tag, so the app finds it in the notification center even after a restart. A run of `tauri dev` uses PowerShell's app id, since Windows shows notifications only for an id that an installer registered.

## Web dashboard

The open page's WebSocket carries alerts, and the browser shows them as notifications after the owner allows them once. Notifications arrive only while the site is open in a tab. Nothing arrives after the tab closes.

The page follows the alerts stream through `client-core` and shows a notification only while it isn't in front, since the page itself already shows what needs the owner. A click brings the page forward on that bot's chat. The page closes its approval notifications when it is closed or reloaded, because a later page can't reach them. A page that has just opened shows no notification for alerts it catches up on, since its own screens already show what waits. After a later drop or a server restart, it notifies what it missed, once per approval. The Alerts page asks for the browser's permission with a Turn on button, and says when the browser has blocked it.

## Alert settings

The owner turns each alert type on or off in the apps. The server stores these settings, so one choice applies to every device. The server leaves a type that is off out of the alerts stream. This follows the rule that state lives on the server.

Every type starts on. On a server whose saved settings have a choice for reply failures and none for routine failures, routine failures start with the reply failures choice, and from then on each switch is set on its own. The settings live in `server.db`, are read and changed at `/api/settings/alerts`, and reach every open app through the `server` stream. An alert that was off when it happened is not sent later when the type is turned back on. The server records on each approval, when it is created, whether it raises an alert, so a device that catches up on waiting approvals gets none that came while approval alerts were off.

The Alerts page, opened from Settings on every app, holds everything about alerts: a switch for each type that can happen so far, the browser's permission on the dashboard, and the background connection with its phone settings or Start with Windows. The types are approvals, reply failures, routine failures, and routine results. A routine result alerts only when both its routine's own alert and the routine results type are on. A failed chat reply alerts as `failure` and a failed routine run as `routine_failure`, so the owner can keep one without the other.

A bot creating a routine or a skill raises no alert. Nothing waits on the owner, and a routine a bot created is labelled with the bot in the apps. A switch saved for a type that no longer exists is dropped when the settings are read.

## What an alert says

An alert says what happened, so the owner can tell at a glance whether it matters or can wait. The server words it, because it has the details when it raises the alert, and every app shows the title and body as they come:

| Alert | Title | Body |
| --- | --- | --- |
| Approval in a chat | "Scout needs your approval" | The approval's short description |
| Approval in a routine run | "Morning briefing (Scout) needs your approval" | The approval's short description |
| Memory edit in a chat | "Scout wants to change its memory" | The approval's short description, such as "Edit MEMORY.md" |
| Memory edit in a routine run | "Morning briefing (Scout) wants to change its memory" | The approval's short description |
| Failed chat reply | "Scout couldn't reply" | The error the chat shows |
| Failed routine run | "Morning briefing failed" | The run's error |
| Routine result | "Morning briefing" | The start of the result |

- **The full command stays in the app.** A notification shows on a locked phone and stays in the Windows notification center, and a command can hold paths or other private text.
- **The text is short.** `ALERT_TEXT_LIMITS` in `protocol` caps the title at 120 characters and the body at 200. The server puts the body on one line, drops the markdown marks that start a line, and cuts longer text with "…". Each system then shows as much as fits, and Android shows the whole body once a notification is expanded.
- **The app's name isn't in the text.** Android and Windows show the app's name and icon on every notification, and the dashboard's notifications carry the app's icon.
- **UnifiedPush.** The alerts stream runs from the owner's server straight to their devices, so the text passes no one else. If UnifiedPush arrives, its pushes go through a third-party server, so they will carry only an id, and the app will fetch the text from the server before it shows the notification.

## Notification icons

- **Android** draws a notification's small icon in the status bar and, on many phones, in the notification shade, using only its shape. `notificationIconSvg` in `tokens` draws the app icon's bot in white on nothing, with its eyes cut out, and the nightly's moon. `scripts/write-app-icon.ts` turns it into the alerts module's `botsman_notification` image at each screen density before `prebuild`. Both the alerts and the connection's ongoing notification use it.
- **Windows** shows the icon the installer registers for the app's notifications.
- **The dashboard** gives each notification the app icon of the server that served it, drawn as a PNG in the page, since not every browser shows an SVG notification icon.

## Sources

- [Google Play: foreground service requirements](https://support.google.com/googleplay/android-developer/answer/16559646?hl=en)
- [Android: foreground service types](https://developer.android.com/develop/background-work/services/fgs/service-types)
- [Android 15 behaviour changes](https://developer.android.com/about/versions/15/behavior-changes-15)
- [dontkillmyapp.com](https://dontkillmyapp.com/) and its [Samsung page](https://dontkillmyapp.com/samsung)
- [ntfy phone docs](https://docs.ntfy.sh/subscribe/phone) and [FAQ](https://docs.ntfy.sh/faq/)
- [Tauri config reference](https://v2.tauri.app/reference/config/)
