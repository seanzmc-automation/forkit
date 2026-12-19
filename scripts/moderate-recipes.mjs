// Fallback for the private /review page (server/recipe-review.ts). Run inside the
// room service with access to its private volume.
import { DatabaseSync } from "node:sqlite";
import { isAbsolute } from "node:path";
import { existsSync } from "node:fs";

const file = process.env.RECIPE_MODERATION_DB;
const [command, input] = process.argv.slice(2);
const id = Number(input);
if (!file || !isAbsolute(file) || !existsSync(file)) throw new Error("Set RECIPE_MODERATION_DB to the existing private file.");
if (command !== "list" && (!["show", "dismiss", "ban", "unban"].includes(command) || !Number.isSafeInteger(id) || id <= 0))
  throw new Error("Usage: list | show REPORT | dismiss REPORT | ban REPORT | unban BAN");

const db = new DatabaseSync(file);
try {
  db.exec("PRAGMA busy_timeout=1000; PRAGMA secure_delete=ON");
  db.prepare("DELETE FROM reports WHERE created <= ?").run(Date.now() - 30 * 86400000);
  db.exec("BEGIN IMMEDIATE");
  if (command === "list") {
    console.table(db.prepare("SELECT id, datetime(created/1000,'unixepoch') AS utc, reason FROM reports ORDER BY id").all());
    console.table(db.prepare("SELECT id AS activeBan FROM bans ORDER BY id").all());
  } else if (command === "unban") {
    if (!db.prepare("DELETE FROM bans WHERE id=?").run(id).changes) throw new Error("Unknown ban");
    console.log("Sharing restored for ban", id);
  } else {
    const report = db.prepare("SELECT * FROM reports WHERE id=?").get(id);
    if (!report) throw new Error("Unknown or expired report");
    if (command === "show") {
      console.log(report.reason, report.recipe);
    } else if (command === "dismiss") {
      db.prepare("DELETE FROM reports WHERE id=?").run(id);
      console.log("Dismissed report", id);
    } else {
      db.prepare("INSERT OR IGNORE INTO bans(author) VALUES(?)").run(report.author);
      const ban = db.prepare("SELECT id FROM bans WHERE author=?").get(report.author);
      db.prepare("DELETE FROM reports WHERE author=?").run(report.author);
      console.log("Blocked recipe sharing. Ban ID", ban.id);
    }
  }
  db.exec("COMMIT");
} finally {
  db.close();
}
