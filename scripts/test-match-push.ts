import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { on, once } from "node:events";
import type { AddressInfo } from "node:net";
import express from "express";
import WebSocket from "ws";
import { DISHES, RECIPES } from "../lib/food-data";
import { countPushTickets, matchPushTarget, sendMatchPush } from "../server/push";
import { registerRoutes } from "../server/routes";
import { removeMember, sessions } from "../server/sessions";

type PushMessage = { to: string; sound: string; channelId: string; data: { code: string; dish?: { description: string } } };

async function checkMatchPush() {
  // No push leaves this process. A missing Android channel drops the whole
  // notification, so keep a mixed room of old, fresh and upgraded installs.
  const legacy = matchPushTarget("ExpoPushToken[oldinstall1]", undefined)!;
  const fresh = matchPushTarget("ExpoPushToken[newinstall2]", "default")!;
  const upgraded = matchPushTarget("ExpoPushToken[newinstall3]", "matches-dinner-bell")!;
  const android = matchPushTarget("ExpoPushToken[androidchime4]", "matches-chime-v3", undefined, true)!;
  const testBuild = matchPushTarget("ExpoPushToken[testbuild34]", "matches-chime-v2", undefined, true)!;
  const ios = matchPushTarget("ExpoPushToken[ioschime05]", "default", undefined, true)!;
  const invalid = matchPushTarget("ExpoPushToken[invalidflag6]", "default", undefined, "true")!;
  const unknown = matchPushTarget("ExpoPushToken[unknownchan7]", "untrusted", undefined, true)!;
  assert.equal(matchPushTarget("invalid", "default"), undefined);
  assert.deepEqual(matchPushTarget(legacy.token, "unknown"), legacy);
  const requests: PushMessage[][] = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (_url, init) => {
    const messages = JSON.parse(String(init?.body)) as PushMessage[];
    requests.push(messages);
    return Response.json({ data: messages.map(() => ({ status: "ok" })) });
  };
  try {
    await sendMatchPush([legacy, fresh, upgraded, fresh, android, testBuild, ios, invalid, unknown], "TEST01", DISHES[0]);
    assert.equal(requests.length, 1);
    assert.deepEqual(requests[0].map((m) => [m.to, m.sound, m.channelId]), [
      [legacy.token, "default", "default"],
      [fresh.token, "dinner_bell.wav", "default"],
      [upgraded.token, "dinner_bell.wav", "matches-dinner-bell"],
      [android.token, "match_chime.wav", "matches-chime-v3"],
      [testBuild.token, "match_chime.wav", "matches-chime-v2"],
      [ios.token, "match_chime.wav", "default"],
      [invalid.token, "dinner_bell.wav", "default"],
      [unknown.token, "default", "default"],
    ]);
    assert.ok(requests[0].every((m) => m.data.code === "TEST01"));
    await sendMatchPush([fresh], "TEST02", { ...DISHES[0], mode: "cook-in", name: "Private meal",
      notes: { ingredients: ["Private ingredient"], steps: ["Private method"] } });
    assert.deepEqual(requests[1][0].data, { type: "match", code: "TEST02", reopen: true });
    assert.doesNotMatch(JSON.stringify(requests[1]), /Private/);
  } finally {
    globalThis.fetch = originalFetch;
  }
}

