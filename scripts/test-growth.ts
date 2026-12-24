import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it, mock } from "node:test";
import express from "express";
import WebSocket from "ws";
import { countFriend, countRoom, countTap, daysBefore, Growth, GROWTH_KEEP_DAYS, growthDay, MAX_TAGS_PER_DAY, openGrowth, purgeGrowth, type Count } from "../server/growth";
import { biggestLeak, ENOUGH_ROOMS, growthPage } from "../server/growth-page";
import { failedLookupLimiter, reviewSignInLimiter, sessionCreateLimiter } from "../server/limits";
import { linkTag } from "../server/origin";
import { registerRoutes } from "../server/routes";
import { leaveSession, sessions } from "../server/sessions";
import { registerWebsite } from "../website/site";

const PASSWORD = "fictional-growth-password";
const KEY = "k".repeat(32);
const row = (event: string, detail: string, n: number, day = "2026-12-20"): Count => ({ day, event, detail, n });

describe("growth numbers", () => {
  const dir = mkdtempSync(join(tmpdir(), "forkit-growth-"));
  const file = join(dir, "growth.sqlite");
  const quiet = [mock.method(console, "log", () => {})];
  const sockets: WebSocket[] = [];
  let server: Server;
  let base = "";

  const count = (event: string, detail: string) => {
    const reader = new Growth(file);
    const found = reader.since("2000-01-01").find((r) => r.event === event && r.detail === detail)?.n ?? 0;
    reader.close();
    return found;
  };
  const until = async (check: () => boolean) => {
    for (let i = 0; i < 100 && !check(); i++) await new Promise((r) => setTimeout(r, 20));
    assert.ok(check(), "timed out");
  };
  const open = async (body: object = {}) =>
    (await (await fetch(`${base}/api/sessions`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "cook-in", swipeFirst: true, ...body }),
    })).json()) as { code: string; dishes: { id: string }[] };
  const enter = async (code: string, userId: string, agent = "ForkIt/1") => {
    const ws = new WebSocket(`${base.replace("http", "ws")}/ws`, { headers: { "user-agent": agent } });
    sockets.push(ws);
    await new Promise((r) => ws.once("open", r));
    const joined = new Promise((r) => ws.once("message", r));
    ws.send(JSON.stringify({ type: "join", code, userId, reconnectToken: `${userId}-token-0123456789` }));
    await joined;
    return ws;
  };

  before(async () => {
    sessionCreateLimiter.reset();
    failedLookupLimiter.reset();
    reviewSignInLimiter.reset();
    const app = express();
    app.use(express.json(), express.urlencoded({ extended: false }));
    server = await registerRoutes(app, { env: {
      GROWTH_DB: file, GROWTH_KEY: KEY, RECIPE_MODERATION_DB: join(dir, "moderation.sqlite"),
      RECIPE_REVIEW_PASSWORD_SHA256: createHash("sha256").update(PASSWORD).digest("hex"),
      WEBSITE_ORIGIN: "https://forkit.example",
    } });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  after(() => {
    // Leave on purpose. A dropped socket would hold each seat for 15 minutes.
    for (const room of sessions.values()) for (const id of [...room.members.keys()]) leaveSession(room, id);
    sessions.clear();
    for (const ws of sockets) ws.terminate();
    server.close();
    openGrowth({});
    for (const m of quiet) m.mock.restore();
    rmSync(dir, { recursive: true, force: true });
  });

  it("follows a real room from opening to a match, once per step", async () => {
    const { code, dishes } = await open();
    const host = await enter(code, "host");
    assert.equal(count("opened", "cook-in"), 1);
    assert.equal(count("joined", "cook-in"), 0, "the organizer alone is not a group");
    const lookup = (body: object) => fetch(`${base}/api/sessions/lookup`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    await lookup({ code });
    assert.equal(count("invite", "cook-in"), 0, "the app’s own lookup is not an invitation");
    await lookup({ code, invite: true });
    await lookup({ code, invite: true });
    assert.equal(count("invite", "cook-in"), 1);

    await enter(code, "guest", "Mozilla/5.0");
    const guest = await enter(code, "guest", "Mozilla/5.0");
    assert.equal(count("joined", "cook-in"), 1);
    assert.equal(count("friend", "browser"), 1, "a reconnect is not another friend");
    assert.equal(count("friend", "app"), 0);

    const swipe = (ws: WebSocket, dishId: string, vote: string) => ws.send(JSON.stringify({ type: "swipe", dishId, vote, round: 1 }));
    swipe(host, dishes[0].id, "like");
    await new Promise((r) => setTimeout(r, 60));
    assert.equal(count("voted", "cook-in"), 0);
    swipe(guest, dishes[1].id, "pass");
    await until(() => count("voted", "cook-in") === 1);
    assert.equal(count("matched", "cook-in"), 0);
    swipe(guest, dishes[0].id, "like");
    await until(() => count("matched", "cook-in") === 1);
    assert.equal(count("voted", "cook-in"), 1);
  });

  it("stores a day, an event, a label and a number, and nothing about anyone", () => {
    const reader = new Growth(file);
    const rows = reader.since("2000-01-01");
    reader.close();
    assert.ok(rows.length);
    for (const r of rows) {
      assert.deepEqual(Object.keys(r), ["day", "event", "detail", "n"]);
      assert.match(r.day, /^\d{4}-\d\d-\d\d$/);
      assert.match(r.detail, /^(cook-in|dine-out|app|browser|[a-z0-9-]+\|(iphone|android|other))$/);
    }
    assert.equal(statSync(file).mode & 0o777, 0o600);
  });

  it("accepts taps only with the key, and cleans the label", async () => {
    const tap = (body: object, key?: string) => fetch(`${base}/api/growth/tap`, {
      method: "POST", headers: { "Content-Type": "application/json", ...(key ? { "X-Growth-Key": key } : {}) }, body: JSON.stringify(body),
    });
    assert.equal((await tap({ tag: "ig", device: "iphone" })).status, 403);
    assert.equal((await tap({ tag: "ig", device: "iphone" }, "wrong")).status, 403);
    assert.equal(count("tap", "ig|iphone"), 0);
    assert.equal((await tap({ tag: "IG <Bio>!", device: "iphone" }, KEY)).status, 204);
    assert.equal(count("tap", "ig-bio|iphone"), 1);
    await tap({ tag: "ig", device: "someone@example.com" }, KEY);
    assert.equal(count("tap", "ig|someone@example.com"), 0);
    assert.equal(linkTag(["a"]), "untagged");
    assert.equal(linkTag("  "), "untagged");
    assert.equal(linkTag("x".repeat(99)).length, 30);
  });

  it("shows the page only to the signed-in owner", async () => {
    const out = await fetch(`${base}/growth`, { redirect: "manual" });
    assert.equal(out.status, 303);
    assert.equal(out.headers.get("location"), "/review");
    const signIn = await fetch(`${base}/review`, {
      method: "POST", redirect: "manual", headers: { "sec-fetch-site": "same-origin" },
      body: new URLSearchParams({ action: "sign-in", password: PASSWORD }),
    });
    const headers = { cookie: signIn.headers.get("set-cookie")!.split(";")[0] };
    assert.match(await (await fetch(`${base}/review`, { headers })).text(), /href="\/growth"/);
    const res = await fetch(`${base}/growth?days=7&make=Coffee%20shop%20QR`, { headers });
    const html = await res.text();
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-security-policy")!, /default-src 'none'/);
    assert.match(html, /https:\/\/forkit\.example\/get\?from=coffee-shop-qr/);
    assert.doesNotMatch(html, /<script| style="/);
    const hostile = await (await fetch(`${base}/growth?days=x&mode=__proto__&make=%22%3E%3Cscript%3E`, { headers })).text();
    assert.doesNotMatch(hostile, /<script/);
  });

  it("counts a friend on the day their room opened", () => {
    const own = openGrowth({ GROWTH_DB: join(dir, "cohort.sqlite") })!;
    try {
      // Opened two days ago, joined today.
      const room = { mode: "cook-in" as const, createdAt: Date.now() - 2 * 86_400_000 };
      countRoom(room, "joined");
      countFriend(room, true);
      const days = own.since("2000-01-01").map(({ day, event }) => [event, day]);
      assert.deepEqual(days, [["friend", growthDay(room.createdAt)], ["joined", growthDay(room.createdAt)]]);
    } finally {
      own.close();
      openGrowth({ GROWTH_DB: file });
    }
  });

  it("deletes expired days with no new activity, on open and on the timer", () => {
    const quietFile = join(dir, "quiet.sqlite");
    const expired = Date.now() - (GROWTH_KEEP_DAYS + 5) * 86_400_000;
    const first = new Growth(quietFile);
    first.add("opened", "cook-in", expired);
    assert.equal(first.since("2000-01-01").length, 1);
    first.close();
    const own = openGrowth({ GROWTH_DB: quietFile })!;
    try {
      assert.equal(own.since("2000-01-01").length, 0);
      own.add("opened", "cook-in", expired);
      own.add("opened", "cook-in");
      purgeGrowth();
      assert.deepEqual(own.since("2000-01-01").map((r) => r.day), [growthDay()]);
    } finally {
      own.close();
      openGrowth({ GROWTH_DB: file });
    }
  });

  it("expires old days and limits new labels", () => {
    const own = new Growth(join(dir, "limits.sqlite"));
    const today = growthDay();
    own.add("opened", "cook-in", Date.now() - (GROWTH_KEEP_DAYS + 5) * 86_400_000);
    own.close();
    const reopened = new Growth(join(dir, "limits.sqlite"));
    for (let i = 0; i < MAX_TAGS_PER_DAY + 20; i++) reopened.addTap(`tag-${i}`, "other");
    reopened.addTap("tag-1", "iphone");
    const rows = reopened.since("2000-01-01");
    assert.ok(rows.every((r) => r.day >= daysBefore(today, GROWTH_KEEP_DAYS)));
    assert.equal(rows.find((r) => r.detail === "too-many-labels|other")?.n, 20);
    assert.equal(rows.find((r) => r.detail === "tag-1|iphone")?.n, 1);
    reopened.close();
  });

  it("names the weakest step only with enough rooms", () => {
    assert.match(biggestLeak([row("opened", "cook-in", ENOUGH_ROOMS - 1)]).title, /Too early/);
    // Solo Dine Out browsing must not look like failed invitations.
    const rows = [
      row("opened", "dine-out", 500), row("joined", "dine-out", 40), row("voted", "dine-out", 38), row("matched", "dine-out", 10),
      row("opened", "cook-in", 30), row("joined", "cook-in", 24), row("voted", "cook-in", 22), row("matched", "cook-in", 20),
    ];
    assert.match(biggestLeak(rows).title, /don’t agree/);
    assert.match(biggestLeak(rows).detail, /30 groups voted without/);
  });

  it("puts every day of each range on the page", () => {
    const today = "2026-12-23";
    for (const days of [7, 30, 90]) {
      const start = daysBefore(today, days - 1);
      const rows = [start, today, daysBefore(start, 1)].map((day) => row("matched", "cook-in", 1, day));
      const html = growthPage({ rows, today, days, mode: "all", firstDay: "2026-01-01", site: "https://x.example", make: "" });
      assert.match(html, /<b>2<\/b><span>dinners decided<\/span><small>1 the/);
    }
  });

  it("never lets a counting problem reach a room", () => {
    const errors = mock.method(console, "error", () => {});
    try {
      const broken = openGrowth({ GROWTH_DB: join(dir, "broken.sqlite") })!;
      broken.close();
      countRoom({ mode: "cook-in", createdAt: Date.now() }, "opened");
      countTap("ig", "iphone");
      assert.equal(errors.mock.callCount(), 2);
      assert.equal(openGrowth({ GROWTH_DB: "relative.sqlite" }), undefined);
      countRoom({ mode: "cook-in", createdAt: Date.now() }, "opened");
      assert.equal(errors.mock.callCount(), 3);
    } finally {
      errors.mock.restore();
      openGrowth({ GROWTH_DB: file });
    }
  });

  it("counts real taps on /get, labels the store link and skips link previews", async () => {
    const taps: string[] = [];
    const app = express();
    process.env.APP_STORE_PROVIDER_TOKEN = "123456";
    registerWebsite(app, { origin: "http://x.example", host: "x.example" }, "", (tag, device) => taps.push(`${tag}|${device}`));
    const site = app.listen(0, "127.0.0.1");
    await new Promise((r) => site.once("listening", r));
    try {
      const get = (path: string, agent: string, method = "GET") =>
        fetch(`http://127.0.0.1:${(site.address() as AddressInfo).port}${path}`, { method, redirect: "manual", headers: { "user-agent": agent } });
      const iphone = await get("/get?from=ig-bio", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Instagram");
      const store = new URL(iphone.headers.get("location")!);
      assert.equal(store.hostname, "apps.apple.com");
      assert.deepEqual([store.searchParams.get("pt"), store.searchParams.get("ct")], ["123456", "ig-bio"]);
      await get("/get", "Mozilla/5.0 (Linux; Android 15; CUBOT KINGKONG)");
      await get("/get?from=ig-bio", "Mozilla/5.0 (Macintosh) facebookexternalhit/1.1 Facebot Twitterbot/1.0");
      await get("/get?from=ig-bio", "Mozilla/5.0 (iPhone)", "HEAD");
      assert.deepEqual(taps, ["ig-bio|iphone", "untagged|android"]);
    } finally {
      delete process.env.APP_STORE_PROVIDER_TOKEN;
      site.close();
    }
  });
});
