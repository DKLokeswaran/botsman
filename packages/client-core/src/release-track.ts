import { isNightlyVersion, type ReleaseTrack, TRACK_RELEASES } from "@botsman/protocol";

// The choices, shaped for the settings screens' segmented control.
export const TRACK_CHOICES: readonly { value: ReleaseTrack; label: string }[] = [
  { value: "stable", label: "Stable" },
  { value: "nightly", label: "Nightly" },
];

// The nightly manifest next to an app's stable one, so a fork's app stays on the fork. A preview app reads the preview
// feed and has no tracks, so it gets none.
export function nightlyFeed(stableFeed: string): string | undefined {
  const stableFolder = `/releases/download/${TRACK_RELEASES.stable}/`;
  return stableFeed.includes(stableFolder) ? stableFeed.replace(stableFolder, `/releases/download/${TRACK_RELEASES.nightly}/`) : undefined;
}

// What the chosen track means for this app. Back on stable, a nightly build stays until a stable release is newer.
export function trackHint(track: ReleaseTrack, installed: string | undefined): string {
  if (track === "nightly") return "New features sooner, with less testing. To go back to stable, you wait for the next stable release.";
  if (installed !== undefined && isNightlyVersion(installed)) return "You keep this nightly build until the next stable release.";
  return "Tested releases only.";
}
