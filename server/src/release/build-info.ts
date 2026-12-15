import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

// What a server bundle says about itself. `scripts/bundle-server.ts` writes it next to the server's folder.
export type BuildInfo = {
  // The GitHub repo the bundle was published in, such as `owner/botsman`.
  readonly repository?: string;
  readonly commit?: string;
  // The branch under test. Only a preview build names one.
  readonly branch?: string;
};

const BUILD_FILE = path.join(import.meta.dirname, "..", "..", "..", "build.json");

// The running bundle's build information. A server run from a checkout has none.
export function readBuildInfo(file: string = BUILD_FILE): BuildInfo {
  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as BuildInfo) : {};
}
