import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import WebSocket from "ws";
import {
  acquirePlacesSlot,
  clientIpFromIncoming,
  ConcurrencyGate,
  DEFAULT_TRUST_PROXY_HOPS,
  failedLookupLimiter,
  IP_RETENTION_MAX_MS,
  isValidCoords,
  MAX_CONCURRENT_PLACES_SEARCHES,
  MAX_MEMBER_TOKENS_PER_SESSION,
  MAX_MEMBERS_PER_SESSION,
  parseForwardedFor,
  PLACES_SEARCH_GLOBAL,
  PLACES_SEARCH_PER_IP,
  placesConcurrency,
  placesGlobalLimiter,
  placesIpLimiter,
  resolveTrustProxyHops,
  SlidingWindowLimiter,
  tryAcquirePlacesSlot,
} from "../server/limits";
import chainPhotos from "../server/chain-photos.json";
import { curatedChainDishes, curatedChainKeys } from "../server/curated-chains";
import { describeRequestError } from "../server/error-log";
import { blockKey, blocksPublisher, publisherKey, RecipeModeration, REPORT_TTL, unsafeRecipe } from "../server/recipe-moderation";
import { extractGroundedSources, menuGroundingEnabled } from "../server/menu-grounding";
import {
  appleAppSiteAssociationComponents,
  canonicalBrowserRedirect,
  DEFAULT_PRODUCTION_HOST,
  escapeHtml,
  escapeJsString,
  isAllowedBrowserOrigin,
  isAllowedWebSocketOrigin,
  isLocalDevOrigin,
  PRODUCTION_BROWSER_HOST,
  resolveAllowedOrigins,
  resolvePublicOrigin,
  resolveRoomOrigin,
  resolveWebsiteOrigin,
  STAGING_HOST,
  websiteRedirect,
} from "../server/origin";
import { attachWebSocket } from "../server/ws";
import { labeledStoreLink, linkLabel } from "../website/site";
import { dealNextRound, dealSuggestions, sanitizePlaceAttributions, suggestedDishesFor } from "../server/places";
import { alsoServes, CUISINE_DISHES } from "../server/cuisine-dishes";
import { examplePhotoFor } from "../server/dish-photos";
import { COOK_IN_DECK_SIZE, RECIPES, type Dish } from "../lib/food-data";
import { cardCount, dealDeck } from "../server/matching";
import { safeGoogleMapsUrl, safeHttpsUrl, safeTelUrl, safeWebUrl } from "../shared/safe-url";
import {
  assignMemberAlias,
  canReopenPersonalMatch,
  cleanupStaleSessions,
  dropEmptiestSession,
  endAway,
  generateCode,
  getPublicSessionSummary,
  isValidReconnectToken,
  leaveSession,
  reconnectTokensMatch,
  rememberMemberToken,
  removeMember,
  renewAway,
  rerollMemberAlias,
  sessions,
  startAway,
  type Session,
  type SessionMember,
} from "../server/sessions";
import { isPresetAlias, pickUnusedAlias, PRESET_ALIASES } from "../shared/aliases";
// Loaded here because a new file in package.json's test:unit changes the native fingerprint.
import "./test-recipe-review";

describe("tagged Get ForkIt links", () => {
  const apple = "https://apps.apple.com/us/app/forkit-swipe-to-decide/id6819387031";
  const play = "https://play.google.com/store/apps/details?id=com.example";

  it("turns any label into one the stores accept", () => {
    assert.equal(linkLabel("Instagram bio!"), "instagram-bio");
    assert.equal(linkLabel("a&ct=evil"), "a-ct-evil");
    assert.equal(linkLabel(`${"a".repeat(29)} later`), "a".repeat(29));
    for (const empty of [undefined, "", "🍕", ["a", "b"], { a: "b" }]) assert.equal(linkLabel(empty), "");
  });

  it("passes the label to each store", () => {
    assert.equal(labeledStoreLink(apple, "tiktok", "123"), `${apple}?pt=123&ct=tiktok&mt=8`);
    assert.equal(new URL(labeledStoreLink(play, "tiktok")).searchParams.get("referrer"), "utm_source=tiktok");
    assert.equal(new URL(labeledStoreLink(play, "tiktok")).searchParams.get("id"), "com.example");
  });

  it("leaves the link alone without a label, an Apple number or a store", () => {
    const form = "https://docs.google.com/forms/d/e/x/viewform";
    assert.equal(labeledStoreLink(apple, "", "123"), apple);
    assert.equal(labeledStoreLink(apple, "tiktok"), apple);
    assert.equal(labeledStoreLink(apple, "tiktok", "pt=123"), apple);
    assert.equal(labeledStoreLink(form, "tiktok"), form);
  });
});

describe("resolvePublicOrigin and template escaping", () => {
  it("uses validated PUBLIC_BASE_URL and strips trailing slashes", () => {
    assert.deepEqual(
      resolvePublicOrigin({ PUBLIC_BASE_URL: "https://forkit.example.com/" }, 5000),
      { origin: "https://forkit.example.com", host: "forkit.example.com" }
    );
  });

  it("rejects unsafe or malformed PUBLIC_BASE_URL values and falls back", () => {
    const bad = [
      "javascript:alert(1)",
      "https://user:pass@evil.example",
      "https://evil.example/path",
      "https://evil.example?x=1",
      "not a url",
    ];
    for (const value of bad) {
      assert.deepEqual(
        resolvePublicOrigin({ NODE_ENV: "production", PUBLIC_BASE_URL: value }, 5000),
        {
          origin: "https://forkit-server-production.up.railway.app",
          host: "forkit-server-production.up.railway.app",
        }
      );
    }
  });

  it("defaults to localhost in development and production origin in production", () => {
    assert.deepEqual(resolvePublicOrigin({ NODE_ENV: "development" }, 5056), {
      origin: "http://localhost:5056",
      host: "localhost:5056",
    });
    assert.deepEqual(resolvePublicOrigin({ NODE_ENV: "production" }, 5000), {
      origin: "https://forkit-server-production.up.railway.app",
      host: "forkit-server-production.up.railway.app",
    });
  });

  it("escapes HTML and inline JS strings safely", () => {
    assert.equal(escapeHtml(`<script>"'&`), "&lt;script&gt;&quot;&#39;&amp;");
    const js = escapeJsString(`exps://evil.test"</script><script>alert(1)`);
    assert.equal(js.includes("</script>"), false);
    assert.equal(JSON.parse(js), `exps://evil.test"</script><script>alert(1)`);
  });
});

describe("website redirects from the app server", () => {
  const site = "https://forkit.example.com";

  it("is off unless WEBSITE_ORIGIN is a plain http(s) origin", () => {
    assert.equal(resolveWebsiteOrigin({}), null);
    assert.equal(resolveWebsiteOrigin({ WEBSITE_ORIGIN: "https://forkit.example.com/path" }), null);
    assert.equal(resolveWebsiteOrigin({ WEBSITE_ORIGIN: `${site}/` }), site);
  });

  it("forwards website pages with their query and nothing else", () => {
    assert.equal(websiteRedirect(site, "/"), `${site}/`);
    assert.equal(websiteRedirect(site, "/terms"), `${site}/terms`);
    assert.equal(websiteRedirect(site, "/privacy/"), `${site}/privacy/`);
    assert.equal(websiteRedirect(site, "/get?utm_source=ig"), `${site}/get?utm_source=ig`);
    assert.equal(websiteRedirect(site, "/home-media/r7.webp"), `${site}/home-media/r7.webp`);
    for (const url of [
      "/api/health", "/api/sessions/lookup", "/api/sessions/leave", "/api/sessions/ABC123",
      "/ws", "/join", "/join/ABC123", "/swipe", "/manifest", "/preview",
      "/assets/dishes/pad-thai.jpg", "/.well-known/apple-app-site-association",
      "http://evil.example/privacy",
    ]) {
      assert.equal(websiteRedirect(site, url), null, url);
    }
  });
});

