#!/usr/bin/env bash
# Installs the Botsman server for the current user, or updates it: downloads the newest published server, sets up bubblewrap
# and its AppArmor profile, and starts a systemd user service. Installing bubblewrap and the profile needs root, and so
# does lingering when logind refuses it. The server comes with its own Node.
#
#   curl -fsSL https://github.com/DKLokeswaran/botsman/releases/download/updates/install.sh | bash
#       Installs the newest server release, or updates to it.
#   curl -fsSL https://github.com/DKLokeswaran/botsman/releases/download/nightly/install.sh | bash -s -- --nightly
#       Installs the newest nightly build, or moves the server to the nightly track. The command without --nightly moves
#       it back once a stable release is newer.
#   curl -fsSL https://github.com/DKLokeswaran/botsman/releases/download/preview/install.sh | bash -s -- --preview
#       Installs the newest preview build as a preview server, next to the real one.
#
# A server that runs from a clone of the repo moves to the published one and keeps its data. The clone is left alone.
set -euo pipefail

# The repo to install from. Publishing this script from a fork writes the fork's name here.
REPOSITORY="DKLokeswaran/botsman"
WORK=""
STAGED=""

say() { printf '\n==> %s\n' "$*"; }
fail() { printf '\nerror: %s\n' "$*" >&2; exit 1; }

# The real server and a preview server each have their own program folder, service, port, and data, so neither touches
# the other. Nightly is the real server on another release track, with everything else the same. The program folder is
# replaced on every update, and the data folder never is.
configure() {
  TRACK="stable"
  case "$*" in
    "")
      CHANNEL="updates" SERVICE="botsman" DESCRIPTION="Botsman server" PORT="7600" PREVIEW="0"
      ;;
    --nightly)
      CHANNEL="nightly" SERVICE="botsman" DESCRIPTION="Botsman server" PORT="7600" PREVIEW="0" TRACK="nightly"
      ;;
    --preview)
      CHANNEL="preview" SERVICE="botsman-preview" DESCRIPTION="Botsman preview server" PORT="7601" PREVIEW="1"
      ;;
    "--preview "*) fail "--preview takes no branch: it installs the newest preview build. Build your branch with the Preview apps workflow first." ;;
    *) fail "Unknown options: $*. The options are --nightly and --preview." ;;
  esac
  APP_DIR="$HOME/.local/lib/$SERVICE"
  DATA_DIR="$HOME/.$SERVICE"
  BACKUP_DIR="$HOME/.$SERVICE-backups"
  UNIT="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user/$SERVICE.service"
  RELEASES="${BOTSMAN_RELEASES_URL:-https://github.com/$REPOSITORY/releases/download}"
}

# Run from a clone, the script installs from the GitHub repo the clone came from, so a fork's server stays on the fork.
use_clone_repository() {
  local folder origin name
  # Piped into bash, the script has no file of its own.
  [ -n "${BASH_SOURCE[0]:-}" ] || return 0
  folder="$(dirname "${BASH_SOURCE[0]}")"
  [ -f "$folder/../server/package.json" ] || return 0
  origin="$(git -C "$folder" remote get-url origin 2>/dev/null)" || return 0
  name="$(printf '%s\n' "${origin%.git}" | sed -nE 's#^.*github\.com[:/]([A-Za-z0-9-]+/[A-Za-z0-9._-]+)$#\1#p')"
  if [ -n "$name" ]; then REPOSITORY="$name"; fi
}

check_tools() {
  local tool
  for tool in curl tar sha256sum systemctl; do
    command -v "$tool" >/dev/null || fail "$tool is required. Install it, then run this again."
  done
}

# Stops when a clone of the repo sits where the program goes, because installing replaces that folder.
check_program_folder() {
  if [ -e "$APP_DIR/.git" ]; then fail "$APP_DIR is a git clone, and the program goes there. Move the clone somewhere else, then run this again."; fi
}

# The published builds cover 64-bit Intel, AMD, and Arm machines.
find_platform() {
  case "$(uname -m)" in
    x86_64) PLATFORM="linux-x64" ;;
    aarch64 | arm64) PLATFORM="linux-arm64" ;;
    *) fail "There is no Botsman server for this machine's CPU type, $(uname -m)." ;;
  esac
}

clean_up() {
  if [ -n "$WORK" ]; then rm -rf "$WORK"; fi
  if [ -n "$STAGED" ]; then rm -rf "$STAGED"; fi
}

# Reads a text value from the lines given. Publishing writes the manifest with one field per line.
field() {
  sed -nE "s/^ *\"$1\": \"([^\"]*)\",?$/\1/p" | head -n 1
}

