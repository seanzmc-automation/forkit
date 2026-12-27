import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { createRequire } from "node:module";
import esbuild from "esbuild";
import React from "react";
import {
  enqueuePendingLeave,
  flushPendingLeaveQueue,
  isTerminalLeaveStatus,
  MAX_PENDING_LEAVES,
  nextPendingLeaveRetryDelayMs,
  parsePendingLeaves,
  PENDING_LEAVE_REQUEST_TIMEOUT_MS,
  PENDING_LEAVE_RETRY_DELAYS_MS,
  PENDING_LEAVE_TTL_MS,
} from "../lib/pending-leaves-logic";
import { keptPlacesNotice, sampleRoomNoticeText } from "../lib/sample-notice";
import type { Dish, SampleReason } from "../lib/food-data";
import { dishImagePlan, dishPhoto } from "../lib/dish-images";
import { artPath, ILLUSTRATIONS, menuArtwork, withMenuArtwork } from "../shared/menu-art";
import { safeGoogleMapsUrl, safeHttpsUrl, safeTelUrl, safeWebUrl } from "../shared/safe-url";

const nodeRequire = createRequire(import.meta.url);

describe("Dine Out artwork (#140)", () => {
  const bk: Dish = {
    id: "brandon_0", placeId: "brandon", restaurant: "Burger King", name: "Whopper",
    address: "918 E Bloomingdale Ave, Brandon, FL 33511, USA", menuSource: "curated",
    price: "$", cuisine: "Fast food", description: "", image: "",
  };

  it("keeps a distinct, packaged illustration for every exact menu entry", () => {
    const paths = new Set<string>();
    for (const { chain, dish, key } of ILLUSTRATIONS) {
      const card = withMenuArtwork({ ...bk, restaurant: chain, name: dish });
      assert.equal(card.image, artPath(key));
      assert.match(card.description, /AI illustration/);
      assert.equal(dishPhoto(card), undefined, "bundled artwork must never be prefetched");
      assert.equal(dishImagePlan(card).illustration?.key, key);
      assert.ok(fs.existsSync(path.resolve("." + card.image)));
      paths.add(card.image);
    }
    assert.equal(paths.size, ILLUSTRATIONS.length);
    assert.notEqual(menuArtwork(bk).illustration, menuArtwork({
      ...bk, restaurant: "McDonald’s", name: "Big Mac®",
    }).illustration);
  });

  it("uses table art for another chain, variant, market or suggestion", () => {
    const tables = new Set<string>();
    for (const [i, change] of [
      { restaurant: "Burger Kitchen" }, { name: "Whopper Jr." },
      { address: "London, UK" }, { suggested: true },
    ].entries()) {
      const dish = { ...bk, ...change, id: "place_" + i };
      const { table, illustration } = menuArtwork(dish);
      assert.equal(illustration, undefined);
      assert.equal(withMenuArtwork(dish).image, artPath(table));
      assert.ok(fs.existsSync(path.resolve("." + artPath(table))));
      tables.add(table);
    }
    assert.equal(tables.size, 4);
  });

  it("blocks legacy Places media, including uncredited URLs and empty author lists", () => {
    const image = "https://lh3.googleusercontent.com/bitten";
    for (const metadata of [{}, { photoAuthors: [] }, { placePhotoCredit: { authors: [] } }]) {
      const card = { ...bk, ...metadata, image };
      assert.equal(dishPhoto(card), undefined);
      assert.equal(dishImagePlan(card).illustration?.key, "bk-whopper");
    }
  });

  it("falls back on failure without substituting stock food or crediting an absent photo", () => {
    const exact = { ...bk, image: "/assets/dishes/approved/test-v1.webp" };
    assert.equal(dishPhoto(exact), exact.image);
    const failed = dishImagePlan(exact, exact.image);
    assert.equal(failed.photo, undefined);
    assert.equal(failed.illustration?.key, "bk-whopper");
    assert.match(failed.description, /AI illustration/);
    // A photo of the chain's own item needs its credit on every screen.
    const credited = { ...exact, photoCredit: { author: "Example", license: "CC BY", pageUrl: "https://example.org" } };
    assert.equal(dishPhoto(credited), exact.image);
    assert.doesNotMatch(dishImagePlan(credited).description ?? "", /AI illustration/);
    const example = {
      ...bk, menuSource: undefined, suggested: true, image: "/assets/dishes/pad-thai.jpg?v=1",
      photoCredit: { author: "Example", license: "CC BY", pageUrl: "https://example.org" },
    };
    assert.equal(dishPhoto(example), example.image);
    assert.equal(dishPhoto({ ...example, suggested: false }), undefined);
    assert.equal(dishImagePlan(example, example.image).photo, undefined);
    assert.equal(dishImagePlan(example, example.image).illustration, undefined);
  });

  it("allows non-Unsplash recipe photos only with a valid credit and blocks Places hosts", () => {
    const recipe = { ...bk, placeId: undefined, menuSource: undefined, mode: "cook-in" as const };
    const credit = { author: "Jane Doe", source: "Pexels", license: "Pexels License", pageUrl: "https://www.pexels.com/photo/1/" };
    const pexels = { ...recipe, image: "https://images.pexels.com/photos/1/dish.jpeg", photoCredit: credit };
    assert.equal(dishPhoto(pexels), pexels.image);
    assert.equal(dishPhoto({ ...pexels, photoCredit: undefined }), undefined);
    assert.equal(dishPhoto({ ...pexels, photoCredit: { ...credit, author: " " } }), undefined);
    assert.equal(dishPhoto({ ...pexels, photoCredit: { ...credit, license: "" } }), undefined);
    assert.equal(dishPhoto({ ...pexels, photoCredit: { ...credit, pageUrl: "javascript:alert(1)" } }), undefined);
    assert.equal(dishPhoto({ ...recipe, image: "http://images.pexels.com/photos/1/dish.jpeg", photoCredit: credit }), undefined);
    assert.equal(dishPhoto({ ...recipe, image: "https://lh3.googleusercontent.com/p/photo", photoCredit: credit }), undefined);
    assert.equal(dishPhoto({ ...recipe, image: "https://places.googleapis.com/v1/media", photoCredit: credit }), undefined);
    assert.equal(dishPhoto({ ...recipe, image: "/assets/dishes/../images/icon.png", photoCredit: credit }), undefined);
    assert.equal(dishPhoto({ ...recipe, image: "/assets/dishes/moussaka.jpg?v=1932d63f9b", photoCredit: { author: "Robert", license: "CC BY-SA 2.5" } }), "/assets/dishes/moussaka.jpg?v=1932d63f9b");
    assert.equal(dishPhoto({ ...bk, image: "https://images.pexels.com/photos/1/dish.jpeg", photoCredit: credit }), undefined);
  });
});
const { renderToStaticMarkup } = nodeRequire("react-dom/server") as {
  renderToStaticMarkup: (element: React.ReactElement) => string;
};

