import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { choiceFor, selectedRecipes } from "../shared/recipe-selection";
import { matchRoute, releaseResult, resultFor } from "../lib/match-route";
import { decodeDeck, encodeDeck } from "../shared/menu-deck";
import type { Dish } from "../lib/food-data";
import {
  cardCount,
  checkForMatch,
  matchReady,
  dealDeck,
  mayVoteOn,
  mealTime,
  openAt,
  replayedSwipes,
  finalRoundDishes,
  finalRoundReady,
  FINAL_ROUND_CARDS,
  roundFinished,
  type MatchableMember,
  type MatchableSession,
} from "../server/matching";

function makeDish(overrides: Partial<Dish> & { id: string; name: string; restaurant: string }): Dish {
  return {
    cuisine: "American",
    description: "Test dish",
    image: "",
    price: "$$",
    rating: 4.5,
    ratingCount: 100,
    ...overrides,
  };
}

function makeMembers(entries: [string, Record<string, "like" | "pass">][]): Map<string, MatchableMember> {
  return new Map(entries.map(([id, swipes]) => [id, { id, swipes }]));
}

describe("exact recipe selection", () => {
  const mine = { id: "my_" + "a".repeat(32), name: "Station chili", servings: "6",
    notes: { ingredients: ["2 cups beans"], steps: ["Simmer."] } };
  it("copies only the selected recipes, preserves canonical IDs and keeps results out of routes", () => {
    const local = structuredClone(mine);
    const deck = selectedRecipes(["r2", local, "r1"], true)!;
    assert.deepEqual(deck.map(choiceFor), ["r2", mine, "r1"]);
    local.notes.steps[0] = "Edited later";
    assert.equal(deck[1].notes!.steps[0], "Simmer.");
    assert.equal(deck[1].image, "");
    const route = matchRoute({ code: "FORKIT", dish: deck[1] });
    assert.equal(route.pathname, "/match");
    assert.equal("params" in route, false);
    assert.equal(resultFor("FORKIT")?.dish.name, mine.name);
    assert.equal(resultFor()?.dish.name, mine.name);
    assert.equal(resultFor("SECOND"), undefined);
    assert.equal(matchRoute({ code: "FORKIT" }).pathname, "/swipe/[code]");
  });
  it("hands off the review once and never clears another room’s pending result", () => {
    const [personal, builtIn] = selectedRecipes([mine, "r2"], true)!;
    const swipes = [{ dish: personal, vote: "pass" as const }];
    const route = matchRoute({ code: "FIRST1", dish: builtIn, swipes });
    assert.equal(route.pathname, "/match");
    assert.equal("params" in route, false);
    const first = resultFor("FIRST1");
    assert.equal(first?.swipes?.[0].dish.name, mine.name);
    releaseResult(first);
    assert.equal(resultFor("FIRST1"), undefined);
    matchRoute({ code: "FIRST1", dish: personal });
    releaseResult(first);
    assert.equal(resultFor("FIRST1")?.dish.name, mine.name);
    matchRoute({ code: "FIRST1" });
    assert.equal(resultFor("FIRST1"), undefined);
  });
  it("never pads or accepts invalid, unconsented, oversized or image-bearing entries", () => {
    assert.equal(selectedRecipes([mine], false), undefined);
    assert.equal(selectedRecipes(["r1"], false)?.length, 1);
    for (const choice of [[], ["r1", "r1"], ["unknown"], [mine, mine], [{ ...mine, id: "r1" }],
      [{ ...mine, name: " " }], [{ ...mine, servings: "0" }], [{ ...mine, image: "https://example.org" }],
      [{ ...mine, notes: { ingredients: [], steps: ["x".repeat(1201)] } }],
      Array.from({ length: 51 }, (_, i) => "r" + (i + 1))]) {
      assert.equal(selectedRecipes(choice, true), undefined);
    }
  });
});

