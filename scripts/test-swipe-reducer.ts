import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Dish } from "../lib/food-data";
import {
  applyUndo,
  applyVote,
  cardKey,
  choices,
  createPracticeDeck,
  createSwipeRoomState,
  groupCards,
  guestDeck,
  matchReview,
  recipeSource,
  reduceSwipeRoom,
  remainingCards,
  takePendingVoteSave,
  type DeckState,
} from "../lib/swipe-deck-reducer";
import type { SessionState } from "../lib/websocket";

function makeDish(overrides: Partial<Dish> & { id: string; name: string; restaurant: string }): Dish {
  return {
    cuisine: "American",
    description: "Test dish",
    image: "",
    price: "$$",
    ...overrides,
  };
}

function makeSession(overrides: Partial<SessionState> = {}): SessionState {
  return {
    code: "ABC123",
    hostId: "u1",
    status: "swiping",
    mode: "dine-out",
    deck: "places",
    round: 1,
    members: [
      { id: "u1", name: "Crispy Taco", swiped: 0 },
      { id: "u2", name: "Warm Pretzel", swiped: 0 },
    ],
    ...overrides,
  };
}

const p1d1 = makeDish({ id: "p1-d1", name: "Burger", restaurant: "Grill House", placeId: "p1", mode: "dine-out" });
const p1d2 = makeDish({ id: "p1-d2", name: "Steak", restaurant: "Grill House", placeId: "p1", mode: "dine-out" });
const p2d1 = makeDish({ id: "p2-d1", name: "Pad Thai", restaurant: "Thai Kitchen", placeId: "p2", mode: "dine-out" });
const p3d1 = makeDish({ id: "p3-d1", name: "Ramen", restaurant: "Noodle Bar", placeId: "p3", mode: "dine-out" });

const c1 = makeDish({ id: "c1", name: "Pasta", restaurant: "Home Kitchen", mode: "cook-in" });
const c2 = makeDish({ id: "c2", name: "Tacos", restaurant: "Home Kitchen", mode: "cook-in" });

it("labels the recipes in the deck independently of votes and shortlist order", () => {
  const personal = { ...c2, notes: { ingredients: ["Beans"], steps: ["Heat"] } };
  assert.equal(recipeSource([c1, c2]), "ForkIt recipes");
  assert.equal(recipeSource([personal]), "Personal recipes");
  assert.equal(recipeSource([personal, c1]), "Mixed recipes");
  const deck: DeckState = {
    mode: "cook-in", dishes: [c1, personal], shortlist: true, history: [], shared: true, round: 1, dishIndex: 0,
  };
  const voted = applyVote(deck, "like", c1);
  assert.ok(voted);
  assert.equal(recipeSource(voted.dishes), "Mixed recipes");
  assert.equal(voted.dishes.length, 2);
});

it("clears personal content instead of creating a guest-owned deck on expiry", () => {
  const dish = { ...c1, notes: { ingredients: ["Private"], steps: [] } };
  const before = createSwipeRoomState({ ...guestDeck("ABC123"), dishes: [dish], history: [{ dish, vote: "like" }] });
  const { state } = reduceSwipeRoom(before, { type: "ws_message", message: { type: "error", message: "Session not found" } });
  assert.equal(state.lost, true);
  assert.equal(state.pendingSave, false);
  assert.doesNotMatch(JSON.stringify(state), /Private/);
});

