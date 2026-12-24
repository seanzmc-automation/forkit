import type { Server } from "node:http";
import type { Dish } from "../lib/food-data";
import { validGroupSize } from "../shared/voting";
import { encodeDeck } from "../shared/menu-deck";
import { WebSocketServer } from "ws";
import { blocksPublisher, type RecipeModeration } from "./recipe-moderation";
import { BLOCKED_RECIPE_MESSAGE } from "../shared/recipe-safety";
import {
  clientIpFromIncoming,
  failedLookupLimiter,
  MAX_MEMBERS_PER_SESSION,
  MAX_WS_CONNECTIONS,
  MAX_WS_CONNECTIONS_PER_IP,
  MAX_WS_PAYLOAD_BYTES,
  SlidingWindowLimiter,
  WS_MESSAGES_PER_WINDOW,
  WS_WINDOW_MS,
} from "./limits";
import { dealDeck, finalRoundDishes, finalRoundReady, matchReady, mayVoteOn, replayedSwipes, roundFinished, wholeDeck } from "./matching";
import { isAllowedWebSocketOrigin, resolveAllowedOrigins, resolvePublicOrigin, type PublicOrigin } from "./origin";
import { countFriend, countRoom } from "./growth";
import { dealNextRound } from "./places";
import { matchPushTarget } from "./push";
import { recipeCardFor, recipeMessageFor, recipesKnown } from "./recipe-text";
import {
  assignMemberAlias,
  broadcastSwipeCount,
  broadcastToSession,
  canReopenPersonalMatch,
  getSessionState,
  isValidReconnectToken,
  leaveSession,
  ownsSeat,
  passHostIfAway,
  reconnectTokensMatch,
  rememberMemberToken,
  rememberPlaces,
  rememberRecipes,
  renewAway,
  rerollMemberAlias,
  sessions,
  settleVotes,
  startAway,
} from "./sessions";

