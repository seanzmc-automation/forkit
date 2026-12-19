import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, describe, it, mock } from "node:test";
import express from "express";
import type { Dish } from "../lib/food-data";
import { reviewSignInLimiter } from "../server/limits";
import { DEFAULT_PRODUCTION_HOST, PRODUCTION_BROWSER_HOST, STAGING_HOST } from "../server/origin";
import { publisherKey, RecipeModeration } from "../server/recipe-moderation";
import { registerRecipeReview, REVIEW_SESSION_MS } from "../server/recipe-review";

const PASSWORD = "fictional-test-password";
const hash = createHash("sha256").update(PASSWORD).digest("hex");
const alice = publisherKey("a".repeat(64))!;
const bob = publisherKey("b".repeat(64))!;
const recipe = (name: string, step = "Bake.") =>
  ({ id: "my_test", name, servings: "2", notes: { ingredients: ["1 eggplant"], steps: [step] } }) as Dish;

describe("private recipe review page", () => {
  const dir = mkdtempSync(join(tmpdir(), "forkit-review-"));
  const store = new RecipeModeration(join(dir, "moderation.sqlite"));
  let server: Server;
  let base = "";

  const listen = async (env: Record<string, string | undefined>, db?: RecipeModeration) => {
    const app = express();
    app.use(express.urlencoded({ extended: false }));
    registerRecipeReview(app, db, env);
    const s = app.listen(0, "127.0.0.1");
    await new Promise((resolve) => s.once("listening", resolve));
    return { s, url: `http://127.0.0.1:${(s.address() as AddressInfo).port}/review` };
  };
  const post = (body: Record<string, string>, cookie = "", site: string | null = "same-origin") =>
    fetch(base, {
      method: "POST", redirect: "manual", body: new URLSearchParams(body),
      headers: { cookie, ...(site ? { "sec-fetch-site": site } : {}) },
    });
  const signIn = async () => {
    const res = await post({ action: "sign-in", password: PASSWORD });
    assert.equal(res.status, 303);
    return res.headers.get("set-cookie")!;
  };
  const read = async (cookie = "") => (await fetch(base, { headers: { cookie } })).text();

  before(async () => {
    const started = await listen({ RECIPE_REVIEW_PASSWORD_SHA256: hash }, store);
    server = started.s;
    base = started.url;
  });
  beforeEach(() => {
    reviewSignInLimiter.reset();
    for (const { id } of store.reports()) store.dismiss(id);
    for (const id of store.bans()) store.unban(id);
  });
  after(() => {
    server.close();
    store.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it("does not exist without both a valid password hash and the report store", async () => {
    const errors = mock.method(console, "error", () => {});
    try {
      for (const [env, db] of [
        [{}, store], [{ RECIPE_REVIEW_PASSWORD_SHA256: PASSWORD }, store], [{ RECIPE_REVIEW_PASSWORD_SHA256: hash }, undefined],
      ] as const) {
        const { s, url } = await listen(env, db);
        assert.equal((await fetch(url)).status, 404);
        assert.equal((await fetch(url, { method: "POST" })).status, 404);
        s.close();
      }
      assert.doesNotMatch(JSON.stringify(errors.mock.calls.map((c) => c.arguments)), new RegExp(PASSWORD));
    } finally {
      errors.mock.restore();
    }
  });

  it("answers only on the server's own address in production, not the voting address", async () => {
    const { s, url } = await listen({ RECIPE_REVIEW_PASSWORD_SHA256: hash, NODE_ENV: "production" }, store);
    const status = (host: string, method: string) =>
      new Promise((resolve, reject) => {
        request(url, { method, headers: { host, "sec-fetch-site": "same-origin" } }, (res) => {
          res.resume();
          resolve(res.statusCode);
        }).on("error", reject).end();
      });
    try {
      for (const host of [DEFAULT_PRODUCTION_HOST, STAGING_HOST, DEFAULT_PRODUCTION_HOST.toUpperCase() + ":443"]) {
        assert.equal(await status(host, "GET"), 200, host);
        assert.equal(await status(host, "POST"), 403, host);
      }
      for (const host of [PRODUCTION_BROWSER_HOST, "forkit.seanzmc.com", "localhost", `${DEFAULT_PRODUCTION_HOST}.evil.example`]) {
        assert.equal(await status(host, "GET"), 404, host);
        assert.equal(await status(host, "POST"), 404, host);
      }
    } finally {
      s.close();
    }
  });

  it("shows nothing and changes nothing without signing in", async () => {
    store.report(alice, recipe("Secret casserole"), "Private information");
    const [{ id }] = store.reports();
    assert.doesNotMatch(await read(), /casserole|Private information/);
    assert.doesNotMatch(await read("__Host-forkit-review=guess"), /casserole/);
    for (const action of ["dismiss", "ban"]) assert.equal((await post({ action, id: String(id) })).status, 403);
    assert.equal(store.reports().length, 1);
    assert.deepEqual(store.bans(), []);
  });

  it("sets a strict private cookie and locks down the page", async () => {
    assert.match(await signIn(), /^__Host-forkit-review=[\w-]{43};.*Path=\/;.*HttpOnly; Secure; SameSite=Strict$/);
    const { headers } = await fetch(base);
    assert.equal(headers.get("cache-control"), "no-store");
    assert.match(headers.get("content-security-policy")!, /default-src 'none'.*frame-ancestors 'none'/);
    assert.equal(headers.get("x-robots-tag"), "noindex, nofollow");
  });

  it("limits wrong passwords", async () => {
    for (let i = 0; i < 10; i++) assert.equal((await post({ action: "sign-in", password: "wrong" })).status, 403);
    assert.equal((await post({ action: "sign-in", password: PASSWORD })).status, 429);
  });

  it("refuses forms from other sites, including ForkIt's other subdomains", async () => {
    const cookie = await signIn();
    store.report(alice, recipe("Pie"), "Spam or other misuse");
    const id = String(store.reports()[0].id);
    for (const site of ["cross-site", "same-site", "none", null])
      assert.equal((await post({ action: "dismiss", id }, cookie, site)).status, 403);
    assert.equal(store.reports().length, 1);
  });

  it("shows reported text as plain text without the author hash", async () => {
    store.report(alice, recipe("<script>alert(1)</script>", 'Visit <a href="https://example.com">this</a>'), "Spam or other misuse");
    const html = await read(await signIn());
    assert.match(html, /&lt;script&gt;alert\(1\)/);
    assert.doesNotMatch(html, /<script|<a |my_test/);
    assert.ok(!html.includes(alice));
  });

  it("dismisses one report, suspends an author with all their reports, and restores them", async () => {
    const cookie = await signIn();
    store.report(alice, recipe("One"), "Spam or other misuse");
    store.report(alice, recipe("Two"), "Spam or other misuse");
    store.report(alice, recipe("Three"), "Spam or other misuse");
    store.report(bob, recipe("Four"), "Abuse or harassment");
    const idOf = (name: string) => String(store.reports().find((r) => r.recipe.name === name)!.id);

    const dismissed = idOf("One");
    assert.equal((await post({ action: "dismiss", id: dismissed }, cookie)).headers.get("location"), "/review?done=dismissed");
    assert.equal((await post({ action: "dismiss", id: dismissed }, cookie)).headers.get("location"), "/review?done=gone");
    assert.match(await read(cookie), /deletes all 2 reports/);

    assert.equal((await post({ action: "ban", id: idOf("Two") }, cookie)).headers.get("location"), "/review?done=banned");
    assert.deepEqual(store.reports().map((r) => r.recipe.name), ["Four"]);
    assert.equal(store.banned(alice), true);
    assert.equal(store.banned(bob), false);

    assert.equal((await post({ action: "unban", id: String(store.bans()[0]) }, cookie)).headers.get("location"), "/review?done=unbanned");
    assert.equal(store.banned(alice), false);
    for (const id of ["0", "-1", "1 OR 1=1", ""]) assert.equal((await post({ action: "ban", id }, cookie)).status, 400);
  });

  it("ends a sign-in on sign-out and after an hour", async () => {
    store.report(alice, recipe("Stew"), "Spam or other misuse");
    const first = await signIn();
    assert.match(await read(first), /Stew/);
    await post({ action: "sign-out" }, first);
    assert.doesNotMatch(await read(first), /Stew/);

    const second = await signIn();
    mock.timers.enable({ apis: ["Date"], now: Date.now() + REVIEW_SESSION_MS + 1 });
    try {
      assert.doesNotMatch(await read(second), /Stew/);
    } finally {
      mock.timers.reset();
    }
  });

  it("generates a password that matches its hash", () => {
    const [, password, , , value] = execFileSync(process.execPath, ["scripts/review-password.mjs"], { encoding: "utf8" }).split("\n");
    assert.match(password, /^[\w-]{32}$/);
    assert.equal(createHash("sha256").update(password).digest("hex"), value);
  });
});