describe("reduceSwipeRoom: joined, game_started, new_round, round_loading", () => {
  it("populates guest state on fresh join, clears lost/loadingRound, sets pendingSave, and ignores mismatched codes", () => {
    const initial = {
      ...createSwipeRoomState(guestDeck("ABC123")),
      lost: true,
      loadingRound: true,
    };

    const ignored = reduceSwipeRoom(initial, {
      type: "ws_message",
      message: {
        type: "joined",
        session: makeSession({ code: "OTHER9" }),
        dishes: [p1d1],
        isHost: false,
      },
    });
    assert.equal(ignored.changed, false);
    assert.equal(ignored.state, initial);

    const joined = reduceSwipeRoom(initial, {
      type: "ws_message",
      message: {
        type: "joined",
        session: makeSession({ code: "ABC123", round: 1 }),
        dishes: [p1d1, p1d2, p2d1],
        isHost: true,
      },
    });
    assert.equal(joined.changed, true);
    assert.equal(joined.state.lost, false);
    assert.equal(joined.state.loadingRound, false);
    assert.equal(joined.state.pendingSave, true);
    assert.equal(joined.state.deck.dishes.length, 3);
    assert.equal(joined.state.deck.shared, true);
    assert.equal(joined.effects.clearOutgoing, undefined);
  });

  it("drops prior-round votes on cold reconnect when server is on a newer round", () => {
    const initial = createSwipeRoomState(guestDeck("ABC123"));
    const joined = reduceSwipeRoom(initial, {
      type: "ws_message",
      message: {
        type: "joined",
        session: makeSession({ code: "ABC123", round: 2 }),
        dishes: [p1d1, p2d1],
        isHost: false,
      },
      sent: { round: 1, swipes: { "p1-d1": "like", "p2-d1": "pass" } },
    });

    assert.equal(joined.changed, true);
    assert.equal(joined.state.deck.round, 2);
    assert.equal(joined.state.deck.dishIndex, 0);
    assert.deepEqual(joined.state.deck.history, []);
    assert.equal(joined.state.pendingSave, true);
    assert.equal(joined.effects.clearOutgoing, true);
  });

  it("restores matching-round votes on cold reconnect and drops unknown dish IDs", () => {
    const initial = createSwipeRoomState(guestDeck("ABC123"));
    const joined = reduceSwipeRoom(initial, {
      type: "ws_message",
      message: {
        type: "joined",
        session: makeSession({ code: "ABC123", round: 2 }),
        dishes: [p1d1, p2d1],
        isHost: false,
      },
      sent: { round: 2, swipes: { "p1-d1": "like", "removed-dish": "pass" } },
    });

    assert.equal(joined.state.deck.round, 2);
    assert.deepEqual(joined.state.deck.history, [{ dish: p1d1, vote: "like" }]);
    assert.equal(joined.state.pendingSave, true);
    assert.equal(joined.effects.clearOutgoing, true);
  });

  it("preserves history and dishIndex on warm reconnect in the same round without clearing outgoing", () => {
    const baseDeck: DeckState = {
      mode: "dine-out",
      code: "ABC123",
      shared: true,
      round: 2,
      dishIndex: 1,
      dishes: [p1d1, p1d2, p2d1],
      history: [{ dish: p1d2, vote: "like" }],
      session: makeSession({ code: "ABC123", round: 2 }),
    };
    const updatedP1d2 = { ...p1d2, description: "Refreshed" };
    const reconnected = reduceSwipeRoom(createSwipeRoomState(baseDeck), {
      type: "ws_message",
      message: {
        type: "joined",
        session: makeSession({ code: "ABC123", round: 2 }),
        dishes: [updatedP1d2, p2d1],
        isHost: true,
      },
    });

    assert.equal(reconnected.state.deck.dishIndex, 1);
    assert.deepEqual(reconnected.state.deck.history, [{ dish: updatedP1d2, vote: "like" }]);
    assert.equal(reconnected.effects.clearOutgoing, undefined);
  });

  it("resets history and dishIndex on warm reconnect when the server advanced the round", () => {
    const baseDeck: DeckState = {
      mode: "dine-out",
      code: "ABC123",
      shared: true,
      round: 1,
      dishIndex: 1,
      dishes: [p1d1, p1d2],
      history: [{ dish: p1d1, vote: "like" }],
      session: makeSession({ code: "ABC123", round: 1 }),
    };
    const reconnected = reduceSwipeRoom(createSwipeRoomState(baseDeck), {
      type: "ws_message",
      message: {
        type: "joined",
        session: makeSession({ code: "ABC123", round: 2 }),
        dishes: [p2d1, p3d1],
        isHost: true,
      },
    });

    assert.equal(reconnected.state.deck.round, 2);
    assert.equal(reconnected.state.deck.dishIndex, 0);
    assert.deepEqual(reconnected.state.deck.history, []);
    assert.equal(reconnected.effects.clearOutgoing, true);
  });

  it("rejects votes in a legacy lobby until game_started arrives, and defaults omitted round to 1", () => {
    const lobbyJoined = reduceSwipeRoom(createSwipeRoomState(guestDeck("ABC123")), {
      type: "ws_message",
      message: {
        type: "joined",
        session: makeSession({ code: "ABC123", status: "lobby", round: undefined }),
        dishes: [p1d1, p2d1],
        isHost: false,
      },
    });
    assert.equal(lobbyJoined.state.deck.round, 1);

    const lobbyVote = reduceSwipeRoom(lobbyJoined.state, {
      type: "vote",
      direction: "like",
      dish: p1d1,
    });
    assert.equal(lobbyVote.changed, false);

    const started = reduceSwipeRoom(lobbyJoined.state, {
      type: "ws_message",
      message: {
        type: "game_started",
        session: makeSession({ code: "ABC123", status: "swiping", round: undefined }),
        dishes: [p1d1, p2d1],
      },
    });
    assert.equal(started.changed, true);
    assert.equal(started.state.deck.session?.status, "swiping");

    const afterStartVote = reduceSwipeRoom(started.state, {
      type: "vote",
      direction: "like",
      dish: p1d1,
    });
    assert.equal(afterStartVote.changed, true);
    assert.equal(afterStartVote.state.deck.history.length, 1);
  });

  it("blocks vote and undo during round_loading until new_round clears it", () => {
    const startDeck: DeckState = {
      mode: "dine-out",
      code: "ABC123",
      shared: true,
      round: 1,
      dishIndex: 0,
      dishes: [p1d1, p2d1],
      history: [{ dish: p1d1, vote: "like" }],
      session: makeSession({ code: "ABC123", round: 1 }),
    };

    const loading = reduceSwipeRoom(createSwipeRoomState(startDeck), {
      type: "ws_message",
      message: { type: "round_loading" },
    });
    assert.equal(loading.changed, true);
    assert.equal(loading.state.loadingRound, true);

    assert.equal(
      reduceSwipeRoom(loading.state, { type: "vote", direction: "pass", dish: p2d1 }).changed,
      false
    );
    assert.equal(reduceSwipeRoom(loading.state, { type: "undo" }).changed, false);

    const nextRound = reduceSwipeRoom(loading.state, {
      type: "ws_message",
      message: {
        type: "new_round",
        session: makeSession({ code: "ABC123", round: 2 }),
        dishes: [p3d1],
      },
    });
    assert.equal(nextRound.changed, true);
    assert.equal(nextRound.state.loadingRound, false);
    assert.equal(nextRound.state.deck.round, 2);
    assert.deepEqual(nextRound.state.deck.history, []);
    assert.equal(nextRound.state.pendingSave, true);
    assert.equal(nextRound.effects.clearOutgoing, true);
  });
});