describe("room origin resolution and canonical browser redirects", () => {
  const branded = { origin: "https://play.forkit.seanzmc.com", host: "play.forkit.seanzmc.com" };
  const legacyHost = "forkit-server-production.up.railway.app";

  it("validates ROOM_ORIGIN and falls back to DEFAULT_PRODUCTION_ORIGIN", () => {
    assert.equal(resolveRoomOrigin({}), "https://forkit-server-production.up.railway.app");
    assert.equal(
      resolveRoomOrigin({ ROOM_ORIGIN: "https://play.forkit.seanzmc.com/" }),
      "https://play.forkit.seanzmc.com"
    );
    assert.equal(
      resolveRoomOrigin({ ROOM_ORIGIN: "https://evil.example/path" }),
      "https://forkit-server-production.up.railway.app"
    );
  });

  it("redirects legacy production browser routes to the branded origin while keeping API, WS, and well-known routes intact", () => {
    assert.equal(canonicalBrowserRedirect(legacyHost, branded, "/join"), "https://play.forkit.seanzmc.com/join");
    assert.equal(canonicalBrowserRedirect(legacyHost, branded, "/join/abc234"), "https://play.forkit.seanzmc.com/join#ABC234");
    assert.equal(canonicalBrowserRedirect(legacyHost, branded, "/join/invalid-code"), null);
    assert.equal(canonicalBrowserRedirect(legacyHost, branded, "/swipe"), "https://play.forkit.seanzmc.com/swipe");
    assert.equal(canonicalBrowserRedirect(legacyHost, branded, "/swipe/abc234"), "https://play.forkit.seanzmc.com/swipe#ABC234");
    assert.equal(canonicalBrowserRedirect(legacyHost, branded, "/session/abc234"), "https://play.forkit.seanzmc.com/swipe#ABC234");
    assert.equal(canonicalBrowserRedirect(legacyHost, branded, "/match"), "https://play.forkit.seanzmc.com/match");
    assert.equal(canonicalBrowserRedirect(legacyHost, branded, "/match?code=abc234"), "https://play.forkit.seanzmc.com/swipe#ABC234");
    assert.equal(canonicalBrowserRedirect(legacyHost, branded, "/?room=1"), "https://play.forkit.seanzmc.com/home");
    assert.equal(canonicalBrowserRedirect(legacyHost, branded, "/?room=abc234"), "https://play.forkit.seanzmc.com/swipe#ABC234");
    assert.equal(canonicalBrowserRedirect(legacyHost, branded, "/home"), "https://play.forkit.seanzmc.com/home");

    for (const untouched of [
      "/", "/api/health", "/api/sessions/lookup", "/ws",
      "/.well-known/apple-app-site-association", "/.well-known/assetlinks.json",
      "/assets/images/icon.svg", "/_expo/static/js/web/entry.js", "/manifest", "/preview", "/privacy",
    ]) {
      assert.equal(canonicalBrowserRedirect(legacyHost, branded, untouched), null, untouched);
    }

    // Never redirect staging, local dev, already-branded requests, or pre-cutover production.
    assert.equal(canonicalBrowserRedirect("play.forkit.seanzmc.com", branded, "/join"), null);
    assert.equal(canonicalBrowserRedirect("forkit-server-staging.up.railway.app", branded, "/join"), null);
    assert.equal(canonicalBrowserRedirect("localhost:5000", branded, "/join"), null);
    assert.equal(
      canonicalBrowserRedirect(legacyHost, { origin: "https://" + legacyHost, host: legacyHost }, "/join"),
      null
    );
  });

  it("serves per-host AASA components without breaking builds before 1.0.9", () => {
    const legacyOrigin = { origin: "https://" + DEFAULT_PRODUCTION_HOST, host: DEFAULT_PRODUCTION_HOST };
    const playOrigin = { origin: "https://" + PRODUCTION_BROWSER_HOST, host: PRODUCTION_BROWSER_HOST };
    const stagingOrigin = { origin: "https://" + STAGING_HOST, host: STAGING_HOST };
    const onlyLegacy = [{ "/": "/join/*" }];
    const withBareJoin = [{ "/": "/join" }, { "/": "/join/*" }];

    // Legacy production Railway host stays strictly on /join/* before and after cutover.
    assert.deepEqual(appleAppSiteAssociationComponents(legacyOrigin, DEFAULT_PRODUCTION_HOST), onlyLegacy);
    assert.deepEqual(appleAppSiteAssociationComponents(playOrigin, DEFAULT_PRODUCTION_HOST), onlyLegacy);

    // Branded production browser host claims bare /join (plus /join/*) for 1.0.9+.
    assert.deepEqual(appleAppSiteAssociationComponents(legacyOrigin, PRODUCTION_BROWSER_HOST), withBareJoin);
    assert.deepEqual(appleAppSiteAssociationComponents(playOrigin, PRODUCTION_BROWSER_HOST), withBareJoin);
    assert.deepEqual(appleAppSiteAssociationComponents(playOrigin, `${PRODUCTION_BROWSER_HOST}:443`), withBareJoin);

    // Staging serves /join + /join/* based on its own configured PUBLIC_BASE_URL.
    assert.deepEqual(appleAppSiteAssociationComponents(stagingOrigin), withBareJoin);
    assert.deepEqual(appleAppSiteAssociationComponents(stagingOrigin, STAGING_HOST), withBareJoin);

    // Missing or untrusted request hosts fail closed to /join/*.
    assert.deepEqual(appleAppSiteAssociationComponents(playOrigin), onlyLegacy);
    assert.deepEqual(appleAppSiteAssociationComponents(playOrigin, "evil.example"), onlyLegacy);
    assert.deepEqual(appleAppSiteAssociationComponents(legacyOrigin, "localhost:5000"), onlyLegacy);
  });
});

describe("preset food aliases", () => {
  it("provides at least MAX_MEMBERS_PER_SESSION unique presets and rejects free-text inputs", () => {
    assert.ok(PRESET_ALIASES.length >= MAX_MEMBERS_PER_SESSION);
    assert.equal(new Set(PRESET_ALIASES).size, PRESET_ALIASES.length);
    for (const alias of PRESET_ALIASES) {
      assert.equal(isPresetAlias(alias), true);
    }
    for (const rejected of ["Alice", "Guest", "fuck", "", null, undefined, 42]) {
      assert.equal(isPresetAlias(rejected), false);
    }
  });

  it("picks unused aliases cleanly and adds numeric suffixes only if all bases are occupied", () => {
    const used = PRESET_ALIASES.slice(0, PRESET_ALIASES.length - 1);
    const remaining = PRESET_ALIASES[PRESET_ALIASES.length - 1];
    assert.equal(
      pickUnusedAlias(used, { exclude: remaining, random: () => 0 }),
      `${PRESET_ALIASES[0]} 2`
    );

    const picked = pickUnusedAlias(PRESET_ALIASES, { random: () => 0 });
    assert.equal(picked, `${PRESET_ALIASES[0]} 2`);
    assert.equal(PRESET_ALIASES.includes(picked as (typeof PRESET_ALIASES)[number]), false);

    const nextPicked = pickUnusedAlias([...PRESET_ALIASES, `${PRESET_ALIASES[0]} 2`], {
      random: () => 0,
    });
    assert.equal(nextPicked, `${PRESET_ALIASES[1]} 2`);
  });

  it("assigns room-unique preset aliases across a full room and preserves aliases on reconnect", () => {
    const session = {
      code: "TEST01",
      hostId: "m-0",
      members: new Map<string, SessionMember>(),
    } as Session;

    for (let i = 0; i < MAX_MEMBERS_PER_SESSION; i++) {
      const id = `m-${i}`;
      const alias = assignMemberAlias(session);
      assert.equal(isPresetAlias(alias), true);
      assert.notEqual(alias, "Guest");
      session.members.set(id, { id, name: alias } as SessionMember);
    }

    const assigned = Array.from(session.members.values(), (m) => m.name);
    assert.equal(new Set(assigned).size, MAX_MEMBERS_PER_SESSION);

    const existing = session.members.get("m-0")!;
    assert.equal(assignMemberAlias(session, existing), existing.name);
  });

  it("rerolls a member's alias to a different unused preset without room collisions", () => {
    const session = {
      code: "TEST02",
      hostId: "m-0",
      members: new Map<string, SessionMember>([
        ["m-0", { id: "m-0", name: PRESET_ALIASES[0] } as SessionMember],
        ["m-1", { id: "m-1", name: PRESET_ALIASES[1] } as SessionMember],
      ]),
    } as Session;

    const before = session.members.get("m-0")!.name;
    const after = rerollMemberAlias(session, "m-0", () => 0);
    assert.ok(after);
    assert.equal(isPresetAlias(after), true);
    assert.notEqual(after, before);
    assert.notEqual(after, PRESET_ALIASES[1]);
    assert.equal(rerollMemberAlias(session, "missing"), undefined);
  });
});

describe("error handler logging", () => {
  const marker = "40.712776";
  let parseError: Error & { type?: string; status?: number; body?: string };
  try {
    JSON.parse(`{"lat":${marker},"lng":`);
    throw new Error("unreachable");
  } catch (err) {
    parseError = Object.assign(err as Error, {
      type: "entity.parse.failed",
      status: 400,
      body: `{"lat":${marker},"lng":`,
    });
  }

  it("keeps request bodies and parse messages out of the log line and response", () => {
    const report = describeRequestError(parseError, "POST", undefined);
    assert.equal(report.status, 400);
    assert.equal(report.logLine, "POST (unmatched) 400 entity.parse.failed");
    assert.equal(report.publicMessage, "Invalid JSON body");
    assert.ok(!JSON.stringify(report).includes(marker));
  });

  it("logs stack frames but not the message for server errors", () => {
    const err = new Error(`lookup failed near ${marker}`);
    const report = describeRequestError(err, "POST", "/api/sessions");
    assert.equal(report.status, 500);
    assert.ok(report.logLine.startsWith("POST /api/sessions 500 Error\n"));
    assert.ok(report.logLine.includes("    at "));
    assert.ok(!report.logLine.includes(marker));
    assert.equal(report.publicMessage, "Internal Server Error");
  });

  it("treats a missing or invalid status as 500", () => {
    assert.equal(describeRequestError({ status: 200 }, "GET", "/api/health").status, 500);
    assert.equal(describeRequestError(null, "GET", undefined).status, 500);
  });
});

