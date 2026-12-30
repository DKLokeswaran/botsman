# Running the server

## Install

On the server, as the owner's user:

```bash
curl -fsSL https://github.com/DKLokeswaran/botsman/releases/download/updates/install.sh | bash
```

It needs no Node, git, or pnpm, and no clone of the repo, and nothing is built on the server. It runs on 64-bit Intel, AMD, and Arm Linux machines. A fork's server installs from the same address with the fork's name in it.

The script, `deploy/install.sh` in the repo:

1. Checks for the `curl`, `tar`, `sha256sum`, and `systemctl` commands, and that there is a build for the machine's CPU type.
2. Downloads the newest published server for that CPU type, checks it against its SHA-256 digest, and unpacks it next to the program folder. If any of this fails, it stops, and a server that is already running isn't touched.
3. Installs bubblewrap through `apt-get`, after refreshing the package lists, if it is missing. This needs `sudo`.
4. On hosts that restrict user namespaces, such as Ubuntu 24.04 and later, installs the build's `setup/apparmor-bwrap` as `/etc/apparmor.d/bwrap` and loads it, unless `bwrap` can already create a sandbox. This needs `sudo`. Because the check tries `bwrap` itself, running the script again loads a profile that was copied but failed to load. If `bwrap` still fails after loading, the script prints a warning and carries on.
5. Stops the service if there is one, puts the new program folder in place of the old one, and writes the `botsman` systemd user unit from the build's `setup/botsman.service`. From here until the service has started, Ctrl-C and a closed terminal don't stop the script, so neither can leave the server without its program.
6. Starts the service and turns on lingering so it keeps running after the owner logs out. Lingering uses `sudo` when logind refuses it without. If that fails too, the script prints the command to run by hand and carries on.

Nothing else needs root.

| Folder | Holds | On an update |
| --- | --- | --- |
| `~/.local/lib/botsman` | The program | Replaced |
| `~/.botsman` | All data: accounts, bots, chats, memory, and keys | Kept |
| `~/.botsman-backups` | Backups | Kept |

The program folder holds the built server and no source code. Keep nothing of your own in it, because every update replaces it. If a git clone sits there, the script stops and asks for it to be moved.

| In the program folder | What it is |
| --- | --- |
| `node` | The server's own copy of Node |
| `out/` | The server, the backup command, and the reset password command, each built into one JavaScript file |
| `dashboard/` | The built web dashboard |
| `sandbox/pi-env` | The helper that runs inside each bot's sandbox |
| `setup/` | The systemd unit and AppArmor profile the install script uses |
| `product.json` | The version, the repo and commit it was built from, and a preview's branch |
| `licenses.txt` | The licences of Node, the fonts, and every package built in |

If sandboxes don't work, the server still starts, explains why in `/api/health`, and refuses to run bots.

## Web dashboard

The dashboard is at `/app/` on the server's address, and the bare address sends a browser there. If the dashboard's files are missing, `/app/` answers 503 with `dashboard_missing`. Running the install command again restores them.

## Updating

Run the install command again, from any folder. It replaces the program with the newest release and restarts the service. The server and the dashboard always come from the same release. The previous version isn't kept.

The script never installs a version older than the one that is installed. The database only moves to newer formats, and an older server would run on one it doesn't know. It compares the versions before it downloads anything, and stops with nothing changed.

