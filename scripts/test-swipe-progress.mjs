import assert from "node:assert/strict";
import { createHash, randomBytes, randomInt, randomUUID } from "node:crypto";
import { on, once } from "node:events";
import WebSocket from "ws";

// Uses isolated local rooms. Sample restaurants avoid external lookups.
const origin = "http://127.0.0.1:" + (process.env.PORT || "5055");
const signal = AbortSignal.timeout(15000);
const sockets = [];

async function join(code, name, options = {}) {
  const ws = new WebSocket(origin.replace("http:", "ws:") + "/ws");
  sockets.push(ws);
  const messages = on(ws, "message", { signal });
  const send = (message) => ws.send(JSON.stringify(message));
  async function next(type, accept = () => true) {
    while (true) {
      const { value, done } = await messages.next();
      assert.ok(!done, "Socket closed before " + type);
      const message = JSON.parse(value[0]);
      if (message.session) {
        for (const member of message.session.members) {
          assert.deepEqual(Object.keys(member).sort(), ["away", "id", "name", "swiped"]);
        }
      }
      if (message.type === type && accept(message)) return message;
      // Joins and departures can precede the action we are checking.
      assert.ok(["member_joined", "member_left"].includes(message.type), "Unexpected " + message.type);
    }
  }
  await once(ws, "open", { signal });
  const id = options.userId ?? randomUUID();
  const payload = { type: "join", code, userId: id, ...options };
  if (name !== undefined) payload.name = name;
  send(payload);
  return { id, send, next, ws, joined: await next("joined") };
}

async function expectCount(peer, memberId, swiped) {
  assert.deepEqual(await peer.next("swipe_update"), { type: "swipe_update", memberId, swiped });
}

function snapshotCount(message, memberId) {
  return message.session.members.find((member) => member.id === memberId)?.swiped;
}

let rooms = 0;
async function instantRoom(body) {
  // Each group has its own address, as real ones do. From one address these
  // checks together would pass the server's room creation limit.
  const response = await fetch(origin + "/api/sessions", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-forwarded-for": `203.0.113.${++rooms}, 198.51.100.1` },
    body: JSON.stringify({ swipeFirst: true, ...body }), signal,
  });
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.session.status, "swiping");
  assert.equal(typeof result.inviteOrigin, "string");
  return result;
}

async function checkInviteAfterSwiping() {
  const { code, dishes } = await instantRoom({ mode: "cook-in", recipeOrder: ["r3", "r1", "r2"] });
  assert.deepEqual(dishes.slice(0, 3).map(dish => dish.id), ["r3", "r1", "r2"]);
  if (process.env.CHECK_BROWSER_GUEST) {
    const fragmentInvite = await fetch(origin + "/join", { signal });
    assert.equal(fragmentInvite.status, 200);
    assert.equal(fragmentInvite.headers.get("referrer-policy"), "no-referrer");
    assert.equal(fragmentInvite.headers.get("cache-control"), "no-store");
    const fragmentHtml = await fragmentInvite.text();
    assert.ok(fragmentHtml.includes('id="browser"'));
    assert.ok(fragmentHtml.includes('href="/swipe"'));
    assert.ok(fragmentHtml.includes("/api/sessions/lookup"));
    assert.ok(!fragmentHtml.includes(code));
    const preview = fragmentHtml.match(/property="og:image" content="(https?:\/\/[^"]+)"/);
    assert.ok(preview, "The invite link preview needs a full image address");
    const image = await fetch(origin + new URL(preview[1]).pathname, { method: "HEAD", signal });
    assert.equal(image.status, 200);
    assert.equal(image.headers.get("content-type"), "image/jpeg");

    const invitation = await fetch(origin + "/join/" + code, { signal });
    const html = await invitation.text();
    assert.ok(html.includes("forkit://join/" + code));
    assert.ok(html.match(/<meta [^>]*>/g).every(tag => !tag.includes(code) && !tag.includes("PLACEHOLDER")));
    assert.ok(html.includes('href="/swipe"'));
    const browser = await fetch(origin + "/swipe", { signal });
    assert.equal(browser.status, 200);
    assert.equal(browser.headers.get("referrer-policy"), "no-referrer");
    assert.equal(browser.headers.get("cache-control"), "no-store");
    const entry = await browser.text();
    for (const route of ["/?room=1", "/?room=" + code, "/swipe/" + code, "/session/" + code, "/match"]) {
      const reload = await fetch(origin + route, { signal, redirect: "error" });
      assert.equal(reload.status, 200);
      assert.equal(await reload.text(), entry);
    }
    assert.equal((await fetch(origin + "/favicon.ico", { method: "HEAD", signal })).status, 200);
    const assets = [...entry.matchAll(/<script src="(\/_expo\/[^"]+)"/g)];
    assert.ok(assets.length);
    for (const [, asset] of assets) assert.equal((await fetch(origin + asset, { method: "HEAD" })).status, 200);
    assert.equal((await fetch(origin + "/join/invalid-code", { signal })).status, 400);
  }
  const lookupRes = await fetch(origin + "/api/sessions/lookup", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code }),
    signal,
  });
  assert.equal(lookupRes.status, 200);
  assert.equal(lookupRes.headers.get("cache-control"), "no-store");
  assert.deepEqual(await lookupRes.json(), { code, status: "swiping", mode: "cook-in" });
  const badLookup = await fetch(origin + "/api/sessions/lookup", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code: "bad!" }),
    signal,
  });
  assert.equal(badLookup.status, 400);
  const host = await join(code, "Host", { swipes: { r3: "pass", r1: "like" }, round: 1 });
  assert.equal(typeof host.joined.inviteOrigin, "string");
  assert.equal(snapshotCount(host.joined, host.id), 2);
  host.send({ type: "swipe", dishId: "r2", vote: "like" });
  host.send({ type: "ping" });
  await host.next("pong");
  const friend = await join(code, "Friend");
  assert.equal(friend.joined.session.status, "swiping");
  assert.equal(snapshotCount(friend.joined, host.id), 3);
  assert.deepEqual(friend.joined.dishes, dishes);
  friend.send({ type: "swipe", dishId: "r1", vote: "pass" });
  await expectCount(host, friend.id, 1);
  friend.send({ type: "leave" });
  assert.equal((await host.next("member_left")).session.status, "swiping");
  const other = await join(code, "Another friend");
  other.send({ type: "swipe", dishId: "r1", vote: "like" });
  await expectCount(host, other.id, 1);
  const liveMatch = await host.next("match");
  assert.equal(liveMatch.dish.id, "r1");
  assert.ok(!liveMatch.replayed);
  host.send({ type: "join", code, userId: host.id, name: "Host" });
  assert.equal((await host.next("match")).replayed, true);
}