describe("limits, budgets, and coordinate validation", () => {
  it("enforces sliding window rate limits and expires old entries", () => {
    const limiter = new SlidingWindowLimiter(2, 1000);
    assert.equal(limiter.allow("ip1", 100), true);
    assert.equal(limiter.allow("ip1", 200), true);
    assert.equal(limiter.allow("ip1", 300), false);
    assert.equal(limiter.allow("ip2", 300), true);
    assert.equal(limiter.allow("ip1", 1101), true);
  });

  it("sweeps keys of clients that never return", () => {
    const limiter = new SlidingWindowLimiter(5, 1000);
    limiter.record("203.0.113.7", 100);
    limiter.record("203.0.113.8", 900);
    limiter.sweep(1101);
    assert.equal(limiter.size, 1);
    limiter.sweep(1901);
    assert.equal(limiter.size, 0);
    // The privacy policy promises at most 11 minutes.
    assert.ok(IP_RETENTION_MAX_MS <= 11 * 60_000);
  });

  it("bounds concurrency and makes release idempotent", () => {
    const gate = new ConcurrencyGate(2);
    const r1 = gate.tryAcquire();
    const r2 = gate.tryAcquire();
    assert.ok(r1 && r2);
    assert.equal(gate.tryAcquire(), null);
    r1();
    r1();
    assert.equal(gate.inFlight, 1);
    const r3 = gate.tryAcquire();
    assert.ok(r3);
    r2();
    r3();
    assert.equal(gate.inFlight, 0);
  });

  it("enforces Places concurrency and per-IP budgets without leaking quota", () => {
    placesIpLimiter.reset();
    placesGlobalLimiter.reset();
    const releases: (() => void)[] = [];
    for (let i = 0; i < MAX_CONCURRENT_PLACES_SEARCHES; i++) {
      const r = tryAcquirePlacesSlot("ip-concurrent", 1000 + i);
      assert.ok(r);
      releases.push(r);
    }
    assert.equal(tryAcquirePlacesSlot("ip-other", 2000), null);
    for (const r of releases) r();

    placesIpLimiter.reset();
    placesGlobalLimiter.reset();
    for (let i = 0; i < PLACES_SEARCH_PER_IP; i++) {
      const r = tryAcquirePlacesSlot("ip-burst", 3000 + i);
      assert.ok(r);
      r();
    }
    assert.equal(tryAcquirePlacesSlot("ip-burst", 4000), null);
    const other = tryAcquirePlacesSlot("ip-fresh", 4000);
    assert.ok(other);
    other();
    placesIpLimiter.reset();
    placesGlobalLimiter.reset();
  });

  it("validates latitude and longitude bounds", () => {
    assert.equal(isValidCoords(0, 0), true);
    assert.equal(isValidCoords(-90, -180), true);
    assert.equal(isValidCoords(90, 180), true);
    assert.equal(isValidCoords(90.1, 0), false);
    assert.equal(isValidCoords(0, -180.1), false);
    assert.equal(isValidCoords(Number.NaN, 0), false);
    assert.equal(isValidCoords("37.7", -122.4), false);
  });

  it("uses DEFAULT_TRUST_PROXY_HOPS (2) for raw upgrade requests", () => {
    assert.equal(DEFAULT_TRUST_PROXY_HOPS, 2);
    const twoHops = {
      headers: { "x-forwarded-for": "1.2.3.4, 5.6.7.8" },
      socket: { remoteAddress: "10.0.0.1" },
    } as unknown as IncomingMessage;
    assert.equal(clientIpFromIncoming(twoHops), "1.2.3.4");

    const threeHops = {
      headers: { "x-forwarded-for": "1.1.1.1, 5.6.7.8, 9.10.11.12" },
      socket: { remoteAddress: "10.0.0.1" },
    } as unknown as IncomingMessage;
    assert.equal(clientIpFromIncoming(threeHops), "5.6.7.8");
  });
});

describe("reconnect tokens", () => {
  it("validates token bounds and uses constant-time equality", () => {
    const token = "a".repeat(48);
    assert.equal(isValidReconnectToken(token), true);
    assert.equal(isValidReconnectToken("short"), false);
    assert.equal(isValidReconnectToken("a".repeat(129)), false);
    assert.equal(isValidReconnectToken(12345), false);

    assert.equal(reconnectTokensMatch(token, token), true);
    assert.equal(reconnectTokensMatch(token, "b".repeat(48)), false);
    assert.equal(reconnectTokensMatch(token, "a".repeat(47)), false);
    assert.equal(reconnectTokensMatch(token, undefined), false);
  });
});

describe("Gemini feature flag", () => {
  it("stays disabled when GEMINI_API_KEY is set without ENABLE_GEMINI_MENU_GROUNDING=true", () => {
    assert.equal(menuGroundingEnabled({ GEMINI_API_KEY: "test-key-only" }), false);
    assert.equal(
      menuGroundingEnabled({ GEMINI_API_KEY: "test-key-only", ENABLE_GEMINI_MENU_GROUNDING: "false" }),
      false
    );
    assert.equal(
      menuGroundingEnabled({ GEMINI_API_KEY: "", ENABLE_GEMINI_MENU_GROUNDING: "true" }),
      false
    );
    assert.equal(
      menuGroundingEnabled({ GEMINI_API_KEY: "test-key-only", ENABLE_GEMINI_MENU_GROUNDING: "true" }),
      true
    );
  });
});

describe("proxy hop resolution", () => {
  it("resolves TRUST_PROXY_HOPS safely and rejects invalid values", () => {
    assert.equal(resolveTrustProxyHops({}), DEFAULT_TRUST_PROXY_HOPS);
    assert.equal(resolveTrustProxyHops({ TRUST_PROXY_HOPS: "" }), DEFAULT_TRUST_PROXY_HOPS);
    assert.equal(resolveTrustProxyHops({ TRUST_PROXY_HOPS: "   " }), DEFAULT_TRUST_PROXY_HOPS);
    assert.equal(resolveTrustProxyHops({ TRUST_PROXY_HOPS: "0" }), 0);
    assert.equal(resolveTrustProxyHops({ TRUST_PROXY_HOPS: "2" }), 2);
    assert.equal(resolveTrustProxyHops({ TRUST_PROXY_HOPS: "10" }), 10);

    for (const invalid of ["-1", "1.5", "true", "2abc", "11"]) {
      assert.equal(
        resolveTrustProxyHops({ TRUST_PROXY_HOPS: invalid }),
        DEFAULT_TRUST_PROXY_HOPS
      );
    }
  });

  it("parses X-Forwarded-For strings and header arrays cleanly", () => {
    assert.deepEqual(parseForwardedFor(undefined), []);
    assert.deepEqual(parseForwardedFor(" 1.2.3.4 , , 5.6.7.8 "), ["1.2.3.4", "5.6.7.8"]);
    assert.deepEqual(parseForwardedFor(["1.1.1.1, 2.2.2.2", " 3.3.3.3 "]), [
      "1.1.1.1",
      "2.2.2.2",
      "3.3.3.3",
    ]);
  });

  it("matches Express trust proxy hop semantics in clientIpFromIncoming", () => {
    const spoofedReq = {
      ip: "9.9.9.9",
      headers: { "x-forwarded-for": "1.2.3.4, 5.6.7.8, 9.10.11.12" },
      socket: { remoteAddress: "10.0.0.1" },
    } as unknown as IncomingMessage & { ip?: string };

    // Express req.ip is reused when trustProxyHops is omitted, and bypassed when specified.
    assert.equal(clientIpFromIncoming(spoofedReq), "9.9.9.9");
    assert.equal(clientIpFromIncoming(spoofedReq, 0), "10.0.0.1");
    assert.equal(clientIpFromIncoming(spoofedReq, 1), "9.10.11.12");
    assert.equal(clientIpFromIncoming(spoofedReq, 2), "5.6.7.8");
    assert.equal(clientIpFromIncoming(spoofedReq, 5), "1.2.3.4");

    const singleXff = {
      headers: { "x-forwarded-for": "203.0.113.9" },
      socket: { remoteAddress: "10.0.0.1" },
    } as unknown as IncomingMessage;
    assert.equal(clientIpFromIncoming(singleXff, 2), "203.0.113.9");

    const noXff = {
      headers: {},
      socket: { remoteAddress: "10.0.0.2" },
    } as unknown as IncomingMessage;
    assert.equal(clientIpFromIncoming(noXff, 1), "10.0.0.2");
    assert.equal(clientIpFromIncoming({ headers: {} } as unknown as IncomingMessage, 1), "unknown");
  });
});