describe("negotiated menu decks", () => {
  it("round trips interleaved menus, attributes and per-dish prices without changing old clients", () => {
    const a = makeDish({ id: "a", placeId: "a", restaurant: "First", name: "Tacos",
      placeAttributions: [{ provider: "Example" }], address: "1 A Road", phone: "5555555555" });
    const b = { ...a, id: "b", placeId: "b", address: "2 B Road" };
    const dishes = [a, b, { ...a, id: "a2", name: "Burrito", suggested: true },
      { ...b, id: "b2", name: "Burrito", price: "$" }];
    assert.equal(encodeDeck(dishes, false), dishes);
    const wire = encodeDeck(dishes, true);
    assert.ok(!Array.isArray(wire));
    assert.equal(wire.restaurants.length, 3);
    const json = (value: unknown) => JSON.parse(JSON.stringify(value));
    assert.deepEqual(json(decodeDeck(json(wire))), dishes);
    assert.equal(decodeDeck(dishes), dishes);
    const recipe = [{ ...a, placeId: undefined, mode: "cook-in" as const }];
    assert.equal(encodeDeck(recipe, true), recipe);
  });
});

describe("planned groups", () => {
  it("uses the larger of the plan and joined count, including before reshuffling", () => {
    const session: MatchableSession = {
      mode: "cook-in", status: "swiping", expectedCount: 4,
      dishes: [makeDish({ id: "r1", mode: "cook-in", name: "Ramen", restaurant: "Home" })],
      members: makeMembers([["a", { r1: "like" }], ["b", { r1: "like" }]]),
    };
    assert.equal(checkForMatch(session), false);
    assert.equal(roundFinished(session), false);
    for (const id of ["c", "d"]) session.members.set(id, { id, swipes: { r1: "pass" } });
    session.expectedCount = 2;
    assert.equal(checkForMatch(session), false);
    assert.equal(roundFinished(session), true);
    session.members.get("c")!.swipes.r1 = "like";
    assert.equal(checkForMatch(session), true);
    session.expectedCount = 8;
    assert.equal(checkForMatch(session), false);
    assert.equal(session.status, "matched");
  });
});

describe("final round", () => {
  const recipes = Array.from({ length: 20 }, (_, i) =>
    makeDish({ id: "r" + i, mode: "cook-in", name: "Recipe " + i, restaurant: "Home" }));
  const votes = (liked: number[]) => Object.fromEntries(
    recipes.map((r, i) => [r.id, liked.includes(i) ? "like" : "pass"])) as Record<string, "like" | "pass">;
  const room = (...members: number[][]): MatchableSession => ({
    mode: "cook-in", status: "swiping", dishes: recipes,
    members: makeMembers(members.map((liked, i) => ["m" + i, votes(liked)])),
  });
  const ids = (session: MatchableSession) => finalRoundDishes(session).map((d) => d.id).sort();

  it("deals only what someone liked, once each", () => {
    const pair = room([1, 2], [5]);
    assert.equal(checkForMatch(pair), false);
    assert.equal(finalRoundReady(pair), true);
    assert.deepEqual(ids(pair), ["r1", "r2", "r5"]);
    // Two of five isn't a majority, so the shared favorite comes back too.
    assert.deepEqual(ids(room([1, 2], [2], [7], [], [])), ["r1", "r2", "r7"]);
  });

  it("stays short and keeps the most liked cards", () => {
    const busy = room([0, 1, 2, 3, 4, 5], [6, 7, 8, 9, 10, 11], [0, 6], [], []);
    const kept = ids(busy);
    assert.equal(kept.length, FINAL_ROUND_CARDS);
    assert.ok(kept.includes("r0") && kept.includes("r6"));
  });

  it("needs a finished round, a like, company and no final round before it", () => {
    assert.equal(finalRoundReady(room([], [])), false);
    assert.equal(finalRoundReady(room([1])), false);
    const again = room([1], [2]);
    again.fullDishes = recipes;
    assert.equal(finalRoundReady(again), false);
    const unfinished = room([1], [2]);
    delete unfinished.members.get("m1")!.swipes.r9;
    assert.equal(finalRoundReady(unfinished), false);
  });

  it("keeps every dish on a liked place's card, but only the liked ones in a dish deck", () => {
    const dishes = ["a1", "a2", "b1"].map((id) => makeDish({ id, name: id, restaurant: id[0], placeId: id[0] }));
    const session: MatchableSession = {
      mode: "dine-out", status: "swiping", deck: "places", dishes,
      members: makeMembers([["x", { a2: "like", b1: "pass" }], ["y", { a1: "pass", b1: "pass" }]]),
    };
    assert.deepEqual(ids(session), ["a1", "a2"]);
    session.deck = "dishes";
    assert.deepEqual(ids(session), ["a2"]);
  });
});