describe("tab-scoped room recovery", () => {
  it("restores the seat and votes together on reload, isolates rooms and clears a leave", async () => {
    const bundle = esbuild.buildSync({
      stdin: {
        contents: 'export * from "./lib/member-id"; export * from "./lib/swipe-review"; export * from "./lib/tab-storage"; export * from "./lib/match-route"; export * from "./shared/room-code";',
        resolveDir: process.cwd(),
      },
      bundle: true, platform: "node", format: "cjs", write: false, packages: "external",
    });
    const data = new Map<string, string>();
    const sessionStorage = {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => data.set(key, value),
      removeItem: (key: string) => data.delete(key),
    };
    function load(navigation = "reload", storage = sessionStorage, navigator = {}) {
      const mod = { exports: {} };
      const run = new Function("module", "require", "window", "navigator", "performance", bundle.outputFiles[0].text);
      run(mod, (name: string) => {
        if (name === "react-native") return { Platform: { OS: "web" } };
        if (name === "expo-crypto") return {
          randomUUID: crypto.randomUUID.bind(crypto),
          getRandomValues: crypto.getRandomValues.bind(crypto),
        };
        if (name === "expo-secure-store" || name === "@react-native-async-storage/async-storage") return {};
        throw Error("Unexpected dependency " + name);
      }, { sessionStorage: storage }, navigator, { getEntriesByType: () => [{ type: navigation }] });
      return mod.exports as typeof import("../lib/member-id") &
        typeof import("../lib/swipe-review") &
        typeof import("../lib/tab-storage") &
        typeof import("../lib/match-route") &
        typeof import("../shared/room-code") &
        Record<string, unknown>;
    }
    const first = load();
    assert.equal(first.setTabRoomCode("abc234"), true);
    assert.equal(first.getTabRoomCode(), "ABC234");
    first.clearTabRoomCode("OTHER9");
    assert.equal(first.getTabRoomCode(), "ABC234");
    first.clearTabRoomCode("abc234");
    assert.equal(first.getTabRoomCode(), undefined);
    assert.equal(first.extractRoomCodeFromUrlPath("https://forkit.example/join#abc234"), "ABC234");
    assert.equal(first.extractRoomCodeFromUrlPath("https://forkit.example/join/#abc234"), "ABC234");
    assert.equal(first.extractRoomCodeFromUrlPath("https://forkit.example/join/abc234"), "ABC234");
    assert.equal(first.extractRoomCodeFromUrlPath("forkit://join/abc234"), "ABC234");
    assert.equal(first.extractRoomCodeFromUrlPath("/swipe#abc234"), "ABC234");
    assert.equal(first.extractRoomCodeFromUrlPath("/join#bad!"), undefined);
    assert.equal(first.extractRoomCodeFromUrlPath("/join"), undefined);
    assert.equal(first.shortAddress("918 E Bloomingdale Ave, Brandon, FL 33511, USA"), "918 E Bloomingdale Ave, Brandon");
    assert.equal(first.shortAddress("1 High St, London SW1A 1AA, UK"), "1 High St, London SW1A 1AA, UK");
    assert.equal(first.shortAddress(undefined), "");
    const seat = await first.getRoomIdentity("ABC123");
    first.rememberSwipes("ABC123", seat.memberId, 2, [
      { dish: { id: "r1", name: "Private meal" } as Dish, vote: "like" },
    ]);
    assert.ok(![...data.values()].join("").includes("Private meal"));
    for (const navigator of [{}, { locks: { request: async () => { throw Error("Unavailable"); } } }]) {
      const copy = new Map(data);
      const duplicate = load("navigate", {
        getItem: key => copy.get(key) ?? null,
        setItem: (key, value) => copy.set(key, value),
        removeItem: key => copy.delete(key),
      }, navigator);
      const newSeat = await duplicate.getRoomIdentity("ABC123");
      assert.notEqual(newSeat.memberId, seat.memberId);
      assert.equal(await duplicate.ownVotesFor("ABC123", newSeat.memberId), undefined);
    }
    const next = load();
    assert.deepEqual(await next.getRoomIdentity("abc123"), seat);
    assert.deepEqual(await next.ownVotesFor("ABC123", seat.memberId), { round: 2, swipes: { r1: "like" } });
    const other = await next.getRoomIdentity("DEF456");
    assert.notEqual(other.memberId, seat.memberId);
    assert.equal(await next.ownVotesFor("ABC123", other.memberId), undefined);
    next.clearRoomIdentity("ABC123");
    next.forgetSwipes("ABC123");
    const again = load();
    assert.notEqual((await again.getRoomIdentity("ABC123")).memberId, seat.memberId);
    assert.equal(await again.ownVotesFor("ABC123", seat.memberId), undefined);
    assert.deepEqual(await again.getRoomIdentity("DEF456"), other);
  });

  function loadWebTabBundle(storage: {
    getItem: (key: string) => string | null;
    setItem: (key: string, value: string) => void;
    removeItem: (key: string) => void;
  }, location?: { hash: string }) {
    const bundle = esbuild.buildSync({
      stdin: {
        contents: 'export * from "./lib/tab-storage"; export * from "./lib/match-route";',
        resolveDir: process.cwd(),
      },
      bundle: true, platform: "node", format: "cjs", write: false, packages: "external",
    });
    const mod = { exports: {} as Record<string, unknown> };
    const run = new Function("module", "require", "window", "document", bundle.outputFiles[0].text);
    run(mod, (name: string) => {
      throw Error("Unexpected dependency " + name);
    }, { sessionStorage: storage, location }, {});
    return mod.exports as typeof import("../lib/tab-storage") &
      typeof import("../lib/match-route");
  }

  it("isolates /match recovery from unrelated active or hosted rooms and handles solo results", () => {
    const data = new Map<string, string>();
    const mod = loadWebTabBundle({
      getItem: (key) => data.get(key) ?? null,
      setItem: (key, value) => data.set(key, value),
      removeItem: (key) => data.delete(key),
    });

    mod.setTabRoomCode("ROOMAA");
    mod.setTabHostedRoomCode("ROOMHH");
    assert.equal(mod.resolveMatchRecoveryCode(undefined, true), undefined);

    const sampleDish = {
      id: "r1", name: "Solo Dish", restaurant: "Cook In", cuisine: "Home",
      description: "", image: "", price: "$", rating: 5, ratingCount: 1,
    } as Dish;
    mod.matchRoute({ dish: sampleDish });
    mod.releaseResult(mod.resultFor());
    assert.equal(mod.resolveMatchRecoveryCode(undefined, true), undefined);

    mod.matchRoute({ dish: sampleDish, code: "ROOMBB" });
    mod.releaseResult(mod.resultFor("ROOMBB"));
    assert.equal(mod.resolveMatchRecoveryCode(undefined, true), "ROOMBB");
    assert.equal(mod.resolveMatchRecoveryCode(undefined, false), undefined);
    assert.equal(mod.resolveMatchRecoveryCode("LEGACY", false), "LEGACY");

    mod.forgetTabRoom("ROOMBB");
    assert.equal(mod.resolveMatchRecoveryCode(undefined, true), undefined);
    assert.equal(mod.getTabRoomCode(), "ROOMAA");

    const matchSrc = fs.readFileSync(path.resolve("app/match.tsx"), "utf8");
    assert.ok(matchSrc.includes("resolveMatchRecoveryCode("), "app/match.tsx must use resolveMatchRecoveryCode");
    assert.equal(matchSrc.includes("getTabRoomCode()"), false, "app/match.tsx must not fall back to getTabRoomCode()");
  });

  it("keeps the match room in the URL fragment when tab storage is blocked", () => {
    const dish = { id: "r1", name: "Tacos" } as Dish;
    const data = new Map<string, string>();
    let blocked = false;
    const read = <T,>(fn: () => T) => {
      if (blocked) throw new Error("SecurityError");
      return fn();
    };
    const location = { hash: "" };
    const mod = loadWebTabBundle({
      getItem: (key) => read(() => data.get(key) ?? null),
      setItem: (key, value) => read(() => data.set(key, value)),
      removeItem: (key) => read(() => data.delete(key)),
    }, location);
    const open = (code?: string) => {
      const route = mod.matchRoute({ dish, code }) as { params?: Record<string, string> };
      location.hash = route.params ? "#" + route.params["#"] : "";
      mod.releaseResult(mod.resultFor());
      return mod.resolveMatchRecoveryCode(undefined, true);
    };
    assert.equal(open("ROOMAA"), "ROOMAA");
    assert.equal(location.hash, "", "a stored code stays out of the URL");
    blocked = true;
    assert.equal(open("ROOMBB"), "ROOMBB");
    assert.equal(location.hash, "#ROOMBB");
    // Storage that reads again but still holds an older room must not win.
    blocked = false;
    assert.equal(mod.getTabMatchRecoveryCode(), "ROOMAA");
    assert.equal(mod.resolveMatchRecoveryCode(undefined, true), "ROOMBB");
    blocked = true;
    assert.equal(open(undefined), undefined, "a result without a room recovers nothing");
    blocked = false;
    assert.equal(mod.resolveMatchRecoveryCode(undefined, true), undefined);
    assert.equal(open("ROOMCC"), "ROOMCC");
    assert.equal(location.hash, "");
  });

  it("keeps hosted Home (?room=1) and joined /swipe rooms in separate tab-storage keys", () => {
    const data = new Map<string, string>();
    const mod = loadWebTabBundle({
      getItem: (key) => data.get(key) ?? null,
      setItem: (key, value) => data.set(key, value),
      removeItem: (key) => data.delete(key),
    });

    // Host shares ROOMAA on Home, joins ROOMBB on /swipe, returns to Home, then refreshes either screen.
    assert.equal(mod.setTabHostedRoomCode("roomaa"), true);
    assert.equal(mod.setTabRoomCode("roombb"), true);
    assert.equal(mod.setTabHostedRoomCode("roomaa"), true);
    assert.equal(mod.getTabRoomCode(), "ROOMBB");
    assert.equal(mod.getTabHostedRoomCode(), "ROOMAA");

    mod.forgetTabRoom("roombb");
    assert.equal(mod.getTabRoomCode(), undefined);
    assert.equal(mod.getTabHostedRoomCode(), "ROOMAA");
    mod.forgetTabRoom("roomaa");
    assert.equal(mod.getTabHostedRoomCode(), undefined);

    const homeSrc = fs.readFileSync(path.resolve("app/index.tsx"), "utf8");
    assert.ok(homeSrc.includes("getTabHostedRoomCode("), "app/index.tsx must recover only hosted rooms for ?room=1");
    assert.equal(homeSrc.includes("getTabRoomCode("), false, "app/index.tsx must not read joined-room key");
    const swipeScreenSrc = fs.readFileSync(path.resolve("components/SwipeScreen.tsx"), "utf8");
    assert.ok(swipeScreenSrc.includes("setTabHostedRoomCode("), "SwipeScreen must store hosted room under hosted key");
    assert.ok(swipeScreenSrc.includes("clearTabHostedRoomCode("), "SwipeScreen must clear hosted room under hosted key");
  });

  it("preserves /swipe#CODE when sessionStorage is blocked and scrubs it when stored", () => {
    const blockedCalls: unknown[][] = [];
    const blocked = loadWebTabBundle({
      getItem: () => { throw new Error("blocked"); },
      setItem: () => { throw new Error("blocked"); },
      removeItem: () => { throw new Error("blocked"); },
    });
    assert.equal(blocked.tabSet("forkit:probe", "1"), false);
    assert.equal(blocked.setTabRoomCode("ABC234"), false);
    assert.equal(
      blocked.syncSwipeHashUrl("ABC234", true, { history: { state: null, replaceState: (...args: unknown[]) => blockedCalls.push(args) } }),
      false,
    );
    assert.equal(blockedCalls.length, 0, "must preserve #CODE when sessionStorage is blocked");
    assert.equal(
      blocked.syncSwipeHashUrl(undefined, true, { history: { state: null, replaceState: (...args: unknown[]) => blockedCalls.push(args) } }),
      true,
    );
    assert.equal(blockedCalls.length, 1, "malformed hash should still be scrubbed");
    assert.equal(blockedCalls[0][2], "/swipe");

    const data = new Map<string, string>();
    const allowed = loadWebTabBundle({
      getItem: (key) => data.get(key) ?? null,
      setItem: (key, value) => data.set(key, value),
      removeItem: (key) => data.delete(key),
    });
    assert.equal(allowed.tabSet("forkit:probe", "1"), true);
    const allowedCalls: unknown[][] = [];
    allowed.tabSet(allowed.TAB_INVITE_CODE_KEY, "ABC234");
    assert.equal(
      allowed.syncSwipeHashUrl("ABC234", true, { history: { state: { k: 1 }, replaceState: (...args: unknown[]) => allowedCalls.push(args) } }),
      true,
    );
    assert.equal(allowed.getTabRoomCode(), "ABC234");
    assert.equal(allowed.tabGet(allowed.TAB_INVITE_CODE_KEY), null);
    assert.equal(allowedCalls.length, 1);
    assert.equal(allowedCalls[0][2], "/swipe");

    const swipeIndexSrc = fs.readFileSync(path.resolve("app/swipe/index.tsx"), "utf8");
    assert.ok(swipeIndexSrc.includes("syncSwipeHashUrl("), "app/swipe/index.tsx must scrub hash only when stored");
    const tabStorageSrc = fs.readFileSync(path.resolve("lib/tab-storage.ts"), "utf8");
    assert.equal(tabStorageSrc.includes("in-memory path"), false, "lib/tab-storage.ts must not claim a nonexistent in-memory fallback");
    const joinHtmlSrc = fs.readFileSync(path.resolve("server/templates/join.html"), "utf8");
    assert.ok(joinHtmlSrc.includes("if (saveTab(INVITE_KEY, code))"), "join.html must scrub /join#CODE only if sessionStorage write succeeds");
  });
});