async function checkRestaurantMajority() {
  const { code, dishes } = await instantRoom({ mode: "dine-out", meal: "dinner", deck: "dishes" });
  const samePlace = dishes.filter(d => d.restaurant === "The Grill House");
  assert.ok(samePlace.length >= 2);
  const host = await join(code, "Host");
  for (const dish of samePlace) host.send({ type: "swipe", dishId: dish.id, vote: "like" });
  host.send({ type: "ping" });
  await host.next("pong");
  const second = await join(code, "Second");
  const third = await join(code, "Third");
  await join(code, "Fourth");
  second.send({ type: "swipe", dishId: samePlace[1].id, vote: "like" });
  await expectCount(host, second.id, 1);
  const state = await (await fetch(origin + "/api/sessions/" + code, { signal })).json();
  assert.deepEqual(Object.keys(state).sort(), ["code", "mode", "status"]);
  assert.equal(state.status, "swiping"); // Two out of four is still a tie.
  third.send({ type: "swipe", dishId: samePlace[0].id, vote: "like" });
  await expectCount(host, third.id, 1);
  assert.equal((await host.next("match")).dish.restaurant, samePlace[0].restaurant);
  const matchedState = await (await fetch(origin + "/api/sessions/" + code, { signal })).json();
  assert.deepEqual(Object.keys(matchedState).sort(), ["code", "matchedDish", "mode", "status"]);
  assert.equal(matchedState.status, "matched");
}

