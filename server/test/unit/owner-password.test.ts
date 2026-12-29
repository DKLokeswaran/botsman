import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AuthService } from "../../src/auth/auth-service.ts";
import { resetOwnerPassword } from "../../src/auth/owner-password.ts";
import { type Database, openDatabase } from "../../src/store/database.ts";
import { PASSWORD, tempRoot } from "../helpers.ts";

const NEW_PASSWORD = "a brand new password";

describe("resetting the owner password", () => {
  let root: ReturnType<typeof tempRoot>;
  let db: Database;
  let auth: AuthService;

  beforeEach(async () => {
    root = tempRoot();
    db = openDatabase(path.join(root.root, "server.db"));
    auth = new AuthService(db, Buffer.alloc(32, 1));
    await auth.createOwner(PASSWORD);
  });

  afterEach(() => {
    db.close();
    root.cleanup();
  });

  it("replaces the password and signs out every device", async () => {
    const phone = await auth.login(PASSWORD, "Phone");
    const pc = await auth.login(PASSWORD, "PC");
    await resetOwnerPassword(db, NEW_PASSWORD);

    await expect(auth.login(PASSWORD, "Phone")).rejects.toMatchObject({ status: 401 });
    for (const device of [phone, pc]) {
      expect(() => auth.verifyAccess(device.accessToken)).toThrow("not valid");
      expect(() => auth.refresh(device.refreshToken)).toThrow("not valid");
      expect(() => auth.verifyAlertsToken(auth.alertsToken(device.sessionId))).toThrow("not valid");
    }
    const again = await auth.login(NEW_PASSWORD, "Phone");
    expect(auth.verifyAccess(again.accessToken)).toBe(again.sessionId);
  });

  it("keeps the time an earlier device was signed out", async () => {
    const old = await auth.login(PASSWORD, "Old phone");
    auth.revoke(old.sessionId);
    const [before] = auth.listSessions();
    await resetOwnerPassword(db, NEW_PASSWORD, before!.revokedAt! + 1000);
    expect(auth.listSessions()).toEqual([before]);
  });

  it("refuses a sign-in with the old password that was being checked during the reset", async () => {
    const late = auth.login(PASSWORD, "Late");
    db.exec("UPDATE owner SET password_hash = 'scrypt$new$hash'");
    await expect(late).rejects.toMatchObject({ status: 401 });
    expect(auth.listSessions()).toEqual([]);
  });

  it("lets no reset land between a sign-in's last password check and its new session", async () => {
    const other = new DatabaseSync(path.join(root.root, "server.db"), { timeout: 0 });
    const startSession = auth.startSession.bind(auth);
    auth.startSession = (deviceName) => {
      expect(() => other.exec("UPDATE owner SET password_hash = 'scrypt$new$hash'")).toThrow("locked");
      return startSession(deviceName);
    };
    await auth.login(PASSWORD, "Phone");
    other.close();
    expect(auth.listSessions()).toHaveLength(1);
  });
});