describe("client-side URL and phone validation (#18)", () => {
  it("validates and normalizes tel: numbers while rejecting schemes, DTMF, and short codes", () => {
    assert.equal(safeTelUrl("(555) 123-4567"), "tel:5551234567");
    assert.equal(safeTelUrl(" +1 (555) 123-4567 "), "tel:+15551234567");
    assert.equal(safeTelUrl("+44 20 7946 0958"), "tel:+442079460958");

    for (const bad of [
      "",
      "   ",
      null,
      undefined,
      1234567,
      "911",
      "123456",
      "tel:+15551234567",
      "javascript:alert(1)",
      "+1 555-123-4567;123",
      "+1 555-123-4567,9",
      "555-123-FOOD",
      "*67 5551234567",
      "555#1234567",
      "555+1234567",
      "555\n1234567",
      "1".repeat(16),
      `(${"1".repeat(40)})`,
    ]) {
      assert.equal(safeTelUrl(bad), undefined, `Expected rejected phone: ${String(bad)}`);
    }
  });

  it("validates website, https, and Google Maps URLs including protocol-relative links", () => {
    assert.equal(safeWebUrl("https://bistro.example.com/menu"), "https://bistro.example.com/menu");
    assert.equal(safeWebUrl("http://bistro.example.com"), "http://bistro.example.com/");
    assert.equal(safeWebUrl("javascript:alert(1)"), undefined);
    assert.equal(safeWebUrl("data:text/html,hi"), undefined);
    assert.equal(safeWebUrl("tel:+15551234567"), undefined);

    assert.equal(
      safeHttpsUrl("//lh3.googleusercontent.com/avatar.png", { allowProtocolRelative: true }),
      "https://lh3.googleusercontent.com/avatar.png"
    );
    assert.equal(
      safeHttpsUrl("http://insecure.example/avatar.png", { allowProtocolRelative: true }),
      undefined
    );

    assert.equal(
      safeGoogleMapsUrl("//maps.google.com/maps/contrib/42", { allowProtocolRelative: true }),
      "https://maps.google.com/maps/contrib/42"
    );
    assert.equal(
      safeGoogleMapsUrl("https://www.google.com/maps/place/Test"),
      "https://www.google.com/maps/place/Test"
    );
    assert.equal(safeGoogleMapsUrl("https://evil.example/maps"), undefined);
  });
});