async function checkRecipeSelection() {
  const mine = { id: "my_" + "a".repeat(32), name: "Private meal",
    notes: { ingredients: ["Private ingredient"], steps: ["Private method"] } };
  const body = { mode: "cook-in", recipeSelection: [mine, "r2", "r3"] };
  const invalid = await fetch(origin + "/api/sessions", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...body, swipeFirst: true }), signal,
  });
  assert.equal(invalid.status, 400);
  const share = { ...body, sharePersonalRecipes: true, recipeTerms: "1", recipePublisher: randomBytes(32).toString("hex") };
  function publish(changes) {
    return fetch(origin + "/api/sessions", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...share, swipeFirst: true, ...changes }), signal,
    });
  }
  assert.equal((await publish({ recipeTerms: null })).status, 400);
  assert.equal((await publish({ recipePublisher: null })).status, 400);
  const health = await (await fetch(origin + "/api/health")).json();
  if (!health.recipeModeration) {
    assert.equal((await publish({})).status, 503);
    assert.ok(!process.env.RECIPE_MODERATION_DB, "Configured moderation store failed to start");
    console.log("No private store configured. Checked that personal sharing is disabled.");
    return;
  }
  const flagged = await publish({ recipeSelection: [{ ...mine, name: "Send nudes" }] });
  assert.equal(flagged.status, 422);
  assert.match((await flagged.json()).error, /Check the name of “Send nudes”/);
  const { code, dishes, session } = await instantRoom(share);
  assert.equal(session.shortlist, true);
  assert.deepEqual(dishes.map(d => d.id), [mine.id, "r2", "r3"]);
  const outsider = new WebSocket(origin.replace("http:", "ws:") + "/ws");
  sockets.push(outsider);
  await once(outsider, "open", { signal });
  async function rejected(options) {
    const pending = once(outsider, "message", { signal });
    outsider.send(JSON.stringify({ type: "join", code, userId: randomUUID(), ...options }));
    const [data] = await pending;
    const reply = JSON.parse(data);
    assert.equal(reply.type, "error");
    assert.ok(!String(data).includes("Private"));
    return reply.message;
  }
  assert.match(await rejected({}), /Update ForkIt/);
  assert.match(await rejected({ supportsPersonalRecipes: true, reconnectToken: randomUUID() }), /Update ForkIt/);
  assert.match(await rejected({ supportsRecipeSafety: true }), /Update ForkIt/);
  const credentials = { supportsRecipeSafety: true, recipeBlocks: [], reconnectToken: randomUUID() };
  assert.match(await rejected({ ...credentials, supportsRecipeSafety: false }), /Update ForkIt/);
  const host = await join(code, "Host", credentials);
  const token = randomUUID();
  const friend = await join(code, "Guest", { ...credentials, reconnectToken: token });
  assert.ok(!JSON.stringify(friend.joined).includes(share.recipePublisher));
  assert.ok(!("recipeAuthor" in friend.joined.session));
  assert.deepEqual(friend.joined.dishes, dishes);
  function safety(changes) {
    return fetch(origin + "/api/sessions/recipe-safety", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code, userId: friend.id, reconnectToken: token, dishId: mine.id,
        action: "report", reason: "Spam or other misuse", ...changes }), signal,
    });
  }
  assert.equal((await safety({ reconnectToken: randomUUID() })).status, 403);
  assert.equal((await safety({ code: "not a code" })).status, 400);
  assert.equal((await safety({ code: undefined })).status, 400);
  assert.equal((await safety({ dishId: "r2" })).status, 400);
  assert.equal((await safety({ reason: "untrusted text" })).status, 400);
  assert.equal((await safety({})).status, 200);
  const { blockKey } = await (await safety({ action: "block" })).json();
  const recipeBlocks = [createHash("sha256").update(code + ":" + blockKey).digest("hex")];
  assert.match(await rejected({ ...credentials, recipeBlocks }), /blocked/);

  // A final round without the personal recipe still guards the room, because
  // the next round brings that recipe back.
  const splitVotes = async (deck, round) => {
    for (const [member, other, liked] of [[host, friend, "r2"], [friend, host, "r3"]]) {
      for (const [i, dish] of deck.entries()) {
        member.send({ type: "swipe", dishId: dish.id, vote: dish.id === liked ? "like" : "pass", round });
        await expectCount(other, member.id, i + 1);
      }
    }
  };
  await splitVotes(dishes, 1);
  friend.send({ type: "new_round", final: true });
  const final = await host.next("new_round");
  await friend.next("new_round");
  assert.deepEqual(final.dishes.map(d => d.id).sort(), ["r2", "r3"]);
  assert.match(await rejected({}), /Update ForkIt/);
  assert.match(await rejected({ ...credentials, recipeBlocks }), /blocked/);
  assert.equal((await safety({})).status, 200);
  await splitVotes(final.dishes, 2);
  host.send({ type: "new_round" });
  for (const member of [host, friend]) {
    await member.next("round_loading");
    assert.ok((await member.next("new_round")).dishes.some(d => d.id === mine.id));
  }

  const like = { type: "swipe", dishId: mine.id, vote: "like", round: 3 };
  host.send(like);
  await expectCount(friend, host.id, 1);
  friend.send(like);
  await expectCount(host, friend.id, 1);
  const result = await host.next("match");
  assert.deepEqual(result.dish.notes, mine.notes);
  assert.ok(!JSON.stringify(result.session).includes("Private"));
  const summary = await (await fetch(origin + "/api/sessions/lookup", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code }),
    signal,
  })).json();
  assert.deepEqual(summary, { code, status: "matched", mode: "cook-in" });
  const legacySummary = await (await fetch(origin + "/api/sessions/" + code, { signal })).json();
  assert.deepEqual(legacySummary, summary);
  assert.match(await rejected({ ...credentials, userId: host.id, reconnectToken: randomUUID() }), /ended/);
  assert.match(await rejected(credentials), /ended/);
  host.send({ type: "join", code, userId: host.id, ...credentials });
  assert.deepEqual((await host.next("match")).dish.notes, mine.notes);
  assert.match(await rejected({ ...credentials, userId: host.id, recipeBlocks }), /blocked/);
  assert.equal((await safety({})).status, 200);
  await fetch(origin + "/api/sessions/" + code + "/leave", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ userId: friend.id, reconnectToken: token }), signal,
  });
  assert.equal((await safety({})).status, 403);
  for (const ws of [outsider, host.ws, friend.ws]) ws.close();
}

