import { oneOf, type Static } from "@earendil-works/pi-schema";

// How often an install gets new builds: tested stable releases only, or nightly builds of `main` as well.
export const ReleaseTrack = oneOf(["stable", "nightly"]);
export type ReleaseTrack = Static<typeof ReleaseTrack>;

// The GitHub release that holds each track's manifests and the server's install script.
export const TRACK_RELEASES: Record<ReleaseTrack, string> = { stable: "updates", nightly: "nightly" };

export function isReleaseTrack(value: unknown): value is ReleaseTrack {
  return value === "stable" || value === "nightly";
}

// Whether a version such as `0.3.1-nightly.20261222.57+abc1234` names a nightly build.
export function isNightlyVersion(version: string): boolean {
  return /^\d+\.\d+\.\d+-nightly\.\d+\.\d+(\+[0-9a-f]+)?$/.test(version);
}
