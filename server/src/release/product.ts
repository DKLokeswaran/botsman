import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

// What an installed server says about itself in its product.json, which `scripts/build-server.ts` writes.
export type Product = {
  readonly version: string;
  // The GitHub repo the server was published in, such as `owner/botsman`.
  readonly repository: string;
  readonly commit: string;
  // The branch under test. Only a preview build names one.
  readonly branch?: string;
};

// The program folder of an installed server, whose code runs from `out/`. In a checkout this is `server/src`, which
// holds no product.json.
const PROGRAM_DIR = path.join(import.meta.dirname, "..");
const SERVER_PACKAGE = path.join(import.meta.dirname, "..", "..", "package.json");

// The product.json in `folder`, or undefined when there is none.
export function readProduct(folder: string): Product | undefined {
  const file = path.join(folder, "product.json");
  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Product) : undefined;
}

// The installed server this code belongs to. A server run from a checkout has none.
export const PRODUCT = readProduct(PROGRAM_DIR);

// The server's release version. In a checkout it comes from server/package.json, which `scripts/release.ts check server`
// keeps in step with the `server-v*` tag.
export const SERVER_VERSION = PRODUCT?.version ?? (JSON.parse(readFileSync(SERVER_PACKAGE, "utf8")) as { version: string }).version;

// A file or folder of the installed server, or undefined when running from a checkout.
export function programPath(...parts: string[]): string | undefined {
  return PRODUCT === undefined ? undefined : path.join(PROGRAM_DIR, ...parts);
}
