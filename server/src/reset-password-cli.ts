import { existsSync } from "node:fs";
import { LONGEST_PASSWORD, passwordLength, SHORTEST_PASSWORD } from "@botsman/protocol";
import { ownerPasswordHash, resetOwnerPassword } from "./auth/owner-password.ts";
import { dataPaths, loadConfig } from "./config.ts";
import { type HiddenPrompt, openHiddenPrompt } from "./hidden-prompt.ts";
import { type Database, openDatabaseAsIs, whenUnlocked } from "./store/database.ts";

// Sets a new owner password and signs out every device: `node src/reset-password-cli.ts`, or `out/reset-password.js` in
// an installed server. The server can keep running, because it reads the password and the sessions on every check.

// Opens the server's database, or stops when this data folder has no owner to reset.
async function openOwnersDatabase(dataDir: string): Promise<Database> {
  const file = dataPaths(dataDir).serverDb;
  const db = existsSync(file) ? openDatabaseAsIs(file) : undefined;
  if (db !== undefined && (await whenUnlocked(() => ownerPasswordHash(db))) !== undefined) return db;
  return stop(`No owner password is set in ${dataDir}. If the server keeps its data elsewhere, set BOTSMAN_DATA_DIR to that folder.`);
}

function stop(reason: string): never {
  console.error(`${reason}\nNothing was changed.`);
  process.exit(1);
}

// Asks until the owner types the same allowed password twice.
async function askNewPassword(prompt: HiddenPrompt): Promise<string> {
  for (;;) {
    const password = await prompt.ask(`New owner password, at least ${SHORTEST_PASSWORD} characters: `);
    const length = passwordLength(password);
    if (length < SHORTEST_PASSWORD) console.log(`That is shorter than ${SHORTEST_PASSWORD} characters. Try again.`);
    else if (length > LONGEST_PASSWORD) console.log(`That is longer than ${LONGEST_PASSWORD} characters. Try again.`);
    else if ((await prompt.ask("The same password again: ")) !== password) console.log("The two passwords differ. Try again.");
    else return password;
  }
}

async function resetPassword(prompt: HiddenPrompt): Promise<void> {
  const { dataDir } = loadConfig();
  const db = await openOwnersDatabase(dataDir);
  console.log(`Resetting the owner password of the server in ${dataDir}. This signs out every device.`);
  await resetOwnerPassword(db, await askNewPassword(prompt));
}

if (!process.stdin.isTTY) stop("Run this in a terminal, so the password can be typed without showing. Over SSH, use `ssh -t`.");
// The reset is one transaction, so stopping before it ends, or any error, leaves the old password in place.
const prompt = openHiddenPrompt(() => stop("\nStopped."));
await resetPassword(prompt).catch((error: Error) => stop(`The password couldn't be reset: ${error.message}.`));
console.log("The password is changed and every device is signed out. Sign in again with the new password.");
prompt.close();