async function checkPlannedGroup() {
  const { code, dishes } = await instantRoom({ mode: "cook-in", expectedCount: 4 });
  const token = randomUUID();
  const host = await join(code, "Host", { reconnectToken: token });
  const peer = await join(code, "Guest");
  const vote = { type: "swipe", dishId: dishes[0].id, vote: "like" };
  host.send(vote);
  await expectCount(peer, host.id, 1);
  peer.send(vote);
  await expectCount(host, peer.id, 1);
  const smaller = { type: "set_group_size", expectedCount: 3, round: 1 };
  peer.send(smaller); // A guest cannot reduce the threshold.
  host.send({ ...smaller, expectedCount: 26 });
  host.send({ ...smaller, round: 0 });
  host.ws.close();
  const away = (await peer.next("member_left")).session;
  assert.equal(away.hostId, host.id);
  assert.equal(away.expectedCount, 4);
  assert.equal(away.status, "swiping");
  const returning = await join(code, "Host", { userId: host.id, reconnectToken: token });
  const third = await join(code, "Third");
  const fourth = await join(code, "Fourth");
  assert.equal(fourth.joined.session.status, "swiping");
  third.send(vote);
  await expectCount(returning, third.id, 1);
  const result = await returning.next("match");
  assert.equal(result.dish.id, vote.dishId);
  returning.send({ ...smaller, expectedCount: 9 });
  returning.send({ type: "join", userId: host.id, code, reconnectToken: token });
  assert.equal((await returning.next("match")).session.expectedCount, 4);
  for (const member of [returning, peer, third, fourth]) member.ws.close();

  const other = await instantRoom({ mode: "cook-in", expectedCount: 4 });
  const first = await join(other.code, "First");
  const second = await join(other.code, "Second");
  const last = await join(other.code, "Last");
  first.send({ type: "leave" });
  const state = (await second.next("member_left")).session;
  assert.equal(state.expectedCount, 4);
  assert.equal(state.hostId, second.id);
  const otherVote = { type: "swipe", dishId: other.dishes[0].id, vote: "like" };
  second.send(otherVote);
  await expectCount(last, second.id, 1);
  last.send(otherVote);
  await expectCount(second, last.id, 1);
  second.send(smaller);
  assert.equal((await second.next("match")).session.expectedCount, 3);
  for (const member of [first, second, last]) member.ws.close();
}

async function checkGatheringGroup() {
  const { code, dishes, session } = await instantRoom({ mode: "cook-in" });
  assert.equal(session.gathering, false);
  const options = { supportsSwipeCounts: true, supportsGathering: true };
  const host = await join(code, "Host", options);
  host.send({ type: "set_gathering", gathering: "yes" }); // Ignored.
  host.send({ type: "set_gathering", gathering: true });
  assert.equal((await host.next("member_joined")).session.gathering, true);
  const second = await join(code, "Second", options);
  const vote = { type: "swipe", dishId: dishes[0].id, vote: "like" };
  host.send(vote);
  await expectCount(second, host.id, 1);
  second.send(vote);
  await expectCount(host, second.id, 1);
  // Both like it, but the room only learns that a match is waiting.
  const held = (await host.next("member_joined")).session;
  assert.equal(held.matchReady, true);
  assert.equal(held.status, "swiping");
  assert.equal(held.matchedDish, undefined);

  // Friends still get in, and more of them than anyone planned for.
  const late = [];
  for (const name of ["Third", "Fourth", "Fifth"]) late.push(await join(code, name, options));
  assert.equal(late[2].joined.session.members.length, 5);
  assert.equal(late[2].joined.session.matchReady, false);
  late[0].send(vote);
  for (const member of [second, late[1], late[2]]) await expectCount(member, late[0].id, 1);
  // Someone other than the host says everyone is here.
  late[2].send({ type: "set_gathering", gathering: false });
  for (const member of [second, ...late]) {
    assert.equal((await member.next("match")).dish.id, dishes[0].id);
  }
  for (const member of [host, second, ...late]) member.ws.close();

  // An exact size that not everyone turned up for no longer traps the room.
  const planned = await instantRoom({ mode: "cook-in", expectedCount: 6 });
  const first = await join(planned.code, "First", options);
  const other = await join(planned.code, "Other", options);
  const plannedVote = { type: "swipe", dishId: planned.dishes[0].id, vote: "like" };
  first.send(plannedVote);
  await expectCount(other, first.id, 1);
  other.send(plannedVote);
  await expectCount(first, other.id, 1);
  other.send({ type: "set_gathering", gathering: false });
  assert.equal((await first.next("match")).session.expectedCount, null);
  for (const member of [first, other]) member.ws.close();
}

async function checkFinalRound() {
  const { code, dishes } = await instantRoom({ mode: "cook-in" });
  const host = await join(code, "Host", { supportsSwipeCounts: true });
  const peer = await join(code, "Peer", { supportsSwipeCounts: true });
  const finish = async (deck, round, hostLike, peerLike) => {
    const swipes = (liked) => Object.fromEntries(deck.map((dish) => [dish.id, dish.id === liked ? "like" : "pass"]));
    for (const [member, liked] of [[host, hostLike], [peer, peerLike]]) {
      member.send({ type: "join", code, userId: member.id, supportsSwipeCounts: true, round, swipes: swipes(liked) });
      await member.next("joined");
    }
    const done = ({ session }) => session.members.every((m) => m.swiped === deck.length);
    return (await host.next("member_joined", done)).session;
  };
  const [first, second] = dishes;
  assert.equal((await finish(dishes, 1, first.id, second.id)).finalReady, true);
  peer.send({ type: "new_round", final: true });
  const final = await host.next("new_round");
  await peer.next("new_round");
  assert.equal(final.session.finalRound, true);
  assert.equal(final.session.round, 2);
  assert.deepEqual(final.dishes.map((dish) => dish.id).sort(), [first.id, second.id].sort());

  // Still no match. There is no second final round, and the whole deck returns.
  assert.equal((await finish(final.dishes, 2, first.id, second.id)).finalReady, false);
  host.send({ type: "new_round", final: true });
  host.send({ type: "new_round" });
  await host.next("round_loading");
  const next = await host.next("new_round");
  assert.equal(next.session.round, 3);
  assert.equal(next.session.finalRound, false);
  assert.equal(next.dishes.length, dishes.length);
  for (const member of [host, peer]) member.ws.close();
}

