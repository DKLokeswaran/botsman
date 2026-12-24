import { bool, nullable, obj, opt, type Static, str } from "@earendil-works/pi-schema";
import { ReleaseTrack } from "./release-track.ts";
import { ProtocolRange } from "./version.ts";

// A GitHub repo, such as `owner/botsman`. Its characters are all safe in a shell command.
export const REPOSITORY_PATTERN = "^[A-Za-z0-9-]+/[A-Za-z0-9._-]+$";

export const Health = obj({
  ok: bool(),
  // The server's release version, from server/package.json.
  version: str(),
  // The repo, commit, and branch the server was built from. A server run from a checkout reports none of them.
  repository: opt(str({ pattern: REPOSITORY_PATTERN })),
  commit: opt(str()),
  branch: opt(str()),
  // A preview server runs a branch under test, next to the real server.
  preview: opt(bool()),
  // The track the server follows. A preview server follows none, and an older server doesn't say.
  track: opt(ReleaseTrack),
  // The newest version published on the server's track in its repo, once it has checked.
  latestVersion: opt(str()),
  protocol: ProtocolRange,
  sandbox: obj({ ok: bool(), reason: nullable(str()) }),
});
export type Health = Static<typeof Health>;
