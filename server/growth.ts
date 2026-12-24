import { openPrivateDatabase } from "./private-db";
import type { DatabaseSync } from "node:sqlite";
import type { SessionMode } from "../lib/food-data";

// Anonymous daily totals for the private /growth page. A row is a day, an
// event, a label and a number. Never pass anything here about a person: no IP
// address, member ID, room code, vote, dish or location.

// What a room can reach, in order. "invite" is off to the side: links that open
// straight in the app skip the invite page.
export type RoomStep = "opened" | "invite" | "joined" | "voted" | "matched";
export type Device = "iphone" | "android" | "other";
export type Count = { day: string; event: string; detail: string; n: number };

// Long enough to compare a month with the same month last year.
export const GROWTH_KEEP_DAYS = 400;
// Anyone can type any label into a link, so stop new ones filling the table.
export const MAX_TAGS_PER_DAY = 100;
const DEVICES: readonly string[] = ["iphone", "android", "other"];

const easternDay = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
});
export const growthDay = (time = Date.now()) => easternDay.format(time);

/** The date `days` before `day` (YYYY-MM-DD). */
export function daysBefore(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
}

export class Growth {
  private readonly db: DatabaseSync;
  constructor(file: string) {
    this.db = openPrivateDatabase(file);
    this.db.exec(`CREATE TABLE IF NOT EXISTS counts (
      day TEXT NOT NULL, event TEXT NOT NULL, detail TEXT NOT NULL, n INTEGER NOT NULL,
      PRIMARY KEY (day, event, detail)
    ) WITHOUT ROWID`);
    this.purge();
  }

  /** Deletes expired days. Runs on open and on a timer, so quiet servers keep the promise too. */
  purge() {
    this.db.prepare("DELETE FROM counts WHERE day < ?").run(daysBefore(growthDay(), GROWTH_KEEP_DAYS));
  }

  add(event: string, detail: string, time = Date.now()) {
    this.db.prepare(`INSERT INTO counts(day, event, detail, n) VALUES(?, ?, ?, 1)
      ON CONFLICT(day, event, detail) DO UPDATE SET n = n + 1`).run(growthDay(time), event, detail);
  }

  addTap(tag: string, device: Device) {
    const day = growthDay();
    const rows = this.db.prepare("SELECT detail FROM counts WHERE day = ? AND event = 'tap'").all(day) as { detail: string }[];
    const tags = new Set(rows.map(({ detail }) => detail.split("|")[0]));
    this.add("tap", `${tags.has(tag) || tags.size < MAX_TAGS_PER_DAY ? tag : "too-many-labels"}|${device}`);
  }

  since(day: string): Count[] {
    return this.db.prepare("SELECT day, event, detail, n FROM counts WHERE day >= ? ORDER BY day").all(day) as Count[];
  }

  firstDay(): string | null {
    return (this.db.prepare("SELECT MIN(day) AS day FROM counts").get() as { day: string | null }).day;
  }

  close() { this.db.close(); }
}

let store: Growth | undefined;

/** Turns counting on when GROWTH_DB is set. Rooms work the same without it. */
export function openGrowth(env: Record<string, string | undefined>): Growth | undefined {
  store = undefined;
  if (!env.GROWTH_DB) return undefined;
  try {
    store = new Growth(env.GROWTH_DB);
  } catch {
    console.error("Growth counts are off. GROWTH_DB could not be opened.");
  }
  return store;
}

// A full disk or a locked file must never interrupt a vote.
function quietly(write: (growth: Growth) => void) {
  if (!store) return;
  try {
    write(store);
  } catch {
    console.error("A growth count was not saved.");
  }
}

/** Counts each step once per room, on the day the room opened, so later steps never outnumber earlier ones. */
export function countRoom(room: { mode: SessionMode; createdAt: number; counted?: Set<RoomStep> }, step: RoomStep) {
  if (!store || room.counted?.has(step)) return;
  (room.counted ??= new Set()).add(step);
  quietly((growth) => growth.add(step, room.mode, room.createdAt));
}

/** Counts a friend on the day their room opened, like the group they joined. */
export function countFriend(room: { createdAt: number }, fromBrowser: boolean) {
  quietly((growth) => growth.add("friend", fromBrowser ? "browser" : "app", room.createdAt));
}

export const purgeGrowth = () => quietly((growth) => growth.purge());

export function countTap(tag: string, device: unknown) {
  if (typeof device !== "string" || !DEVICES.includes(device)) return;
  quietly((growth) => growth.addTap(tag, device as Device));
}