describe("room codes, failed lookup budget, summary, and member tokens (#17, #22)", () => {
  it("generates 6-character room codes from the unambiguous charset using CSPRNG", () => {
    const codes = new Set<string>();
    for (let i = 0; i < 25; i++) {
      const code = generateCode();
      assert.match(code, /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/);
      codes.add(code);
    }
    assert.ok(codes.size > 1);
  });

  it("sweeps failedLookupLimiter buckets within the stated retention window", () => {
    failedLookupLimiter.reset();
    assert.ok(IP_RETENTION_MAX_MS <= 11 * 60_000);
    failedLookupLimiter.record("198.51.100.10", 1_000);
    assert.equal(failedLookupLimiter.size, 1);
    failedLookupLimiter.sweep(1_000 + 10 * 60_000 + 1);
    assert.equal(failedLookupLimiter.size, 0);
    failedLookupLimiter.reset();
  });

  it("returns only public summary fields and includes matchedDish only when matched", () => {
    const sampleDish = {
      id: "r1",
      name: "Spicy Ramen",
      restaurant: "Home",
      cuisine: "Japanese",
      description: "Rich broth",
      image: "https://example.com/ramen.jpg",
      price: "$12",
      mode: "cook-in" as const,
    };
    const base = {
      code: "ROOM01",
      hostId: "secret-host-id",
      mode: "cook-in" as const,
      status: "swiping" as const,
      radius: 1609,
      matchedDish: sampleDish,
      members: new Map([["m1", { id: "m1", name: "Crispy Taco" } as SessionMember]]),
      pushTokens: new Map(),
      memberTokens: new Map([["m1", { token: "a".repeat(32) }]]),
    } as unknown as Session;

    assert.deepEqual(getPublicSessionSummary(base), {
      code: "ROOM01",
      status: "swiping",
      mode: "cook-in",
    });

    const matched = { ...base, status: "matched" as const };
    assert.deepEqual(getPublicSessionSummary(matched), {
      code: "ROOM01",
      status: "matched",
      mode: "cook-in",
      matchedDish: sampleDish,
    });
  });

  it("retains a personal match after away expiry without push, but not after an explicit leave", () => {
    const session = {
      status: "matched", members: new Map(), memberTokens: new Map(), pushTokens: new Map(),
    } as Session;
    const token = "a".repeat(32);
    session.members.set("guest", { id: "guest" } as SessionMember);
    rememberMemberToken(session, "guest", token);
    removeMember(session, "guest");
    assert.equal(session.members.size, 0);
    assert.equal(canReopenPersonalMatch(session, "guest", token), true);
    assert.equal(canReopenPersonalMatch(session, "guest", "b".repeat(32)), false);
    assert.equal(canReopenPersonalMatch(session, "another", token), false);
    leaveSession(session, "guest");
    assert.equal(canReopenPersonalMatch(session, "guest", token), false);
    assert.equal(session.memberTokens.get("guest")?.token, token);
  });

  it("bounds memberTokens without evicting active or push-subscribed members, and cleans up on leaveSession", () => {
    const session = {
      code: "ROOM02",
      hostId: "active-0",
      status: "swiping",
      mode: "cook-in",
      dishes: [],
      members: new Map<string, SessionMember>(),
      pushTokens: new Map(),
      memberTokens: new Map(),
      createdAt: Date.now(),
      lastActive: Date.now(),
      round: 1,
      seenPlaces: new Set<string>(),
    } as Session;

    session.members.set("active-0", {
      id: "active-0",
      name: "Crispy Taco",
      ws: { readyState: 1, send() {} } as unknown as SessionMember["ws"],
      supportsSwipeCounts: true,
      recipesKnown: 20,
      swipes: {},
    });
    session.pushTokens.set("away-expired", {
      token: "ExpoPushToken[away]",
      matchChannel: "default",
    });

    rememberMemberToken(session, "active-0", "tok-active-0000000001");
    rememberMemberToken(session, "away-expired", "tok-away-0000000002");

    for (let i = 0; i < MAX_MEMBER_TOKENS_PER_SESSION + 10; i++) {
      rememberMemberToken(session, `departed-${i}`, `tok-departed-${String(i).padStart(8, "0")}`);
    }

    assert.equal(session.memberTokens.size, MAX_MEMBER_TOKENS_PER_SESSION);
    assert.equal(session.memberTokens.has("active-0"), true);
    assert.equal(session.memberTokens.has("away-expired"), true);

    leaveSession(session, "away-expired");
    assert.equal(session.pushTokens.has("away-expired"), false);
    assert.equal(session.memberTokens.has("away-expired"), true);
  });
});

describe("rooms nobody is using right now", () => {
  function openRoom(code: string, ids: string[], idleMs = 0): Session {
    const session = {
      code, hostId: ids[0] ?? "", status: "swiping", mode: "cook-in", dishes: [], round: 1,
      members: new Map(), pushTokens: new Map(), memberTokens: new Map(), seenPlaces: new Set<string>(),
      createdAt: Date.now(), lastActive: Date.now() - idleMs,
    } as unknown as Session;
    for (const id of ids) {
      session.members.set(id, {
        id, name: id, ws: { readyState: 3, send() {} } as unknown as SessionMember["ws"],
        supportsSwipeCounts: true, supportsGathering: true, recipesKnown: 20, swipes: { r1: "like" },
      });
    }
    sessions.set(code, session);
    return session;
  }
  after(() => {
    for (const session of sessions.values()) session.members.forEach((m) => clearTimeout(m.awayTimer));
    sessions.clear();
  });

  it("keeps an invite working after its sender has been away past the grace period", () => {
    const session = openRoom("KEEP01", ["host"]);
    const host = session.members.get("host")!;
    startAway(session, host);
    endAway(session, host);
    assert.equal(sessions.get("KEEP01"), session);
    assert.deepEqual(host.swipes, { r1: "like" });

    // A friend opens the link. The sender gets a fresh grace period, then goes.
    session.members.set("friend", { ...host, id: "friend", awayTimer: undefined, graceOver: false });
    renewAway(session);
    assert.equal(host.graceOver, false);
    endAway(session, host);
    assert.equal(session.members.has("host"), false);
    assert.equal(session.hostId, "friend");
  });

  it("still closes the room when the last person leaves on purpose or an hour passes", () => {
    leaveSession(openRoom("LEFT01", ["host"]), "host");
    assert.equal(sessions.has("LEFT01"), false);
    const stale = openRoom("STALE1", ["host"], 61 * 60_000);
    startAway(stale, stale.members.get("host")!);
    cleanupStaleSessions();
    assert.equal(sessions.has("STALE1"), false);
  });

  it("gives up only the longest-empty unmatched room when the server is full", () => {
    sessions.clear();
    const away = (session: Session) => session.members.forEach((m) => startAway(session, m));
    away(openRoom("RECENT", ["a"], 5 * 60_000));
    away(openRoom("OLDER1", ["a"], 40 * 60_000));
    away(openRoom("OLD001", ["a"], 20 * 60_000));
    openRoom("INUSE1", ["a"], 50 * 60_000);
    const matched = openRoom("MATCH1", ["a"], 55 * 60_000);
    matched.status = "matched";
    away(matched);
    dropEmptiestSession();
    assert.deepEqual([...sessions.keys()], ["RECENT", "OLD001", "INUSE1", "MATCH1"]);
    dropEmptiestSession();
    dropEmptiestSession();
    assert.deepEqual([...sessions.keys()], ["RECENT", "INUSE1", "MATCH1"]);
  });

  it("stops holding matches once only older apps are left", () => {
    const session = openRoom("OLDAPP", ["host", "old"]);
    session.members.get("old")!.supportsGathering = false;
    session.gathering = true;
    session.members.get("host")!.awayTimer = setTimeout(() => {}, 0);
    removeMember(session, "host");
    assert.equal(session.gathering, false);
  });
});

describe("third-party URL sanitization (#18)", () => {
  it("accepts safe web, https, and Google Maps URLs and blocks unsafe schemes/hosts", () => {
    assert.equal(safeWebUrl("https://example.com/menu?a=1"), "https://example.com/menu?a=1");
    assert.equal(safeWebUrl("http://restaurant.example"), "http://restaurant.example/");
    assert.equal(safeHttpsUrl("http://restaurant.example"), undefined);
    assert.equal(
      safeHttpsUrl("//lh3.googleusercontent.com/avatar.jpg", { allowProtocolRelative: true }),
      "https://lh3.googleusercontent.com/avatar.jpg"
    );

    for (const allowedMaps of [
      "https://maps.google.com/?cid=123",
      "https://www.google.com/maps/place/Test",
      "https://google.com/maps",
      "https://maps.app.goo.gl/abc123",
      "https://goo.gl/maps/xyz789",
    ]) {
      assert.ok(safeGoogleMapsUrl(allowedMaps), `Expected allowed Maps URL: ${allowedMaps}`);
    }
    assert.equal(
      safeGoogleMapsUrl("//maps.google.com/maps/contrib/123", { allowProtocolRelative: true }),
      "https://maps.google.com/maps/contrib/123"
    );

    for (const rejected of [
      "javascript:alert(1)",
      "data:text/html,<script>",
      "tel:+15551234567",
      "file:///etc/passwd",
      "https://user:pass@maps.google.com/?cid=1",
      "https://evil.example/https://maps.google.com",
      "https://maps.google.com.evil.example/",
      "https://www.google.com/url?q=https://evil.example",
      "https://goo.gl/other",
      `https://example.com/${"a".repeat(2040)}`,
      "https://example.com/\nline-break",
    ]) {
      assert.equal(safeGoogleMapsUrl(rejected), undefined, `Expected rejected Maps URL: ${rejected}`);
    }
    assert.equal(safeWebUrl("javascript:alert(1)"), undefined);
    assert.equal(safeWebUrl("tel:+15551234567"), undefined);
    assert.equal(safeTelUrl("(555) 123-4567"), "tel:5551234567");
    assert.equal(safeTelUrl("+1 555-123-4567;123"), undefined);
  });

  it("sanitizes place attributions while preserving provider text", () => {
    assert.deepEqual(
      sanitizePlaceAttributions([
        { provider: "Yelp", providerUri: "https://www.yelp.com/biz/demo" },
        { provider: "BadLink", providerUri: "javascript:alert(1)" },
        { provider: "" },
      ]),
      [{ provider: "Yelp", providerUri: "https://www.yelp.com/biz/demo" }, { provider: "BadLink" }]
    );
    assert.equal(sanitizePlaceAttributions([{ provider: "" }]), undefined);
  });

  it("filters invalid Gemini Maps grounding source URIs", () => {
    const dropped = extractGroundedSources(
      [{ maps: { title: "Evil", uri: "https://evil.example/redirect", placeId: "ChIJ1" } }],
      { id: "ChIJ1", name: "Test Bistro" }
    );
    assert.deepEqual(dropped, []);

    const kept = extractGroundedSources(
      [
        { maps: { title: "Bad", uri: "javascript:alert(1)", placeId: "ChIJ1" } },
        { maps: { title: "Test Bistro", uri: "https://maps.google.com/?cid=42", placeId: "places/ChIJ1" } },
      ],
      { id: "ChIJ1", name: "Test Bistro" }
    );
    assert.deepEqual(kept, [{ title: "Test Bistro", uri: "https://maps.google.com/?cid=42" }]);
  });
});