async function checkPushTickets() {
  const ok = { status: "ok", id: "ticket" };
  const rejected = { status: "error", message: "ExpoPushToken[secretphone1] is gone", details: { error: "DeviceNotRegistered" } };
  const counts = (result: unknown) => {
    const { accepted, rejected, unknown, extra } = countPushTickets(result, 2);
    return [accepted, rejected, unknown, extra];
  };
  assert.deepEqual(counts({ data: [ok, ok] }), [2, 0, 0, 0]);
  assert.deepEqual(counts({ data: [ok, rejected] }), [1, 1, 0, 0]);
  assert.deepEqual(counts({ data: [ok] }), [1, 0, 1, 0]);
  assert.deepEqual(counts({ data: [ok, ok, ok] }), [2, 0, 0, 1]);
  assert.deepEqual(counts({ data: [null, { status: "maybe" }] }), [0, 0, 2, 0]);
  for (const result of [null, undefined, "text", [], {}, { data: null }, { data: ok }, { data: "ok" }, { errors: [null] }])
    assert.deepEqual(counts(result), [0, 0, 2, 0]);

  const originalFetch = globalThis.fetch;
  const originalWarn = console.warn;
  const targets = ["secretphone1", "secretphone2"].map((id) => matchPushTarget(`ExpoPushToken[${id}]`, "default")!);
  let sends = 0;
  const logged = async (reply: () => Response) => {
    const lines: string[] = [];
    sends = 0;
    globalThis.fetch = async () => { sends += 1; return reply(); };
    console.warn = (...args: unknown[]) => { lines.push(args.map(String).join(" ")); };
    try {
      await sendMatchPush(targets, "SECRET", DISHES[0]);
    } finally {
      globalThis.fetch = originalFetch;
      console.warn = originalWarn;
    }
    assert.equal(sends, 1, "a match push is never sent twice");
    assert.doesNotMatch(lines.join(), /secretphone|SECRET|is gone/);
    return lines;
  };
  assert.deepEqual(await logged(() => Response.json({ data: [ok, ok] })), []);
  assert.deepEqual(await logged(() => Response.json({ data: [ok, rejected] })),
    ["Match push: HTTP 200, 2 sent, 1 accepted, 1 rejected, 0 unknown (DeviceNotRegistered)"]);
  assert.deepEqual(await logged(() => Response.json({ data: [ok] })),
    ["Match push: HTTP 200, 2 sent, 1 accepted, 0 rejected, 1 unknown"]);
  assert.deepEqual(await logged(() => Response.json({ data: [ok, ok, ok] })),
    ["Match push: HTTP 200, 2 sent, 2 accepted, 0 rejected, 0 unknown, 1 extra tickets"]);
  assert.deepEqual(await logged(() => new Response("<html>")),
    ["Match push: HTTP 200, 2 sent, 0 accepted, 0 rejected, 2 unknown"]);
  assert.deepEqual(await logged(() => Response.json({ errors: [{ code: "TOO_MANY_REQUESTS", message: "ExpoPushToken[secretphone1]" }] }, { status: 429 })),
    ["Match push: HTTP 429, 2 sent, 0 accepted, 0 rejected, 2 unknown (TOO_MANY_REQUESTS)"]);
  assert.deepEqual(await logged(() => Response.json({ data: [ok, { status: "error", details: { error: "ExpoPushToken[secretphone2]" } }] })),
    ["Match push: HTTP 200, 2 sent, 1 accepted, 1 rejected, 0 unknown (unknown)"]);
  assert.deepEqual(await logged(() => { throw new DOMException("ExpoPushToken[secretphone1]", "TimeoutError"); }),
    ["Match push: no reply, 2 unknown (TimeoutError)"]);
}