describe("reduceSwipeRoom: member_joined, member_left, swipe_update", () => {
  it("flips shared to true once multiple members join and preserves it after member_left", () => {
    const soloSession = makeSession({ members: [{ id: "u1", name: "Crispy Taco", swiped: 0 }] });
    const start = createSwipeRoomState({
      mode: "dine-out",
      code: "ABC123",
      shared: false,
      round: 1,
      dishIndex: 0,
      dishes: [p1d1],
      history: [],
      session: soloSession,
    });

    const joined = reduceSwipeRoom(start, {
      type: "ws_message",
      message: { type: "member_joined", session: makeSession() },
    });
    assert.equal(joined.state.deck.shared, true);
    assert.equal(joined.state.deck.session?.members.length, 2);

    const left = reduceSwipeRoom(joined.state, {
      type: "ws_message",
      message: { type: "member_left", memberId: "u2", session: soloSession },
    });
    assert.equal(left.state.deck.shared, true);
    assert.equal(left.state.deck.session?.members.length, 1);
  });

  it("handles modern and legacy swipe_update messages and ignores without a session", () => {
    const noSession = createSwipeRoomState(guestDeck("ABC123"));
    assert.equal(
      reduceSwipeRoom(noSession, {
        type: "ws_message",
        message: { type: "swipe_update", memberId: "u2", swiped: 3 },
      }).changed,
      false
    );

    const withSession = createSwipeRoomState({
      mode: "dine-out",
      code: "ABC123",
      shared: true,
      round: 1,
      dishIndex: 0,
      dishes: [p1d1],
      history: [],
      session: makeSession(),
    });

    const modern = reduceSwipeRoom(withSession, {
      type: "ws_message",
      message: { type: "swipe_update", memberId: "u2", swiped: 4 },
    });
    assert.equal(modern.state.deck.session?.members[1].swiped, 4);

    const legacyLike = reduceSwipeRoom(withSession, {
      type: "ws_message",
      message: { type: "swipe_update", memberId: "u2", vote: "like" },
    });
    assert.equal(legacyLike.state.deck.session?.members[1].swiped, 1);

    const legacyUndoClamp = reduceSwipeRoom(withSession, {
      type: "ws_message",
      message: { type: "swipe_update", memberId: "u2", vote: "undo" },
    });
    assert.equal(legacyUndoClamp.state.deck.session?.members[1].swiped, 0);
  });
});