export function attachWebSocket(
  httpServer: Server,
  options?: {
    allowedOrigins?: ReadonlySet<string>;
    env?: Record<string, string | undefined>;
    publicOrigin?: PublicOrigin;
    moderation?: RecipeModeration;
  }
): WebSocketServer {
  const env = options?.env ?? process.env;
  const publicOrigin = options?.publicOrigin ?? resolvePublicOrigin(env);
  const allowedOrigins =
    options?.allowedOrigins ?? resolveAllowedOrigins(env, publicOrigin);

  const wss = new WebSocketServer({
    server: httpServer,
    path: "/ws",
    maxPayload: MAX_WS_PAYLOAD_BYTES,
    verifyClient: (info, done) => {
      if (!isAllowedWebSocketOrigin(info.origin, allowedOrigins, env, info.req.headers.host)) {
        done(false, 403, "Forbidden origin");
        return;
      }
      done(true);
    },
  });

  wss.on("error", (err) => {
    console.error("WSS error:", err.message);
  });

  let activeConnections = 0;
  const connectionsByIp = new Map<string, number>();

  wss.on("connection", (ws, req) => {
    // Always attach an error listener before any close/read so protocol or
    // maxPayload violations close only this socket instead of crashing Node.
    ws.on("error", (err) => {
      console.warn("WS socket error:", err.message);
    });

    const clientIp = clientIpFromIncoming(req);
    const ipCount = connectionsByIp.get(clientIp) ?? 0;
    if (activeConnections >= MAX_WS_CONNECTIONS || ipCount >= MAX_WS_CONNECTIONS_PER_IP) {
      ws.close(1013, "Too many connections");
      return;
    }
    activeConnections += 1;
    connectionsByIp.set(clientIp, ipCount + 1);

    let connectionReleased = false;
    const releaseConnection = () => {
      if (connectionReleased) return;
      connectionReleased = true;
      activeConnections = Math.max(0, activeConnections - 1);
      const nextCount = (connectionsByIp.get(clientIp) ?? 1) - 1;
      if (nextCount <= 0) connectionsByIp.delete(clientIp);
      else connectionsByIp.set(clientIp, nextCount);
    };

    const msgLimiter = new SlidingWindowLimiter(WS_MESSAGES_PER_WINDOW, WS_WINDOW_MS, 1);
    let memberId = "";
    let sessionCode = "";

    // Throttling passes, so close instead of sending an error. Every installed
    // app reconnects with its votes after a close, but 1.0.8 and earlier treat
    // any error as the end of the room.
    const tryAgainLater = (reason: string) => ws.close(1013, reason);

    ws.on("message", (data) => {
      // Messages already on their way still arrive after a close begins.
      if (ws.readyState !== ws.OPEN) return;
      if (!msgLimiter.allow("ws")) {
        tryAgainLater("Too many messages");
        return;
      }
      try {
        const msg = JSON.parse(data.toString());
        const current = sessions.get(sessionCode);
        if (current) current.lastActive = Date.now();

        if (msg.type === "join") {
          const requestedCode = typeof msg.code === "string" ? msg.code.trim().toUpperCase() : "";
          const activeSession = sessionCode ? sessions.get(sessionCode) : undefined;
          const holdsSeat = Boolean(
            activeSession && memberId && activeSession.members.get(memberId)?.ws === ws
          );
          if (holdsSeat && (requestedCode !== sessionCode || msg.userId !== memberId)) {
            ws.send(
              JSON.stringify({
                type: "error",
                message: "Already joined another seat on this connection",
              })
            );
            return;
          }
          if (!holdsSeat) {
            memberId = "";
            sessionCode = "";
          }

          const session = requestedCode ? sessions.get(requestedCode) : undefined;
          // One person's failed lookups must not lock out members on the same
          // network, so a member's own credential still gets them back in.
          if (!failedLookupLimiter.canAllow(clientIp) && !ownsSeat(session, msg.userId, msg.reconnectToken)) {
            tryAgainLater("Too many failed attempts");
            return;
          }

          if (!session) {
            failedLookupLimiter.record(clientIp);
            ws.send(JSON.stringify({ type: "error", message: "Session not found" }));
            return;
          }

          if (session.shortlist && wholeDeck(session).some(dish => dish.notes)) {
            if (msg.supportsRecipeSafety !== true || !isValidReconnectToken(msg.reconnectToken)) {
              ws.send(JSON.stringify({ type: "error", message: "Update ForkIt or use the browser invite for personal recipes." }));
              return;
            }
            if (!session.recipeAuthor || !options?.moderation || options.moderation.banned(session.recipeAuthor)) {
              ws.send(JSON.stringify({ type: "error", message: "Session not found" }));
              return;
            }
            if (blocksPublisher(msg.recipeBlocks, session.code, session.recipeAuthor)) {
              ws.send(JSON.stringify({ type: "error", message: BLOCKED_RECIPE_MESSAGE }));
              return;
            }
            // A link can join an open vote. After a personal match, only the
            // original seats (including backgrounded phones) can recover it.
            if (session.status === "matched" && session.matchedDish?.notes &&
              !canReopenPersonalMatch(session, msg.userId, msg.reconnectToken)) {
              failedLookupLimiter.record(clientIp);
              ws.send(JSON.stringify({ type: "error", message: "This vote ended. Reopen it on the device you used." }));
              return;
            }
          }
          if (session.status === "matched") {
            ws.send(
              JSON.stringify(recipeMessageFor({
                type: "match",
                replayed: true,
                session: getSessionState(session),
                dish: session.matchedDish,
              }, recipesKnown(msg.recipeCount)))
            );
            return;
          }

          if (typeof msg.userId !== "string" || !msg.userId || msg.userId.length > 64) {
            ws.send(JSON.stringify({ type: "error", message: "Invalid user id" }));
            return;
          }

          if (msg.reconnectToken !== undefined && !isValidReconnectToken(msg.reconnectToken)) {
            ws.send(JSON.stringify({ type: "error", message: "Invalid reconnect token" }));
            return;
          }

          const existing = session.members.get(msg.userId);
          const storedToken = existing?.reconnectToken ?? session.memberTokens.get(msg.userId)?.token;
          if (existing) {
            const allowed =
              existing.ws === ws
                ? !existing.reconnectToken ||
                  reconnectTokensMatch(existing.reconnectToken, msg.reconnectToken)
                : Boolean(
                    existing.reconnectToken &&
                      reconnectTokensMatch(existing.reconnectToken, msg.reconnectToken)
                  );
            if (!allowed) {
              failedLookupLimiter.record(clientIp);
              ws.send(
                JSON.stringify({ type: "error", message: "Unable to rejoin as this member" })
              );
              return;
            }
          } else if (storedToken && !reconnectTokensMatch(storedToken, msg.reconnectToken)) {
            failedLookupLimiter.record(clientIp);
            ws.send(JSON.stringify({ type: "error", message: "Unable to rejoin as this member" }));
            return;
          }

          if (!existing && session.members.size >= MAX_MEMBERS_PER_SESSION) {
            ws.send(JSON.stringify({ type: "error", message: "This room is full" }));
            return;
          }

          memberId = msg.userId;
          sessionCode = session.code;
          session.lastActive = Date.now();
          const known = recipesKnown(msg.recipeCount);
          const target = matchPushTarget(msg.pushToken, msg.matchChannel, known);
          if (target) session.pushTokens.set(memberId, target);

          clearTimeout(existing?.awayTimer);

          // A swipe screen that lost its socket rejoins with every swipe it
          // has made, so the server doesn't forget the ones from before the
          // drop (closing the socket removed the member) or the ones made
          // while offline. A first join sends none.
          // Swipes from an earlier round don't count in this one; apps from
          // before rounds send no round, and only knew round 1.
          // A join that sends no swipes at all (the lobby's, or a swipe
          // screen's first after the app was restarted) keeps what the server
          // already holds for this member; an empty set (everything undone
          // while offline) replaces it.
          const replayed =
            (msg.round ?? 1) === session.round ? replayedSwipes(session, msg.swipes) : {};
          const swipes =
            msg.swipes === undefined || (msg.round ?? 1) !== session.round
              ? (existing?.swipes ?? {})
              : replayed;
          // Preserve a protected member's credential on reconnect (even across
          // away expiry via memberTokens); legacy members without a token stay
          // tokenless only on the same socket and cannot be replaced elsewhere.
          const reconnectToken =
            existing?.reconnectToken ??
            storedToken ??
            (isValidReconnectToken(msg.reconnectToken) ? msg.reconnectToken : undefined);
          if (reconnectToken) {
            rememberMemberToken(session, memberId, reconnectToken);
          }
          const name = assignMemberAlias(session, existing);
          session.members.set(memberId, {
            id: memberId,
            name,
            ws,
            supportsSwipeCounts: msg.supportsSwipeCounts === true,
            supportsMenuDeck: msg.supportsMenuDeck === true,
            supportsGathering: msg.supportsGathering === true,
            recipesKnown: known,
            swipes,
            reconnectToken,
          });
          renewAway(session);
          if (session.members.size > 1) {
            countRoom(session, "joined");
            // Browsers say Mozilla. The iPhone and Android apps don't.
            if (!existing && !storedToken) countFriend(session, /Mozilla/.test(req.headers["user-agent"] ?? ""));
          }

          // The first one in hosts; so does whoever arrives while the host
          // is away from the lobby, so the room can still start.
          if (!session.members.has(session.hostId)) session.hostId = memberId;
          passHostIfAway(session);

          ws.send(
            JSON.stringify({
              type: "joined",
              session: getSessionState(session),
              dishes: encodeDeck(
                session.dishes.map((dish) => recipeCardFor(dish, known)),
                msg.supportsMenuDeck === true
              ),
              isHost: session.hostId === memberId,
              inviteOrigin: publicOrigin.origin,
            })
          );

          broadcastToSession(
            session,
            {
              type: "member_joined",
              session: getSessionState(session),
            },
            memberId
          );

          settleVotes(session);
        } else if (msg.type === "leave") {
          // Left the room on purpose: don't hold their place or send them a
          // match notification if the rest of the group matches.
          const session = sessions.get(sessionCode);
          if (session && memberId && session.members.get(memberId)?.ws === ws) {
            leaveSession(session, memberId);
          }
          memberId = "";
          sessionCode = "";
        } else if (msg.type === "start") {
          const session = sessions.get(sessionCode);
          if (
            !session ||
            session.status !== "lobby" ||
            session.hostId !== memberId ||
            session.members.get(memberId)?.ws !== ws
          )
            return;
          if (session.members.size < 1) return;

          session.status = "swiping";

          // No excludeId, so this already reaches the host who sent "start"
          broadcastToSession(session, {
            type: "game_started",
            session: getSessionState(session),
            dishes: session.dishes,
          });
        } else if (msg.type === "set_group_size") {
          const session = sessions.get(sessionCode);
          if (
            !session || session.status !== "swiping" || session.refreshing ||
            session.hostId !== memberId || session.members.get(memberId)?.ws !== ws ||
            msg.round !== session.round || (msg.expectedCount !== null && !validGroupSize(msg.expectedCount))
          ) return;
          session.expectedCount = msg.expectedCount ?? undefined;
          // A snapshot also updates older clients without a new message type.
          broadcastToSession(session, { type: "member_joined", session: getSessionState(session) });
          settleVotes(session);
        } else if (msg.type === "set_gathering") {
          // Anyone can say more friends are coming, or that everyone is here.
          // The second also clears an exact size that not everyone turned up for.
          const session = sessions.get(sessionCode);
          if (
            !session || session.status !== "swiping" || typeof msg.gathering !== "boolean" ||
            session.members.get(memberId)?.ws !== ws
          ) return;
          session.gathering = msg.gathering;
          session.expectedCount = undefined;
          session.readyShown = matchReady(session);
          broadcastToSession(session, { type: "member_joined", session: getSessionState(session) });
          settleVotes(session);
        } else if (msg.type === "swipe") {
          const session = sessions.get(sessionCode);
          if (!session || session.status !== "swiping" || session.refreshing) return;
          // A swipe on an earlier round's deck, sent before this member's
          // screen caught up with the new round, must not count in this one.
          if ((msg.round ?? 1) !== session.round) return;

          const member = session.members.get(memberId);
          if (!member || member.ws !== ws) return;
          if (msg.vote !== "like" && msg.vote !== "pass") return;
          if (!mayVoteOn(session, member, msg.dishId)) return;
          const previous = member.swipes[msg.dishId];
          if (previous === msg.vote) return;
          member.swipes[msg.dishId] = msg.vote;
          if (previous === undefined) broadcastSwipeCount(session, member);
          settleVotes(session);
        } else if (msg.type === "undo") {
          const session = sessions.get(sessionCode);
          if (!session || session.status !== "swiping" || session.refreshing) return;
          if ((msg.round ?? 1) !== session.round) return;

          const member = session.members.get(memberId);
          if (!member || member.ws !== ws || !Object.hasOwn(member.swipes, msg.dishId)) return;
          delete member.swipes[msg.dishId];
          broadcastSwipeCount(session, member, true);
          settleVotes(session);
        } else if (msg.type === "new_round") {
          // Anyone can ask once everyone has swiped through with no match;
          // a second ask while the first is dealing is ignored.
          const session = sessions.get(sessionCode);
          if (!session || session.members.get(memberId)?.ws !== ws || session.refreshing) return;
          if (!roundFinished(session)) return;

          const startRound = (dishes: Dish[], repeat: boolean, fullDishes?: Dish[]) => {
            session.dishes = dishes;
            session.fullDishes = fullDishes;
            session.round += 1;
            session.repeat = repeat;
            session.members.forEach((m) => (m.swipes = {}));
            session.readyShown = false;
            session.finalShown = false;
            broadcastToSession(session, {
              type: "new_round",
              session: getSessionState(session),
              dishes: session.dishes,
            });
          };
          // Everyone votes again on only the cards someone liked.
          if (msg.final === true) {
            if (finalRoundReady(session)) startRound(finalRoundDishes(session), false, session.dishes);
            return;
          }

          session.refreshing = true;
          broadcastToSession(session, { type: "round_loading" });
          void dealNextRound(session, clientIp)
            .catch((err) => {
              console.error("New round error:", err);
              return { dishes: dealDeck(wholeDeck(session), session.deck), repeat: true };
            })
            .then(({ dishes, repeat }) => {
              session.refreshing = false;
              if (sessions.get(session.code) !== session || session.status !== "swiping") return;
              startRound(dishes, repeat);
              rememberPlaces(session);
              rememberRecipes(session);
            });
        } else if (msg.type === "reroll_alias") {
          const session = sessions.get(sessionCode);
          const member = session?.members.get(memberId);
          if (!session || member?.ws !== ws) return;
          rerollMemberAlias(session, memberId);
          broadcastToSession(session, { type: "member_joined", session: getSessionState(session) });
        } else if (msg.type === "set_name") {
          // Legacy <=1.0.7 clients may still send free-text names. Ignore the text,
          // keep the server-assigned alias, and resync the sender's session view.
          const session = sessions.get(sessionCode);
          const member = session?.members.get(memberId);
          if (!session || member?.ws !== ws) return;
          ws.send(JSON.stringify({ type: "member_joined", session: getSessionState(session) }));
        } else if (msg.type === "push_token") {
          // Sent after join, once the device has a token (it can take a
          // while on iOS, or wait on the permission prompt).
          const session = sessions.get(sessionCode);
          const member = session?.members.get(memberId);
          const target = matchPushTarget(msg.pushToken, msg.matchChannel, member?.recipesKnown);
          if (session && member?.ws === ws && target) {
            session.pushTokens.set(memberId, target);
          }
        } else if (msg.type === "ping") {
          ws.send(JSON.stringify({ type: "pong" }));
        }
      } catch (err) {
        // A JSON.parse error message quotes the raw input (a join carries the
        // reconnect token, push token, and for older clients a name), so log the error type only.
        console.error("WS message error:", err instanceof Error ? err.name : typeof err);
      }
    });

    ws.on("close", () => {
      releaseConnection();
      if (!sessionCode || !memberId) return;
      const session = sessions.get(sessionCode);
      if (!session) return;

      // The lobby and swipe screens each open their own socket with the same
      // userId, and the swipe screen's join replaces the member's socket. When
      // the lobby socket closes afterwards it must not remove the member the
      // swipe screen is now using (that deleted the session and silently
      // dropped every swipe).
      if (session.members.get(memberId)?.ws !== ws) return;

      // Away, not gone: they keep their place (and their swipes) until they
      // rejoin with the same userId or the grace period runs out.
      startAway(session, session.members.get(memberId)!);

      passHostIfAway(session);
      broadcastToSession(session, {
        type: "member_left",
        memberId,
        session: getSessionState(session),
      });
    });
  });

  return wss;
}