describe("gathering groups", () => {
  const dish = makeDish({ id: "r1", mode: "cook-in", name: "Ramen", restaurant: "Home" });
  const room = (likes: number, passes = 0): MatchableSession => ({
    mode: "cook-in", status: "swiping", gathering: true, dishes: [dish],
    members: makeMembers([
      ...Array.from({ length: likes }, (_, i) => ["l" + i, { r1: "like" }] as [string, Record<string, "like" | "pass">]),
      ...Array.from({ length: passes }, (_, i) => ["p" + i, { r1: "pass" }] as [string, Record<string, "like" | "pass">]),
    ]),
  });

  it("holds a match for any number of people until someone says everyone is here", () => {
    for (const [likes, passes] of [[2, 0], [3, 1], [3, 2], [4, 2]]) {
      const session = room(likes, passes);
      assert.equal(matchReady(session), true);
      assert.equal(checkForMatch(session), false);
      assert.equal(session.status, "swiping");
      assert.equal(session.matchedDish, undefined);
      assert.equal(roundFinished(session), false, "a new round must not throw the match away");
      session.gathering = false;
      assert.equal(checkForMatch(session), true);
      assert.equal(session.matchedDish, dish);
    }
  });

  it("drops a waiting match when late friends take away its majority", () => {
    const session = room(2);
    assert.equal(matchReady(session), true);
    session.members.set("late1", { id: "late1", swipes: {} });
    assert.equal(matchReady(session), true);
    session.members.set("late2", { id: "late2", swipes: {} });
    assert.equal(matchReady(session), false);
  });

  it("lets those who are here start another round without members who are away", () => {
    const session = room(0, 3);
    session.members.set("away", { id: "away", swipes: {} });
    assert.equal(roundFinished(session), false);
    session.members.get("away")!.awayTimer = true;
    assert.equal(roundFinished(session), true);
    for (const member of session.members.values()) member.awayTimer = true;
    assert.equal(roundFinished(session), false, "nobody is here to ask");
  });
});

describe("checkForMatch (cook-in)", () => {
  const recipes: Dish[] = [
    makeDish({ id: "r1", name: "Ramen", restaurant: "Home Kitchen", mode: "cook-in" }),
    makeDish({ id: "r2", name: "Tacos", restaurant: "Home Kitchen", mode: "cook-in" }),
  ];

  it("never matches a solo voter", () => {
    const session: MatchableSession = {
      mode: "cook-in",
      dishes: recipes,
      members: makeMembers([["u1", { r1: "like" }]]),
      status: "swiping",
    };
    assert.equal(checkForMatch(session), false);
    assert.equal(session.status, "swiping");
  });

  it("requires strict majority in 2-, 3-, and 4-person rooms", () => {
    const twoOneLike: MatchableSession = {
      mode: "cook-in",
      dishes: recipes,
      members: makeMembers([
        ["u1", { r1: "like" }],
        ["u2", { r1: "pass" }],
      ]),
      status: "swiping",
    };
    assert.equal(checkForMatch(twoOneLike), false);

    twoOneLike.members.get("u2")!.swipes.r1 = "like";
    assert.equal(checkForMatch(twoOneLike), true);
    assert.equal(twoOneLike.status, "matched");
    assert.equal(twoOneLike.matchedDish?.id, "r1");
    assert.equal(twoOneLike.matchedRestaurant, "Ramen");

    const fourTie: MatchableSession = {
      mode: "cook-in",
      dishes: recipes,
      members: makeMembers([
        ["u1", { r2: "like" }],
        ["u2", { r2: "like" }],
        ["u3", { r2: "pass" }],
        ["u4", {}],
      ]),
      status: "swiping",
    };
    assert.equal(checkForMatch(fourTie), false);

    fourTie.members.get("u4")!.swipes.r2 = "like";
    assert.equal(checkForMatch(fourTie), true);
    assert.equal(fourTie.matchedDish?.id, "r2");

    const threeTwoLikes: MatchableSession = {
      mode: "cook-in",
      dishes: recipes,
      members: makeMembers([
        ["u1", { r1: "like" }],
        ["u2", { r1: "like" }],
        ["u3", { r1: "pass" }],
      ]),
      status: "swiping",
    };
    assert.equal(checkForMatch(threeTwoLikes), true);
  });
});

