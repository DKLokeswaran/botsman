# Technology stack

## Choices

| Layer | Choice | Why |
| --- | --- | --- |
| Language | TypeScript, with a little Rust and Kotlin in the app shells | Pi Durable requires it on the server |
| Repo | One monorepo, pnpm 12.18.0 workspaces | The server and apps share code directly. See [why pnpm](#why-pnpm). |
| Runtime | Node 24, pinned to 24.21 in `.node-version` | Pi needs 22.19 or newer, and our Pi tests ran on 24.21. The server runs its TypeScript directly with Node's type stripping, with no build step. |
| Agent engine | Pi Durable 1.5.0, exact version | Crash recovery, durable waits, and many conversations in one store |
| Models | `pi-ai` | About 35 providers, including a built-in `opencode-go` |
| Claude subscription | `@anthropic-ai/claude-agent-sdk`, as a custom `pi-ai` provider | Runs the owner's own Claude Code login with Pi keeping control of tools and history |
| Skills | The loader from `pi-coding-agent` | Reads [Agent Skills](https://agentskills.io) `SKILL.md` folders |
| MCP | `pi-mcp`, with our own adapter into Pi Durable tools | A complete client with OAuth; Pi Durable has no adapter |
| HTTP and WebSocket | Fastify 5.12.7 with `@fastify/websocket` 11.3.4 | Node-only, with JSON Schema validation built in |
| Message schema | `pi-schema` | Already installed through Pi, no dependencies, no `eval`, and outputs plain JSON Schema. Fastify validates with it directly. Zod 4 appears only in the `claude-agent` module, because the Agent SDK's tool helper requires it. |
| Storage | One Pi SQLite file per bot, and `server.db` through `node:sqlite` with plain SQL | Per-bot backup. A few tables need no ORM. |
| Search | SQLite FTS5 | Built in, and tested with `node:sqlite` |
| Windows app | Tauri 2.12.5, React 19.3.0, Vite 8.3.8, Tailwind 4.3.5, shadcn | Tray, small installer, and WebView2 |
| Windows token storage | The `keyring` crate 4.2.0 | Writes to Windows Credential Manager from Rust |
| Markdown on Windows and web | `react-markdown` 10.1.0 with `remark-gfm` 4.0.1 | Renders to React elements with no raw HTML, and covers tables |
| Fonts | Orbitron, Inter, and Fragment Mono shipped inside each app, from the same complete `.ttf` files in `packages/tokens/fonts`. `fontFaces` in `tokens` lists them, and a new font goes there. The apps take each font's name and file path from it. Headings in Markdown, such as replies, memory files, and notes, use Inter semibold in normal case, so the text reads as one piece | Every app covers the same characters, so text looks the same on all of them. The apps draw the same offline, and ask no outside host for fonts |
| Web dashboard | The same React screens in a browser, served by the server | No screens to build twice |
| Android app | Expo 58.0.25, React Native 0.88.1. Native libraries at the versions `expo install` picks. | Native chat feel, and shares TypeScript with everything else |
| Keyboard | `react-native-keyboard-controller` | Tracks the keyboard natively |
| Chat list | Legend List's chat component, with FlashList as fallback | See [risks](../risks.md) for its open keyboard bug |
| Markdown | `react-native-enriched-markdown` | Native text, streaming, code highlighting, and tables |
| Android styling | React Native `StyleSheet` and a shared token file | NativeWind's Tailwind 4 version is still a release candidate |
| Alerts on Android | Our own Kotlin foreground service, as an Expo module | See [notifications](notifications.md) |
| Bot isolation | Bubblewrap, one sandbox per bot | An allow list of paths, separate processes per bot, no root after install, and about 30 ms to start |
| Windows HTTP | Tauri's HTTP plugin, which sends each request from Rust | The webview's origin differs from the server's, so a request from the page would need CORS headers on the server. Rust has no such rule. `client-core` takes `fetch` as an input, so the API client is written once. |
| App updates | Tauri's updater plugin on Windows, and our own installer step on Android | See [versions and releases](#versions-and-releases) |
| Hosting | A systemd user service, TLS from Tailscale Serve or Caddy | One process on one VPS, under a normal user |
| Builds and checks | GitHub Actions | See [GitHub Actions](#github-actions) |
| Tests | Vitest 5.0.5, using Pi's faux model provider through a scripted test model | Tests run with no model bills. M1 has no test against a real model. |
| Type checks | TypeScript 6.0.3, `tsc` with no emit | Checks the sources Node runs as they are |
| Import rules | dependency-cruiser 18.8.0 | Checks where each import resolves, so a relative path can't get around a rule. One command for agents and CI. See [import rules](#import-rules). |
| Code rules | ESLint 10.14.0 with `@typescript-eslint/parser` 8.72.1, and stylelint 18.0.0 | Only the rules below, most of them the repo's own, with no shared rule sets. See [code rules](#code-rules). |
| Copied code | jscpd 4.3.0 | Compares files across packages, which ESLint can't. It only reports. See [code rules](#code-rules). |

## Repo layout

```text
apps/windows            thin Tauri shell around pc-ui
apps/web                thin browser shell around pc-ui
apps/android            Expo app, its screens, and Kotlin module
packages/protocol       message schema and types
packages/client-core    shared logic and hooks
packages/pc-ui          React screens for Windows and web
packages/tokens         design tokens, font files, and the app icon
server                  the Botsman server
deploy                  install script, systemd unit, and AppArmor profile
mockups                 clickable UI reference
docs                    this documentation
```

## Import rules

Each package imports only the packages below it:

```mermaid
flowchart LR
    protocol --> core["client-core"]
    protocol --> server
    core --> pcui["pc-ui"]
    tokens --> pcui
    core --> android["apps/android"]
    tokens --> android
    pcui --> windows["apps/windows"]
    pcui --> web["apps/web"]
    core -.-> integration["tests/integration"]
    server -.-> integration
```

The dashed arrows are test code only. `tests/integration` ships nothing, and no package depends on it.

`pnpm lint:imports` checks these rules with dependency-cruiser, from `.dependency-cruiser.cjs` at the repo root. It runs on every pull request, and anyone changing imports runs it before finishing. A rule checks where an import resolves on disk, so a relative path into another package breaks it the same way the package's name does.

1. `protocol` imports no other workspace package.
2. `tokens` imports no other workspace package.
3. `client-core` imports only `protocol`.
4. `server` imports only `protocol`, and so do its tests.
5. Nothing outside `server` imports from it, except `tests/integration`.
6. `pc-ui` imports only `client-core` and `tokens`. It takes the protocol's types from `client-core`.
7. `apps/android` imports only `client-core` and `tokens`, never `protocol` or `pc-ui`.
8. `apps/windows` and `apps/web` import only `pc-ui`. It re-exports the types they need.
9. No app imports another app.
10. Only the server's `engine` module imports Pi Durable. The server's tests may import it to test the engine.
11. Only the server and `protocol` import Pi packages, and `protocol` imports only `pi-schema`. Apps never see Pi's formats, so a Pi upgrade changes no client code.
12. Code that ships imports only its own package's dependencies. Tests, scripts, config files, and type-only imports may use devDependencies, and a peerDependency also listed as a devDependency for type checks counts as a dependency.
13. In `client-core/src`, only the `react` folder imports React, and nothing outside that folder imports from it. The rest stays plain TypeScript, so the integration tests use it and it is tested without rendering.
14. `tests/integration` imports only `server`, `protocol`, and `client-core`.
15. No import leads out of a package and back into it, so no two packages depend on each other, even through devDependencies.
16. Nothing outside `tests/integration` imports from it.

The re-exports behind rules 6 and 8 carry types only, through `export type *`, so the protocol's and `client-core`'s functions stay out of the screens and shells.

A test that checks how packages work together, such as `client-core` handling real server output, is an integration test, and lives in `tests/integration`. A unit test uses only its own package.

## Code rules

`pnpm lint` runs the import rules above, then ESLint from `eslint.config.js` and stylelint from `stylelint.config.js`, both at the repo root. The repo's own rules are in `lint/`. It runs on every pull request, and every change runs it before finishing.

| Rule | Where | Why |
| --- | --- | --- |
| Complexity at most 10 | Code that ships | Functions stay small enough to read. |
| Complexity at most 8, with a warning above 6 | Screens and their components on both apps | A screen that branches more than this is usually deciding something. It only warns above 6, because showing and hiding parts of a screen also counts. |
| At most 50 lines per function, not counting blank lines and comments | Code that ships | Same reason. |
| A warning for a named function that only passes its parameters to another function | Code that ships | Small functions shouldn't turn into wrappers that add no meaning. It warns rather than fails, because some wrappers hide a private member on purpose. |
| No `eval`, `new Function`, or code in a string passed to a timer | All TypeScript | A string from a bot or a web page must never run as code. |
| No outside font host, in code or stylesheets, and no stylesheet loaded from another host | All TypeScript and stylesheets | Fonts ship inside the apps. |
| No `dangerouslySetInnerHTML` and no `rehype-raw` | Client packages | Replies render Markdown with no raw HTML. |
| No hex colours | Client packages and stylesheets outside `tokens` | Colours come from the `tokens` package. |
| The app's name is never written out | Client packages | It comes from `APP_NAME`, so a preview build says Botsman Preview. |
| No `fetch`, `WebSocket`, `localStorage`, `sessionStorage`, `indexedDB`, `expo-sqlite`, or `expo-secure-store` | Screens and their components on both apps | Screens hold no logic. They reach the network and storage through `client-core` and the platform shells. |
| No call on the server's client, such as `client.updateBot()` | Screens and their components on both apps | The hook in `client-core` that makes the call also holds its busy state, its error, and what it sends, so the apps don't repeat them. |
| No `filter`, `find`, `some`, `every`, `reduce`, `sort`, or their variants | Screens and their components on both apps | Choosing and combining data is logic. `map` is allowed, because it draws a list. |
| `process.env` only in `server/src/config.ts` | The server's code | The server reads its settings in one place and never reads provider keys from its environment. |

TypeScript's `noUnusedLocals` and `noUnusedParameters` fail the type check on unused imports, variables, and parameters.

`pnpm lint:copies` lists code copied between packages, with jscpd. It never fails a pull request, because the two apps' screens match in layout on purpose and it can't tell that from repeated logic. It isn't part of `pnpm lint`. CI runs it as its own step.

CI runs every check even when an earlier one failed, with each linter as its own step, so one run shows every failure.

Code that ships is `src/` in every package and app, and Android's `app/`. Tests, scripts, and config files are left out of the size rules. Client packages are `pc-ui` and the three apps.

## Versions and releases

Three parts have their own version and their own tag.

| Part | Tag | How it reaches the owner |
| --- | --- | --- |
| Server and web dashboard | `server-v<version>` | GitHub Actions builds the server with the dashboard in it, and `install.sh` downloads it |
| Windows app | `windows-v<version>` | GitHub Actions builds the installer, and the server hands it to the app |
| Android app | `android-v<version>` | GitHub Actions builds the APK, and the server hands it to the app |

The dashboard shares the server's version because each server build holds it. It can't be released alone, and it can't fall out of step with the server. The Windows app runs the same `pc-ui` screens and still has its own version, because it holds Windows-only code and sits on a device that can lag behind. The shared packages have no version of their own. A change to one of them means a new release of each part it affects.

Each part's version lives in one file, and its release workflow refuses a tag that disagrees with it: `apps/android/app.json`, `apps/windows/src-tauri/tauri.conf.json`, and `server/package.json`. The server reads its version from `server/package.json` at startup. The `version` fields in the other `package.json` files and in `Cargo.toml` mean nothing.

Updating a server takes a published build, never whatever is newest on `main`. The server reads `server.json` from its repo's `updates` release, or `nightly` on the nightly track, once a day and reports the version in `/api/health`. The apps and the dashboard show the update command in Settings, because an app can't update the server. Updating from an app is left for later.

### How the server is installed

One command downloads a built server and starts it as a systemd user service. The same command updates it. The server runs directly on the host, and needs no Node, git, pnpm, or clone there.

| Alternative | Why not |
| --- | --- |
| Docker | Bot sandboxes don't start in a container unless seccomp, AppArmor, and Docker's `/proc` protection are off. Each bot folder would have to be mounted in advance, bots would get the image's tools instead of the host's, and `host_bash` would need a privileged container. |
| npm package | Node doesn't run TypeScript from `node_modules`, so it needs a compile step, and publishing needs an npm account. |
| A script that clones | It still needs git, pnpm, and a build on the server. |
| Single executable | It works, but Node still marks the feature as in development, and the Node servers surveyed ship a folder instead, as VS Code Server and code-server do. |
| `.deb` package | Every update needs root, and it covers only Debian and Ubuntu. |

- The program goes in `~/.local/lib/botsman`, apart from the data in `~/.botsman`, so replacing it can't touch data. It sits in the owner's home because the server runs as the owner and an update needs no root.
- An update replaces the program folder. The previous version isn't kept; a broken release is fixed by a newer one.
- There is no `botsman` command. The install command covers installing and updating.
- The script never deletes the clone an older server ran from, because it is the owner's folder. If a clone sits at `~/.local/lib/botsman` itself, the script stops and asks for it to be moved.
- The apps show every server the install command, including one that still runs from a clone. Such a server doesn't report its repo, so it gets the command for `DKLokeswaran/botsman`, even on a fork. Botsman has no outside users yet, so this case gets no handling of its own.
- The program folder holds a built product, not a copy of the repo: the server is packed into one JavaScript file with everything it imports, so there is no source code and no `node_modules`.
- The build brings its own Node, so the owner installs none and the server always runs on the version it was tested with. Each CPU type therefore has its own build.
- Files the server needs beside its code are found through `server/src/release/product.ts`, which tells an installed server from a checkout. Pi's provider sign-ins load from separate files by default, so `provider-catalog.ts` registers them to be packed in.

### Preview builds

Testing a change never takes a real version number, never replaces an installed app, and never runs on the real server.

- **Preview apps** have their own app id, `dev.botsman.app.preview`, and name, Botsman Preview, so they install next to the real apps with their own data and sign-in. Both names are defined once, in `client-core` (`APP_NAME` and `PREVIEW_APP_NAME`), and the preview workflow writes the preview name into the app's config. Each app reads its shown name from its own config, the Expo app name on Android and the Tauri product name on Windows, and passes it to the shared code, which gives it to every screen. A preview app also has its own [icon](overview.md#app-icon). The web dashboard has no build of its own, so it takes the name of the server that served it: Botsman Preview on a preview server, Botsman otherwise. Their version is `0.0.<run number>-preview+<config version>.<commit>`. The run number leads, so previews are ordered by run whatever version each branch states, and no guess at the next release's version is needed. The config version and the commit after `+` name the code; semver ignores them when it orders versions. They update from their own feed, so the real apps only ever see real releases. Only someone with write access starts a preview build, by hand.
- **A preview server** runs the newest preview build under its own systemd unit, port, program folder, and data folder, installed by the `preview` release's install script with `--preview`. Like the preview apps, it takes the last build published, whichever branch that came from. It reports its version, branch, and commit, and is never offered a release. When an app needs a newer server, the "Update the server" screen shows the preview install command.

All preview apps share one feed, and the last build published is the one they are offered. One maintainer publishes previews, so that is the build wanted. With several maintainers, a feed per branch would stop one person's preview replacing another's on their devices.

[Releasing](../operations/releases.md#preview-builds), [running the server](../operations/server.md#preview-server), and [testing changes](../operations/testing.md) have the details.

A fix to one app needs only that app's tag. A fix to the server needs only the server's tag, and the apps offer no update.

### Protocol version

The apps and the server update separately, so an app can be newer than its server. The `protocol` package holds one whole number that tells an app whether the server is new enough. It is separate from the version.

- **Raise `PROTOCOL_VERSION` by one when an app starts to need something a released server doesn't have**, in the same change. For example, an app gets a search box that calls a new search route. The number stays the same when the apps work without the server's change, such as a new optional field they don't show, or when the change is only on one side.
- **Raise `OLDEST_ACCEPTED_PROTOCOL` only when the server drops something older apps need**, and only after both apps have a stable release that works without it. A nightly release doesn't count, because stable users don't have it. Until then the server keeps accepting the older numbers.
- An app never works around a missing server feature, and there is no list of features or app versions. An app that doesn't fit its server doesn't connect.
- The pull request checklist asks about both numbers.

How the number is used:

- The server reports the oldest number it accepts and its current number in `/api/health`. Both start at 1.
- Each app has its number built in, and `client-core` checks it before connecting.
- An app below the server's range shows "Update the app" and offers the update. An app above the range shows "Update the server". Neither connects until the versions fit.
- An app update whose number is above the server's range isn't offered. Settings shows "A newer version is available, but your server needs updating first". After the server is updated, the app offers the update the next time it checks.
- An exception: the selected models, the switch that selects new ones, and the route that saves both were added while the number stayed at 1, because the owner is the only user. An app with them connects to an older server, but its pickers are empty and choices can't be saved, so the server is updated first.
- An exception: alerts gained the text they show, the routine failures type replaced the routine and skill creation types, and the number stayed at 1, because the owner is the only user. An app with them connects to an older server, but its background connection drops every alert as unreadable and the dashboard's notifications have no text. An older app's switches for the removed types no longer save. So the server is updated first.
- An exception: the main bot's host shell setting was added while the number stayed at 1, because the owner is the only user. An app with it connects to an older server, but the main bot's settings screen fails to open. So the server is updated first.
- Another exception: the `live_patch` chat event replaced `live` while the number stayed at 1, because the released 0.1.0 apps had no users yet. A 0.1.0 app's chat screen breaks on a newer server.

### Where the apps get updates

The apps fetch updates from the repo's GitHub Releases. The repo is public, so they need no token, and every surveyed project with standalone clients updates them from a release host. The server takes no part in app updates.

GitHub marks only one release in a repo as the latest, and Botsman has three lines of tags. So one release with the fixed tag `updates` holds a small manifest file for each app and for the server, and each part's release workflow replaces its manifest after the build is published. A manifest gives the app version, its protocol number, the file's address, and its signature or digest. An app installs a build only when the build is newer than itself and its protocol number is inside the range of the server it is connected to.

- **Windows.** Tauri's updater reads `windows.json` from the `updates` release. Tauri refuses an update without a valid signature, and that check can't be turned off.
- **Android.** The app reads `android.json`, downloads the APK, checks its SHA-256 digest against the manifest, and installs it through Android's package installer. This needs the `REQUEST_INSTALL_PACKAGES` permission and the owner's "install unknown apps" grant. Android accepts the update only when both APKs carry the same signing key.

### Release tracks

An install follows one of two tracks. Stable gets tagged releases only. Nightly gets builds of `main` between them, and the next stable release too. Both are the same app and server with the same data.

- **Each part has its own track.** A nightly phone app can use a stable server, so a change to one part never waits for another part's nightly. The apps have a Stable or Nightly choice in Settings, saved on that device under `botsman.track`. The install command the owner runs decides the server's track, and the script writes it into the unit as `BOTSMAN_TRACK`, which `/api/health` reports as `track`. The dashboard comes with the server and has no track.
- **Each track has its own feed.** Stable reads the `updates` release, and nightly reads the same files from a release with the fixed tag `nightly`. The app is built with only its stable address, and `client-core` works out the nightly one from it, so a fork's app stays on the fork. A preview app reads the preview feed, so it has no tracks and shows no choice. A feed with nothing published counts as no newer build.
- **Tracks only move forward.** A nightly version, such as `0.3.1-nightly.20261222.57+abc1234`, is newer than the stable release it follows and older than the next one. An app moved back to stable keeps its nightly build until a stable release is newer, and Settings says so. The install script refuses to put an older server in place, because the database only moves to newer formats. A server that joins nightly is backed up first, into a folder the daily cleanup never touches.
- **Nightlies are started by hand**, from `main` only, only on a commit whose checks passed, and only for a part whose version is published as a stable release that has tracks. Each build is kept as its own pre-release. The workflow computes the version, so no commit is needed. [Nightly builds](../operations/releases.md#nightly-builds) has the steps and the rules that keep the tracks in order.
- **A nightly Android app keeps the stable version code.** Android compares only that code, and it accepts an equal one. The next stable release has a higher code, so it always installs over a nightly.
- **Changing the track checks the new feed at once** and drops what the old one offered. The choice is off while a check or an install runs.
- **Windows checks through its own Rust command**, `check_for_update`, because Tauri's JavaScript can't change the manifest's address. Tauri still checks the signature.

Someone who forks Botsman sets their own repo address and signing keys at build time.

Preview apps read the same kind of manifests from a second fixed release, `preview`. Their manifest address names the repo they were built in, so a fork's previews read the fork's feed.

The Tauri updater key and the Android keystore are GitHub Actions secrets. Losing either key means installed apps can't take another update, so the owner keeps a copy of both outside GitHub.

[Client versioning and updates](../research/client-versioning-and-updates.md) surveys how 18 other projects handle this.

## Model lists

Pi ships each provider's models as files in its package, so they are as old as the installed Pi. `pi.dev` publishes a newer list for each provider and Pi version, and the server syncs with it at startup and then once a day, in `server/src/providers`.

- The request names the version Pi reports for itself, `PI_AI_VERSION`, so a Pi upgrade changes the list without another edit. A list never has models that need a newer Pi. Getting those takes a Pi upgrade.
- The synced list replaces the built-in one. Pi's own refresh merges the two, which would never remove a model, so the server wraps each provider and serves its saved list. The built-in list serves until the first sync.
- The lists are saved in `server.db` with their Pi version and ETag. A list saved for another Pi version isn't served: after a Pi upgrade the built-in list serves until the first sync succeeds, usually within seconds, and a model that isn't on it can't run until then. An unchanged list answers 304 and isn't downloaded again.
- A model is new when it wasn't on the provider's last saved list, whichever Pi version that list was for. Before the first sync, it is compared with Pi's built-in list. So with new models selected automatically, the models a Pi upgrade brings are selected too, and so is a model that left the list and came back, even if the owner had left it unselected.
- A failed request, an empty list, or one malformed entry changes nothing and writes a log line. The server tries the providers that failed again after 1, 5, 15, 30, and 60 minutes, and then waits for the next daily sync. A request to a model carries the owner's key, so a list is also refused when a model is on a host that Pi's built-in list doesn't use for that provider.
- Automated tests use made-up lists and never contact `pi.dev`. `BOTSMAN_SYNC_MODELS=0` turns the sync off.

## GitHub Actions

The repo is public, so standard GitHub-hosted runners are free.

- Type checks and tests run on every pull request, on Linux, including pull requests from forks.
- The Windows installer and the Android APK build on their tag, when started by hand, and on a pull request that changes that app or the packages it uses. Tests and Markdown files don't count, because they never go into the app. A pull request builds when it's ready for review, and again on each push. A draft builds only with the `build-apps` label: adding the label builds it, and each push after that builds again until the label is removed. A pull request from a fork never builds them, label or not, because they take the slowest runners and would run anyone's code.
- `main` takes changes only through a pull request, and only once three checks pass or are skipped: "Type checks, tests, and the dashboard build", "Build the APK" and "Build the installer". A skipped build counts as passed, which lets through a pull request with nothing for that app. The rule is a GitHub ruleset on `main`, with no one allowed to bypass it. A draft can't merge, so its builds wait until it's ready for review.
- A push whose commit message contains `[skip ci]` runs no workflows at all. On a pull request, that leaves the required checks waiting, so it can't merge until the next push.
- The `Preview apps` workflow builds and publishes preview apps and the preview server from a chosen branch. It runs only when started by hand, which needs write access.
- The `Nightly` workflow builds the ticked parts from `main` and publishes them to the nightly track. It also runs only when started by hand.
- A `server-v*` tag checks that it names the version in `server/package.json`, then builds and publishes the server for x64 and arm64. Every pull request builds the x64 server too, without publishing it.
- Build artifacts are kept for a short time.
- The Android and Windows workflows share the step that finds a pull request's changes, `.github/actions/changed-files`, and the release publishing in `scripts/release.ts`. Each keeps its own copy of the pull request condition, because GitHub reads a job's condition only from its workflow file.

## Why pnpm

A sample repo with this stack's packages was built on one Ubuntu 24.04 x86-64 server, as of 2026-11-06. It had the planned Android libraries, Expo Router, a Kotlin module, `pc-ui` shared by two shells, and the server's packages. Install times come from single runs.

| | Bun 1.4.4 default | Bun 1.4.4 hoisted | pnpm 10.34.9 | pnpm 12.18.0 |
| --- | --- | --- | --- | --- |
| Clean install | 30 s | 30 s | 48 s | 34 to 37 s |
| Duplicate Expo modules | Yes | No | No | No |
| Blocks undeclared imports | Yes | No | Yes | Yes |
| Android release APK | Built | Built | Built | Not built |
| Tauri Linux package | Built | Built | Built | Built |
| Windows `.exe` compile | Passed | Passed | Passed | Not run |
| Web build and server checks | Passed | Passed | Passed | Passed |

Botsman uses pnpm 12.18.0. pnpm has no LTS line. Its [security policy](https://github.com/pnpm/pnpm/blob/main/SECURITY.md) lists no end date for 12.x, and ends 10.x and 11.x on 2027-04-30. [Expo's monorepo guide](https://docs.expo.dev/guides/monorepos/) supports pnpm directly, and if a library breaks under isolated installs, its fix is `nodeLinker: hoisted`.

pnpm 12 is a Rust rewrite, first released on 2026-08-26. [Its release post](https://pnpm.io/blog/releases/12.0) calls it stable, and commands, settings, and lockfile format carry over from pnpm 11, which is the fallback. Its security policy still calls the Rust port not production ready. We found no public reports for pnpm 12 with Expo, React Native, or Tauri, in either direction.

In the sample, Gradle died in both of pnpm 12's Android builds, and the kernel log shows the 7 GB container limit killing a Java process. No APK has been built with pnpm 12. The same limit let pnpm 10 and Bun finish.

Bun's default install hits an [open bug](https://github.com/oven-sh/bun/issues/46208) that makes `expo-doctor` fail on duplicates, and Bun's hoisted install gives up the undeclared import check. npm and Yarn were slower in an earlier comparison, at 121 s and 82 s against pnpm's 22 s and Bun's 10 s on a smaller sample, and both allow undeclared imports.

Server checks imported the Pi packages and the Agent SDK under Node 24, then ran FTS5, HTTP, WebSocket, and the SDK's `claude` program. The server stays on Node.

## Build notes

- **Markdown library.** `react-native-enriched-markdown` needs its install script allowed, through `allowBuilds`. The script downloads the code highlighting and math files, and its source says a build without them still succeeds with those features missing. The package is about 256 MB once they are in. Other dependencies' install scripts stay blocked.
- **Legend List.** Import it from `@legendapp/list/react-native`, because the package root doesn't resolve.
- **Android builds.** A clean release build took about 21 minutes on 4 CPUs for one CPU architecture, and made a 44 MB APK. Allow more than 7 GB of memory. On GitHub Actions the same build takes about 13 minutes. The workflow builds for `arm64-v8a` only, and signs by passing the keystore to Gradle as `android.injected.signing` properties, so the generated Android project needs no signing config of its own.
- **Ignore rules.** `apps/android/.gitignore` ignores `/android/`, the generated project, with the leading slash. Without the slash the rule also hides `modules/*/android`, where the Kotlin modules live.
- **Babel preset.** `babel-preset-expo` is a direct dependency of the Android app. Gradle runs the bundler from inside the generated project, where pnpm does not expose Expo's own copy.
- **Light theme accents.** The light scheme's green, cyan, mint, and blue come from the mockups. Its magenta, `#a01f66`, is our own, because neither the mockups nor `DESIGN.md` give one.
- **Windows builds.** Install pnpm through npm, because [Windows Defender can block its standalone executable](https://pnpm.io/installation). Build on Windows. Tauri documents building from Linux as [a last resort](https://v2.tauri.app/distribute/windows-installer/), and Debian 12's NSIS 3.08 is too old to make the installer.
- **Tauri.** Stay on Node 24, because [the CLI crashes on Node 26](https://github.com/tauri-apps/tauri/issues/16366). [Tauri CLI 2.12 can break Linux bundling](https://github.com/tauri-apps/tauri/issues/16250) when `tray-icon` is enabled only for Windows.
- **What has run.** As of 2026-11-16, with pnpm 12.18.0: GitHub Actions builds a signed release APK, and it runs on a Samsung SM-A217F with Android 12. On that phone the Kotlin module, the `protocol` package, Legend List, the Markdown view, the keyboard controller, and an HTTPS request to a server on the tailnet all work. The same phone updated itself through several test builds with the in-app Install, reading the manifest from GitHub Releases, and stayed signed in. On those builds the bot list's activity line, bot info, memory, notes, settings, the model picker, and the slash menu run on it. The background alerts service runs as a foreground service with its ongoing notification, an approval alerted while the app was closed, and tapping the alert opened that bot's chat. GitHub Actions also builds the Windows installer with its update signature, on `windows-latest`. The web dashboard builds with Vite and runs in a browser against a real server. Both Vite and Metro bundle the `protocol` package, with its `.ts` import paths and `pi-schema`, unchanged.
- **Not yet run.** The Windows installer has not been launched on Windows. The owner does that by hand.
- **Runner memory.** Gradle needs more than 7 GB, so the APK builds on GitHub's standard Linux runner for public repos.

## Why Expo for Android

Chat is most of this app, and it decides the choice. Capacitor would share all screens with Windows, but its chat has the weaker foundation:

- Android 15 and 16 edge-to-edge keyboard bugs are open against Capacitor ([#8432](https://github.com/ionic-team/capacitor/issues/8432)), and a chat app opens the keyboard constantly.
- Developers favour React Native for long lists and interactive screens, and Capacitor for sharing a web UI. A chat screen is a long, dynamic list.
- No benchmark comparing the two for chat exists, so this rests on reports and on the native parts available.

Three reviewers scored Capacitor higher when chat feel counted for 25% of the decision. React Native wins once chat feel counts for 47 to 62%, and chat is the product's first priority.

The cost is real. Every screen gets built twice, and shadcn doesn't carry over to Android. Shared `client-core`, shared hooks, and shared tokens keep behaviour and looks together.

Kotlin was ruled out because login, reconnect, and catch-up would have to be rewritten, and the Software Mansion markdown library lists streaming for React Native but not for its standalone Android SDK. Tauri's Android support is too rough, by the reports we found. Flutter and Compose Multiplatform can't share code with the TypeScript server and Windows app.

## Why not one UI for both apps

Running the Expo web build on Windows would make the desktop feel like a stretched phone app, and Windows is a first-class target. Mixing Capacitor and React Native in one Android app would run two JavaScript engines and two sets of tooling, to host a few small screens. If a heavy screen is ever not worth rebuilding, Expo can show it in a WebView.

## Cost

Expo, React Native, Capacitor, and Tauri are free. Expo's paid EAS cloud service is optional, and apps build locally. Google Play charges a one-time $25, and only if we publish there.

## Sources

- [Capacitor keyboard issue #8432](https://github.com/ionic-team/capacitor/issues/8432)
- [Bret Cameron: React Native vs Capacitor](https://www.bretcameron.com/blog/react-native-vs-capacitor-why-i-use-both)
- [Expo keyboard-controller docs](https://docs.expo.dev/versions/v58.0.0/sdk/keyboard-controller/)
- [Legend List keyboard docs](https://legendapp.com/open-source/list/v3/react-native/keyboard-and-animated/)
- [Enriched Markdown supported features](https://github.com/software-mansion/react-native-enriched-markdown/blob/main/docs/docs/introduction/supported-features.md)
- [NativeWind v5](https://www.nativewind.dev/v5)
- [Expo: work with monorepos](https://docs.expo.dev/guides/monorepos/)
