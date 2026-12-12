import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { on, once } from "node:events";
import type { AddressInfo } from "node:net";
import express from "express";
import WebSocket from "ws";
import { DISHES } from "../lib/food-data";
import { matchPushTarget, sendMatchPush } from "../server/push";
import { registerRoutes } from "../server/routes";
import { removeMember, sessions } from "../server/sessions";

type PushMessage = { to: string; sound: string; channelId: string; data: { code: string } };

async function checkMatchPush() {
  // No push leaves this process. A missing Android channel drops the whole
  // notification, so keep a mixed room of old, fresh and upgraded installs.
  const legacy = matchPushTarget("ExpoPushToken[oldinstall1]", undefined)!;
  const fresh = matchPushTarget("ExpoPushToken[newinstall2]", "default")!;
  const upgraded = matchPushTarget("ExpoPushToken[newinstall3]", "matches-dinner-bell")!;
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
    await sendMatchPush([legacy, fresh, upgraded, fresh], "TEST01", DISHES[0]);
    assert.equal(requests.length, 1);
    assert.deepEqual(requests[0].map((m) => [m.to, m.sound, m.channelId]), [
      [legacy.token, "default", "default"],
      [fresh.token, "dinner_bell.wav", "default"],
      [upgraded.token, "dinner_bell.wav", "matches-dinner-bell"],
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
    reconnectToken?: string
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
      ...(pushToken ? { pushToken, matchChannel: "default" } : {}),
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

      const host = await joinRoom(code, "Host", hostToken);
      const voter = await joinRoom(code, "Voter");
      voter.send({ type: "push_token", pushToken: voterToken, matchChannel: "default" });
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

      const recipients = (await pushPromise).map((m) => m.to).sort();
      assert.deepEqual(recipients, [awayToken, hostToken, voterToken].sort());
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
  } finally {
    globalThis.fetch = originalFetch;
    for (const ws of sockets) ws.terminate();
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));
  }
}

void Promise.resolve()
  .then(checkMatchPush)
  .then(checkLeaveAndAwayRecipients)
  .then(() => {
    console.log("Mixed-version match notification sounds and leave/away push recipients passed.");
    process.exit(0);
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