describe("vote & undo transitions", () => {
  it("groups dine-out places, resets dishIndex on vote, and restores exact dishIndex on undo", () => {
    const state = createSwipeRoomState({
      mode: "dine-out",
      code: "ABC123",
      shared: true,
      round: 1,
      dishIndex: 1,
      dishes: [p1d1, p1d2, p2d1],
      history: [],
      session: makeSession({ deck: "places" }),
    });

    const voted = reduceSwipeRoom(state, {
      type: "vote",
      direction: "like",
      dish: p1d2,
      expectedCode: "ABC123",
      expectedRound: 1,
    });
    assert.equal(voted.changed, true);
    assert.equal(voted.state.deck.dishIndex, 0);
    assert.equal(remainingCards(voted.state.deck).length, 1);
    assert.equal(remainingCards(voted.state.deck)[0][0].id, "p2-d1");

    const undone = reduceSwipeRoom(voted.state, { type: "undo" });
    assert.equal(undone.changed, true);
    assert.equal(undone.effects.undone?.dish.id, "p1-d2");
    assert.equal(undone.state.deck.dishIndex, 1);
    assert.equal(undone.state.deck.history.length, 0);
  });

  it("votes one dish per card in dine-out dishes mode, leaving sibling dishes remaining", () => {
    const state = createSwipeRoomState({
      mode: "dine-out",
      code: "ABC123",
      shared: true,
      round: 1,
      dishIndex: 0,
      dishes: [p1d1, p1d2, p2d1],
      history: [],
      session: makeSession({ deck: "dishes" }),
    });
    assert.equal(groupCards(state.deck.dishes, true).length, 3);
    assert.equal(cardKey(p1d1, true), "p1-d1");

    const voted = reduceSwipeRoom(state, {
      type: "vote",
      direction: "pass",
      dish: p1d1,
    });
    assert.equal(voted.changed, true);
    assert.equal(remainingCards(voted.state.deck).length, 2);
    assert.equal(remainingCards(voted.state.deck)[0][0].id, "p1-d2");
  });

  it("rejects duplicate cardKey votes, non-top dish votes, stale expectedCode/expectedRound, and empty undo", () => {
    const state = createSwipeRoomState({
      mode: "dine-out",
      code: "ABC123",
      shared: true,
      round: 1,
      dishIndex: 0,
      dishes: [p1d1, p1d2, p2d1],
      history: [],
      session: makeSession({ deck: "places" }),
    });

    assert.equal(reduceSwipeRoom(state, { type: "undo" }).changed, false);
    assert.equal(reduceSwipeRoom(state, { type: "vote", direction: "like", dish: p2d1 }).changed, false);
    assert.equal(
      reduceSwipeRoom(state, { type: "vote", direction: "like", dish: p1d1, expectedCode: "OTHER9" }).changed,
      false
    );
    assert.equal(
      reduceSwipeRoom(state, { type: "vote", direction: "like", dish: p1d1, expectedRound: 2 }).changed,
      false
    );

    const voted = reduceSwipeRoom(state, { type: "vote", direction: "like", dish: p1d1 });
    assert.equal(applyVote(voted.state.deck, "pass", p1d2), null);
  });
});