describe("checkForMatch (dine-out)", () => {
  const dishes: Dish[] = [
    makeDish({ id: "a1", name: "Burger", restaurant: "Grill House", placeId: "p1" }),
    makeDish({ id: "a2", name: "Steak", restaurant: "Grill House", placeId: "p1" }),
    makeDish({ id: "b1", name: "Pad Thai", restaurant: "Thai Kitchen", placeId: "p2" }),
  ];

  it("keeps branches separate, counts distinct members and chooses a stable dish and address", () => {
    const west = { ...dishes[0], address: "1 West St" };
    const east = { ...west, id: "e1", placeId: "east", address: "2 East St" };
    const steak = { ...dishes[1], address: west.address };
    const base: MatchableSession = {
      mode: "dine-out", deck: "dishes", status: "swiping", dishes: [west, steak, east],
      members: makeMembers([["one", { a1: "like", a2: "like" }], ["two", { e1: "like" }]]),
    };
    assert.equal(checkForMatch(base), false);
    const votes: [string, Record<string, "like">][] = [["one", { a1: "like" }], ["two", { a2: "like" }]];
    for (const order of [votes, votes.slice().reverse()]) {
      const session = { ...base, members: makeMembers(order) };
      assert.equal(checkForMatch(session), true);
      assert.equal(session.matchedDish?.id, "a1");
      assert.equal(session.matchedDish?.placeId, "p1");
      assert.equal(session.matchedDish?.address, "1 West St");
    }
  });

  it("counts one by-place card during swiping, replay and round completion", () => {
    const member = { id: "one", swipes: { a1: "like", a2: "pass" } as const };
    const session: MatchableSession = {
      mode: "dine-out", deck: "places", status: "swiping", dishes,
      members: new Map([[member.id, member]]),
    };
    assert.equal(mayVoteOn(session, { id: "one", swipes: { a1: "like" } }, "a2"), false);
    assert.deepEqual(replayedSwipes(session, member.swipes), { a1: "like" });
    assert.equal(roundFinished(session), false);
    session.deck = "dishes";
    assert.deepEqual(replayedSwipes(session, member.swipes), member.swipes);
    assert.equal(mayVoteOn(session, member, "a2"), true);
  });

  it("matches across different dishes at the same restaurant and picks the most-liked dish", () => {
    const session: MatchableSession = {
      mode: "dine-out",
      dishes,
      members: makeMembers([
        ["u1", { a1: "like", a2: "like" }],
        ["u2", { a2: "like" }],
        ["u3", { b1: "like", unknown: "like" }],
      ]),
      status: "swiping",
    };
    assert.equal(checkForMatch(session), true);
    assert.equal(session.status, "matched");
    assert.equal(session.matchedRestaurant, "Grill House");
    assert.equal(session.matchedDish?.id, "a2");
  });
});

describe("dealDeck, cardCount, and roundFinished", () => {
  const dishes: Dish[] = [
    makeDish({ id: "a1", name: "A1", restaurant: "Place A", placeId: "pa" }),
    makeDish({ id: "a2", name: "A2", restaurant: "Place A", placeId: "pa" }),
    makeDish({ id: "a3", name: "A3", restaurant: "Place A", placeId: "pa" }),
    makeDish({ id: "b1", name: "B1", restaurant: "Place B", placeId: "pb" }),
    makeDish({ id: "b2", name: "B2", restaurant: "Place B", placeId: "pb" }),
    makeDish({ id: "b3", name: "B3", restaurant: "Place B", placeId: "pb" }),
    makeDish({ id: "c1", name: "C1", restaurant: "Place C", placeId: "pc" }),
    makeDish({ id: "c2", name: "C2", restaurant: "Place C", placeId: "pc" }),
    makeDish({ id: "c3", name: "C3", restaurant: "Place C", placeId: "pc" }),
  ];

  it("keeps each restaurant's dishes adjacent in a places deck", () => {
    const dealt = dealDeck(dishes, "places");
    assert.equal(dealt.length, dishes.length);
    const seen = new Set<string>();
    let prev = "";
    for (const d of dealt) {
      if (d.placeId !== prev) {
        assert.equal(seen.has(d.placeId!), false, `Place ${d.placeId} was split across non-adjacent cards`);
        seen.add(d.placeId!);
        prev = d.placeId!;
      }
    }
  });

  it("avoids consecutive cards from the same restaurant in a spreadable dishes deck", () => {
    for (let trial = 0; trial < 20; trial++) {
      const dealt = dealDeck(dishes, "dishes");
      assert.equal(dealt.length, dishes.length);
      for (let i = 1; i < dealt.length; i++) {
        assert.notEqual(dealt[i].placeId, dealt[i - 1].placeId);
      }
    }
  });

  it("handles an unspreadable dishes deck without losing or duplicating dishes", () => {
    const skewed: Dish[] = [
      makeDish({ id: "a1", name: "A1", restaurant: "A", placeId: "pa" }),
      makeDish({ id: "a2", name: "A2", restaurant: "A", placeId: "pa" }),
      makeDish({ id: "a3", name: "A3", restaurant: "A", placeId: "pa" }),
      makeDish({ id: "a4", name: "A4", restaurant: "A", placeId: "pa" }),
      makeDish({ id: "b1", name: "B1", restaurant: "B", placeId: "pb" }),
    ];
    const dealt = dealDeck(skewed, "dishes");
    assert.deepEqual(
      dealt.map((d) => d.id).sort(),
      skewed.map((d) => d.id).sort()
    );
  });

  it("counts cards and detects round completion for place and dish decks", () => {
    assert.equal(cardCount({ deck: "places", dishes }), 3);
    assert.equal(cardCount({ deck: "dishes", dishes }), 9);

    const session: MatchableSession = {
      mode: "dine-out",
      status: "swiping",
      deck: "places",
      dishes,
      members: makeMembers([
        ["u1", { a1: "pass", b1: "pass", c1: "pass" }],
        ["u2", { a1: "pass", b1: "pass" }],
      ]),
    };
    assert.equal(roundFinished(session), false);

    session.members.get("u2")!.swipes.c1 = "pass";
    assert.equal(roundFinished(session), true);
  });
});