describe("sample room notice copy (N3 client)", () => {
  it("keeps real restaurants on screen when a new search falls back to samples", () => {
    const real = { mode: "dine-out", dishes: [{}], session: {} };
    assert.match(keptPlacesNotice(real, "busy", false) ?? "", /few minutes.*still here/);
    for (const reason of ["closed", "no-menu", "lookup-failed", "no-restaurants", "no-location"] as const)
      assert.match(keptPlacesNotice(real, reason, false) ?? "", /Your current places are still here\.$/);
    assert.equal(keptPlacesNotice(real, undefined, false), undefined, "the search worked");
    assert.equal(keptPlacesNotice(real, "examples", true), undefined, "samples were requested");
    assert.equal(keptPlacesNotice({ ...real, dishes: [] }, "busy", false), undefined);
    assert.equal(keptPlacesNotice({ ...real, mode: "cook-in" }, "busy", false), undefined);
    assert.equal(keptPlacesNotice({ ...real, session: { sample: "busy" } }, "busy", false), undefined);
  });

  it("renders dedicated copy for busy, lookup-failed, no-restaurants, and no-location", () => {
    const busy = sampleRoomNoticeText("busy", true);
    assert.match(busy, /Restaurant search is busy/);
    assert.doesNotMatch(busy, /Allow location/);

    const failed = sampleRoomNoticeText("lookup-failed", false);
    assert.match(failed, /couldn't look up restaurants just now/);
    assert.doesNotMatch(failed, /Allow location/);

    const noRestaurantsHost = sampleRoomNoticeText("no-restaurants", true);
    assert.match(noRestaurantsHost, /near you/);
    assert.match(noRestaurantsHost, /Try a larger distance/);
    assert.doesNotMatch(noRestaurantsHost, /Allow location/);

    const noRestaurantsGuest = sampleRoomNoticeText("no-restaurants", false);
    assert.match(noRestaurantsGuest, /near the host/);
    assert.doesNotMatch(noRestaurantsGuest, /Allow location/);

    const noLocHost = sampleRoomNoticeText("no-location", true);
    assert.match(noLocHost, /Your location was unavailable/);
    assert.match(noLocHost, /Allow location in Dine Out/);

    const noLocGuest = sampleRoomNoticeText("no-location", false);
    assert.match(noLocGuest, /host’s location was unavailable/);
    assert.doesNotMatch(noLocGuest, /Allow location/);
    assert.match(noLocGuest, /Ask the host/);
    assert.match(sampleRoomNoticeText("closed"), /closed at this meal time/);
    assert.match(sampleRoomNoticeText("no-menu"), /no dishes for this meal/);
    assert.doesNotMatch(sampleRoomNoticeText("examples"), /unavailable|failed|couldn.t/);
  });

  it("never prompts for location permissions on omitted or unrecognized reasons", () => {
    const omitted = sampleRoomNoticeText(undefined, true);
    assert.match(omitted, /couldn't find real restaurants nearby/);
    assert.match(omitted, /Try Dine Out again in a little while/);
    assert.doesNotMatch(omitted, /Allow location/);

    const future = sampleRoomNoticeText("future-reason" as SampleReason, true);
    assert.equal(future, omitted);
  });
});

describe("cold-start rejected font handling (#1)", () => {
  it("renders fallback UI and releases the native splash when useFonts returns a fontError", async () => {
    let fontResult: [boolean, Error | null] = [false, null];
    let preventCalls = 0;
    let hideCalls = 0;

    const stubs: Record<string, unknown> = {
      react: React,
      "react/jsx-runtime": nodeRequire("react/jsx-runtime"),
      "expo-router": {
        Stack: Object.assign(
          ({ children }: { children?: React.ReactNode }) =>
            React.createElement("div", { "data-testid": "stack" }, children),
          {
            Screen: ({ name }: { name: string }) =>
              React.createElement("div", { "data-screen": name }),
          }
        ),
        router: { push: () => {} },
      },
      "expo-splash-screen": {
        preventAutoHideAsync: () => {
          preventCalls += 1;
          return Promise.reject(new Error("splash already hidden"));
        },
        hide: () => {
          hideCalls += 1;
        },
        hideAsync: () => {
          hideCalls += 1;
          return Promise.resolve();
        },
      },
      "react-native": {
        Platform: { OS: "ios" },
        AppState: { addEventListener: () => ({ remove: () => {} }) },
      },
      "react-native-safe-area-context": {
        SafeAreaProvider: ({ children }: { children?: React.ReactNode }) =>
          React.createElement(React.Fragment, null, children),
      },
      "react-native-gesture-handler": {
        GestureHandlerRootView: ({ children }: { children?: React.ReactNode }) =>
          React.createElement("div", { "data-testid": "gesture-root" }, children),
      },
      "expo-status-bar": {
        StatusBar: () => React.createElement("div", { "data-testid": "status-bar" }),
      },
      "@expo-google-fonts/poppins/useFonts": {
        useFonts: () => fontResult,
      },
      "@expo-google-fonts/poppins/400Regular": { Poppins_400Regular: 1 },
      "@expo-google-fonts/poppins/500Medium": { Poppins_500Medium: 2 },
      "@expo-google-fonts/poppins/600SemiBold": { Poppins_600SemiBold: 3 },
      "@expo-google-fonts/poppins/700Bold": { Poppins_700Bold: 4 },
      "@/components/ErrorBoundary": {
        ErrorBoundary: ({ children }: { children?: React.ReactNode }) =>
          React.createElement("div", { "data-testid": "error-boundary" }, children),
      },
      "@/components/LaunchSplash": {
        LaunchSplash: () => {
          // Mirrors LaunchSplash's onLayout={() => SplashScreen.hideAsync()}
          void (stubs["expo-splash-screen"] as { hideAsync: () => Promise<void> }).hideAsync();
          return React.createElement("div", { "data-testid": "launch-splash" });
        },
      },
      "@/lib/pending-leaves": {
        hydratePendingLeaves: () => Promise.resolve(),
        flushPendingLeaves: () => Promise.resolve(),
        pausePendingLeaveRetries: () => {},
        resumePendingLeaveRetries: () => {},
      },
      "@/lib/push": { onMatchTapped: () => () => {} },
      "@/lib/sounds": { warmSounds: () => {} },
      "@/constants/colors": { default: { background: "#0F0F0F" } },
    };

    const result = await esbuild.build({
      entryPoints: [path.resolve("app/_layout.tsx")],
      bundle: true,
      write: false,
      format: "cjs",
      platform: "node",
      jsx: "automatic",
      plugins: [
        {
          name: "stub-native",
          setup(build) {
            build.onResolve({ filter: /.*/ }, (args) => {
              if (args.kind === "entry-point") return undefined;
              return { path: args.path, namespace: "stub" };
            });
            build.onLoad({ filter: /.*/, namespace: "stub" }, (args) => ({
              contents: `module.exports = globalThis.__layoutTestStubs[${JSON.stringify(args.path)}];`,
              loader: "js",
            }));
          },
        },
      ],
    });

    const mod = { exports: {} as { default?: React.ComponentType } };
    const globalWithStubs = globalThis as { __layoutTestStubs?: Record<string, unknown> };
    globalWithStubs.__layoutTestStubs = stubs;
    try {
      const compiled = new Function("exports", "require", "module", result.outputFiles[0].text);
      compiled(mod.exports, nodeRequire, mod);
      const RootLayout = mod.exports.default;
      assert.ok(RootLayout, "Expected default export from app/_layout.tsx");
      assert.equal(preventCalls, 1);

      // Still loading with no error -> returns null
      fontResult = [false, null];
      assert.equal(renderToStaticMarkup(React.createElement(RootLayout)), "");
      assert.equal(hideCalls, 0);

      // Rejected font load -> mounts ErrorBoundary, RootLayoutNav, and LaunchSplash, releasing native splash
      fontResult = [false, new Error("Poppins failed to load")];
      const errorHtml = renderToStaticMarkup(React.createElement(RootLayout));
      assert.match(errorHtml, /data-testid="error-boundary"/);
      assert.match(errorHtml, /data-testid="stack"/);
      assert.match(errorHtml, /data-testid="launch-splash"/);
      assert.equal(hideCalls, 1);

      // Normal loaded fonts -> renders full tree as well
      fontResult = [true, null];
      const loadedHtml = renderToStaticMarkup(React.createElement(RootLayout));
      assert.match(loadedHtml, /data-testid="error-boundary"/);
      assert.match(loadedHtml, /data-testid="launch-splash"/);
      assert.equal(hideCalls, 2);
    } finally {
      delete globalWithStubs.__layoutTestStubs;
    }
  });
});

// Bundles one client module with its imports replaced, so it runs in Node.
async function loadWithStubs<T>(
  entry: string, stubs: Record<string, unknown>, globals: Record<string, unknown> = {}
): Promise<T> {
  const result = await esbuild.build({
    entryPoints: [path.resolve(entry)], bundle: true, write: false, format: "cjs", platform: "node",
    plugins: [{
      name: "stubs",
      setup(build) {
        build.onResolve({ filter: /.*/ }, (args) =>
          Object.hasOwn(stubs, args.path) ? { path: args.path, namespace: "stub" } : undefined);
        build.onLoad({ filter: /.*/, namespace: "stub" }, (args) => ({
          contents: `module.exports = stubs[${JSON.stringify(args.path)}];`, loader: "js",
        }));
      },
    }],
  });
  const mod = { exports: {} as T };
  const names = Object.keys(globals);
  new Function("exports", "module", "stubs", ...names, result.outputFiles[0].text)(
    mod.exports, mod, stubs, ...names.map((name) => globals[name])
  );
  return mod.exports;
}
const settle = async () => {
  for (let i = 0; i < 3; i += 1) await new Promise<void>((resolve) => setImmediate(resolve));
};

describe("room connection recovery and leaving", () => {
  type Room = { send: (message: object) => boolean; leave: () => void; retry: () => void };
  type Incoming = { type: string; message?: string };

  async function openRoom(platform = "ios") {
    const sockets: FakeSocket[] = [];
    const online = new Set<() => void>();
    let cleanup: (() => void) | undefined;
    class FakeSocket {
      static CONNECTING = 0;
      static OPEN = 1;
      readyState = 0;
      sent: { type: string }[] = [];
      onopen?: () => void;
      onclose?: (() => void) | null;
      onmessage?: (event: { data: string }) => void;
      constructor() { sockets.push(this); }
      send(raw: string) { this.sent.push(JSON.parse(raw)); }
      close() { this.readyState = 3; }
      open() { this.readyState = 1; this.onopen?.(); }
      deliver(message: Incoming) { this.onmessage?.({ data: JSON.stringify(message) }); }
      drop() { this.readyState = 3; this.onclose?.(); }
    }
    const timers: { fn: () => void; delay: number }[] = [];
    const left: object[] = [];
    const cleared: string[] = [];
    const received: Incoming[] = [];
    const statuses: string[] = [];
    const hook = await loadWithStubs<{
      useSwipeRoom: (...args: unknown[]) => Room;
    }>("lib/use-swipe-room.ts", {
      // One render is enough: the room, member and token never change here.
      react: {
        useRef: (current: unknown) => ({ current }),
        useState: (value: string) => [value, (next: string) => statuses.push(next)],
        useCallback: (fn: unknown) => fn,
        useEffect: (fn: () => (() => void) | undefined) => { cleanup = fn(); },
        useLayoutEffect: (fn: () => void) => { fn(); },
      },
      "react-native": { AppState: { addEventListener: () => ({ remove() {} }) }, Platform: { OS: platform } },
      "./websocket": { getWsUrl: () => "wss://api.example.test/ws", readRoomMessage: JSON.parse },
      "./member-id": { clearRoomIdentity: (code: string) => cleared.push(code) },
      "./recipe-safety": { recipeJoinOptions: async () => ({}) },
      "./pending-leaves": {
        flushPendingLeaves: async () => {},
        queuePendingLeave: async (item: object) => { left.push(item); },
      },
      "./swipe-review": { forgetSwipes() {}, ownVotesFor: async () => undefined },
      "./tab-storage": { forgetTabRoom() {} },
    }, {
      WebSocket: FakeSocket,
      window: {
        addEventListener: (_: string, fn: () => void) => online.add(fn),
        removeEventListener: (_: string, fn: () => void) => online.delete(fn),
      },
      setTimeout: (fn: () => void, delay: number) => timers.push({ fn, delay }),
      clearTimeout() {},
      setInterval: () => 0,
      clearInterval() {},
    });
    const room = hook.useSwipeRoom("ABC123", "u1", "token", () => ({}), (msg: Incoming) => received.push(msg));
    await settle();
    sockets[0].open();
    return {
      room, sockets, timers, left, cleared, received, statuses, online,
      comeOnline: () => online.forEach((fn) => fn()), unmount: () => cleanup?.(),
    };
  }

  it("reconnects a browser tab once when the network returns, and never a room it left", async () => {
    const { room, sockets, timers, statuses, online, comeOnline, unmount } = await openRoom("web");
    sockets[0].deliver({ type: "joined" });
    for (let i = 0; i < 5; i += 1) {
      sockets[i].drop();
      timers[i].fn();
      await settle();
    }
    sockets[5].drop();
    assert.equal(statuses.at(-1), "offline");

    comeOnline();
    comeOnline();
    await settle();
    comeOnline();
    await settle();
    assert.equal(sockets.length, 7, "one new connection, however many events arrive");
    sockets[6].open();
    sockets[6].deliver({ type: "joined" });
    assert.equal(statuses.at(-1), "connected");

    room.leave();
    comeOnline();
    await settle();
    assert.equal(sockets.length, 7);
    unmount();
    assert.equal(online.size, 0);
    assert.equal((await openRoom("ios")).online.size, 0, "phones use AppState instead");
  });

  it("leaves over HTTP even when the socket looks healthy, and never over both", async () => {
    const { room, sockets, left, timers } = await openRoom();
    sockets[0].deliver({ type: "joined" });
    room.leave();
    assert.deepEqual(left, [{ code: "ABC123", memberId: "u1", reconnectToken: "token" }]);
    assert.deepEqual(sockets[0].sent.map((m) => m.type), ["join"]);
    assert.equal(sockets[0].readyState, 3);
    assert.equal(timers.length, 0, "leaving must not start a reconnect");
  });

  it("does not ask a room the server already ended to remove this member", async () => {
    const { room, sockets, left, cleared } = await openRoom();
    sockets[0].deliver({ type: "error", message: "Session not found" });
    assert.deepEqual(cleared, ["ABC123"]);
    room.leave();
    assert.deepEqual(left, []);
  });

  for (const message of ["Too many failed attempts. Please wait a moment and try again.", "Too many messages"]) {
    it(`keeps the seat and reconnects after “${message}”`, async () => {
      const { sockets, timers, cleared, received, statuses } = await openRoom();
      sockets[0].deliver({ type: "error", message });
      assert.equal(received.length, 1);
      assert.deepEqual(cleared, []);
      assert.equal(sockets[0].readyState, 3);
      assert.equal(statuses.at(-1), "reconnecting");
      assert.deepEqual(timers.map((t) => t.delay), [1000]);
      timers[0].fn();
      await settle();
      assert.equal(sockets.length, 2);
      sockets[1].open();
      sockets[1].deliver({ type: "joined" });
      assert.equal(statuses.at(-1), "connected");
    });
  }

  it("goes offline after the last retry and recovers with the retry button", async () => {
    const { room, sockets, timers, statuses } = await openRoom();
    const throttled = { type: "error", message: "Too many failed attempts. Please wait a moment and try again." };
    for (let i = 0; i < 5; i += 1) {
      sockets[i].deliver(throttled);
      timers[i].fn();
      await settle();
      sockets[i + 1].open();
    }
    sockets[5].deliver(throttled);
    assert.equal(statuses.at(-1), "offline");
    assert.equal(timers.length, 5, "no endless retry loop");
    room.retry();
    await settle();
    sockets[6].open();
    sockets[6].deliver({ type: "joined" });
    assert.equal(statuses.at(-1), "connected");
  });

  it("still stops for an error that retrying cannot fix", async () => {
    const { sockets, timers } = await openRoom();
    sockets[0].deliver({ type: "error", message: "This room is full" });
    sockets[0].drop();
    assert.equal(timers.length, 0);
  });
});

describe("time limits on waits", () => {
  // Real limits are 15 seconds or more, so run every timer 1000 times faster.
  const fast = { setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms / 1000) };
  const never = new Promise<never>(() => {});

  async function api(fetch: (url: string, init: { signal: AbortSignal }) => Promise<unknown>) {
    process.env.EXPO_PUBLIC_DOMAIN = "api.example.test";
    return loadWithStubs<{
      apiRequest: (method: string, route: string, data?: unknown) => Promise<unknown>;
    }>("lib/query-client.ts", { "expo/fetch": { fetch } }, fast);
  }

  it("gives up on a request that stalls before or during its body", async () => {
    for (const reply of [() => never, async () => ({ ok: true, json: () => never }),
      async () => ({ ok: false, status: 500, text: () => never })]) {
      let signal: AbortSignal | undefined;
      const { apiRequest } = await api((_, init) => { signal = init.signal; return reply(); });
      await assert.rejects(apiRequest("GET", "/api/health"), /taking too long/);
      assert.equal(signal?.aborted, true);
    }
  });

  it("returns the body and keeps the server’s status on a refusal", async () => {
    const ok = await api(async () => ({ ok: true, json: async () => ({ code: "ABC123" }) }));
    assert.deepEqual(await ok.apiRequest("GET", "/api/health"), { code: "ABC123" });
    const refused = await api(async () => ({ ok: false, status: 404, text: async () => "gone" }));
    await assert.rejects(refused.apiRequest("GET", "/api/health"), /^Error: 404: gone$/);
  });

  async function locate(os: string, location: Record<string, unknown>, appState = { currentState: "active" }) {
    const { dineRequest } = await loadWithStubs<{
      dineRequest: (settings: object) => Promise<{ lat?: number }>;
    }>("lib/dine-out.ts", {
      "react-native": { Platform: { OS: os }, AppState: appState },
      "@react-native-async-storage/async-storage": {},
      "expo-location": {
        Accuracy: { Balanced: 3, Low: 2 },
        requestForegroundPermissionsAsync: async () => ({ granted: true }),
        ...location,
      },
    }, fast);
    return dineRequest({ meal: "dinner", radius: 1609, deck: "places" });
  }
  const fix = (latitude: number) => ({ coords: { latitude, longitude: 1 } });

  it("uses a recent position when a native fix never arrives", async () => {
    for (const os of ["ios", "android"]) {
      const request = await locate(os, {
        getCurrentPositionAsync: () => never,
        getLastKnownPositionAsync: async () => fix(5),
      });
      assert.equal(request.lat, 5, os);
    }
  });

  it("finishes without a location when nothing answers, and stops the Android watch", async () => {
    let removed = 0;
    const silent = {
      getCurrentPositionAsync: () => never,
      getLastKnownPositionAsync: () => never,
      watchPositionAsync: async () => ({ remove: () => { removed += 1; } }),
    };
    assert.equal((await locate("ios", silent)).lat, undefined);
    assert.equal((await locate("android", silent)).lat, undefined);
    assert.equal(removed, 0, "a stalled lookup never starts the watch");
    assert.equal((await locate("android", { ...silent, getLastKnownPositionAsync: async () => null })).lat, undefined);
    assert.equal(removed, 1);
  });

  it("keeps waiting while Android’s location dialog covers the app", async () => {
    const appState = { currentState: "background" };
    const request = await locate("android", {
      getCurrentPositionAsync: () => new Promise((resolve) => setTimeout(() => resolve(fix(7)), 60)),
      getLastKnownPositionAsync: async () => fix(5),
    }, appState);
    assert.equal(request.lat, 7);
  });
});

describe("offline leave queue logic (#22 client)", () => {
  it("parses, normalizes, dedupes, caps, and expires queued leaves", () => {
    const now = 1_000_000_000;
    assert.deepEqual(parsePendingLeaves(null, now), []);
    assert.deepEqual(parsePendingLeaves("not-json", now), []);
    assert.deepEqual(parsePendingLeaves(JSON.stringify({}), now), []);

    const raw = JSON.stringify([
      { code: "expired", memberId: "u0", reconnectToken: "tok0", queuedAt: now - PENDING_LEAVE_TTL_MS },
      { code: "", memberId: "u1", reconnectToken: "tok1", queuedAt: now - 1000 },
      { code: "abc123", memberId: "u1", reconnectToken: "tok-old", queuedAt: now - 5000 },
      { code: "ABC123", memberId: "u1", reconnectToken: "tok-new", queuedAt: now - 1000 },
    ]);
    assert.deepEqual(parsePendingLeaves(raw, now), [
      { code: "ABC123", memberId: "u1", reconnectToken: "tok-new", queuedAt: now - 1000 },
    ]);

    let queue = parsePendingLeaves(null, now);
    for (let i = 0; i < MAX_PENDING_LEAVES + 3; i++) {
      queue = enqueuePendingLeave(
        queue,
        { code: `RM${i}`, memberId: `u${i}`, reconnectToken: `token-${i}` },
        now + i
      );
    }
    assert.equal(queue.length, MAX_PENDING_LEAVES);
    assert.equal(queue[0].code, "RM3");
    assert.equal(queue[queue.length - 1].code, `RM${MAX_PENDING_LEAVES + 2}`);
  });

  it("drops terminal HTTP statuses on flush and retains transient/network failures", async () => {
    const now = 2_000_000;
    const queue = [
      { code: "OK200", memberId: "u1", reconnectToken: "t1", queuedAt: now - 100 },
      { code: "GONE404", memberId: "u2", reconnectToken: "t2", queuedAt: now - 100 },
      { code: "FORB403", memberId: "u3", reconnectToken: "t3", queuedAt: now - 100 },
      { code: "BAD400", memberId: "u4", reconnectToken: "t4", queuedAt: now - 100 },
      { code: "RATE429", memberId: "u5", reconnectToken: "t5", queuedAt: now - 100 },
      { code: "ERR500", memberId: "u6", reconnectToken: "t6", queuedAt: now - 100 },
      { code: "NETERR", memberId: "u7", reconnectToken: "t7", queuedAt: now - 100 },
      { code: "EXPIRED", memberId: "u8", reconnectToken: "t8", queuedAt: now - PENDING_LEAVE_TTL_MS - 1 },
    ];

    assert.equal(isTerminalLeaveStatus(200), true);
    assert.equal(isTerminalLeaveStatus(404), true);
    assert.equal(isTerminalLeaveStatus(403), true);
    assert.equal(isTerminalLeaveStatus(400), true);
    assert.equal(isTerminalLeaveStatus(429), false);
    assert.equal(isTerminalLeaveStatus(500), false);

    const attempted: string[] = [];
    const remaining = await flushPendingLeaveQueue(queue, now, async (entry) => {
      attempted.push(entry.code);
      if (entry.code === "OK200") return 200;
      if (entry.code === "GONE404") return 404;
      if (entry.code === "FORB403") return 403;
      if (entry.code === "BAD400") return 400;
      if (entry.code === "RATE429") return 429;
      if (entry.code === "ERR500") return 500;
      throw new Error("offline");
    });

    assert.equal(attempted.includes("EXPIRED"), false);
    assert.deepEqual(
      remaining.map((e) => e.code),
      ["RATE429", "ERR500", "NETERR"]
    );
  });

  it("computes bounded retry backoff delays and expires stale queues", () => {
    const now = 5_000_000;
    const active = [{ code: "ABC123", memberId: "u1", reconnectToken: "t1", queuedAt: now - 1_000 }];
    const expired = [
      { code: "OLD999", memberId: "u2", reconnectToken: "t2", queuedAt: now - PENDING_LEAVE_TTL_MS },
    ];

    assert.equal(nextPendingLeaveRetryDelayMs(0, [], now), null);
    assert.equal(nextPendingLeaveRetryDelayMs(0, expired, now), null);

    assert.deepEqual(
      [0, 1, 2, 3, 4, 5, 10].map((attempt) => nextPendingLeaveRetryDelayMs(attempt, active, now)),
      [5_000, 10_000, 20_000, 30_000, 60_000, 60_000, 60_000]
    );
    assert.equal(nextPendingLeaveRetryDelayMs(-2, active, now), 5_000);
    assert.equal(nextPendingLeaveRetryDelayMs(Number.NaN, active, now), 5_000);

    const nearExpiry = [
      {
        code: "SOON01",
        memberId: "u3",
        reconnectToken: "t3",
        queuedAt: now - PENDING_LEAVE_TTL_MS + 2_500,
      },
    ];
    assert.equal(nextPendingLeaveRetryDelayMs(1, nearExpiry, now), 2_500);

    const almostExpired = [
      {
        code: "TINY01",
        memberId: "u4",
        reconnectToken: "t4",
        queuedAt: now - PENDING_LEAVE_TTL_MS + 300,
      },
    ];
    assert.equal(nextPendingLeaveRetryDelayMs(0, almostExpired, now), 1_000);
  });

  it("schedules bounded foreground retries, pauses in background, and cleans up once delivered", async () => {
    const store = new Map<string, string>();
    const fetchCalls: { url: string; body?: string }[] = [];
    let fetchMode: "reject" | "503" | "hang" | "200" = "reject";
    const appState = { currentState: "active" };

    let nextTimerId = 1;
    const scheduled = new Map<number, { fn: () => void; delay: number }>();
    const fakeSetTimeout = (fn: () => void, delay = 0) => {
      const id = nextTimerId;
      nextTimerId += 1;
      scheduled.set(id, { fn, delay });
      return id as unknown as ReturnType<typeof setTimeout>;
    };
    const fakeClearTimeout = (id?: ReturnType<typeof setTimeout>) => {
      if (id !== undefined) scheduled.delete(id as unknown as number);
    };

    const stubs: Record<string, unknown> = {
      // Reads the notice count directly, without a renderer.
      react: { useSyncExternalStore: (_: unknown, get: () => number) => get() },
      "react-native": {
        Platform: { OS: "ios" },
        AppState: appState,
      },
      "expo/fetch": {
        fetch: async (url: string, init?: { signal?: AbortSignal; body?: string }) => {
          fetchCalls.push({ url, body: init?.body });
          assert.ok(init?.signal, "leave request must carry an abort signal");
          if (fetchMode === "reject") throw new Error("network down");
          if (fetchMode === "hang") {
            // Stalled network: only settles when the request timeout aborts it.
            return new Promise<never>((_, reject) => {
              init.signal!.addEventListener("abort", () => reject(new Error("aborted")));
            });
          }
          return { status: fetchMode === "503" ? 503 : 200 };
        },
      },
      "expo-secure-store": {
        AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: "afterFirstUnlockThisDeviceOnly",
        getItemAsync: async (key: string) => store.get(key) ?? null,
        setItemAsync: async (key: string, value: string) => {
          store.set(key, value);
        },
        deleteItemAsync: async (key: string) => {
          store.delete(key);
        },
      },
      "./query-client": {
        getApiUrl: () => "https://api.example.test",
      },
    };
    const stubbedModules = new Set(Object.keys(stubs));

    const result = await esbuild.build({
      entryPoints: [path.resolve("lib/pending-leaves.ts")],
      bundle: true,
      write: false,
      format: "cjs",
      platform: "node",
      plugins: [
        {
          name: "stub-pending-leaves-deps",
          setup(build) {
            build.onResolve({ filter: /.*/ }, (args) => {
              if (stubbedModules.has(args.path)) {
                return { path: args.path, namespace: "stub" };
              }
              return undefined;
            });
            build.onLoad({ filter: /.*/, namespace: "stub" }, (args) => ({
              contents: `module.exports = globalThis.__pendingLeavesTestStubs[${JSON.stringify(args.path)}];`,
              loader: "js",
            }));
          },
        },
      ],
    });

    interface PendingLeavesMod {
      queuePendingLeave: (item: {
        code: string;
        memberId: string;
        reconnectToken: string;
      }) => Promise<void>;
      flushPendingLeaves: (options?: { resetBackoff?: boolean }) => Promise<void>;
      pausePendingLeaveRetries: () => void;
      resumePendingLeaveRetries: () => void;
      useOverdueLeaveCount: () => number;
    }

    const mod = { exports: {} as PendingLeavesMod };
    const globalWithStubs = globalThis as { __pendingLeavesTestStubs?: Record<string, unknown> };
    globalWithStubs.__pendingLeavesTestStubs = stubs;

    const drainMicrotasks = async () => {
      await new Promise<void>((resolve) => setImmediate(resolve));
      await new Promise<void>((resolve) => setImmediate(resolve));
    };

    let compiledExports: PendingLeavesMod | null = null;
    try {
      const compiled = new Function(
        "exports",
        "require",
        "module",
        "setTimeout",
        "clearTimeout",
        result.outputFiles[0].text
      );
      compiled(mod.exports, nodeRequire, mod, fakeSetTimeout, fakeClearTimeout);
      compiledExports = mod.exports;

      // 0. A leave that is confirmed first time never shows the waiting notice
      fetchMode = "200";
      const confirmed = compiledExports.queuePendingLeave({
        code: "quick1",
        memberId: "u0",
        reconnectToken: "tok0",
      });
      assert.equal(compiledExports.useOverdueLeaveCount(), 0);
      await confirmed;
      await drainMicrotasks();
      assert.equal(fetchCalls.length, 1);
      assert.equal(store.has("forkit_pending_leaves"), false);
      assert.equal(compiledExports.useOverdueLeaveCount(), 0);
      fetchCalls.length = 0;
      fetchMode = "reject";

      // 1. Offline queue attempt schedules first bounded retry (5s)
      await compiledExports.queuePendingLeave({
        code: "abc123",
        memberId: "u1",
        reconnectToken: "tok1",
      });
      await drainMicrotasks();
      assert.equal(compiledExports.useOverdueLeaveCount(), 1);
      assert.equal(fetchCalls.length, 1);
      assert.equal(scheduled.size, 1);
      const [firstId, firstTimer] = [...scheduled.entries()][0];
      assert.equal(firstTimer.delay, PENDING_LEAVE_RETRY_DELAYS_MS[0]);

      // 2. Firing retry while still transiently failing advances backoff to 10s
      fetchMode = "503";
      scheduled.delete(firstId);
      firstTimer.fn();
      await drainMicrotasks();
      assert.equal(fetchCalls.length, 2);
      assert.equal(scheduled.size, 1);
      assert.equal([...scheduled.values()][0].delay, PENDING_LEAVE_RETRY_DELAYS_MS[1]);

      // 3. Explicit resetBackoff restarts backoff to 5s even after prior failures
      await compiledExports.flushPendingLeaves({ resetBackoff: true });
      await drainMicrotasks();
      assert.equal(fetchCalls.length, 3);
      assert.equal(scheduled.size, 1);
      assert.equal([...scheduled.values()][0].delay, PENDING_LEAVE_RETRY_DELAYS_MS[0]);

      // 4. Moving to background cancels active timer and suppresses background rescheduling
      appState.currentState = "background";
      compiledExports.pausePendingLeaveRetries();
      assert.equal(scheduled.size, 0);
      await compiledExports.flushPendingLeaves();
      await drainMicrotasks();
      assert.equal(fetchCalls.length, 4);
      assert.equal(scheduled.size, 0);

      // 5. Returning active resumes retries and resets backoff to 5s on continued transient failure
      appState.currentState = "active";
      compiledExports.resumePendingLeaveRetries();
      await drainMicrotasks();
      assert.equal(fetchCalls.length, 5);
      assert.equal(scheduled.size, 1);
      const [resumedId, resumedTimer] = [...scheduled.entries()][0];
      assert.equal(resumedTimer.delay, PENDING_LEAVE_RETRY_DELAYS_MS[0]);

      // 6. A stalled request is aborted by its timeout, then the next backoff retry is scheduled
      fetchMode = "hang";
      scheduled.delete(resumedId);
      resumedTimer.fn();
      await drainMicrotasks();
      assert.equal(fetchCalls.length, 6);
      assert.equal(scheduled.size, 1);
      const [abortId, abortTimer] = [...scheduled.entries()][0];
      assert.equal(abortTimer.delay, PENDING_LEAVE_REQUEST_TIMEOUT_MS);
      scheduled.delete(abortId);
      abortTimer.fn();
      await drainMicrotasks();
      assert.equal(scheduled.size, 1);
      const [hungRetryId, hungRetryTimer] = [...scheduled.entries()][0];
      assert.equal(hungRetryTimer.delay, PENDING_LEAVE_RETRY_DELAYS_MS[1]);

      // 7. Connectivity recovery succeeds (200), clears SecureStore entry, and cancels timers
      fetchMode = "200";
      scheduled.delete(hungRetryId);
      hungRetryTimer.fn();
      await drainMicrotasks();
      assert.equal(fetchCalls.length, 7);
      assert.equal(fetchCalls[6].url, "https://api.example.test/api/sessions/leave");
      assert.deepEqual(JSON.parse(fetchCalls[6].body!), {
        code: "ABC123",
        userId: "u1",
        reconnectToken: "tok1",
      });
      assert.equal(store.has("forkit_pending_leaves"), false);
      assert.equal(scheduled.size, 0);
      assert.equal(compiledExports.useOverdueLeaveCount(), 0);
    } finally {
      compiledExports?.pausePendingLeaveRetries();
      delete globalWithStubs.__pendingLeavesTestStubs;
    }
  });
});

describe("App config, dependencies, and CORS hardening (#4 #5 #9 #11 #16 #20 #24 #25)", () => {
  it("keeps app.json release hardening and privacy manifest configured", () => {
    const appJson = JSON.parse(fs.readFileSync(path.resolve("app.json"), "utf8"));
    const { expo } = appJson;
    assert.equal(expo.version, "1.0.9");
    assert.equal(expo.ios.version, expo.version);
    assert.equal(expo.android.allowBackup, false);
    assert.deepEqual(expo.android.blockedPermissions, [
      "android.permission.ACCESS_FINE_LOCATION",
      "android.permission.READ_EXTERNAL_STORAGE",
      "android.permission.WRITE_EXTERNAL_STORAGE",
    ]);

    const locPlugin = expo.plugins.find(
      (p: unknown) => Array.isArray(p) && p[0] === "expo-location"
    ) as [string, Record<string, unknown>];
    assert.equal(locPlugin[1].locationAlwaysPermission, false);
    assert.equal(locPlugin[1].locationAlwaysAndWhenInUsePermission, false);
    assert.equal(locPlugin[1].motionUsagePermission, false);
    assert.equal(locPlugin[1].locationFullAccuracyPermission, false);

    const securePlugin = expo.plugins.find(
      (p: unknown) => Array.isArray(p) && p[0] === "expo-secure-store"
    ) as [string, Record<string, unknown>];
    assert.equal(securePlugin[1].configureAndroidBackup, false);
    assert.equal(securePlugin[1].faceIDPermission, false);
    assert.ok(expo.plugins.includes("./plugins/withAndroidHardening"));

    const manifest = expo.ios.privacyManifests;
    assert.equal(manifest.NSPrivacyTracking, false);
    assert.deepEqual(manifest.NSPrivacyTrackingDomains, []);
    assert.deepEqual(manifest.NSPrivacyAccessedAPITypes, []);
    const dataTypes = manifest.NSPrivacyCollectedDataTypes.map(
      (d: { NSPrivacyCollectedDataType: string }) => d.NSPrivacyCollectedDataType
    );
    assert.deepEqual(dataTypes, [
      "NSPrivacyCollectedDataTypePreciseLocation",
      "NSPrivacyCollectedDataTypeOtherUserContent",
      "NSPrivacyCollectedDataTypeProductInteraction",
      "NSPrivacyCollectedDataTypeUserID",
      "NSPrivacyCollectedDataTypeDeviceID",
    ]);
  });

  it("removes unused dependencies, aligns Node engines, wires test:unit, and drops CORS credentials", () => {
    const pkg = JSON.parse(fs.readFileSync(path.resolve("package.json"), "utf8"));
    assert.equal(pkg.engines.node, "^22.13.0 || ^24.3.0 || ^26.0.0 || >=27.0.0");
    assert.equal(pkg.dependencies.ws, "^8.23.1");
    assert.ok(pkg.dependencies["expo-secure-store"]);
    assert.ok(typeof pkg.scripts["test:unit"] === "string" && pkg.scripts["test:unit"].length > 0);
    for (const removed of [
      "@tanstack/react-query",
      "http-proxy-middleware",
      "react-native-keyboard-controller",
      "zod",
    ]) {
      assert.equal(pkg.dependencies[removed], undefined, `Expected ${removed} removed`);
    }

    const queryClientSrc = fs.readFileSync(path.resolve("lib/query-client.ts"), "utf8");
    assert.equal(queryClientSrc.includes('credentials: "include"'), false);
    assert.equal(queryClientSrc.includes("@tanstack/react-query"), false);

    const serverIndexSrc = fs.readFileSync(path.resolve("server/index.ts"), "utf8");
    assert.equal(serverIndexSrc.includes("Access-Control-Allow-Credentials"), false);
  });
});

describe("fragment invite links (#1 room-code privacy & #2 branded domain)", () => {
  it("puts the room code in the URL fragment and uses trusted branded invite origins only on production", async () => {
    const bundle = esbuild.buildSync({
      stdin: {
        contents: 'export { joinLink, shareSessionCode } from "./lib/share-session"; export { resolveInviteBaseUrl } from "./shared/invite-url";',
        resolveDir: process.cwd(),
      },
      bundle: true, platform: "node", format: "cjs", write: false, packages: "external",
    });
    const mod = {
      exports: {} as {
        joinLink: (code: string, inviteOrigin?: string) => string;
        shareSessionCode: (code: string, inviteOrigin?: string) => Promise<string>;
        resolveInviteBaseUrl: (apiUrl: string, candidateOrigin?: string) => string;
      },
    };
    const shared: string[] = [];
    const prevDomain = process.env.EXPO_PUBLIC_DOMAIN;
    process.env.EXPO_PUBLIC_DOMAIN = "forkit-server-production.up.railway.app";
    try {
      const run = new Function("module", "require", bundle.outputFiles[0].text);
      run(mod, (name: string) => {
        if (name === "react-native") return { Platform: { OS: "ios" }, Share: { share: async (content: { message: string }) => { shared.push(content.message); } } };
        if (name === "expo/fetch") return { fetch: globalThis.fetch };
        throw Error("Unexpected dependency " + name);
      });
      // Text after the link stops Messages from showing the picture.
      await mod.exports.shareSessionCode("abc234", "https://play.forkit.seanzmc.com");
      assert.match(shared[0], /ABC234\nhttps:\/\/play\.forkit\.seanzmc\.com\/join#ABC234$/);
      assert.equal(
        mod.exports.joinLink("abc234"),
        "https://forkit-server-production.up.railway.app/join#ABC234"
      );
      assert.equal(
        mod.exports.joinLink("abc234", "https://play.forkit.seanzmc.com"),
        "https://play.forkit.seanzmc.com/join#ABC234"
      );
      assert.equal(
        mod.exports.joinLink("abc234", "https://evil.example"),
        "https://forkit-server-production.up.railway.app/join#ABC234"
      );
      // Staging and local development never redirect invites to production.
      assert.equal(
        mod.exports.resolveInviteBaseUrl("https://forkit-server-staging.up.railway.app/", "https://play.forkit.seanzmc.com"),
        "https://forkit-server-staging.up.railway.app/"
      );
      assert.equal(
        mod.exports.resolveInviteBaseUrl("http://localhost:5000/", "https://play.forkit.seanzmc.com"),
        "http://localhost:5000/"
      );
    } finally {
      if (prevDomain === undefined) delete process.env.EXPO_PUBLIC_DOMAIN;
      else process.env.EXPO_PUBLIC_DOMAIN = prevDomain;
    }
  });

  it("claims play.forkit.seanzmc.com /join for 1.0.9+ while preserving legacy /join/ links and docs", () => {
    const serverIndexSrc = fs.readFileSync(path.resolve("server/index.ts"), "utf8");
    assert.ok(serverIndexSrc.includes("appleAppSiteAssociationComponents(publicOrigin"));
    assert.ok(serverIndexSrc.includes('res.set("Vary", "Host")'));

    const appJson = JSON.parse(fs.readFileSync(path.resolve("app.json"), "utf8"));
    assert.equal(appJson.expo.version, "1.0.9");
    assert.equal(appJson.expo.ios.version, "1.0.9");
    assert.deepEqual(appJson.expo.ios.associatedDomains, [
      "applinks:forkit-server-production.up.railway.app",
      "applinks:play.forkit.seanzmc.com",
    ]);

    const filters = appJson.expo.android.intentFilters as {
      autoVerify?: boolean;
      data?: { scheme?: string; host?: string; pathPrefix?: string; path?: string }[];
    }[];
    const legacyFilter = filters.find(
      (f) =>
        f.autoVerify &&
        f.data?.some(
          (d) =>
            d.scheme === "https" &&
            d.host === "forkit-server-production.up.railway.app" &&
            d.pathPrefix === "/join/",
        ),
    );
    const playFilter = filters.find(
      (f) =>
        f.autoVerify &&
        f.data?.some(
          (d) => d.scheme === "https" && d.host === "play.forkit.seanzmc.com" && d.path === "/join",
        ),
    );
    assert.ok(legacyFilter, "app.json must retain legacy Railway /join/ filter");
    assert.ok(playFilter, "app.json must add play.forkit.seanzmc.com /join filter");

    const archDoc = fs.readFileSync(path.resolve("docs/architecture.md"), "utf8").replace(/`/g, "");
    const releaseDoc = fs.readFileSync(path.resolve("docs/release.md"), "utf8").replace(/`/g, "");
    const envDoc = fs.readFileSync(path.resolve("docs/environment.md"), "utf8").replace(/`/g, "");
    assert.ok(archDoc.includes("1.0.9+"));
    assert.ok(archDoc.includes("builds before 1.0.9"));
    assert.ok(releaseDoc.includes("1.0.9+"));
    assert.ok(releaseDoc.includes("builds before 1.0.9"));
    assert.ok(releaseDoc.includes("forkit://join/CODE"));
    assert.ok(envDoc.includes("1.0.9+"));

    const nativeIntentBundle = esbuild.buildSync({
      entryPoints: [path.resolve("app/+native-intent.tsx")],
      bundle: true,
      platform: "node",
      format: "cjs",
      write: false,
      packages: "external",
    });
    const intentMod = {
      exports: {} as { redirectSystemPath: (arg: { path: string; initial: boolean }) => string },
    };
    new Function("module", "require", nativeIntentBundle.outputFiles[0].text)(intentMod, () => ({}));
    assert.equal(intentMod.exports.redirectSystemPath({ path: "forkit://join/abc234", initial: true }), "/swipe/ABC234");
    assert.equal(
      intentMod.exports.redirectSystemPath({
        path: "https://forkit-server-production.up.railway.app/join/abc234",
        initial: true,
      }),
      "/swipe/ABC234",
    );
    assert.equal(
      intentMod.exports.redirectSystemPath({ path: "https://play.forkit.seanzmc.com/join#abc234", initial: true }),
      "/swipe/ABC234",
    );
    assert.equal(
      intentMod.exports.redirectSystemPath({
        path: "https://forkit-server-staging.up.railway.app/join#abc234",
        initial: true,
      }),
      "/swipe/ABC234",
    );
    assert.equal(
      intentMod.exports.redirectSystemPath({ path: "https://play.forkit.seanzmc.com/join", initial: true }),
      "/",
    );
  });
});

describe("match chime registration", () => {
  const chime = "matches-chime-v3";
  const oldChime = "matches-chime-v2";
  const bell = "matches-dinner-bell";
  const high = 6;
  const token = "ExpoPushToken[registration01]";
  const stock = {
    id: "default", importance: high, sound: "default", showBadge: false, bypassDnd: false,
    enableVibrate: true, vibrationPattern: [0, 200], lockscreenVisibility: 0,
  };

  async function register(options: {
    os?: "android" | "ios"; version?: number;
    channel?: Omit<typeof stock, "sound"> & { sound: string | null };
    appSound?: boolean; hadBell?: boolean; creationFails?: boolean;
  } = {}) {
    const created: { id: string; sound: string; showBadge?: boolean; lockscreenVisibility?: number }[] = [];
    const { channel } = options;
    const push = await loadWithStubs<typeof import("../lib/push")>("lib/push.ts", {
      "react-native": { Platform: { OS: options.os ?? "android", Version: options.version ?? 35 } },
      "@react-native-async-storage/async-storage": {
        __esModule: true, default: { getItem: async () => options.hadBell ? "1" : null },
      },
      expo: {
        requireOptionalNativeModule: (name: string) =>
          name !== "ForkItMatchChannel" || options.appSound === undefined ? null
            : { usesBundledSound: async (id: string) => id === channel?.id && options.appSound },
      },
      "expo-constants": { __esModule: true, default: {} },
      "expo-notifications": {
        AndroidImportance: { HIGH: high },
        AndroidNotificationVisibility: { UNKNOWN: 0 },
        setNotificationHandler: () => {},
        getNotificationChannelAsync: async (id: string) => id === channel?.id ? channel : null,
        setNotificationChannelAsync: async (id: string, config: { sound: string }) => {
          created.push({ ...config, id });
          return options.creationFails ? null : { id };
        },
        getPermissionsAsync: async () => ({ status: "granted" }),
        getExpoPushTokenAsync: async () => ({ data: token }),
      },
      "./sounds": {},
    });
    return { registration: await push.getMatchPushRegistration(), created };
  }

  it("bundles the same match chime for push and live play and keeps the legacy bell", () => {
    const { expo } = JSON.parse(fs.readFileSync("app.json", "utf8"));
    const plugin = expo.plugins.find((p: unknown) => Array.isArray(p) && p[0] === "expo-notifications");
    assert.deepEqual(plugin[1].sounds, ["./assets/sounds/match_chime.wav", "./assets/sounds/dinner_bell.wav"]);
    for (const file of [...plugin[1].sounds, "./assets/sounds/yum_bell.wav", "./assets/sounds/nope_drop.wav"]) {
      const wav = fs.readFileSync(file);
      assert.equal(wav.toString("ascii", 0, 4), "RIFF");
      assert.equal(wav.toString("ascii", 8, 12), "WAVE");
    }
  });

  it("advertises the bundled chime on iOS and pre-channel Android without creating a channel", async () => {
    for (const options of [{ os: "ios" as const }, { version: 25 }]) {
      const { registration, created } = await register(options);
      assert.deepEqual(registration, { pushToken: token, matchChannel: "default", supportsMatchChime: true });
      assert.deepEqual(created, []);
    }
  });

  it("creates a new channel for fresh installs, stock defaults and confirmed app sounds", async () => {
    for (const channel of [undefined, stock, { ...stock, sound: "custom" }, { ...stock, id: bell, sound: "custom" },
      { ...stock, id: oldChime, sound: "custom" }]) {
      const { registration, created } = await register({ channel, appSound: true });
      assert.deepEqual(registration, { pushToken: token, matchChannel: chime, supportsMatchChime: true });
      assert.deepEqual(created.map(c => [c.id, c.sound]), [[chime, "match_chime.wav"]]);
      if (channel) {
        assert.equal(created[0].showBadge, false);
        assert.equal(created[0].lockscreenVisibility, undefined);
      }
    }
  });

  it("keeps the previous channel when it overrides Do Not Disturb", async () => {
    for (const channel of [
      { ...stock, id: bell, sound: "custom", bypassDnd: true },
      { ...stock, bypassDnd: true },
    ]) {
      const { registration, created } = await register({ channel, appSound: true });
      assert.equal(registration?.matchChannel, channel.id);
      assert.deepEqual(created, []);
    }
  });

  it("keeps user choices, unknown custom sounds and an existing chime channel", async () => {
    for (const options of [
      { channel: { ...stock, id: chime, sound: null } },
      { channel: { ...stock, id: oldChime, sound: null } },
      { channel: { ...stock, id: oldChime, sound: "custom" }, appSound: false },
      { channel: { ...stock, id: bell, sound: null } },
      { channel: { ...stock, importance: 3 } },
      { channel: { ...stock, sound: "custom" }, appSound: false },
      { channel: { ...stock, id: bell, sound: "custom" } },
      { channel: stock, hadBell: true },
    ]) {
      const { registration, created } = await register(options);
      assert.equal(registration?.matchChannel, options.channel.id);
      assert.deepEqual(created, []);
    }
  });

  it("never registers a channel that Android failed to create", async () => {
    assert.equal((await register({ creationFails: true })).registration, null);
    const result = await register({ channel: stock, creationFails: true });
    assert.equal(result.registration?.matchChannel, "default");
  });
});

describe("native swipe and match sounds", () => {
  it("keeps the audio session on between clips and replays each from the start", async () => {
    const calls: string[] = [];
    const options: unknown[] = [];
    const { playClip, prepareClips } = await loadWithStubs<typeof import("../lib/cue-player")>("lib/cue-player.ts", {
      "react-native": { AppState: { currentState: "active" } },
      "expo-audio": {
        setAudioModeAsync: async () => {},
        createAudioPlayer: (clip: number, option: unknown) => {
          options.push(option);
          const player = {
            currentTime: 0,
            seekTo: async (time: number) => { calls.push(`seek ${clip} ${time}`); player.currentTime = time; },
            play: () => { calls.push(`play ${clip}`); player.currentTime = 1; },
          };
          return player;
        },
      },
    });
    await prepareClips([1, 2]);
    await playClip(1);
    await playClip(2);
    await playClip(1);
    assert.deepEqual(calls, ["play 1", "play 2", "seek 1 0", "play 1"]);
    // A player without this switches the shared audio off when its clip ends.
    assert.deepEqual(options, [{ keepAudioSessionActive: true }, { keepAudioSessionActive: true }]);
  });
});

describe("in-app sounds and match alerts while the app is open", () => {
  const yumBell = 1, nopeDrop = 2, matchChime = 3;
  async function loadPush() {
    let handle: (n: object) => Promise<Record<string, boolean>>;
    const played: number[] = [];
    const storage = { __esModule: true, default: { getItem: async () => null, setItem: async () => {} } };
    const native = { Platform: { OS: "android" }, AppState: { currentState: "active" } };
    const sounds = await loadWithStubs<typeof import("../lib/sounds")>("lib/sounds.ts", {
      "@react-native-async-storage/async-storage": storage,
      "react-native": native,
      "./cue-player": { playClip: async (clip: number) => { played.push(clip); }, prepareClips: async () => {} },
      "../assets/sounds/yum_bell.wav": yumBell,
      "../assets/sounds/nope_drop.wav": nopeDrop,
      "../assets/sounds/match_chime.wav": matchChime,
      react: { useSyncExternalStore: () => false },
    });
    const push = await loadWithStubs<typeof import("../lib/push")>("lib/push.ts", {
      "@react-native-async-storage/async-storage": storage,
      "expo-constants": { __esModule: true, default: {} },
      "react-native": native,
      expo: { requireOptionalNativeModule: () => null },
      "expo-notifications": {
        setNotificationHandler: (h: { handleNotification: typeof handle }) => { handle = h.handleNotification; },
      },
      "./sounds": sounds,
    });
    const mod = { ...push, ...sounds };
    const alert = async (data: object) => {
      const result = await handle({ request: { content: { data } } });
      assert.equal(result.shouldShowBanner, result.shouldShowList);
      assert.equal(result.shouldSetBadge, false);
      return [result.shouldShowBanner, result.shouldPlaySound];
    };
    return { mod, alert, played };
  }

  it("plays the approved Pass, Yum and live match cues and respects mute", async () => {
    const { mod, played } = await loadPush();
    mod.playCue("pass");
    mod.playCue("like");
    mod.ringForMatch("FORKAA");
    assert.deepEqual(played, [nopeDrop, yumBell, matchChime]);
    mod.setSoundsMuted(true);
    mod.playCue("pass");
    mod.playCue("like");
    mod.ringForMatch("FORKBB");
    assert.deepEqual(played, [nopeDrop, yumBell, matchChime]);
  });

  it("shows one audible alert unless the match is already on screen", async () => {
    const { mod, alert, played } = await loadPush();
    const stop = mod.watchLiveRoom("ROOMAA");
    assert.deepEqual(await alert({ type: "match", code: "ROOMAA" }), [false, false]);
    assert.deepEqual(played, [matchChime], "the live room rings in the app");
    mod.ringForMatch("ROOMAA");
    assert.equal(played.length, 1);

    assert.deepEqual(await alert({ type: "match", code: "ROOMBB" }), [true, true]);
    mod.ringForMatch("ROOMBB");
    assert.equal(played.length, 1, "the alert already rang for this match");

    // Home, or a room still reconnecting.
    stop();
    assert.deepEqual(await alert({ type: "match", code: "ROOMCC" }), [true, true]);

    // The socket brought the result first, then the person went Home.
    mod.ringForMatch("ROOMDD");
    mod.markMatchShown("ROOMDD");
    assert.deepEqual(await alert({ type: "match", code: "ROOMDD" }), [false, false]);
    assert.deepEqual(played, [matchChime, matchChime]);
  });

  it("keeps the alert silent when sounds are muted and ignores anything else", async () => {
    const { mod, alert, played } = await loadPush();
    mod.setSoundsMuted(true);
    assert.deepEqual(await alert({ type: "match", code: "ROOMAA" }), [true, false]);
    assert.deepEqual(await alert({ type: "other", code: "ROOMBB" }), [false, false]);
    assert.deepEqual(await alert({ type: "match" }), [false, false]);
    assert.equal(played.length, 0);
  });

  it("does not let an old room's cleanup hide the new one", async () => {
    const { mod, alert } = await loadPush();
    const stopOld = mod.watchLiveRoom("ROOMAA");
    mod.watchLiveRoom("ROOMBB");
    stopOld();
    assert.deepEqual(await alert({ type: "match", code: "ROOMBB" }), [false, false]);
  });
});