describe("reconnect during tutorial", () => {
  it("keeps practice votes isolated while live room transitions and match events update cleanly", () => {
    let liveState = createSwipeRoomState({
      mode: "cook-in",
      code: "COOK11",
      shared: true,
      round: 1,
      dishIndex: 0,
      dishes: [c1, c2],
      history: [],
      session: makeSession({ code: "COOK11", mode: "cook-in", deck: undefined }),
    });

    const practiceStart = createPracticeDeck(liveState.deck, () => liveState.deck);
    const afterPracticeVote = applyVote(practiceStart, "like", c1);
    assert.ok(afterPracticeVote);
    assert.deepEqual(choices(liveState.deck), { round: 1, swipes: {} });

    const afterPracticeUndo = applyUndo(afterPracticeVote);
    assert.ok(afterPracticeUndo);
    assert.equal(afterPracticeUndo.deck.history.length, 0);

    // Live room receives member_joined, new_round, and match while tutorial is active
    liveState = reduceSwipeRoom(liveState, {
      type: "ws_message",
      message: {
        type: "member_joined",
        session: makeSession({ code: "COOK11", mode: "cook-in", deck: undefined }),
      },
    }).state;
    const newRound = reduceSwipeRoom(liveState, {
      type: "ws_message",
      message: {
        type: "new_round",
        session: makeSession({ code: "COOK11", mode: "cook-in", deck: undefined, round: 2 }),
        dishes: [c2, c1],
      },
    });
    liveState = newRound.state;
    assert.equal(liveState.deck.round, 2);
    assert.deepEqual(choices(liveState.deck), { round: 2, swipes: {} });

    const matched = reduceSwipeRoom(liveState, {
      type: "ws_message",
      message: {
        type: "match",
        session: makeSession({ code: "COOK11", mode: "cook-in", status: "matched", round: 2 }),
        dish: c2,
      },
    });
    assert.equal(matched.effects.clearSharePending, true);
    assert.equal(matched.effects.match?.dish.id, "c2");
  });
});