async function checkLeaveAndAwayRecipients() {
  const app = express();
  app.use(express.json());
  const httpServer = await registerRoutes(app);
  await new Promise<void>((resolve) => httpServer.listen(0, "127.0.0.1", resolve));
  const { port } = httpServer.address() as AddressInfo;
  const origin = `http://127.0.0.1:${port}`;
  const signal = AbortSignal.timeout(15_000);
  const sockets: WebSocket[] = [];
  const queuedPushes: PushMessage[][] = [];
  let waitForPush: ((messages: PushMessage[]) => void) | undefined;

  const nextPush = () =>
    queuedPushes.length > 0
      ? Promise.resolve(queuedPushes.shift()!)
      : new Promise<PushMessage[]>((resolve, reject) => {
          const onAbort = () => reject(new Error("Timed out waiting for match push"));
          signal.addEventListener("abort", onAbort, { once: true });
          waitForPush = (messages) => {
            signal.removeEventListener("abort", onAbort);
            resolve(messages);
          };
        });

  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url.startsWith("https://exp.host/")) {
      const messages = JSON.parse(String(init?.body)) as PushMessage[];
      if (waitForPush) {
        const resolve = waitForPush;
        waitForPush = undefined;
        resolve(messages);
      } else {
        queuedPushes.push(messages);
      }
      return Response.json({ data: messages.map(() => ({ status: "ok" })) });
    }
    return originalFetch(input, init);
  };

  async function createRoom() {
    const res = await originalFetch(`${origin}/api/sessions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "cook-in", swipeFirst: true }),
      signal,
    });
    assert.equal(res.status, 200);
    return (await res.json()) as { code: string; dishes: { id: string }[] };
  }

  async function joinRoom(
    code: string,
    name: string,
    pushToken?: string,
    reconnectToken?: string,
    recipeCount?: number,
    supportsMatchChime?: boolean,
  ) {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    sockets.push(ws);
    const messages = on(ws, "message", { signal });
    const send = (message: object) => ws.send(JSON.stringify(message));
    async function next(type: string) {
      while (true) {
        const { value, done } = await messages.next();
        assert.ok(!done, `Socket closed before ${type}`);
        const msg = JSON.parse(String(value[0]));
        if (msg.type === type) return msg;
      }
    }
    await once(ws, "open", { signal });
    const id = randomUUID();
    send({
      type: "join",
      code,
      name,
      userId: id,
      ...(reconnectToken ? { reconnectToken } : {}),
      ...(recipeCount ? { recipeCount } : {}),
      ...(pushToken ? { pushToken, matchChannel: "default", supportsMatchChime } : {}),
    });
    const joined = await next("joined");
    return { id, ws, send, next, joined };
  }

  try {
    // 1. Intentional leave removes the member's push token before a later match,
    //    while a disconnected (away) member still receives the match push.
    {
      const { code, dishes } = await createRoom();
      const hostToken = "ExpoPushToken[hostmember01]";
      const voterToken = "ExpoPushToken[votermember02]";
      const awayToken = "ExpoPushToken[awaymember03]";
      const leaverToken = "ExpoPushToken[leavemember04]";

      const host = await joinRoom(code, "Host", hostToken, undefined, undefined, true);
      const voter = await joinRoom(code, "Voter");
      voter.send({ type: "push_token", pushToken: voterToken, matchChannel: "default", supportsMatchChime: true });
      voter.send({ type: "ping" });
      await voter.next("pong");

      const away = await joinRoom(code, "Away", awayToken);
      const leaver = await joinRoom(code, "Leaver");
      leaver.send({ type: "push_token", pushToken: leaverToken, matchChannel: "default" });
      leaver.send({ type: "ping" });
      await leaver.next("pong");

      away.ws.close();
      const awayNotice = await host.next("member_left");
      assert.equal(
        awayNotice.session.members.find((m: { id: string; away: boolean }) => m.id === away.id)?.away,
        true
      );

      leaver.send({ type: "leave" });
      const leaveNotice = await host.next("member_left");
      assert.equal(
        leaveNotice.session.members.some((m: { id: string }) => m.id === leaver.id),
        false
      );

      const pushPromise = nextPush();
      host.send({ type: "swipe", dishId: dishes[0].id, vote: "like" });
      voter.send({ type: "swipe", dishId: dishes[0].id, vote: "like" });
      await host.next("match");

      const messages = await pushPromise;
      assert.deepEqual(messages.map((m) => m.to).sort(), [awayToken, hostToken, voterToken].sort());
      assert.equal(messages.find(m => m.to === hostToken)?.sound, "match_chime.wav", "join capability");
      assert.equal(messages.find(m => m.to === voterToken)?.sound, "match_chime.wav", "push_token capability");
      assert.equal(messages.find(m => m.to === awayToken)?.sound, "dinner_bell.wav", "old client");
    }

    // 2. When an intentional leave lowers the majority and triggers an
    //    immediate match, the leaving member's token is already gone while
    //    an away member still gets the push.
    {
      const { code, dishes } = await createRoom();
      const hostToken = "ExpoPushToken[hostmember11]";
      const voterToken = "ExpoPushToken[votermember12]";
      const awayToken = "ExpoPushToken[awaymember13]";
      const leaverToken = "ExpoPushToken[leavemember14]";

      const host = await joinRoom(code, "Host", hostToken);
      const voter = await joinRoom(code, "Voter", voterToken);
      const away = await joinRoom(code, "Away", awayToken);
      const leaver = await joinRoom(code, "Leaver", leaverToken);

      host.send({ type: "swipe", dishId: dishes[0].id, vote: "like" });
      voter.send({ type: "swipe", dishId: dishes[0].id, vote: "like" });
      voter.send({ type: "ping" });
      await voter.next("pong");

      away.ws.close();
      await host.next("member_left");

      const pushPromise = nextPush();
      leaver.send({ type: "leave" });
      await host.next("match");

      const recipients = (await pushPromise).map((m) => m.to).sort();
      assert.deepEqual(recipients, [awayToken, hostToken, voterToken].sort());
    }

    // 3. Authenticated POST /api/sessions/:code/leave removes push tokens for
    //    both disconnected (away) and away-expired members (#22), and retries
    //    stay idempotent.
    {
      const { code, dishes } = await createRoom();
      const hostToken = "ExpoPushToken[hostmember21]";
      const voterToken = "ExpoPushToken[votermember22]";
      const offlineLeaverPush = "ExpoPushToken[offlineleaver23]";
      const expiredLeaverPush = "ExpoPushToken[expiredleaver24]";
      const offlineReconnect = "offline-leaver-token-12345678";
      const expiredReconnect = "expired-leaver-token-12345678";

      const host = await joinRoom(code, "Host", hostToken);
      const voter = await joinRoom(code, "Voter", voterToken);
      const offlineLeaver = await joinRoom(code, "Offline", offlineLeaverPush, offlineReconnect);
      const expiredLeaver = await joinRoom(code, "Expired", expiredLeaverPush, expiredReconnect);

      offlineLeaver.ws.close();
      await host.next("member_left");
      expiredLeaver.ws.close();
      await host.next("member_left");

      // Simulate 15-minute awayTimer expiring while session (and pushTokens/memberTokens) survives.
      const session = sessions.get(code)!;
      removeMember(session, expiredLeaver.id);
      await host.next("member_left");
      assert.equal(session.members.has(expiredLeaver.id), false);
      assert.equal(session.pushTokens.has(expiredLeaver.id), true);
      assert.equal(session.memberTokens.has(expiredLeaver.id), true);

      // Hijacking an away-expired userId without the token must fail.
      const hijacker = new WebSocket(`ws://127.0.0.1:${port}/ws`);
      sockets.push(hijacker);
      await once(hijacker, "open", { signal });
      const hijackReply = once(hijacker, "message", { signal });
      hijacker.send(JSON.stringify({ type: "join", code, userId: expiredLeaver.id }));
      const [hijackRaw] = await hijackReply;
      assert.deepEqual(JSON.parse(String(hijackRaw)), {
        type: "error",
        message: "Unable to rejoin as this member",
      });
      hijacker.terminate();

      // Validation, wrong token, and missing room checks on HTTP /leave.
      const badBody = await originalFetch(`${origin}/api/sessions/${code}/leave`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: offlineLeaver.id, reconnectToken: "short" }),
        signal,
      });
      assert.equal(badBody.status, 400);

      const wrongToken = await originalFetch(`${origin}/api/sessions/${code}/leave`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: offlineLeaver.id, reconnectToken: "wrong-token-1234567890" }),
        signal,
      });
      assert.equal(wrongToken.status, 403);

      const missingRoom = await originalFetch(`${origin}/api/sessions/ZZZZZZ/leave`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: offlineLeaver.id, reconnectToken: offlineReconnect }),
        signal,
      });
      assert.equal(missingRoom.status, 404);

      // Offline leave + idempotent retry, plus away-expired leave.
      for (let attempt = 0; attempt < 2; attempt++) {
        const res = await originalFetch(`${origin}/api/sessions/${code}/leave`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ userId: offlineLeaver.id, reconnectToken: offlineReconnect }),
          signal,
        });
        assert.equal(res.status, 200);
        assert.deepEqual(await res.json(), { ok: true });
      }
      await host.next("member_left");

      const expiredRes = await originalFetch(`${origin}/api/sessions/${code}/leave`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: expiredLeaver.id, reconnectToken: expiredReconnect }),
        signal,
      });
      assert.equal(expiredRes.status, 200);
      assert.deepEqual(await expiredRes.json(), { ok: true });
      assert.equal(session.pushTokens.has(expiredLeaver.id), false);

      const pushPromise = nextPush();
      host.send({ type: "swipe", dishId: dishes[0].id, vote: "like" });
      voter.send({ type: "swipe", dishId: dishes[0].id, vote: "like" });
      await host.next("match");

      const recipients = (await pushPromise).map((m) => m.to).sort();
      assert.deepEqual(recipients, [hostToken, voterToken].sort());
    }

    // 4. An app from before r21 gets only recipes it has in a later round. When
    //    it joins a deck with newer ones, they arrive written out on every path:
    //    the join, the match, its notification and a replay.
    {
      const openDeck = async (recipeOrder?: string[], recipeCount?: number) => {
        const res = await originalFetch(`${origin}/api/sessions`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ mode: "cook-in", swipeFirst: true, recipeOrder, recipeCount }),
          signal,
        });
        return (await res.json()) as { code: string; dishes: Card[] };
      };
      type Card = { id: string; description: string };
      const isWrittenOut = (card: Card) => /\n\nSteps\n1\. /.test(card.description) && card.description.includes("• ");
      const ids = RECIPES.map((dish) => dish.id);
      const [first, newer] = [ids.slice(0, 20), ids.slice(20, 40)];

      // An old app that names no recipes, or only some, is dealt ones it has.
      for (const order of [undefined, first.slice(0, 3)]) {
        const { dishes } = await openDeck(order);
        assert.deepEqual(new Set(dishes.map((card) => card.id)), new Set(first));
      }

      for (const hasOldApp of [true, false]) {
        const { code } = await openDeck(first, RECIPES.length);
        const host = await joinRoom(code, "Host", undefined, undefined, RECIPES.length);
        const friend = await joinRoom(code, "Friend", undefined, undefined, hasOldApp ? undefined : RECIPES.length);
        for (const member of [host, friend]) {
          for (const dishId of first) member.send({ type: "swipe", dishId, vote: "pass", round: 1 });
          member.send({ type: "ping" });
          await member.next("pong");
        }
        host.send({ type: "new_round" });
        const { dishes, session } = await friend.next("new_round");
        assert.deepEqual(new Set(dishes.map((card: Card) => card.id)), new Set(hasOldApp ? first : newer));
        assert.equal(session.repeat, hasOldApp);
      }

      const { code, dishes } = await openDeck(newer, RECIPES.length);
      assert.deepEqual(dishes, RECIPES.slice(20, 40));
      const host = await joinRoom(code, "Host", "ExpoPushToken[newapphost31]", undefined, RECIPES.length);
      const friend = await joinRoom(code, "Friend", "ExpoPushToken[oldappuser32]");
      assert.deepEqual(host.joined.dishes, dishes);
      assert.ok(friend.joined.dishes.every(isWrittenOut));

      const pushPromise = nextPush();
      host.send({ type: "swipe", dishId: dishes[0].id, vote: "like" });
      friend.send({ type: "swipe", dishId: dishes[0].id, vote: "like" });
      const [forNew, forOld] = [await host.next("match"), await friend.next("match")];
      assert.ok(isWrittenOut(forOld.dish) && isWrittenOut(forOld.session.matchedDish));
      assert.deepEqual(forNew.dish, dishes[0]);

      const push = new Map((await pushPromise).map((m) => [m.to, m.data.dish!.description]));
      assert.equal(push.get("ExpoPushToken[oldappuser32]"), forOld.dish.description);
      assert.equal(push.get("ExpoPushToken[newapphost31]"), dishes[0].description);

      const reopened = new WebSocket(`ws://127.0.0.1:${port}/ws`);
      sockets.push(reopened);
      await once(reopened, "open", { signal });
      reopened.send(JSON.stringify({ type: "join", code, userId: friend.id }));
      const replay = JSON.parse(String((await once(reopened, "message", { signal }))[0]));
      assert.equal(replay.type, "match");
      assert.ok(isWrittenOut(replay.dish));
    }
  } finally {
    globalThis.fetch = originalFetch;
    for (const ws of sockets) ws.terminate();
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));
  }
}

void Promise.resolve()
  .then(checkMatchPush)
  .then(checkPushTickets)
  .then(checkLeaveAndAwayRecipients)
  .then(() => {
    console.log("Mixed-version match notification sounds and leave/away push recipients passed.");
    process.exit(0);
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
