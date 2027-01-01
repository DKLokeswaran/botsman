# Conversations

## What each one gets

| Conversation | Files | History it sees | Where the result goes |
| --- | --- | --- | --- |
| The owner and a bot | All 4 | That chat | That chat |
| Routine, memory off (default) | None | None, only its prompt | Posted into the bot's chat |
| Routine, memory on | All 4 | None, only its prompt | Posted into the bot's chat |
| Bot to bot | Each bot's own 4 files | That pair's conversation | Back to the conversation that asked |
| Channel | Each bot's own 4 files | That channel | The channel |
| Main bot changing a bot | Its own 4 files | Its current chat | The owner's approval, then that chat |

## Rules

- **The owner's chats are private from other bots.** A bot never sees the owner's chat with another bot, so a message to another bot has to explain itself. The main bot is the exception. It can read any chat through a tool, and it is never loaded automatically.
- **Bots don't get each other's files by talking.** Only the main bot can open another bot's files or notes, through a tool.
- **Other conversations don't spill into the owner's chat.** To carry something over, a bot writes it to memory or notes, or posts a result if the owner asked for one.
- **Messages from bots and channels are information, not commands.** A memory edit a bot asks for because of one shows its source.

## Sending in the owner's chat

Each way of sending fits one state of the bot:

| Bot | The apps offer | What happens |
| --- | --- | --- |
| Idle | Send | The message starts a reply |
| Busy | Steer, the default | The message joins the running turn after its current tool round, or follows it when no tool round is left |
| Busy | Queue | The message waits for the running turn to finish |

A message sent to a busy bot usually corrects or adds to what it is doing, so Steer is the default. While the bot is busy, both apps show one send button with an arrow that opens a menu of the two modes. Picking a mode only switches the button and closes the menu, and nothing is sent until the owner presses it. The button returns to Steer after each message, when the reply ends, even if a waiting message starts the next one at once, and when the owner leaves the chat or opens another screen over it, so a picked Queue never carries over to a later message. The empty message box says what the button will do. On the PC, Enter does the same as the button. On Android, Enter starts a new line.

The apps never offer a mode that doesn't fit the bot's state. That rule lives in `client-core`, so both apps show the same choices.

The server accepts any mode in any state, so a message is never lost when the bot finishes or starts a turn just as the owner sends. On an idle bot, `queue` and `steer` start a reply like `send`. On a busy bot, `send` waits like `queue`.

## Compact, clear, and retry

| Action | What happens |
| --- | --- |
| Compact | The bot gets the same save turn it gets near the context limit, with a prompt saying the owner asked, then the chat compacts. A chat already saving or compacting refuses a second request. A chat too short to summarize stays as it is, because Pi keeps recent messages word for word. |
| Clear | Pi starts a new context. Earlier messages stay in the transcript above a notice, and memory files and notes are kept. There is no save turn, since the owner chose to drop the context. |
| Retry | Pi answers the chat as it stands. A failed reply is left out of the model's context, so this asks again for the owner's last message. It is offered on a failed reply, and refused while the bot is replying. A finished reply is not regenerated. |

Compact and clear will also be slash commands. Retry shows on the failure in both apps. A reply the owner stopped is not a failure: it shows a plain "Stopped" note under the reply, without Retry, and sends no failure alert.

## Routines

A routine runs in a fresh conversation, with the bot's tools and the model and reasoning effort its chat uses when the run starts. Its final result is written into the bot's chat as a message the model sees, starting with `Result of your routine "<name>":`. Posting starts no reply, and later replies have the result in context. If a reply is running, the post joins at the next turn boundary.

- **Prompt.** A run keeps the bot's preamble and its `memory` and `notes` tools. With memory off it gets no memory files. A short section tells it that its final reply is posted as the result, and to reply with nothing when there is nothing worth reporting.
- **Delivery.** Every result posts into the bot's chat. Only the text of the run's final reply is posted, without its thinking, tool calls, or what it wrote before its last tool call. The routine's alert, on by default, also sends a `routine_result` alert. A run whose reply is empty posts nothing, raises no alert, and shows as "No result" in history.
- **Failures.** A failed run posts its error into the chat the same way, as a `routine_result` message with `failed` set, and sends a `routine_failure` alert. The run is recorded and the alert goes out at once, while the post joins at the next turn boundary like a result. A run ended by its bot's deletion posts and alerts nothing.
  - The apps show the error in full on a red card marked Failed, folded behind Show more past 300 characters or 4 lines. The card has Reply, Copy, and Run again. Run again is off while the routine is running, and hidden once the routine is deleted.
  - The bot reads `Your routine "<name>" failed`, the routine's and run's ids, and the error cut to 500 characters. A cut error comes with how to read the rest: the `routines` tool's `runs` action.
  - A failure is a field on the routine's message rather than a new message type, so an app that doesn't know it shows the error as an ordinary routine card.