describe("N6: early votes before userId resolves and match review guard", () => {
  it("defers persistence while userId is empty, flushes once resolved, and stays idempotent", () => {
    let state = reduceSwipeRoom(createSwipeRoomState(guestDeck("ABC123")), {
      type: "ws_message",
      message: {
        type: "joined",
        session: makeSession({ code: "ABC123", round: 1 }),
        dishes: [p1d1, p2d1],
        isHost: true,
      },
    }).state;

    // Initial joined sets pendingSave, and userId is still empty
    const earlyCheck = takePendingVoteSave(state, "");
    assert.equal(earlyCheck.save, null);
    assert.equal(earlyCheck.state.pendingSave, true);

    state = reduceSwipeRoom(state, { type: "vote", direction: "like", dish: p1d1 }).state;
    state = reduceSwipeRoom(state, { type: "undo" }).state;
    state = reduceSwipeRoom(state, { type: "vote", direction: "pass", dish: p1d1 }).state;
    assert.equal(state.pendingSave, true);

    const beforeResolve = takePendingVoteSave(state, "");
    assert.equal(beforeResolve.save, null);
    assert.equal(beforeResolve.state.pendingSave, true);

    const flushed = takePendingVoteSave(state, "u1");
    assert.deepEqual(flushed.save, {
      code: "ABC123",
      userId: "u1",
      round: 1,
      history: [{ dish: p1d1, vote: "pass" }],
    });
    assert.equal(flushed.state.pendingSave, false);

    const secondFlush = takePendingVoteSave(flushed.state, "u1");
    assert.equal(secondFlush.save, null);
    assert.equal(secondFlush.state, flushed.state);
  });

  it("keeps a saved group size with its local deck until the server takes over", () => {
    const local = createSwipeRoomState({
      mode: "cook-in", dishes: [c1, c2], history: [], dishIndex: 0, shared: false, round: 1,
    });
    const planned = reduceSwipeRoom(local, { type: "plan_group", count: 4 }).state;
    const voted = reduceSwipeRoom(planned, { type: "vote", direction: "like", dish: c1 }).state;
    assert.equal(voted.deck.plannedCount, 4);
    assert.equal(reduceSwipeRoom(voted, { type: "plan_group", count: null }).state.deck.plannedCount, undefined);

    // New solo picks keep the plan until the host chooses Automatic.
    const switchTo = (from: typeof voted, deck: typeof local.deck) =>
      reduceSwipeRoom(from, { type: "switch_deck", deck }).state;
    const picks = switchTo(voted, { ...local.deck, dishes: [c2], shortlist: true });
    assert.equal(picks.deck.plannedCount, 4);
    assert.deepEqual(picks.deck.dishes, [c2]);
    assert.equal(switchTo(switchTo(picks, local.deck), local.deck).deck.plannedCount, 4);
    const automatic = reduceSwipeRoom(voted, { type: "plan_group", count: null }).state;
    assert.equal(switchTo(automatic, local.deck).deck.plannedCount, undefined);
    // Dine Out has no plan of its own, and returning restores the saved Cook In deck.
    const dine = switchTo(voted, { ...local.deck, mode: "dine-out", dishes: [p1d1] });
    assert.equal(dine.deck.plannedCount, undefined);
    assert.equal(switchTo(dine, local.deck).deck.plannedCount, undefined);
    assert.equal(switchTo(dine, voted.deck).deck.plannedCount, 4);

    const session = makeSession({ mode: "cook-in", expectedCount: 4 });
    const shared = reduceSwipeRoom(voted, {
      type: "share_room", room: { code: session.code, dishes: [c1, c2], session },
    }).state;
    assert.equal(shared.deck.plannedCount, undefined);
    assert.equal(shared.deck.session?.expectedCount, 4);
    assert.equal(reduceSwipeRoom(shared, { type: "plan_group", count: 2 }).changed, false);
    assert.equal(switchTo(shared, local.deck).deck.plannedCount, undefined, "a room's plan stays with that room");
  });

  it("replays the latest solo shortlist votes in the new room's first round", () => {
    const local = createSwipeRoomState({
      mode: "cook-in", dishes: [c2, c1], history: [{ dish: c2, vote: "like" }],
      dishIndex: 0, shared: false, shortlist: true, round: 3,
    });
    const session = makeSession({ mode: "cook-in", shortlist: true, round: 1 });
    const room = { code: session.code, dishes: local.deck.dishes, session };
    const shared = reduceSwipeRoom(local, { type: "share_room", room }).state;
    const sent = choices(shared.deck);
    assert.deepEqual(sent, { round: 1, swipes: { c2: "like" } });
    assert.equal(takePendingVoteSave(shared, "u1").save?.round, 1);
    const joined = reduceSwipeRoom(shared, {
      type: "ws_message", message: { type: "joined", session, dishes: room.dishes, isHost: true }, sent,
    }).state;
    assert.deepEqual(joined.deck.history, local.deck.history);
    assert.deepEqual(remainingCards(joined.deck), [[c1]]);
  });

  it("preserves local Cook In votes across share_room until userId resolves", () => {
    const localCook = createSwipeRoomState({
      mode: "cook-in",
      dishes: [c1, c2],
      history: [],
      dishIndex: 0,
      shared: false,
      round: 1,
    });

    const afterLocalVote = reduceSwipeRoom(localCook, { type: "vote", direction: "like", dish: c1 });
    assert.equal(afterLocalVote.state.pendingSave, false);
    assert.equal(takePendingVoteSave(afterLocalVote.state, "u1").save, null);

    const shared = reduceSwipeRoom(afterLocalVote.state, {
      type: "share_room",
      room: {
        code: "COOK22",
        dishes: [c1, c2],
        session: makeSession({ code: "COOK22", mode: "cook-in", deck: undefined }),
      },
    });
    assert.equal(shared.state.pendingSave, true);
    assert.equal(takePendingVoteSave(shared.state, "").save, null);

    const flushed = takePendingVoteSave(shared.state, "u1");
    assert.deepEqual(flushed.save, {
      code: "COOK22",
      userId: "u1",
      round: 1,
      history: [{ dish: c1, vote: "like" }],
    });
    assert.equal(flushed.state.pendingSave, false);
  });

  it("does not clobber stored AsyncStorage votes when userId resolves on guestDeck before joined", () => {
    const guest = createSwipeRoomState(guestDeck("ABC123"));
    assert.equal(guest.pendingSave, false);
    const result = takePendingVoteSave(guest, "u1");
    assert.equal(result.save, null);
    assert.equal(result.state, guest);
  });

  it("shows swipe history only for an identified voter with a loaded deck", () => {
    const deck: DeckState = {
      mode: "cook-in",
      code: "COOK22",
      shared: true,
      round: 1,
      dishIndex: 0,
      dishes: [c1, c2],
      history: [{ dish: c1, vote: "like" }],
    };
    assert.equal(matchReview(deck, ""), undefined);
    assert.equal(matchReview({ ...deck, dishes: [] }, "u1"), undefined);
    assert.equal(matchReview({ ...deck, code: undefined }, "u1"), undefined);
    assert.equal(matchReview(deck, "u1"), deck.history);
  });
});