describe("CORS and WebSocket origin policy (#20)", () => {
  it("allows localhost only outside production and validates WebSocket origins safely", () => {
    const publicOrigin = { origin: "https://forkit.example.com", host: "forkit.example.com" };
    const allowed = resolveAllowedOrigins(
      { ALLOWED_ORIGINS: "https://web.example.com/, extra.example.org" },
      publicOrigin
    );
    assert.deepEqual(
      [...allowed].sort(),
      ["https://extra.example.org", "https://forkit.example.com", "https://web.example.com"]
    );

    assert.equal(isLocalDevOrigin("http://localhost:8081"), true);
    assert.equal(isLocalDevOrigin("http://127.0.0.1:5000"), true);
    assert.equal(isLocalDevOrigin("http://localhost:8081@evil.com"), false);
    assert.equal(isLocalDevOrigin("https://localhost:8081"), false);

    assert.equal(isAllowedBrowserOrigin("http://localhost:8081", allowed, { NODE_ENV: "development" }), true);
    assert.equal(isAllowedBrowserOrigin("http://localhost:8081", allowed, { NODE_ENV: "production" }), false);
    assert.equal(isAllowedBrowserOrigin("https://forkit.example.com", allowed, { NODE_ENV: "production" }), true);
    assert.equal(isAllowedBrowserOrigin("https://evil.example", allowed, { NODE_ENV: "production" }), false);

    // CLI clients omit Origin; browser empty/null/disallowed origins are rejected.
    assert.equal(isAllowedWebSocketOrigin(undefined, allowed, { NODE_ENV: "production" }), true);
    assert.equal(isAllowedWebSocketOrigin("", allowed, { NODE_ENV: "production" }), false);
    assert.equal(isAllowedWebSocketOrigin("null", allowed, { NODE_ENV: "production" }), false);
    assert.equal(isAllowedWebSocketOrigin("http://localhost:8081", allowed, { NODE_ENV: "production" }), false);
    assert.equal(isAllowedWebSocketOrigin("http://localhost:8081", allowed, { NODE_ENV: "development" }), true);
    assert.equal(isAllowedWebSocketOrigin("https://web.example.com", allowed, { NODE_ENV: "production" }), true);
  });

  it("accepts the phone apps on the API host when invites use another address", async () => {
    // React Native sends the address it connected to as Origin.
    const env = { NODE_ENV: "production", PUBLIC_BASE_URL: "https://" + PRODUCTION_BROWSER_HOST };
    const server = createServer();
    const wss = attachWebSocket(server, { env, publicOrigin: resolvePublicOrigin(env, 5000) });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;
    const connect = (origin: string) => new Promise<boolean>((resolve) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers: { host: DEFAULT_PRODUCTION_HOST, origin } });
      ws.on("open", () => { ws.close(); resolve(true); });
      ws.on("error", () => resolve(false));
    });
    try {
      assert.equal(await connect("https://" + DEFAULT_PRODUCTION_HOST), true);
      assert.equal(await connect("https://" + PRODUCTION_BROWSER_HOST), true);
      assert.equal(await connect("http://" + DEFAULT_PRODUCTION_HOST), false);
      assert.equal(await connect("https://evil.example"), false);
    } finally {
      wss.close();
      await new Promise((resolve) => server.close(resolve));
    }
  });
});

describe("queued concurrency gate and async Places slot (N3)", () => {
  // Waiters use unref'd timers. Without another handle Node 22 can exit mid-wait
  // and cancel the rest of this file.
  let keepAlive: ReturnType<typeof setInterval>;
  before(() => { keepAlive = setInterval(() => {}, 1000); });
  after(() => clearInterval(keepAlive));

  it("wakes queued waiters in FIFO order, honors wait timeout, and bounds queue length", async () => {
    const gate = new ConcurrencyGate(1, 2);
    const holder = gate.tryAcquire();
    assert.ok(holder);

    const order: string[] = [];
    const w1 = gate.acquire(1000).then((r) => {
      if (r) order.push("w1");
      return r;
    });
    const w2 = gate.acquire(1000).then((r) => {
      if (r) order.push("w2");
      return r;
    });
    assert.equal(gate.queued, 2);
    // Queue is full (maxQueued=2), so a third waiter returns null immediately.
    assert.equal(await gate.acquire(1000), null);

    // Double-release must only wake w1 once.
    holder();
    holder();
    const r1 = await w1;
    assert.ok(r1);
    assert.equal(gate.inFlight, 1);

    // w2 times out if r1 holds past its short budget, or succeeds if released first.
    const shortTimed = gate.acquire(15);
    assert.equal(await shortTimed, null);
    assert.equal(gate.queued, 1);

    r1();
    const r2 = await w2;
    assert.ok(r2);
    r2();
    assert.deepEqual(order, ["w1", "w2"]);
    assert.equal(gate.inFlight, 0);
    assert.equal(gate.queued, 0);
  });

  it("waits cleanly via acquirePlacesSlot and releases the slot if quota exhausts while queued", async () => {
    placesIpLimiter.reset();
    placesGlobalLimiter.reset();
    const blockers: (() => void)[] = [];
    for (let i = 0; i < MAX_CONCURRENT_PLACES_SEARCHES; i++) {
      const r = tryAcquirePlacesSlot(`seed-${i}`, Date.now());
      assert.ok(r);
      blockers.push(r);
    }

    const queuedReq = acquirePlacesSlot("queued-client", 1000);
    setTimeout(() => blockers.pop()?.(), 10);
    const queuedRelease = await queuedReq;
    assert.ok(queuedRelease);
    queuedRelease();
    for (const r of blockers) r();

    // Exhaust global quota while a caller is queued so it rejects cleanly without leaking slots.
    const fullBlockers: (() => void)[] = [];
    for (let i = 0; i < MAX_CONCURRENT_PLACES_SEARCHES; i++) {
      const r = tryAcquirePlacesSlot(`full-${i}`, Date.now());
      assert.ok(r);
      fullBlockers.push(r);
    }
    const doomed = acquirePlacesSlot("doomed-client", 1000);
    for (let i = 0; i < PLACES_SEARCH_GLOBAL; i++) {
      placesGlobalLimiter.record("global", Date.now());
    }
    setTimeout(() => fullBlockers.pop()?.(), 10);
    assert.equal(await doomed, null);
    for (const r of fullBlockers) r();
    assert.equal(placesConcurrency.inFlight, 0);
    assert.equal(placesConcurrency.queued, 0);

    placesIpLimiter.reset();
    placesGlobalLimiter.reset();
  });
});