The server looks for a newer release when it starts and once a day after, by reading `server.json` from the `updates` release of the repo it was published in, or from the `nightly` release when it follows the [nightly track](#nightly-track), so a fork's server sees the fork's releases. `/api/health` reports the track as `track`. `/api/health` reports the newest release it found as `latestVersion`, and the repo as `repository`. When the release is newer than the running version, the server section of Settings, in both apps and the dashboard, shows both versions and the install command, with a button to copy it. A server that still runs from a clone reports no `repository`, so it gets the command for `DKLokeswaran/botsman`. The "Update the server" screen, shown when an app is too new for the server, shows the same command, or the preview one when the server is a preview server. The apps learn about a release when they connect, and can't update the server themselves. A server run straight from a checkout never looks for releases.

### Nightly track

A server on the nightly track gets builds of `main` between stable releases, and the next stable release too. It is the same server, with the same service, port, and data. To join, or to update on the track:

```bash
curl -fsSL https://github.com/DKLokeswaran/botsman/releases/download/nightly/install.sh | bash -s -- --nightly
```

The script writes the track into the systemd unit as `BOTSMAN_TRACK`, and prints the command that stays on it.

When a stable server joins, the script first writes a backup to `~/.botsman-backups-before-nightly`, next to the server's own backup folder, and stops with nothing changed if the backup fails. The server's daily cleanup never touches that folder. The script keeps only the newest backup there.

To leave, wait for a stable release newer than the installed nightly, then run the [install command](#install). Before that, the command refuses. The only way back sooner is that backup, and it loses everything since:

1. Stop the server: `systemctl --user stop botsman`.
2. Put the data back as in [Restore](#restore), steps 2 to 5, from `~/.botsman-backups-before-nightly`. Take `secret.key` from the folder moved aside in step 2.
3. Remove the nightly program: `rm -r ~/.local/lib/botsman`.
4. Run the [install command](#install), which installs the newest stable release.

### Servers that run from a clone

Servers 0.1.0 and 0.2.0 were installed with `git clone` and run from that clone. Either of these moves one to the program folder:

- Run `deploy/install.sh` in the clone, as for any earlier update. It checks out the newest release and hands over to that release's script.
- Run the install command above.

Before the switch, the script writes a backup to the server's backup folder without removing any older one, and stops with nothing changed if the backup fails. It finds the data and backup folders from the service's settings, so ones set in a systemd override are used. The data folder, port, and service name stay the same, so the apps, sign-ins, and TLS setup carry on. The script never changes or deletes the clone beyond that checkout. Once the server has moved, the clone can be deleted.

A server older than 0.1.0 has an install script that doesn't check out releases. Use the install command above.

## Stopping

On `SIGTERM`, which `systemctl --user stop` and a restart send, the server closes the apps' connections, then the bots and storage, and exits. It gives clients 2 seconds to close their WebSockets and finish open requests, then drops what's left, so an unreachable client can't hold up a stop. The limit is `CLIENT_CLOSE_WAIT_MS` in `server/src/api/http.ts`. The systemd unit kills a server that is still running after 30 seconds.

## Preview server

A preview server runs a branch under test on the same machine as the real server, without touching the real server's service, port, or data. First build the branch with the [Preview apps workflow](releases.md#preview-builds), with the server ticked. Then, on the server:

```bash
curl -fsSL https://github.com/DKLokeswaran/botsman/releases/download/preview/install.sh | bash -s -- --preview
```

It installs the newest preview build, whichever branch that came from, as the preview apps do. Run it again after a newer build. It takes no branch name, and refuses one. The script comes from the preview build too, so a change to the install itself can be tried the same way.

It differs from the real server like this:

| | Real server | Preview server |
| --- | --- | --- |
| Code | Newest server release, in `~/.local/lib/botsman` | Newest preview build, in `~/.local/lib/botsman-preview` |
| systemd user unit | `botsman` | `botsman-preview` |
| Port | 7600 | 7601 |
| Data | `~/.botsman` | `~/.botsman-preview` |
| Backups | `~/.botsman-backups` | `~/.botsman-preview-backups` |
| `/api/health` | Version, repo, and commit | Version, repo, commit, branch, and `preview: true` |
| Release check | Daily | None |

Settings shows a preview server as "Installed: 0.2.0 · Preview of fix-login at abc1234", and never offers it a release.

The preview server needs its own TLS address, for example `tailscale serve --bg --https=8443 http://127.0.0.1:7601`. Sign the preview apps in to it, so code under test never reaches the real server or the real apps. Its backups run like the real server's.

A preview server that runs from `~/botsman-preview`, the clone that older install scripts made, moves to its program folder with the preview install command above, with the same backup first as [a real server](#servers-that-run-from-a-clone). `deploy/install.sh` without `--preview` updates the real server, even when run in that clone. The clone can then be deleted.

Remove a preview server with `systemctl --user disable --now botsman-preview`, then delete `~/.local/lib/botsman-preview` and `~/.botsman-preview` if they are no longer wanted.

## TLS

The server listens on `127.0.0.1:7600` and accepts only HTTPS requests. Every request must either arrive over the server's own TLS, or come from a trusted proxy that sends `X-Forwarded-Proto: https`.

| Setup | How |
| --- | --- |
| Caddy | `reverse_proxy 127.0.0.1:7600` in the site block. Caddy sends `X-Forwarded-Proto`. |
| Tailscale certificate | Run `tailscale cert`, then set `BOTSMAN_TLS_CERT` and `BOTSMAN_TLS_KEY` to the files, and `BOTSMAN_HOST` to the tailnet address |
| Tailscale Serve | `tailscale serve --bg --https=443 http://127.0.0.1:7600`. Serve connects from `127.0.0.1` and sends `X-Forwarded-Proto: https`, replacing any `X-Forwarded-*` header the client sent, so `X-Forwarded-For` holds the device's real tailnet address. |

## Settings

The systemd unit sets these as `Environment=` lines. The install script fills in the port, the data and backup folders, the preview flag, and the release track, and rewrites the unit on every update. Put your own settings in a systemd override, with `systemctl --user edit botsman`, which updates leave alone.

| Variable | Default | Meaning |
| --- | --- | --- |
| `BOTSMAN_DATA_DIR` | `~/.botsman` | All server state |
| `BOTSMAN_HOST` | `127.0.0.1` | Listen address |
| `BOTSMAN_PORT` | `7600` | Listen port, 0 to 65535 |
| `BOTSMAN_TRUST_PROXY` | `127.0.0.1,::1` | Proxy addresses whose `X-Forwarded-*` headers count |
| `BOTSMAN_TLS_CERT`, `BOTSMAN_TLS_KEY` | unset | Certificate and key files for the server's own TLS |
| `BOTSMAN_BACKUP_DIR` | `~/.botsman-backups` | Where the daily backups go |
| `BOTSMAN_BACKUP_HOUR` | `3` | Local hour of the daily backup, 0 to 23 |
| `BOTSMAN_BACKUP_KEEP` | `7` | Backups kept, 1 to 365; older ones are removed |
| `BOTSMAN_DASHBOARD_DIR` | `dashboard` in the program folder, or `apps/web/dist` in a checkout | The built web dashboard's files |
| `BOTSMAN_SCRIPT_MODEL` | unset | `1` adds the scripted test model. Tests only. |
| `BOTSMAN_SYNC_MODELS` | `1` | `0` stops the server from [syncing model lists](#model-lists) with `pi.dev`. The last synced lists stay, or Pi's built-in ones if there are none. |
| `BOTSMAN_PREVIEW` | unset | `1` marks a preview server, which reports `preview: true` and never looks for releases |
| `BOTSMAN_TRACK` | `stable` | The release track the server follows, `stable` or `nightly`. It decides which release the server reads for newer versions and which update command the apps show. Any other value stops the server at startup. |

A number setting outside its range, or not a whole number, stops the server at startup with the reason.

The server never reads model provider keys from its environment. Keys and sign-ins come only from the apps.

## Model lists

The server downloads each provider's model list from `https://pi.dev` when it starts and once a day after. A preview server does too. The five requests carry the provider's id and the installed Pi version, and no key, bot, or selection. `pi.dev` sees the server's address.

A download that fails, or whose answer is empty or malformed, keeps the last list, is tried again up to five times over about two hours, and then waits for the next daily one. Each failure writes a log line, such as "the Anthropic model list wasn't updated: pi.dev answered 503". The lists are kept in `server.db`, so a restart works offline.

## Backups

Every night at `BOTSMAN_BACKUP_HOUR`, the server writes one backup folder named after the time, and keeps the newest `BOTSMAN_BACKUP_KEEP`. To write one now: `~/.local/lib/botsman/node ~/.local/lib/botsman/out/backup.js`. For a preview server: `BOTSMAN_DATA_DIR=~/.botsman-preview BOTSMAN_BACKUP_DIR=~/.botsman-preview-backups ~/.local/lib/botsman-preview/node ~/.local/lib/botsman-preview/out/backup.js`.

| In a backup | How it is copied |
| --- | --- |
| `data/server.db` and every `data/bots/<id>/session.sqlite` | SQLite's online backup, safe while the server runs |
| Memory files, notes, and the default bot folders | Copied as files, under `data/` |
| Bot folders outside `~/.botsman`, deleted bots' included | Copied as files, under `folders/<bot id>/` |
| `secret.key` | Never copied |

A backup is written to `<name>.partial` and renamed only once complete. Each backup is a full copy, so a bot folder holding large repos costs that much disk every night. A deleted bot's folder outside `~/.botsman` stays in every backup until the owner removes the bot's folder from disk.

Leaving `secret.key` out means a stolen backup can't decrypt provider keys. It also means a restore onto a new server needs the keys entered again, unless the owner keeps their own copy of `secret.key`.

## Forgotten password

The owner password can't be read back, because the server keeps only a hash of it. Set a new one on the server, as the user the server runs as, in a terminal:

```bash
~/.local/lib/botsman/node ~/.local/lib/botsman/out/reset-password.js
```

It asks for the new password twice without showing it, with the same length limits as first-run setup. Nothing typed is shown until the command ends. Ctrl-C stops it and changes nothing, up to the moment it reports that the password is changed, and so does an interrupt, terminate, hangup, or quit signal from another process. Ctrl-Z does nothing, because suspending the command would send the rest of the password to the shell. Then it replaces the password and signs out every device, so each one signs in again with the new password. Open connections close within a minute. Bots, chats, and provider keys stay as they are, and the server can keep running.

For a preview server: `BOTSMAN_DATA_DIR=~/.botsman-preview ~/.local/lib/botsman-preview/node ~/.local/lib/botsman-preview/out/reset-password.js`. A server with its data folder set in a systemd override needs `BOTSMAN_DATA_DIR` set to that folder in the same way. If the folder has no owner password, the command says so and changes nothing. It also changes nothing when it can't read or write the database, or when another process keeps the database locked for 5 seconds, and prints the reason.

After too many wrong passwords the server refuses every sign-in for up to 15 minutes, the new password included. Wait, or restart the server with `systemctl --user restart botsman`.

## Restore

1. Stop the server: `systemctl --user stop botsman`.
2. Move the current data folder aside: `mv ~/.botsman ~/.botsman.broken`.
3. Copy the backup's data back: `cp -a ~/.botsman-backups/<name>/data ~/.botsman`.
4. For each folder under `folders/`, copy it back to the bot's folder path. `sqlite3 ~/.botsman/server.db "SELECT id, folder FROM bots"` lists the paths.
5. Copy back `secret.key` if you kept one. Without it the server makes a new key, and provider keys and sign-ins must be entered again in the apps. Signed-in devices also sign in again, because access tokens are signed with a key derived from it.
6. Start the server: `systemctl --user start botsman`.

Pi recovers each bot's conversation on start. A reply that was running when the backup was taken carries on as after a crash.

## Tests

```bash
pnpm install
pnpm -r typecheck
pnpm -r test
```

Tests use Pi's faux provider through the scripted model in `server/src/testing/script-model.ts`, so they make no model requests and cost nothing. The sandbox tests skip themselves when bubblewrap can't start. `server/test/test-client.ts` is a client that uses only the `protocol` package. `server/test/system/scenario.test.ts` runs the M1 scenario with it over HTTP and the WebSocket. `tests/integration/live-stream-client.ts` extends it to follow live state with the patch checks from `client-core`, and the tests in `tests/integration/server/` use it to check the live state the apps rebuild from the server's patches.