describe("reduceSwipeRoom: error handling", () => {
  it("handles Session not found for cook-in with dishes", () => {
    const cookState = createSwipeRoomState({
      mode: "cook-in",
      code: "COOK11",
      shared: true,
      round: 1,
      dishIndex: 0,
      dishes: [c1],
      history: [{ dish: c1, vote: "like" }],
      session: makeSession({ code: "COOK11", mode: "cook-in", deck: undefined }),
    });
    const res = reduceSwipeRoom(cookState, {
      type: "ws_message",
      message: { type: "error", message: "Session not found" },
    });
    assert.equal(res.state.deck.code, undefined);
    assert.equal(res.state.deck.shared, false);
    assert.equal(res.state.deck.session, undefined);
    assert.equal(res.state.lost, false);
    assert.equal(res.state.pendingSave, false);
    assert.equal(
      res.state.notice,
      "This room has ended. Your swipes are here, and you can invite again."
    );
    assert.equal(res.effects.clearSharePending, true);
  });

  it("handles Session not found for dine-out with dishes", () => {
    const session = makeSession({ code: "ABC123" });
    const dineState = createSwipeRoomState({
      mode: "dine-out",
      code: "ABC123",
      shared: true,
      round: 1,
      dishIndex: 0,
      dishes: [p1d1],
      history: [{ dish: p1d1, vote: "like" }],
      session,
    });
    const res = reduceSwipeRoom(dineState, {
      type: "ws_message",
      message: { type: "error", message: "Session not found" },
    });
    assert.equal(res.state.deck.code, undefined);
    assert.equal(res.state.deck.shared, false);
    assert.equal(res.state.deck.session, session);
    assert.equal(res.state.lost, true);
    assert.equal(res.state.pendingSave, false);
    assert.equal(
      res.state.notice,
      "This room has ended. Your swipes are here. Refresh nearby places to invite again."
    );
    assert.equal(res.effects.clearSharePending, true);
  });

  it("handles Session not found with empty dishes and other room errors", () => {
    const emptyGuest = createSwipeRoomState(guestDeck("ABC123"));
    const ended = reduceSwipeRoom(emptyGuest, {
      type: "ws_message",
      message: { type: "error", message: "Session not found" },
    });
    assert.equal(ended.state.lost, true);
    assert.equal(ended.state.notice, "This room has ended.");
    assert.equal(ended.effects.clearSharePending, true);

    const other = reduceSwipeRoom(
      { ...emptyGuest, loadingRound: true },
      {
        type: "ws_message",
        message: { type: "error", message: "This room is full" },
      }
    );
    assert.equal(other.state.lost, true);
    assert.equal(other.state.loadingRound, false);
    assert.equal(other.state.notice, "This room is full");
    assert.equal(other.effects.clearSharePending, true);
  });
});

it("treats throttling as a pause, not a lost room", () => {
  const throttled = "Too many failed attempts. Please wait a moment and try again.";
  const session = makeSession();
  const before = createSwipeRoomState({
    mode: "dine-out", code: "ABC123", shared: true, round: 1, dishIndex: 0, session,
    dishes: [p1d1, p2d1], history: [{ dish: p1d1, vote: "like" }],
  });
  // The server closes the socket for these now. An older server still sends them.
  const error = (message: string) =>
    reduceSwipeRoom(before, { type: "ws_message", message: { type: "error", message } });

  assert.equal(error("Too many messages").changed, false);
  const paused = error(throttled).state;
  assert.equal(paused.lost, false);
  assert.equal(paused.notice, throttled);
  assert.equal(paused.deck, before.deck);

  const back = reduceSwipeRoom(paused, {
    type: "ws_message",
    message: { type: "joined", session, dishes: [p1d1, p2d1], isHost: true },
  }).state;
  assert.equal(back.notice, "");
  assert.deepEqual(choices(back.deck).swipes, { "p1-d1": "like" });
  assert.equal(error("This room is full").state.lost, true);
});