describe("Dine Out discovery and artwork", () => {
  // Places reads its keys at import. Run each fixture with providers offline.
  function runFixture(script: string, diagnostics?: string) {
    return execFileSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e",
      "const searchLogs = []; console.info = line => searchLogs.push(JSON.parse(line));\n" + script], {
      encoding: "utf8",
      env: {
        ...process.env,
        GOOGLE_PLACES_API_KEY: "test-key",
        DINE_OUT_DIAGNOSTICS: diagnostics,
        ENABLE_GEMINI_MENU_GROUNDING: "false",
        ENABLE_SPOONACULAR_MENUS: "false",
      },
    });
  }

  it("passes the photographer's requested name through to the example photo credit", () => {
    const out = runFixture(`
      const { fetchNearbyRestaurants } = await import("./server/places.ts");
      globalThis.fetch = async () => Response.json({ places: [
        // Each gets three suggestions, so these cover every French and vegan dish.
        ...["french", "vegan"].flatMap((type) => Array.from({ length: 4 }, (_, i) => (
          { id: type + i, displayName: { text: type + " place " + i }, types: [type + "_restaurant"] }))),
      ] });
      const room = await fetchNearbyRestaurants(28, -82, 3000, "dinner", { day: 5, minutes: 1080 });
      process.stdout.write(JSON.stringify(room.dishes));
    `);
    const dishes = JSON.parse(out) as Dish[];
    for (const name of ["Steak Frites", "Impossible Burger"]) {
      // A crowded cuisine can also repeat a dish, without its photo.
      const credit = dishes.find(dish => dish.name === name && dish.photoCredit)?.photoCredit;
      assert.equal(credit?.author, "Sarah Stierch");
      assert.equal(credit?.license, "CC BY 4.0");
      assert.ok(credit?.pageUrl);
      assert.match(credit.pageUrl, /Stierch/);
    }
  });

  it("fills a sparse late dinner within 10 miles and reports each drop without identifying places", () => {
    const out = runFixture(`
      const { fetchNearbyRestaurants } = await import("./server/places.ts");
      let now = 100;
      Object.defineProperty(performance, "now", { value: () => now });
      const place = (id, text, close = 1) => ({
        id, displayName: { text }, formattedAddress: "Private Road, FL, USA",
        types: ["fast_food_restaurant"],
        regularOpeningHours: { periods: [{
          open: { day: 1, hour: 10 }, close: { day: close === 1 ? 2 : 1, hour: close }
        }] }
      });
      const popular = [
        ...Array.from({ length: 13 }, (_, i) => place("closed"+i, "Closed"+i, 22)),
        { ...place("temp", "KFC"), businessStatus: "CLOSED_TEMPORARILY" },
        place("bad", ""), place("old", "Subway"), place("local", "Local Counter"),
        ...["A", "B", "C"].map(n => ({ ...place(n, "Private Grill "+n), types: ["italian_restaurant"] }))
      ];
      const nearby = [
        place("old2", "Already Shown"), place("A", "Different Name"), place("new", " private GRILL A "),
        place("closed", "KFC", 21), place("no", "Unknown Takeout"),
        ...["Burger King", "Taco Bell", "Wendy's", "McDonald's", "Subway", "Arby's", "Sonic",
          "Burger King"].map((name,i) => place("chain"+i, name))
      ];
      const calls = [];
      globalThis.fetch = async (_, options) => {
        calls.push(JSON.parse(options.body));
        now += calls.length === 1 ? 125 : 48;
        return Response.json({ places: calls.length === 1 ? popular : nearby });
      };
      const room = await fetchNearbyRestaurants(28.12345, -82.12345, 16093, "dinner",
        { day: 1, minutes: 23*60+43 }, new Set(["old", "already shown"]), "private-client");
      process.stdout.write(JSON.stringify({ calls, room, searchLogs }));
    `, "true");
    const { calls, room, searchLogs } = JSON.parse(out);
    assert.equal(calls.length, 2);
    assert.equal(calls[0].rankPreference, "POPULARITY");
    assert.equal(calls[1].rankPreference, "DISTANCE");
    assert.deepEqual(calls[1].includedTypes, ["fast_food_restaurant"]);
    assert.deepEqual(calls[1].locationRestriction, calls[0].locationRestriction);
    assert.equal(calls[1].locationRestriction.circle.radius, 16093);
    assert.equal(room.sample, undefined);
    const dishes: Dish[] = room.dishes;
    assert.deepEqual([...new Set(dishes.map(d => d.placeId))],
      ["A", "B", "C", "chain0", "chain1", "chain2", "chain3", "chain4", "chain5", "chain6"]);
    assert.ok(dishes.filter(d => d.placeId?.startsWith("chain")).every(d => d.menuSource === "curated"));
    assert.deepEqual(searchLogs, [{
      event: "dine-out-search",
      popularMs: 125, fastFoodMs: 48, totalMs: 173, additionalRestaurants: 7,
      popular: { returned: 20, invalid: 1, seen: 1, closed: 14, duplicate: 0,
        noMenu: 1, kept: 3, fastFoodReturned: 17, fastFoodClosed: 14, fastFoodNoMenu: 1, fastFoodKept: 0 },
      fastFood: { returned: 13, invalid: 0, seen: 1, closed: 1, duplicate: 3,
        noMenu: 1, kept: 7, fastFoodReturned: 13, fastFoodClosed: 1, fastFoodNoMenu: 1, fastFoodKept: 7 },
    }]);
  });

  it("keeps diagnostics off by default and preserves lookup errors", () => {
    const script = `
      const { fetchNearbyRestaurants } = await import("./server/places.ts");
      const errors = [];
      console.error = line => errors.push(line);
      globalThis.fetch = async () => new Response("private", { status: 503 });
      const room = await fetchNearbyRestaurants(28, -82, 16093, "dinner", null);
      process.stdout.write(JSON.stringify({ sample: room.sample, searchLogs, errors }));
    `;
    for (const flag of [undefined, "false", "1"]) {
      assert.deepEqual(JSON.parse(runFixture(script, flag)), {
        sample: "lookup-failed", searchLogs: [], errors: ["Google Places API error: HTTP 503"],
      });
    }
  });

  it("bounds supplemental work, keeps real results on failure and can rescue an entirely closed page", () => {
    const out = runFixture(`
      const { fetchNearbyRestaurants } = await import("./server/places.ts");
      const { PLACES_SEARCH_PER_IP, placesIpLimiter, placesConcurrency } = await import("./server/limits.ts");
      const results = [];
      for (const [open, scenario] of [[10,"enough"], [0,"rescue"], [3,"failure"], [1,"limited"]]) {
        const places = Array.from({ length: 20 }, (_, i) => ({
          id: "id"+i, displayName: { text: "Grill "+i }, types: ["american_restaurant"],
          businessStatus: i < open ? "OPERATIONAL" : "CLOSED_PERMANENTLY",
        }));
        if (scenario === "limited") {
          for (let i = 1; i < PLACES_SEARCH_PER_IP; i++) placesIpLimiter.record(scenario, Date.now());
        }
        let calls = 0;
        globalThis.fetch = async () => {
          if (++calls === 1) return Response.json({ places });
          if (scenario === "failure") return new Response("Private details", { status: 503 });
          return Response.json({ places: [{
            id: "bk", displayName: { text: "Burger King" }, formattedAddress: "Tampa, FL, USA",
            types: ["fast_food_restaurant"],
          }] });
        };
        const room = await fetchNearbyRestaurants(28, -82, 16093, "dinner", null, undefined, scenario);
        const log = searchLogs.at(-1);
        results.push([calls, new Set(room.dishes.map(d => d.placeId)).size, room.sample ?? "real",
          log.fastFood?.kept ?? log.fastFood ?? "skipped", placesConcurrency.inFlight,
          log.fastFoodMs === null, log.additionalRestaurants]);
      }
      process.stdout.write(JSON.stringify(results));
    `, "true");
    assert.deepEqual(JSON.parse(out), [
      [1, 10, "real", "skipped", 0, true, 0], [2, 1, "real", 1, 0, false, 1],
      [2, 3, "real", "lookup-failed", 0, false, 0], [1, 1, "real", "busy", 0, false, 0],
    ]);
  });

  it("keeps Brandon Burger King without requesting customer photos, including when no photos exist", () => {
    // Make the four-item draw include both regression dishes.
    const script = `
      const { fetchNearbyRestaurants } = await import("./server/places.ts");
      Math.random = () => 0.5;
      const bk = {
        id: "brandon", displayName: { text: "Burger King" },
        formattedAddress: "918 E Bloomingdale Ave, Brandon, FL 33511, USA",
        attributions: [{ provider: "Example provider" }],
      };
      const photo = { name: "places/brandon/photos/bitten", googleMapsUri: "https://maps.google.com/?cid=42" };
      const calls = [];
      const rooms = [];
      for (const photos of [[photo], undefined]) {
        globalThis.fetch = async (url, options) => {
          calls.push({ url, mask: options.headers?.["X-Goog-FieldMask"] });
          return Response.json({ places: [
            { ...bk, photos },
            { ...bk, id: "second", photos: [photo] },
            { id: "unknown", displayName: { text: "Local Counter" }, types: ["fast_food_restaurant"] },
            { id: "cafe", displayName: { text: "Local Cafe" }, types: ["cafe"] },
            { id: "bakery", displayName: { text: "Town Bakery" }, types: ["bakery"] },
            { id: "italian", displayName: { text: "Trattoria" }, types: ["italian_restaurant"] },
            { id: "seen", displayName: { text: "Already dealt" } },
            { id: "closed", displayName: { text: "Lunch Spot" }, regularOpeningHours: {
              periods: [{ open: { day: 5, hour: 11 }, close: { day: 5, hour: 14 } }],
            } },
          ] });
        };
        rooms.push(await fetchNearbyRestaurants(28, -82, 3000, "dinner", { day: 5, minutes: 1080 }, new Set(["seen"])));
      }
      process.stdout.write(JSON.stringify({ calls, rooms }));
    `;
    const { calls, rooms } = JSON.parse(runFixture(script)) as {
      calls: { url: string; mask: string }[];
      rooms: { dishes: Dish[]; sample?: string }[];
    };
    assert.equal(calls.length, 2);
    for (const call of calls) {
      assert.equal(call.url, "https://places.googleapis.com/v1/places:searchNearby");
      assert.doesNotMatch(call.mask, /photos/);
    }
    assert.deepEqual(rooms[0], rooms[1]);
    const { dishes, sample } = rooms[0];
    assert.equal(sample, undefined);
    assert.deepEqual(new Set(dishes.map((d) => d.placeId)), new Set(["brandon", "italian"]));
    assert.ok(dishes.every((d) => d.image && !d.photoAuthors && !d.placePhotoCredit));
    const whopper = dishes.find((d) => d.name === "Whopper with Cheese");
    assert.match(whopper?.image ?? "", /^\/assets\/dishes\/approved\/burger-king-whopper-with-cheese-[0-9a-f]{10}\.jpg$/);
    assert.ok(whopper?.photoCredit?.author && whopper.menuSource === "curated" && !whopper.suggested);
    assert.deepEqual(whopper?.placeAttributions, [{ provider: "Example provider" }]);
    // The one item without a photo keeps its labelled illustration.
    const drawn = dishes.filter((d) => d.placeId === "brandon" && !d.photoCredit);
    assert.equal(drawn.length, 1);
    assert.match(drawn[0].image, /^\/assets\/dishes\/menu\/bk-(bacon-king|big-fish)\.webp$/);
    assert.match(drawn[0].description, /AI illustration/);
    for (const d of dishes.filter((dish) => dish.placeId === "italian")) {
      assert.ok(d.suggested && d.photoCredit && d.image.includes(".jpg?v="));
    }
    for (const deck of ["places", "dishes"] as const) {
      const dealt = dealDeck(dishes, deck);
      assert.equal(cardCount({ dishes: dealt, deck }), deck === "places" ? 2 : dishes.length);
      assert.ok(dealt.some((d) => d.placeId === "brandon"));
    }
  });

  it("does not discard a usable branch when a more popular one has no dish", () => {
    const out = runFixture(`
      const { fetchNearbyRestaurants } = await import("./server/places.ts");
      const grill = { id: "west", displayName: { text: "Grill" }, types: ["fast_food_restaurant"] };
      const cafe = { ...grill, id: "east", formattedAddress: "East Road", types: ["cafe"] };
      const closed = { ...cafe, regularOpeningHours: {
        periods: [{ open: { day: 5, hour: 17 }, close: { day: 5, hour: 21 } }],
      } };
      const outcomes = [];
      for (const places of [[], [closed], [grill], [grill, cafe, { ...cafe, id: "third" }]]) {
        globalThis.fetch = async () => Response.json({ places });
        const room = await fetchNearbyRestaurants(28, -82, 3000, "breakfast", { day: 5, minutes: 480 });
        outcomes.push(room.sample ?? [...new Set(room.dishes.map(d => d.placeId + "@" + d.address))]);
      }
      process.stdout.write(JSON.stringify(outcomes));
    `);
    assert.deepEqual(JSON.parse(out), ["no-restaurants", "closed", "no-menu", ["east@East Road"]]);
  });

  it("asks for places that serve breakfast in a breakfast room only", () => {
    const out = runFixture(`
      const { fetchNearbyRestaurants } = await import("./server/places.ts");
      const calls = [];
      globalThis.fetch = async (_, options) => { calls.push(JSON.parse(options.body)); return Response.json({ places: [] }); };
      for (const meal of ["breakfast", "lunch", "dinner"]) await fetchNearbyRestaurants(28, -82, 3000, meal, null);
      process.stdout.write(JSON.stringify(calls));
    `);
    // A short breakfast page still looks for fast food, which it leaves out.
    const [breakfast, fastFood, ...rest] = JSON.parse(out);
    assert.deepEqual(fastFood.includedTypes, ["fast_food_restaurant"]);
    assert.equal(rest.length, 2);
    assert.deepEqual(breakfast.includedTypes, ["breakfast_restaurant", "brunch_restaurant", "cafe", "coffee_shop", "bakery"]);
    assert.deepEqual(breakfast.includedPrimaryTypes, ["restaurant", "cafe", "coffee_shop", "bakery"]);
    for (const call of rest) {
      assert.equal(call.includedTypes, undefined);
      assert.deepEqual(call.includedPrimaryTypes, ["restaurant"]);
    }
  });

  it("never shrinks a room to the few places its last search found", () => {
    const out = runFixture(`
      const { dealNextRound } = await import("./server/places.ts");
      const { rememberPlaces } = await import("./server/sessions.ts");
      const { cardCount } = await import("./server/matching.ts");
      const grill = (id) => ({ id, displayName: { text: "Grill " + id }, types: ["american_restaurant"] });
      const pages = { 16000: ["new"], 32000: [], 50000: [] };
      let calls = 0, fail = false;
      globalThis.fetch = async (_, options) => {
        calls++;
        if (fail) return new Response("", { status: 503 });
        const { radius } = JSON.parse(options.body).locationRestriction.circle;
        return Response.json({ places: (radius === 8000 ? firstPage : pages[radius]).map(grill) });
      };
      const firstPage = Array.from({ length: 12 }, (_, i) => "a" + i);
      const { fetchNearbyRestaurants } = await import("./server/places.ts");
      const rounds = [];
      for (const deck of ["places", "dishes"]) {
        const search = { lat: 28, lng: -82, radius: 8000, meal: "dinner", when: null };
        const { dishes } = await fetchNearbyRestaurants(28, -82, 8000, "dinner", null, undefined, deck);
        const room = { mode: "dine-out", deck, round: 1, dishes, search, seenPlaces: new Set() };
        rememberPlaces(room);
        const next = async () => {
          const before = calls;
          const { dishes, repeat } = await dealNextRound(room, deck);
          room.dishes = dishes;
          rememberPlaces(room);
          const photos = new Map();
          for (const d of dishes) if (d.photoCredit) photos.set(d.image, (photos.get(d.image) ?? new Set()).add(d.placeId));
          rounds.push({ deck, repeat, radius: search.radius, calls: calls - before, cards: cardCount(room),
            places: [...new Set(dishes.map(d => d.placeId))],
            sharedPhoto: [...photos.values()].some(p => p.size > 1), noImage: dishes.some(d => !d.image) });
        };
        await next();               // one new place
        fail = true; await next();  // the search fails
        fail = false; await next(); // nothing new
        await next();               // nothing new, widest circle
        await next();               // no need to search again
      }
      process.stdout.write(JSON.stringify(rounds));
    `);
    const rounds = JSON.parse(out);
    assert.equal(rounds.length, 10);
    for (const five of [rounds.slice(0, 5), rounds.slice(5)]) {
      const [found, failed, ...nothing] = five;
      assert.equal(found.repeat, false);
      assert.equal(found.places[0], "new");
      assert.equal(found.places.length, 10);
      assert.deepEqual([failed.repeat, failed.radius, failed.places.length], [true, 16000, 13]);
      assert.deepEqual(nothing.map((r: { radius: number; calls: number }) => [r.radius, r.calls]), [[32000, 1], [50000, 1], [50000, 0]]);
      for (const round of nothing) assert.deepEqual([round.repeat, round.places.length], [true, 13]);
      for (const round of five) {
        assert.ok(round.cards >= round.places.length);
        assert.equal(round.sharedPhoto, false);
        assert.equal(round.noImage, false);
      }
    }
  });

  it("keeps searching the widest circle until its fast food has been dealt too", () => {
    const out = runFixture(`
      const { dealNextRound, fetchNearbyRestaurants } = await import("./server/places.ts");
      const { rememberPlaces } = await import("./server/sessions.ts");
      const popular = Array.from({ length: 20 }, (_, i) => ({
        id: "a" + i, displayName: { text: "Grill " + i }, types: ["american_restaurant"] }));
      const chain = { id: "bk", displayName: { text: "Burger King" }, formattedAddress: "Tampa, FL, USA", types: ["fast_food_restaurant"] };
      let calls = 0, fastFoodDown = true;
      globalThis.fetch = async (_, options) => {
        calls++;
        if (!JSON.parse(options.body).includedTypes) return Response.json({ places: popular });
        return fastFoodDown ? new Response("", { status: 503 }) : Response.json({ places: [chain] });
      };
      const search = { lat: 28, lng: -82, radius: 50000, meal: "dinner", when: null };
      const { dishes } = await fetchNearbyRestaurants(28, -82, 50000, "dinner", null);
      const room = { mode: "dine-out", deck: "places", round: 1, dishes, search, seenPlaces: new Set() };
      rememberPlaces(room);
      const rounds = [];
      for (let i = 0; i < 4; i++) {
        const before = calls;
        const { dishes, repeat } = await dealNextRound(room);
        room.dishes = dishes;
        rememberPlaces(room);
        rounds.push([repeat, dishes[0].placeId === "bk", calls - before]);
        fastFoodDown = false;
      }
      process.stdout.write(JSON.stringify(rounds));
    `);
    // Fast food is down, then found, then has nothing new, then isn't asked.
    assert.deepEqual(JSON.parse(out).map(([repeat, , calls]: [boolean, boolean, number]) => [repeat, calls]),
      [[true, 2], [false, 2], [true, 2], [true, 0]]);
    assert.equal(JSON.parse(out)[1][1], true);
  });

  it("deals no breakfast cards for an american_restaurant with no listed hours", () => {
    // A valid breakfast place keeps this a real room instead of a sample deck.
    const out = runFixture(`
      const { fetchNearbyRestaurants } = await import("./server/places.ts");
      globalThis.fetch = async () => Response.json({ places: [
        { id: "grill", displayName: { text: "Corner Grill" }, types: ["american_restaurant"] },
        { id: "cafe", displayName: { text: "Local Cafe" }, types: ["cafe"] },
      ] });
      const room = await fetchNearbyRestaurants(28, -82, 3000, "breakfast", { day: 5, minutes: 480 });
      process.stdout.write(JSON.stringify(room));
    `);
    const { dishes, sample } = JSON.parse(out) as { dishes: Dish[]; sample?: string };
    assert.equal(sample, undefined);
    assert.deepEqual(new Set(dishes.map((d) => d.placeId)), new Set(["cafe"]));
  });
});

