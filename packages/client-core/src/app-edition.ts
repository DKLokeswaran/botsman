import { type Health, isNightlyVersion } from "@botsman/protocol";

// Which Botsman a build is. The app icon shows it.
export type AppEdition = "stable" | "nightly" | "preview";

// Reads the edition from a build's version, such as `0.0.42-preview+0.2.0.abc1234`.
export function buildEdition(version: string): AppEdition {
  if (/^\d+\.\d+\.\d+-preview\+/.test(version)) return "preview";
  return isNightlyVersion(version) ? "nightly" : "stable";
}

// The web dashboard comes with its server, so it has the server's edition.
export function dashboardEdition(health: Health): AppEdition {
  return health.preview === true ? "preview" : buildEdition(health.version);
}
