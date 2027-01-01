import type { Database, Row } from "../store/database.ts";
import { transaction, whenUnlocked } from "../store/database.ts";
import { hashPassword } from "./passwords.ts";

// The stored hash of the owner's password, or undefined before first-run setup.
export function ownerPasswordHash(db: Database): string | undefined {
  const row = db.prepare("SELECT password_hash FROM owner WHERE id = 1").get() as Row | undefined;
  return row === undefined ? undefined : String(row.password_hash);
}

// Replaces the owner's password and signs out every device, together or not at all.
export async function resetOwnerPassword(db: Database, password: string, now = Date.now()): Promise<void> {
  const hash = await hashPassword(password);
  const save = () => {
    db.prepare("UPDATE owner SET password_hash = ? WHERE id = 1").run(hash);
    db.prepare("UPDATE sessions SET revoked_at = ? WHERE revoked_at IS NULL").run(now);
  };
  await whenUnlocked(() => transaction(db, save));
}