# True when the first version is older than the second. A nightly such as 0.3.1-nightly.20261222.57 comes before 0.3.1:
# "~" is the one character sort -V puts before the end of a version. What follows a "+" doesn't count.
is_older() {
  local first="${1%%+*}" second="${2%%+*}"
  first="${first/-/\~}" second="${second/-/\~}"
  [ "$first" != "$second" ] && [ "$(printf '%s\n' "$first" "$second" | sort -V | head -n 1)" = "$first" ]
}

# Stops before the server would go back to an older version, because its database may already be in a newer format that
# the older version can't read. A preview server may go back, because it moves between branches.
refuse_older() {
  local installed
  if [ "$PREVIEW" = "1" ] || [ ! -f "$APP_DIR/product.json" ]; then return; fi
  installed="$(field version < "$APP_DIR/product.json")"
  if [ -n "$installed" ] && is_older "$VERSION" "$installed"; then
    fail "This server runs $installed, and the newest version on the $TRACK track is $VERSION, which is older. A server can't go back to an older version, so nothing was changed. Run this again when a newer version is out on the $TRACK track."
  fi
}

# Downloads the newest build, checks it, and unpacks it next to the program folder. The running server isn't touched.
download_server() {
  local manifest build url sha256
  say "Downloading the newest $DESCRIPTION"
  manifest="$(curl -fsSL "$RELEASES/$CHANNEL/server.json")" ||
    fail "Couldn't read the newest build from $RELEASES/$CHANNEL. If a release was just made, try again in a few minutes."
  build="$(printf '%s\n' "$manifest" | sed -n "/\"$PLATFORM\"/,/}/p")"
  VERSION="$(printf '%s\n' "$manifest" | field version)"
  url="$(printf '%s\n' "$build" | field url)"
  sha256="$(printf '%s\n' "$build" | field sha256)"
  [ -n "$url" ] && [ -n "$sha256" ] || fail "The newest build has no download for $PLATFORM."
  refuse_older

  WORK="$(mktemp -d)"
  curl -fL --progress-bar -o "$WORK/server.tar.gz" "$url" || fail "Couldn't download server $VERSION."
  printf '%s  %s\n' "$sha256" "$WORK/server.tar.gz" | sha256sum --check --status ||
    fail "The download doesn't match its checksum, so it wasn't installed. Run this again."
  STAGED="$APP_DIR.new"
  rm -rf "$STAGED"
  mkdir -p "$STAGED"
  tar -xzf "$WORK/server.tar.gz" -C "$STAGED" --strip-components=1
}

# Bots never run unsandboxed, so bubblewrap must be on the host.
install_bwrap() {
  if command -v bwrap >/dev/null; then return; fi
  say "Installing bubblewrap (needs sudo)"
  sudo apt-get update
  sudo apt-get install -y bubblewrap
}

bwrap_works() {
  bwrap --unshare-user --ro-bind / / true 2>/dev/null
}

# Ubuntu 24.04 and later block user namespaces unless a program has a profile. The profile covers /usr/bin/bwrap only;
# the restriction stays on for everything else. Checking bwrap itself, not the profile file, also loads a profile
# that was copied but never loaded. If bwrap still fails afterwards, the profile was not the cause, so the script
# says so and carries on; the server explains the failure in /api/health and runs no bots.
install_apparmor_profile() {
  local restricted="/proc/sys/kernel/apparmor_restrict_unprivileged_userns"
  if [ ! -f "$restricted" ] || [ "$(cat "$restricted")" != "1" ]; then return; fi
  if bwrap_works; then return; fi
  say "Installing the AppArmor profile for bwrap (needs sudo)"
  sudo install -m 0644 "$STAGED/setup/apparmor-bwrap" /etc/apparmor.d/bwrap
  sudo apparmor_parser -r /etc/apparmor.d/bwrap
  bwrap_works || echo "warning: bwrap still can't create a sandbox, so bots won't run. /api/health gives the reason."
}

# True when the installed service runs from somewhere other than the program folder, which means a clone of the repo.
runs_from_clone() {
  [ -f "$UNIT" ] && ! grep -qxF "WorkingDirectory=$APP_DIR" "$UNIT"
}

# True when a stable server is about to move to the nightly track.
joins_nightly() {
  [ "$TRACK" = "nightly" ] && [ -f "$UNIT" ] && ! grep -qxF "Environment=BOTSMAN_TRACK=nightly" "$UNIT"
}

# A folder the installed service uses, which the owner may have set in a systemd override, or else the default given.
service_folder() {
  local folder
  folder="$(systemctl --user show "$SERVICE.service" --property=Environment --value | xargs -n 1 printf '%s\n' | sed -n "s/^$1=//p")"
  printf '%s\n' "${folder:-$2}"
}

