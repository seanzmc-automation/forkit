import { chmodSync, lstatSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, sep } from "node:path";
import { DatabaseSync } from "node:sqlite";

/** Opens a SQLite file only where it stays private and survives a deploy. */
export function openPrivateDatabase(file: string): DatabaseSync {
  if (!isAbsolute(file)) throw new Error("Use an absolute private database path.");
  const existing = lstatSync(file, { throwIfNoEntry: false });
  if (existing && !existing.isFile()) throw new Error("Use a regular database file.");
  const parent = realpathSync(dirname(file)) + sep;
  if (parent.startsWith(realpathSync(".") + sep)) throw new Error("Keep the private database outside the app.");
  if (process.env.RAILWAY_SERVICE_ID && (!process.env.RAILWAY_VOLUME_MOUNT_PATH ||
      !parent.startsWith(realpathSync(process.env.RAILWAY_VOLUME_MOUNT_PATH) + sep)))
    throw new Error("A private Railway volume is required.");
  const db = new DatabaseSync(file);
  chmodSync(file, 0o600);
  db.exec("PRAGMA busy_timeout=1000;");
  return db;
}