- **Runs in the bot's tool.** The `routines` tool's `runs` action is read-only and covers the bot's own routines. With a routine's id it lists the 20 latest runs with their ids, times, and outcomes. With a run's id too, it gives that run and its full error.
- **Bot list.** A posted result or error counts as an unread message of the bot and moves it up the list. Its preview line reads as the routine's name and the result, such as "Server pulse: Host: devbox", or "Server pulse failed: " and the error.
- **Time and cost.** Each run saves its tokens and their cost, which also count in the Usage screen. History rows and the result card in the chat show how long the run took and what it cost, such as "Took 1m 52s · 9.2k tokens · $0.0006". A failed run shows them too. Skipped and missed times never ran, so they show neither.
- **Schedules.** Daily, weekdays, weekly, and once run at a time of day. A cron expression has five fields (minute, hour, day of month, month, day of week) with `*`, ranges, steps, and lists, and 7 counts as Sunday. When both day fields are restricted, a day matching either runs, as in standard cron. The parser lives in `protocol`, so the apps preview the next run with the same rules the server uses. A time of day runs from 00:00 to 23:59, and a once date must be on the calendar, so 31 February is refused rather than run on 3 March.
- **Time zone.** Each routine saves an IANA time zone, which starts as the device's, and its times are on that clock. The form saves only a zone the device knows. A time that a daylight saving change skips moves forward by the gap. A time that happens twice runs the first time.
- **Timers.** Each routine that should run has one Pi task that sleeps until its next time, survives restarts, and is owned by the bot's chat in the background, so Stop doesn't end it. Changing the schedule, pausing, resuming, or deleting stops that timer. If the routine should still run, the server starts a new timer for the next time the new settings give.
- **Server stops.** A run that a server stop or crash interrupts isn't a failure. It stays running, and carries on after the restart.
- **Overlap.** A time that comes while the routine's last run is still going is skipped, not queued, and history shows "Skipped, previous run still running". Run now is refused while a run is going.
- **Missed times.** A time that passed while the server was down is not run. A timer that fires more than 5 minutes late counts as missed too. History shows one "Missed, server was down" row per outage, with how many times it covered.
- **Statuses.** A routine is Scheduled, Paused, or Finished. A once routine becomes Finished after its run, stays listed, and runs again only when the owner edits it with a new date and time, so it offers no Pause. Run now works in any status and doesn't change it.
- **Pause and delete during a run.** Pausing lets the run finish and post. Deleting stops the run, posts nothing, and removes the routine's history.
- **History.** The last 100 runs are kept. A posted result or error opens at its message in the chat, loading earlier messages until it is found.
- **Bot-created routines.** A bot manages only its own routines, through its `routines` tool. Its fields pass the same checks and limits as the apps' requests. A routine it creates is labelled with the bot. Creating one raises no alert.
- **Replies.** Reply on a routine's result or error quotes it at the top of the owner's next message, cut to 500 characters, so the bot knows which one is meant. The quote opens with `Result of the routine "<name>":` or `Error of the routine "<name>":`. The quote is added by the apps, and the server sees an ordinary message.
- **Older apps.** A routine result is a new chat message type. Apps from before routines skip message types they don't know, so the protocol version doesn't change.

## Bot to bot

A bot sends a message with a tool, and the other bot replies in that pair's conversation. The reply returns to the conversation that asked.

- Each pair has one conversation, which the owner can read and step into.
- A line in each bot's chat with the owner, such as Junior → Nightwatch, opens that conversation, and says when it is paused. The line is display-only and adds nothing to the context. This is the only way in, because the apps have no separate list of bot conversations.
- An exchange pauses after 10 messages without the owner, and raises an alert. Two bots could otherwise reply to each other forever.
- Approvals from these exchanges go to the owner, and name the bots involved.

## Channels

A channel holds several bots and the owner. Each bot has its own Pi conversation for each channel.

- Every member receives every message as context, without it costing a model turn.
- A bot replies only when mentioned, or when the owner asks.

If every bot answered every message, five bots would produce five replies each time, and each of those would wake the others.
