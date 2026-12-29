import { existsSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { LONGEST_PASSWORD, SHORTEST_PASSWORD } from "@botsman/protocol";
import { ownerPasswordHash, resetOwnerPassword } from "./auth/owner-password.ts";
import { dataPaths, loadConfig } from "./config.ts";
import { type Database, openDatabaseAsIs } from "./store/database.ts";

// Sets a new owner password and signs out every device: `node src/reset-password-cli.ts`, or `out/reset-password.js` in
// an installed server. The server can keep running, because it reads the password and the sessions on every check.

// Opens the server's database, or stops when this data folder has no owner to reset.
function openOwnersDatabase(dataDir: string): Database {
  const file = dataPaths(dataDir).serverDb;
  const db = existsSync(file) ? openDatabaseAsIs(file) : undefined;
  if (db !== undefined && ownerPasswordHash(db) !== undefined) return db;
  return stop(`No owner password is set in ${dataDir}. If the server keeps its data elsewhere, set BOTSMAN_DATA_DIR to that folder.`);
}

function stop(reason: string): never {
  console.error(`${reason}\nNothing was changed.`);
  process.exit(1);
}

// Asks one question without showing what is typed. Ctrl-C and Ctrl-D stop the command.
async function askHidden(question: string): Promise<string> {
  const hidden = new Writable({ write: (_chunk, _encoding, done) => done() });
  const terminal = createInterface({ input: process.stdin, output: hidden, terminal: true, historySize: 0 });
  const closed = new AbortController();
  terminal.once("close", () => closed.abort());
  process.stdout.write(question);
  const answer = await terminal.question("", { signal: closed.signal }).catch(() => undefined);
  process.stdout.write("\n");
  terminal.close();
  return answer ?? stop("Stopped.");
}

// Asks until the owner types the same allowed password twice.
async function askNewPassword(): Promise<string> {
  for (;;) {
    const password = await askHidden(`New owner password, at least ${SHORTEST_PASSWORD} characters: `);
    if (password.length < SHORTEST_PASSWORD) console.log(`That is shorter than ${SHORTEST_PASSWORD} characters. Try again.`);
    else if (password.length > LONGEST_PASSWORD) console.log(`That is longer than ${LONGEST_PASSWORD} characters. Try again.`);
    else if ((await askHidden("The same password again: ")) !== password) console.log("The two passwords differ. Try again.");
    else return password;
  }
}

const config = loadConfig();
const db = openOwnersDatabase(config.dataDir);
if (!process.stdin.isTTY) stop("Run this in a terminal, so the password can be typed without showing. Over SSH, use `ssh -t`.");
console.log(`Resetting the owner password of the server in ${config.dataDir}. This signs out every device.`);
await resetOwnerPassword(db, await askNewPassword());
db.close();
console.log("The password is changed and every device is signed out. Sign in again with the new password.");