async function checkRoundWithoutAwayMember() {
  const { code, dishes } = await instantRoom({ mode: "cook-in" });
  const host = await join(code, "Host", { supportsSwipeCounts: true });
  const peer = await join(code, "Peer", { supportsSwipeCounts: true });
  const gone = await join(code, "Gone", { supportsSwipeCounts: true });
  const swipes = Object.fromEntries(dishes.map((dish) => [dish.id, "pass"]));
  host.send({ type: "join", code, userId: host.id, supportsSwipeCounts: true, round: 1, swipes });
  await host.next("joined");
  peer.send({ type: "join", code, userId: peer.id, supportsSwipeCounts: true, round: 1, swipes });
  await peer.next("joined");
  gone.ws.close();
  const away = (await host.next("member_left")).session.members.find((m) => m.id === gone.id);
  assert.equal(away.away, true);
  host.send({ type: "new_round" });
  await peer.next("round_loading");
  assert.equal((await peer.next("new_round")).session.round, 2);
  for (const member of [host, peer]) member.ws.close();
}

async function checkOversizedPayloadContained() {
  const abuser = new WebSocket(origin.replace("http:", "ws:") + "/ws");
  sockets.push(abuser);
  await once(abuser, "open", { signal });
  const closed = once(abuser, "close", { signal });
  abuser.send(JSON.stringify({ type: "ping", pad: "x".repeat(20 * 1024) }));
  const [closeCode] = await closed;
  assert.equal(closeCode, 1009);

  // Server must still be alive and serving normal sockets afterwards.
  const healthy = new WebSocket(origin.replace("http:", "ws:") + "/ws");
  sockets.push(healthy);
  await once(healthy, "open", { signal });
  const reply = once(healthy, "message", { signal });
  healthy.send(JSON.stringify({ type: "ping" }));
  const [raw] = await reply;
  assert.deepEqual(JSON.parse(String(raw)), { type: "pong" });
}

async function checkProtectedReconnect() {
  const { code, dishes } = await instantRoom({ mode: "cook-in" });
  const token = "secret-reconnect-token-1234567890";
  const victim = await join(code, "Victim", {
    supportsSwipeCounts: true,
    reconnectToken: token,
  });
  const peer = await join(code, "Peer", {
    supportsSwipeCounts: true,
    reconnectToken: "peer-reconnect-token-0987654321",
  });
  // Reconnect tokens must never appear in public room snapshots.
  assert.equal(JSON.stringify(peer.joined.session).includes(token), false);

  victim.send({ type: "swipe", dishId: dishes[0].id, vote: "like" });
  await expectCount(peer, victim.id, 1);

  // Impersonator knowing the room code + victim's public memberId cannot
  // hijack the slot without a token or with a wrong token.
  for (const attempt of [{}, { reconnectToken: "wrong-reconnect-token-0000000000" }]) {
    const attacker = new WebSocket(origin.replace("http:", "ws:") + "/ws");
    sockets.push(attacker);
    await once(attacker, "open", { signal });
    const reply = once(attacker, "message", { signal });
    attacker.send(JSON.stringify({ type: "join", code, userId: victim.id, name: "Attacker", ...attempt }));
    const [raw] = await reply;
    assert.deepEqual(JSON.parse(String(raw)), {
      type: "error",
      message: "Unable to rejoin as this member",
    });
    attacker.terminate();
  }

  // Victim disconnects, then reclaims its slot and votes using its private token.
  victim.ws.close();
  await peer.next("member_left");
  const reclaimed = await join(code, "Victim", {
    userId: victim.id,
    reconnectToken: token,
    supportsSwipeCounts: true,
    swipes: { [dishes[0].id]: "like" },
  });
  assert.equal(snapshotCount(reclaimed.joined, victim.id), 1);
  assert.equal(snapshotCount(await peer.next("member_joined"), victim.id), 1);

  // Matching after legitimate reconnect proves victim's vote still counts.
  peer.send({ type: "swipe", dishId: dishes[0].id, vote: "like" });
  await expectCount(reclaimed, peer.id, 1);
  assert.equal((await reclaimed.next("match")).dish.id, dishes[0].id);
}