# Backs up the data into the folder given, and keeps that many backups there.
back_up_data() {
  local data backups="$1" keep="$2"
  data="$(service_folder BOTSMAN_DATA_DIR "$DATA_DIR")"
  if [ ! -f "$data/server.db" ]; then return; fi
  say "Backing up $data to $backups"
  BOTSMAN_DATA_DIR="$data" BOTSMAN_BACKUP_DIR="$backups" BOTSMAN_BACKUP_KEEP="$keep" \
    "$STAGED/node" "$STAGED/out/backup.js" || fail "The backup failed, so nothing was changed."
}

# Backs up before a server moves off its clone or joins the nightly track. The first goes with the server's own backups,
# and the highest limit means it removes none of them. The second is the only way back to stable before its next release,
# so it has its own folder, where the server's daily cleanup never removes it. Only the newest one there is kept.
back_up_before_move() {
  local backups
  backups="$(service_folder BOTSMAN_BACKUP_DIR "$BACKUP_DIR")"
  if joins_nightly; then
    back_up_data "$backups-before-nightly" 1
  elif runs_from_clone; then
    back_up_data "$backups" 365
  fi
}

# Puts the new program in place of the old one while the service is stopped, then starts it. Ctrl-C and a closed terminal
# are ignored until it has started, so they can't leave the server stopped with no program.
install_service() {
  say "Starting the systemd user service $SERVICE"
  trap '' HUP INT TERM
  systemctl --user stop "$SERVICE.service" 2>/dev/null || true
  rm -rf "$APP_DIR"
  mv "$STAGED" "$APP_DIR"
  mkdir -p "$(dirname "$UNIT")"
  sed -e "s|@APP_DIR@|$APP_DIR|" -e "s|@DESCRIPTION@|$DESCRIPTION|" -e "s|@PORT@|$PORT|" \
    -e "s|@DATA_DIR@|$DATA_DIR|" -e "s|@BACKUP_DIR@|$BACKUP_DIR|" -e "s|@PREVIEW@|$PREVIEW|" \
    -e "s|^Environment=BOTSMAN_TRACK=.*|Environment=BOTSMAN_TRACK=$TRACK|" "$APP_DIR/setup/botsman.service" > "$UNIT"
  systemctl --user daemon-reload
  systemctl --user enable "$SERVICE.service"
  systemctl --user restart "$SERVICE.service"
  trap - HUP INT TERM
  # Keeps the service running while the owner is logged out.
  loginctl enable-linger "$USER" 2>/dev/null || sudo loginctl enable-linger "$USER" ||
    echo "Run 'sudo loginctl enable-linger $USER' so Botsman keeps running after you log out."
}

print_release_next() {
  local update="bash"
  if [ "$TRACK" = "nightly" ]; then update="bash -s -- --nightly"; fi
  cat <<NEXT
It accepts HTTPS only. Put TLS in front of it, for example:
  tailscale serve --bg --https=443 http://127.0.0.1:$PORT
or a Caddy site block:
  botsman.example.com {
    reverse_proxy 127.0.0.1:$PORT
  }
Then open the app, enter the address, and finish first-run setup.
Check sandboxes with: curl -s -H 'x-forwarded-proto: https' http://127.0.0.1:$PORT/api/health
It follows the $TRACK track. To update to a newer version later, run:
  curl -fsSL $RELEASES/$CHANNEL/install.sh | $update
NEXT
}

print_preview_next() {
  cat <<NEXT
Its data is in $DATA_DIR. Put TLS in front of it on its own port, for example:
  tailscale serve --bg --https=8443 http://127.0.0.1:$PORT
Then open a preview app, enter that address, and finish first-run setup.
To move to a newer preview build later, run:
  curl -fsSL $RELEASES/$CHANNEL/install.sh | bash -s -- --preview
Remove it with: systemctl --user disable --now botsman-preview
NEXT
}

main() {
  local from_clone=""
  use_clone_repository
  configure "$@"
  check_program_folder
  check_tools
  find_platform
  trap clean_up EXIT
  download_server
  install_bwrap
  install_apparmor_profile
  if runs_from_clone; then from_clone=1; fi
  back_up_before_move
  install_service

  say "$DESCRIPTION $VERSION is running on 127.0.0.1:$PORT"
  if [ "$PREVIEW" = "1" ]; then print_preview_next; else print_release_next; fi
  if [ -n "$from_clone" ]; then echo "Botsman no longer runs from the cloned repo. You can delete the clone if you don't need it."; fi
}

# Everything runs from here, so a download of this script that breaks off partway does nothing.
main "$@"