describe("Places failure logging", () => {
  it("never logs an upstream response body", () => {
    // Run in a child process: places.ts reads GOOGLE_PLACES_API_KEY at import.
    // Google's error bodies can quote the request (coordinates included), and a
    // JSON parse error's message quotes the body, so neither may reach the log.
    const script = `
      const SENTINEL = "SENTINEL_BODY_51.50741_-0.12784";
      const logs = [];
      for (const level of ["log", "info", "warn", "error"]) {
        console[level] = (...args) => logs.push(args.map((a) => String(a?.stack ?? a)).join(" "));
      }
      const responses = [
        [400, JSON.stringify({ error: { message: "Invalid value: " + SENTINEL } })],
        [200, SENTINEL + " is not JSON"],
      ];
      let call = 0;
      globalThis.fetch = async () => {
        const [status, body] = responses[call++];
        return new Response(body, { status });
      };
      const { fetchNearbyRestaurants } = await import("./server/places.ts");
      const samples = [];
      for (let i = 0; i < responses.length; i++) {
        samples.push((await fetchNearbyRestaurants(51.5, -0.12, 1000, "dinner", null)).sample);
      }
      process.stdout.write(JSON.stringify({ logs, samples, calls: call }));
    `;
    const out = execFileSync(
      process.execPath,
      ["--import", "tsx", "--input-type=module", "-e", script],
      {
        cwd: process.cwd(),
        encoding: "utf8",
        env: {
          ...process.env,
          GOOGLE_PLACES_API_KEY: "test-key",
          ENABLE_GEMINI_MENU_GROUNDING: "false",
          ENABLE_SPOONACULAR_MENUS: "false",
        },
      }
    );
    const { logs, samples, calls } = JSON.parse(out) as {
      logs: string[];
      samples: string[];
      calls: number;
    };
    assert.equal(calls, 2, "both Places requests were made");
    assert.deepEqual(samples, ["lookup-failed", "lookup-failed"]);
    assert.ok(logs.some((line) => line.includes("HTTP 400")), "status is logged");
    for (const line of logs) assert.ok(!line.includes("SENTINEL"), `leaked: ${line}`);
  });
});