async function checkPresetAliases() {
  const { code } = await instantRoom({ mode: "cook-in" });
  const memberName = (message, memberId) =>
    message.session.members.find((m) => m.id === memberId)?.name;

  // Legacy clients sending free text (or profanity) and 1.0.8+ clients omitting
  // name all receive distinct server-assigned preset aliases (never "Guest").
  const client1Token = "preset-alias-token-1234567890";
  const client1 = await join(code, "Alice", { reconnectToken: client1Token });
  const client2 = await join(code, "fuck");
  const client3 = await join(code, undefined);

  const alias1 = memberName(client1.joined, client1.id);
  const alias2 = memberName(client2.joined, client2.id);
  const alias3 = memberName(client3.joined, client3.id);
  for (const [alias, rejected] of [
    [alias1, "Alice"],
    [alias2, "fuck"],
    [alias3, ""],
  ]) {
    assert.ok(alias && alias.length > 0);
    assert.notEqual(alias, "Guest");
    if (rejected) assert.notEqual(alias, rejected);
  }
  assert.equal(new Set([alias1, alias2, alias3]).size, 3);

  // Reconnecting with a different legacy free-text name keeps the assigned alias.
  const rejoined1 = await join(code, "Bob", { userId: client1.id, reconnectToken: client1Token });
  assert.equal(memberName(rejoined1.joined, client1.id), alias1);

  // Legacy set_name does not change the displayed alias.
  rejoined1.send({ type: "set_name", name: "Carol" });
  const afterSetName = await rejoined1.next("member_joined");
  assert.equal(memberName(afterSetName, client1.id), alias1);

  // Drain prior join broadcasts on client2 before testing reroll_alias.
  client2.send({ type: "ping" });
  await client2.next("pong");

  // reroll_alias assigns a new alias distinct from peers and broadcasts it.
  rejoined1.send({ type: "reroll_alias" });
  const [reroll1, reroll2] = await Promise.all([
    rejoined1.next("member_joined"),
    client2.next("member_joined"),
  ]);
  const updatedAlias1 = memberName(reroll1, client1.id);
  assert.ok(updatedAlias1 && updatedAlias1 !== alias1);
  assert.notEqual(updatedAlias1, "Guest");
  assert.equal(memberName(reroll2, client1.id), updatedAlias1);
  assert.equal(new Set([updatedAlias1, alias2, alias3]).size, 3);
}

async function checkSeatAndReconnectHardening() {
  const { code: code1 } = await instantRoom({ mode: "cook-in" });
  const { code: code2 } = await instantRoom({ mode: "cook-in" });

  // #13: Legacy tokenless seats cannot be replaced from a second socket.
  const legacy = await join(code1, "Legacy");
  for (const attempt of [{}, { reconnectToken: "forged-token-000000000000" }]) {
    const attacker = new WebSocket(origin.replace("http:", "ws:") + "/ws");
    sockets.push(attacker);
    await once(attacker, "open", { signal });
    const reply = once(attacker, "message", { signal });
    attacker.send(JSON.stringify({ type: "join", code: code1, userId: legacy.id, ...attempt }));
    const [raw] = await reply;
    assert.deepEqual(JSON.parse(String(raw)), {
      type: "error",
      message: "Unable to rejoin as this member",
    });
    attacker.terminate();
  }

  // #15: One active seat per socket (idempotent same-seat rejoin allowed;
  // second userId or second room rejected until explicit leave).
  const seatToken = "single-seat-token-1234567890";
  const peer = await join(code1, "SeatHolder", { reconnectToken: seatToken });

  // Same (code, userId) on same socket succeeds idempotently.
  peer.send({ type: "join", code: code1, userId: peer.id, reconnectToken: seatToken });
  const idempotent = await peer.next("joined");
  assert.equal(idempotent.session.code, code1);

  // Second userId in same room is rejected.
  peer.send({ type: "join", code: code1, userId: randomUUID(), reconnectToken: "other-token-1234567890" });
  assert.deepEqual(await peer.next("error"), {
    type: "error",
    message: "Already joined another seat on this connection",
  });

  // Second room on same socket is rejected before leave.
  peer.send({ type: "join", code: code2, userId: peer.id, reconnectToken: seatToken });
  assert.deepEqual(await peer.next("error"), {
    type: "error",
    message: "Already joined another seat on this connection",
  });

  // Explicit leave clears socket binding so it can join another room.
  peer.send({ type: "leave" });
  peer.send({ type: "join", code: code2, userId: peer.id, reconnectToken: seatToken });
  const moved = await peer.next("joined");
  assert.equal(moved.session.code, code2);
}

async function checkMessageFloodReconnects() {
  const { code } = await instantRoom({ mode: "cook-in" });
  const reconnectToken = "flooding-member-token-1234567890";
  const member = await join(code, "Flooder", { reconnectToken });
  const closed = once(member.ws, "close", { signal });
  for (let i = 0; i < 70; i++) member.send({ type: "ping" });
  // No error message: 1.0.8 and earlier treat one as the end of the room.
  for (let i = 0; i < 59; i++) await member.next("pong");
  const [closeCode, reason] = await closed;
  assert.deepEqual([closeCode, String(reason)], [1013, "Too many messages"]);
  await join(code, "Flooder", { userId: member.id, reconnectToken });
}

