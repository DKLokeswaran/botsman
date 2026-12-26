# Releasing

Each part has its own version and tag. [Versions and releases](../decisions/stack.md#versions-and-releases) explains why.

## An app

Each app's first release is 0.1.0. Builds made while M2 was tested were removed with their tags, so no installed app is offered one.

1. Set the new version in the app's config file.
   - Android: `version` and `android.versionCode` in `apps/android/app.json`. The version code is `major * 10000 + minor * 100 + patch`, so 0.2.3 is 203.
   - Windows: `version` in `apps/windows/src-tauri/tauri.conf.json`.
2. Commit, and get the commit onto `main`.
3. Tag that commit `android-v<version>` or `windows-v<version>`, and push the tag.

The app's workflow then checks the tag, builds and signs the app, publishes a GitHub release with the build, and replaces the app's manifest in the `updates` and `nightly` releases, because the nightly track gets stable releases too. The check refuses a tag that disagrees with the config file, or whose commit lacks something in the app's newest nightly. Installed apps read the manifest of their track and offer the new build. They check when they connect to the server, again every six hours while open, and whenever the owner presses Check for updates in Settings, which also shows the installed version and when it last checked. A new version brings up an "Update available" dialog with Not now and Install. Not now hides it until a newer version appears, and Settings still offers Install.

`node scripts/release.ts check android android-v0.2.3` runs the same check by hand. `node scripts/release.ts publish` does the publishing for both apps' workflows, for a tag, a nightly, and a preview.

A stable build's version is the one in its config file.

| File in the `updates` release | Read by | Holds |
| --- | --- | --- |
| `android.json` | The Android app | Version, version code, protocol number, the APK's address, and its SHA-256 digest |
| `windows.json` | Tauri's updater in the Windows app | Version, protocol number, the installer's address, and its signature |
| `server.json` | The server's daily check and its install script | Version, protocol number, and for each CPU type the build's address and SHA-256 digest |
| `install.sh` | The owner, through the install command | The server's install script, from the newest server release |

An app offers a build only when it is newer than the installed one and the connected server accepts its protocol number. When the server is too old for the newer build, Settings shows "A newer version is available, but your server needs updating first".

The Android app asks once for Android's "install unknown apps" permission, then downloads the APK, checks its digest, and hands it to Android's installer, which asks the owner to confirm. On a phone with Google Play Protect, Play Protect may then offer to scan the app; "More details", then "Install without scanning", installs it without sending it to Google, after the phone's lock screen check. The Windows app closes while its installer runs.

## The server and dashboard

1. Set the new version in `server/package.json`. The server reads it at startup and reports it in `/api/health`.
2. Commit, and get the commit onto `main`.
3. Tag that commit `server-v<version>`, and push the tag.

The `server.yml` workflow checks that the tag and `server/package.json` agree and that the commit includes everything in the newest server nightly. It builds the server for x64 and arm64, publishes both as a GitHub release, and then replaces `server.json` and `install.sh` in the `updates` and `nightly` releases. Servers and the install script read only `server.json`, so a release is offered once its builds can be downloaded, and a tag that fails the check is never offered. `node scripts/release.ts check server server-v0.2.3` runs the same check by hand.

`scripts/build-server.ts` makes the build for the CPU type it runs on, `botsman-server-linux-x64.tar.gz` or `botsman-server-linux-arm64.tar.gz`, and the workflow runs it on a machine of each type. [Running the server](server.md#install) lists what is in a build. The script packs the server and every package it uses into one JavaScript file with Rolldown, and copies in the Node it runs on, so it refuses any Node but the one in `.node-version`. It starts the built server once before saving it. Every pull request builds the x64 one.

To make a build by hand: `GITHUB_REPOSITORY=<owner/repo> node scripts/build-server.ts <folder>`.

Servers 0.1.0 and 0.2.0 look for `server-v*` tags instead of `server.json`, and their install script checks out the newest tag before it hands over to that tag's script. So they can offer a release a few minutes before its builds are published. Running the script in that time stops before anything is installed, or installs the previous release if there is one.

## Nightly builds

A nightly is the real app or server, built from `main` between stable releases. It keeps the same app id, data, and sign-in. [Release tracks](../decisions/stack.md#release-tracks) explains how an app or a server follows the nightly track.

To publish one, open the `Nightly` workflow in GitHub Actions, press Run workflow, leave the branch on `main`, and tick the parts to build. Only someone with write access to the repo can start it.

```mermaid
flowchart TD
  A[Run the Nightly workflow on main] --> B{Did the commit's checks pass, and is each part's version out as stable?}
  B -- No --> C[Stop. Nothing is built.]
  B -- Yes --> D[Build and sign the ticked parts]
  D --> E[Publish each part as its own pre-release]
  E --> F[Replace the part's manifest in the nightly release]
```

| | Nightly build |
| --- | --- |
| Version | The config file's version with the patch raised by one, the date in UTC, the run number, and the commit, such as `0.3.1-nightly.20261222.57+abc1234` |
| Android version code | The stable release's, such as 300 for 0.3.0. Android refuses a lower code and accepts an equal one |
| Tag and release | `nightly-<part>-v<version without the commit>`, such as `nightly-android-v0.3.1-nightly.20261222.57`, marked as a pre-release |
| Update feed | The `nightly` release |
| Icon | The stable icon with a moon |

`scripts/release.ts nightly` writes the version into the config file on the build machine only. Nothing is committed. Every part in a run has the same date, run number, and commit. A part that isn't ticked keeps its newest nightly. Every nightly release is kept.

Runs wait for each other. If a part fails, the other parts are still published. Start a new run to try again, because it gets a new number and so a new tag.

A nightly needs the signing keys. Without them the app builds stop. The server needs none.

### Keeping the two tracks in order

- **After raising a part's version, release it as stable before its next nightly.** With 0.4.0 in the config file, a nightly would be `0.4.1-nightly…`, which is newer than 0.4.0, so nightly users would never get the 0.4.0 release. The Nightly workflow refuses a part whose version has no published stable release. A tag alone isn't enough, because a stable release that publishes later would replace a newer nightly in the feed.
- **A part's first nightly comes after a stable release that has release tracks.** An older server's install script doesn't refuse an older version, so the stable command would put that server back over a nightly. The Nightly workflow refuses a part whose stable release came before tracks.
- **A stable release includes everything in the part's newest nightly.** Otherwise nightly users would lose changes they have, and a server could end up older than its database. The release check refuses a tag on a commit that lacks them. So a stable fix can't be shipped while holding back something already in a nightly.
- **A nightly never replaces a newer stable release in the feed.** If a stable release's tag appears while the nightly builds, the nightly isn't published.

## Preview builds

A preview build is a test build of the Windows app, the Android app, or the server. A preview app installs next to the real app, keeps its own data and sign-in, and updates from its own feed. The real apps never see a preview build.

To publish one, open the `Preview apps` workflow in GitHub Actions, press Run workflow, pick the branch under "Use workflow from", and tick what to build: the Android app, the Windows app, and the server with its dashboard. Only someone with write access to the repo can start it. The workflow runs `android.yml`, `windows.yml`, and `server.yml` for that branch, and the app builds change the app's config on the build machine only. Nothing is committed and no tag is made.

| | Real app | Preview app |
| --- | --- | --- |
| Name | Botsman | Botsman Preview |
| Icon | Amber bot | Blue bot |
| App id | `dev.botsman.app` | `dev.botsman.app.preview` |
| Windows link scheme | `botsman` | `botsman-preview` |
| Version | The config file's version, such as `0.2.0` | `0.0.<run number>-preview+<config version>.<commit>`, such as `0.0.42-preview+0.2.0.abc1234` |
| Android version code | `major * 10000 + minor * 100 + patch` | The run number |
| Update feed | The `updates` release | The `preview` release |

The run number is the preview workflow's run counter. It grows with every run in the repo and never resets. It leads the version, so each preview is newer than the one before, whichever branch it came from and whatever version that branch's config file states. Semver ignores everything after `+` when it compares versions, so the config version and the commit there only name the code. Nothing guesses the next release's version.

The `preview` release holds the newest preview of each app and the server, with the same manifests as `updates`, and the server's `install.sh`. Each run replaces the parts it built, so every preview app is offered, and every preview server installs, the build from the last run, whichever branch that was. Runs wait for each other, so the last run started is the one the feed ends on. The preview build's manifest address names the repo the workflow runs in, so a fork's preview apps read the fork's own `preview` release without any file being edited.

The server needs no signing key. A preview app needs the signing keys to be published. Without them, for example in a fork with no keys set up, the workflow still builds the APK and the installer, keeps them as workflow artifacts for 7 days, and publishes nothing. Those builds install by hand and don't update themselves. Android installs a preview over an earlier one only when both carry the same signing key.

## Signing keys

| Secret in GitHub Actions | Used for |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` | Signing the APK. Android installs an update only when it carries the same key as the installed app. |
| `TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | Signing the Windows update. The matching public key is in `tauri.conf.json`. |

GitHub never shows a secret again, so the owner keeps a copy of both keys elsewhere. With a key lost, installed apps can't take another update and must be reinstalled by hand.

A fork uses its own keys, its own public key in `tauri.conf.json`, and its own manifest addresses for real releases: `plugins.updater.endpoints` in `tauri.conf.json` and `extra.updateManifestUrl` in `apps/android/app.json`. Preview builds set their manifest address from the repo they are built in. Its nightly feed follows from the stable address. [Testing changes](testing.md) covers a fork's preview apps and preview server.