describe("suggested dishes by place type", () => {
  it("uses the primary type before the order Places lists types in", () => {
    // Yard House's real types, 2026-12-14.
    const types = ["gastropub", "bar_and_grill", "vegetarian_restaurant", "sports_bar", "meal_takeaway", "american_restaurant", "bar"];
    assert.equal(suggestedDishesFor(types, "American Restaurant", "dinner", "american_restaurant"), CUISINE_DISHES.American);
    assert.equal(suggestedDishesFor(["vegetarian_restaurant", "american_restaurant"], "Restaurant", "dinner"), CUISINE_DISHES.Vegetarian);
  });

  it("gives bar and grills and pubs American dishes, but only after breakfast", () => {
    assert.equal(suggestedDishesFor(["bar_and_grill", "irish_pub", "pub", "sports_bar", "bar"], "Bar & Grill", "dinner", "bar_and_grill"), CUISINE_DISHES.American);
    assert.equal(suggestedDishesFor(["gastropub", "bar"], "Gastropub", "lunch", "gastropub"), CUISINE_DISHES.American);
    assert.equal(suggestedDishesFor(["pub", "bar"], "Pub", "breakfast", "pub"), null);
    // Bahama Breeze's real types, 2026-12-14: a named cuisine beats the bar type.
    const bahama = ["caribbean_restaurant", "latin_american_restaurant", "cocktail_bar", "bar_and_grill", "seafood_restaurant", "chicken_restaurant", "meal_takeaway", "bar"];
    assert.equal(suggestedDishesFor(bahama, "Caribbean Restaurant", "dinner", "caribbean_restaurant"), CUISINE_DISHES.Seafood);
  });

  it("deals every restaurant three dishes and never shows one example photo on two of them", () => {
    const check = (cuisine: string, places: number) => {
      const dealt = dealSuggestions(Array.from({ length: places }, () => CUISINE_DISHES[cuisine]));
      const files = dealt.flat().flatMap(dish => dish.photo?.file ?? []);
      assert.ok(dealt.every(dishes => dishes.length === 3 && new Set(dishes.map(dish => dish.name)).size === 3), cuisine);
      assert.equal(new Set(files).size, files.length, cuisine);
      return places * 3 - files.length;
    };
    for (const [cuisine, places] of [["American", 15], ["Mexican", 6], ["Italian", 6], ["Chinese", 5], ["Thai", 4], ["Pizza", 5]] as const) {
      assert.equal(check(cuisine, places), 0, `${cuisine} shows a photo on every card`);
    }
    // However crowded, nobody loses a card. Only a repeat gives up its photo.
    for (const cuisine of Object.keys(CUISINE_DISHES)) check(cuisine, 20);
  });

  it("has a different photo for every dish, including the ones a full cuisine borrows", () => {
    const pages = new Map<string, string>();
    for (const [cuisine, pool] of Object.entries(CUISINE_DISHES)) {
      for (const dish of [...pool, ...alsoServes(pool)]) {
        const photo = examplePhotoFor(dish.name);
        assert.ok(photo && existsSync(resolve("assets", photo.file)), dish.name);
        assert.equal(pages.get(photo.pageUrl) ?? dish.name, dish.name);
        pages.set(photo.pageUrl, dish.name);
      }
      const own = new Set(pool.map(dish => dish.name));
      assert.ok(alsoServes(pool).every(dish => !own.has(dish.name)), cuisine);
    }
  });

  it("deals a chain its really photographed items first, with the credit each license needs", () => {
    for (let round = 0; round < 20; round++) {
      const mcd = curatedChainDishes("McDonald's", "dinner")!;
      assert.equal(mcd.length, 4);
      assert.ok(mcd.every(dish => dish.photo));
      const bk = curatedChainDishes("Burger King", "dinner")!;
      assert.deepEqual(bk.map(dish => !!dish.photo), [true, true, true, false]);
      // No photos on file: the chain keeps its four cards.
      assert.equal(curatedChainDishes("Chipotle", "dinner")!.length, 4);
    }
    for (const [key, photo] of Object.entries(chainPhotos)) {
      // Released apps accept only this shape for a chain item's photo.
      assert.equal(photo.file, `dishes/approved/${key}-${photo.version}.jpg`);
      assert.ok(existsSync(resolve("assets", photo.file)), key);
      assert.ok(photo.author && photo.license && photo.pageUrl.startsWith("https://commons.wikimedia.org/"), key);
    }
    const listed = curatedChainKeys();
    assert.deepEqual(Object.keys(chainPhotos).filter(key => !listed.has(key)), []);
  });

  it("still skips fast food and morning types at dinner", () => {
    assert.equal(suggestedDishesFor(["sandwich_shop", "fast_food_restaurant"], "Fast Food Restaurant", "dinner", "fast_food_restaurant"), null);
    assert.equal(suggestedDishesFor(["breakfast_restaurant", "american_restaurant"], "Breakfast Restaurant", "dinner", "breakfast_restaurant"), CUISINE_DISHES.American);
  });
});

describe("personal recipe safety", () => {
  const dish = { id: "my_test", name: "Eggplant with shiitake", notes: {
    ingredients: ["1 whole eggplant"], steps: ["Slice and roast."]
  } } as Dish;
  const author = publisherKey("a".repeat(64))!;

  it("checks names, ingredients and steps, leaving legitimate recipes alone", () => {
    assert.equal(unsafeRecipe(dish), undefined);
    assert.equal(unsafeRecipe({ ...dish, name: "K i l l yourself" }), "the name");
    assert.equal(unsafeRecipe({ ...dish, notes: { ...dish.notes!, steps: ["Chop.", "Send nüdes"] } }), "step 2");
    assert.equal(unsafeRecipe({ ...dish, notes: { ...dish.notes!, ingredients: ["https://example.org"] } }), "ingredient 1");
    assert.equal(unsafeRecipe({ ...dish, notes: { ...dish.notes!, steps: ["Kill", "yourself"] } }), "the wording");
    assert.equal(publisherKey("a".repeat(63)), undefined);
  });

  it("allows dishes whose names contain a blocked word, but not the word alone", () => {
    for (const name of ["Shitake soup", "Shittake mushrooms", "Pornstar Martini", "Porn star martinis", "Faggots and peas",
      "Faggots & mushy peas", "Pork faggots", "Faggots in onion gravy", "Broccoli rape", "Orecchiette con cime di rape",
      "Rape seed oil dressing", "Rapeseed oil dressing"])
      assert.equal(unsafeRecipe({ ...dish, name }), undefined, name);
    for (const name of ["Shit soup", "Porn star", "Porn martini", "You faggots", "Rape", "Faggots and fucking peas",
      "Pornstar martini, you bitch", "Sh1t"])
      assert.equal(unsafeRecipe({ ...dish, name }), "the name", name);
  });

  it("applies the same device block in later rooms without sharing a stable list", () => {
    const inRoom = (code: string) => createHash("sha256").update(code + ":" + blockKey(author)).digest("hex");
    assert.notEqual(inRoom("ABC123"), inRoom("DEF456"));
    assert.equal(blocksPublisher([inRoom("ABC123")], "ABC123", author), true);
    assert.equal(blocksPublisher([inRoom("DEF456")], "DEF456", author), true);
    assert.equal(blocksPublisher([inRoom("ABC123")], "ABC123", publisherKey("b".repeat(64))!), false);
    assert.equal(blocksPublisher(["invalid"], "ABC123", author), true);
  });

  it("keeps only confirmed reports, expires them, and enforces and reverses a ban after restart", () => {
    const dir = mkdtempSync(join(tmpdir(), "forkit-report-"));
    const file = join(dir, "moderation.sqlite");
    const review = (...args: string[]) => execFileSync(process.execPath, ["scripts/moderate-recipes.mjs", ...args],
      { encoding: "utf8", env: { ...process.env, RECIPE_MODERATION_DB: file } });
    let db = new RecipeModeration(file);
    try {
      assert.equal(statSync(file).mode & 0o077, 0);
      assert.equal(db.report(author, dish, "not an allowed category"), false);
      assert.equal(db.report(author, dish, "Spam or other misuse"), true);
      assert.equal(db.report(author, dish, "Spam or other misuse"), true);
      assert.doesNotMatch(review("list"), /Eggplant|my_test|[a-f0-9]{64}/);
      assert.match(review("show", "1"), /Eggplant/);
      assert.doesNotMatch(review("show", "1"), /my_test|[a-f0-9]{64}/);
      assert.match(review("ban", "1"), /Ban ID 1/);
      db.close();
      db = new RecipeModeration(file);
      assert.equal(db.banned(author), true);
      assert.doesNotMatch(review("list"), /Spam/);
      review("unban", "1");
      assert.equal(db.banned(author), false);
      db.report(author, dish, "Private information");
      assert.match(review("list"), /Private information/);
      db.purge(Date.now() + REPORT_TTL);
      assert.doesNotMatch(review("list"), /Private information/);
    } finally {
      db.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("Cook In round rotation", () => {
  it("deals unseen recipes from the bank before wrapping around, and repeats exact shortlists", async () => {
    const first = RECIPES.slice(0, COOK_IN_DECK_SIZE);
    const seenRecipes = new Set(first.map((d) => d.id));
    const room = {
      mode: "cook-in" as const,
      shortlist: false,
      round: 1,
      dishes: first,
      seenPlaces: new Set<string>(),
      seenRecipes,
    };
    const round2 = await dealNextRound(room);
    assert.equal(round2.repeat, false);
    assert.equal(round2.dishes.length, COOK_IN_DECK_SIZE);
    assert.ok(round2.dishes.every((d) => !seenRecipes.has(d.id)));
    round2.dishes.forEach((d) => seenRecipes.add(d.id));

    const round3 = await dealNextRound(room);
    assert.equal(round3.repeat, true);
    assert.equal(round3.dishes.length, COOK_IN_DECK_SIZE);
    assert.equal(seenRecipes.size, 0);

    const shortlistRoom = { ...room, shortlist: true, dishes: first.slice(0, 5), seenRecipes: new Set<string>() };
    const repeated = await dealNextRound(shortlistRoom);
    assert.equal(repeated.repeat, true);
    assert.deepEqual(new Set(repeated.dishes.map((d) => d.id)), new Set(shortlistRoom.dishes.map((d) => d.id)));
  });
});