async function checkFailedLookupRateLimit() {
  const { code: sharedCode } = await instantRoom({ mode: "cook-in" });
  const seatToken = "same-network-member-token-1234567890";
  const seated = await join(sharedCode, "Seated", { reconnectToken: seatToken });
  const syntheticClientIp = `198.51.100.${randomInt(2, 254)}`;
  const headers = {
    "x-forwarded-for": `${syntheticClientIp}, 198.51.100.1`,
    "content-type": "application/json",
  };
  for (let i = 0; i < 7; i++) {
    const getRes = await fetch(origin + "/api/sessions/ZZZZZZ", { headers, signal });
    assert.equal(getRes.status, 404);

    const postLookupRes = await fetch(origin + "/api/sessions/lookup", {
      method: "POST",
      headers,
      body: JSON.stringify({ code: "ZZZZZZ" }),
      signal,
    });
    assert.equal(postLookupRes.status, 404);

    const postLeaveRes = await fetch(origin + "/api/sessions/leave", {
      method: "POST",
      headers,
      body: JSON.stringify({ code: "ZZZZZZ", userId: "u1", reconnectToken: "valid-token-1234567890" }),
      signal,
    });
    assert.equal(postLeaveRes.status, 404);
  }

  // Test fixed-path POST /api/sessions/leave against a live session with a fresh IP (idempotent + auth check).
  const { code: leaveCode } = await instantRoom({ mode: "cook-in" });
  const leaveTok = "leave-body-token-1234567890";
  await join(leaveCode, "Keeper");
  const leaver = await join(leaveCode, "Leaver", { reconnectToken: leaveTok });
  const freshHeaders = { "content-type": "application/json" };
  assert.equal((await fetch(origin + "/api/sessions/leave", {
    method: "POST",
    headers: freshHeaders,
    body: JSON.stringify({ code: "bad!", userId: leaver.id, reconnectToken: leaveTok }),
    signal,
  })).status, 400);
  assert.equal((await fetch(origin + "/api/sessions/leave", {
    method: "POST",
    headers: freshHeaders,
    body: JSON.stringify({ code: leaveCode, userId: leaver.id, reconnectToken: "wrong-token-1234567890" }),
    signal,
  })).status, 403);
  assert.equal((await fetch(origin + "/api/sessions/leave", {
    method: "POST",
    headers: freshHeaders,
    body: JSON.stringify({ code: leaveCode, userId: leaver.id, reconnectToken: leaveTok }),
    signal,
  })).status, 200);
  assert.equal((await fetch(origin + "/api/sessions/leave", {
    method: "POST",
    headers: freshHeaders,
    body: JSON.stringify({ code: leaveCode, userId: leaver.id, reconnectToken: leaveTok }),
    signal,
  })).status, 200);

  const ws = new WebSocket(origin.replace("http:", "ws:") + "/ws", {
    headers: { "x-forwarded-for": headers["x-forwarded-for"] },
  });
  sockets.push(ws);
  await once(ws, "open", { signal });
  const messages = on(ws, "message", { signal });
  for (let i = 0; i < 9; i++) {
    ws.send(JSON.stringify({ type: "join", code: "ZZZZZZ", userId: "u1" }));
    const { value } = await messages.next();
    assert.deepEqual(JSON.parse(String(value[0])), {
      type: "error",
      message: "Session not found",
    });
  }

  // 31st failed lookup is blocked across both HTTP (legacy + fixed-path) and WS for this forwarded IP.
  const blockedGet = await fetch(origin + "/api/sessions/ZZZZZZ", { headers, signal });
  assert.equal(blockedGet.status, 429);
  const blockedPost = await fetch(origin + "/api/sessions/lookup", {
    method: "POST",
    headers,
    body: JSON.stringify({ code: "ZZZZZZ" }),
    signal,
  });
  assert.equal(blockedPost.status, 429);
  const blockedLeave = await fetch(origin + "/api/sessions/leave", {
    method: "POST",
    headers,
    body: JSON.stringify({ code: "ZZZZZZ", userId: "u1", reconnectToken: "valid-token-1234567890" }),
    signal,
  });
  assert.equal(blockedLeave.status, 429);

  // Everyone else gets a close, with no error message, so installed apps retry.
  const blockedJoin = async (payload) => {
    const socket = new WebSocket(origin.replace("http:", "ws:") + "/ws", {
      headers: { "x-forwarded-for": headers["x-forwarded-for"] },
    });
    sockets.push(socket);
    const received = [];
    socket.on("message", (data) => received.push(String(data)));
    await once(socket, "open", { signal });
    const closed = once(socket, "close", { signal });
    socket.send(JSON.stringify({ type: "join", ...payload }));
    const [closeCode, reason] = await closed;
    assert.deepEqual([closeCode, String(reason)], [1013, "Too many failed attempts"]);
    assert.deepEqual(received, []);
  };
  await blockedJoin({ code: "ZZZZZZ", userId: "u1" });
  await blockedJoin({ code: sharedCode, userId: "stranger" });
  await blockedJoin({ code: sharedCode, userId: seated.id });
  await blockedJoin({ code: sharedCode, userId: seated.id, reconnectToken: "wrong-token-1234567890" });

  // A member on the same network can still return to their seat and leave it.
  const back = once(ws, "message", { signal });
  ws.send(JSON.stringify({ type: "join", code: sharedCode, userId: seated.id, reconnectToken: seatToken }));
  assert.equal(JSON.parse(String((await back)[0])).type, "joined");
  const leaveFrom = async (reconnectToken) => (await fetch(origin + "/api/sessions/leave", {
    method: "POST",
    headers,
    body: JSON.stringify({ code: sharedCode, userId: seated.id, reconnectToken }),
    signal,
  })).status;
  assert.equal(await leaveFrom("wrong-token-1234567890"), 429);
  assert.equal(await leaveFrom(seatToken), 200);

  // Other IPs remain unaffected.
  const healthy = await fetch(origin + "/api/health", { signal });
  assert.equal(healthy.status, 200);
}

