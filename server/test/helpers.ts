import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

// A temporary root with a fake home folder, so folder rules and sandboxes never touch the real home.
export function tempRoot(): { root: string; home: string; dataDir: string; cleanup: () => void } {
  const root = mkdtempSync(path.join(tmpdir(), "botsman-test-"));
  const home = path.join(root, "home");
  mkdirSync(home, { recursive: true });
  return { root, home, dataDir: path.join(home, ".botsman"), cleanup: () => rmSync(root, { recursive: true, force: true }) };
}