describe("replayedSwipes", () => {
  const dishes = [
    makeDish({ id: "d1", name: "One", restaurant: "R1" }),
    makeDish({ id: "d2", name: "Two", restaurant: "R2" }),
  ];

  it("keeps only valid votes on current dishes while swiping", () => {
    assert.deepEqual(
      replayedSwipes(
        { status: "swiping", dishes },
        { d1: "like", d2: "pass", bogus: "like", d3: "invalid" }
      ),
      { d1: "like", d2: "pass" }
    );
    assert.deepEqual(replayedSwipes({ status: "lobby", dishes }, { d1: "like" }), {});
    assert.deepEqual(replayedSwipes({ status: "swiping", dishes }, null), {});
  });
});

describe("mealTime and openAt", () => {
  it("computes mealTime inside, before, after, and past-midnight dinner windows", () => {
    assert.deepEqual(mealTime("lunch", 3, 12 * 60), { day: 3, minutes: 12 * 60 });
    assert.deepEqual(mealTime("dinner", 3, 10 * 60), { day: 3, minutes: 18 * 60 + 30 });
    assert.deepEqual(mealTime("breakfast", 6, 13 * 60), { day: 0, minutes: 8 * 60 + 30 });
    assert.deepEqual(mealTime("dinner", 4, 45), { day: 4, minutes: 45 });
  });

  it("evaluates opening hours including missing hours, 24/7, and overnight wrap-around", () => {
    assert.equal(openAt(undefined, { day: 2, minutes: 12 * 60 }), true);
    assert.equal(openAt([], { day: 2, minutes: 12 * 60 }), true);
    assert.equal(openAt([{ open: { day: 0, hour: 0, minute: 0 } }], { day: 4, minutes: 3 * 60 }), true);

    const daytime = [{ open: { day: 1, hour: 11, minute: 0 }, close: { day: 1, hour: 22, minute: 0 } }];
    assert.equal(openAt(daytime, { day: 1, minutes: 18 * 60 }), true);
    assert.equal(openAt(daytime, { day: 1, minutes: 22 * 60 }), false);
    assert.equal(openAt(daytime, { day: 2, minutes: 18 * 60 }), false);

    // Saturday 18:00 through Sunday 02:00 wraps past the end of the week.
    const lateSat = [{ open: { day: 6, hour: 18, minute: 0 }, close: { day: 0, hour: 2, minute: 0 } }];
    assert.equal(openAt(lateSat, { day: 6, minutes: 23 * 60 }), true);
    assert.equal(openAt(lateSat, { day: 0, minutes: 60 }), true);
    assert.equal(openAt(lateSat, { day: 0, minutes: 3 * 60 }), false);
  });
});