async function checkProductionOriginPolicy() {
  // The Expo Go QR page is for development only.
  assert.equal((await fetch(origin + "/preview", { signal })).status, 404);

  const prodOrigin = "https://forkit-server-production.up.railway.app";

  const deniedCors = await fetch(origin + "/api/health", {
    headers: { Origin: "http://localhost:8081" },
    signal,
  });
  assert.equal(deniedCors.status, 200);
  assert.equal(deniedCors.headers.get("access-control-allow-origin"), null);

  const allowedCors = await fetch(origin + "/api/health", {
    headers: { Origin: prodOrigin },
    signal,
  });
  assert.equal(allowedCors.status, 200);
  assert.equal(allowedCors.headers.get("access-control-allow-origin"), prodOrigin);

  for (const badOrigin of ["http://localhost:8081", "https://evil.example", "null"]) {
    const ws = new WebSocket(origin.replace("http:", "ws:") + "/ws", { origin: badOrigin });
    ws.on("error", () => {});
    const [req, res] = await once(ws, "unexpected-response", { signal });
    assert.equal(res.statusCode, 403);
    res.resume();
    req.destroy();
  }

  const okWs = new WebSocket(origin.replace("http:", "ws:") + "/ws", { origin: prodOrigin });
  sockets.push(okWs);
  await once(okWs, "open", { signal });
  okWs.terminate();
}

try {
  await checkOversizedPayloadContained();
  await checkPresetAliases();
  await checkProtectedReconnect();
  await checkSeatAndReconnectHardening();
  await checkMessageFloodReconnects();
  await checkFailedLookupRateLimit();
  await checkProductionOriginPolicy();
  await checkInviteAfterSwiping();
  await checkRestaurantMajority();
  await checkPlannedGroup();
  await checkGatheringGroup();
  await checkRoundWithoutAwayMember();
  await checkFinalRound();
  await checkRecipeSelection();
  const response = await fetch(origin + "/api/sessions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mode: "cook-in" }),
    signal,
  });
  assert.ok(response.ok);
  const { code } = await response.json();
  const hostToken = "main-host-reconnect-token-1234";
  const host = await join(code, "Host", { supportsSwipeCounts: true, reconnectToken: hostToken });
  const peer = await join(code, "Peer", { supportsSwipeCounts: true });
  const build9 = await join(code, "Build 9");
  host.send({ type: "start" });
  for (const client of [host, peer, build9]) await client.next("game_started");
  const [first, second] = host.joined.dishes;

  host.send({ type: "swipe", dishId: first.id, vote: "pass" });
  for (const client of [peer, build9]) await expectCount(client, host.id, 1);
  // A retry or changing a choice on the same card leaves the count alone.
  host.send({ type: "swipe", dishId: first.id, vote: "pass" });
  host.send({ type: "swipe", dishId: first.id, vote: "like" });
  host.send({ type: "swipe", dishId: second.id, vote: "pass" });
  for (const client of [peer, build9]) await expectCount(client, host.id, 2);

  host.send({ type: "undo", dishId: second.id });
  await expectCount(peer, host.id, 1);
  // The shipped client replaces its counts from a public room snapshot.
  assert.equal(snapshotCount(await build9.next("member_joined"), host.id), 1);
  host.send({ type: "undo", dishId: second.id });
  host.ws.close();
  await peer.next("member_left");
  await build9.next("member_left");

  const rejoined = await join(code, "Host", {
    userId: host.id,
    reconnectToken: hostToken,
    supportsSwipeCounts: true,
    swipes: { [first.id]: "like", [second.id]: "pass" },
  });
  assert.equal(snapshotCount(rejoined.joined, host.id), 2);
  for (const client of [peer, build9]) {
    assert.equal(snapshotCount(await client.next("member_joined"), host.id), 2);
  }
  peer.send({ type: "swipe", dishId: first.id, vote: "like" });
  await expectCount(build9, peer.id, 1);
  const match = await build9.next("match");
  assert.equal(match.dish.id, first.id);
  assert.equal(match.session.status, "matched");
  console.log("Invite handoff, two-voter minimum, planned group and host transfer, open-ended group, round without an away member, final round, private shortlist, restaurant majority, private progress, build 9 compatibility and reconnect passed.");
} finally {
  for (const ws of sockets) ws.terminate();
}
