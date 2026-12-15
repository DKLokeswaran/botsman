import { pruneBackups, writeBackup } from "./backup/backup.ts";
import { BotRegistry } from "./bots/bot-registry.ts";
import { dataPaths, loadConfig } from "./config.ts";
import { openDatabaseReadOnly } from "./store/database.ts";

// Writes one backup now, without starting the server: `node src/backup-cli.ts`, or `out/backup.js` in
// an installed server. It only reads the database, so it can back
// up the data of an older server that is still running.
const config = loadConfig();
const db = openDatabaseReadOnly(dataPaths(config.dataDir).serverDb);
const botFolders = new BotRegistry(db).allFolders();
const target = await writeBackup({ dataDir: config.dataDir, serverDb: db, botFolders }, config.backupDir);
pruneBackups(config.backupDir, config.backupKeep);
db.close();
console.log(`backup written to ${target}`);
