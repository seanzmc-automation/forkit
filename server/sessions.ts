import { randomInt, timingSafeEqual } from "node:crypto";
import { WebSocket } from "ws";
import type { Deck, Dish, Meal, SampleReason, SessionMode } from "../lib/food-data";
import { pickUnusedAlias } from "../shared/aliases";
import { MAX_MEMBER_TOKENS_PER_SESSION } from "./limits";
import { encodeDeck } from "../shared/menu-deck";
import { countRoom, type RoomStep } from "./growth";
import { groupCards, winnerKey } from "../shared/voting";
import { checkForMatch, finalRoundReady, matchReady } from "./matching";
import type { RoundSearch } from "./places";
import { sendMatchPush, type PushTarget } from "./push";
import { recipeMessageFor } from "./recipe-text";

// How long a member whose socket closed (app backgrounded, killed, or lost
// signal) stays in the room as "away": their swipes still count and they still
// count toward the majority, so a quick trip to another app can neither close
// the room nor let the others decide without them. Leaving on purpose drops
// them at once. With nobody else here to hold up, they keep their place until
// the room is swept, so an invite still works after its sender puts the phone away.
export const AWAY_GRACE_MS = 15 * 60_000;
// Rooms nobody has touched for this long are swept, matched ones included (a
// matched room stays so members coming back to the app still see the result).
export const IDLE_SESSION_MS = 60 * 60_000;

export interface SessionMember {
  id: string;
  name: string;
  ws: WebSocket;
  supportsSwipeCounts: boolean;
  supportsMenuDeck?: boolean;
  // This app shows the "Everyone's here" button.
  supportsGathering?: boolean;
  // How many built-in recipes this app has ingredients and steps for.
  recipesKnown: number;
  swipes: Record<string, "like" | "pass">;
  // Unbroadcast secret bound to this member on join; required to reclaim
  // this member slot on reconnect. Absent for legacy pre-1.0.7 clients.
  reconnectToken?: string;
  // Set while the member's socket is closed; drops them when it fires.
  awayTimer?: ReturnType<typeof setTimeout>;
  // The timer fired while nobody else was here, so they kept their place.
  graceOver?: boolean;
}

export function isValidReconnectToken(value: unknown): value is string {
  return typeof value === "string" && value.length >= 16 && value.length <= 128;
}

export function reconnectTokensMatch(expected: string, actual: unknown): boolean {
  if (!isValidReconnectToken(actual)) return false;
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(actual, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/** Whether this is the member's own credential, so the room code is not a guess. */
export function ownsSeat(session: Session | undefined, memberId: unknown, token: unknown): boolean {
  if (!session || typeof memberId !== "string") return false;
  const expected =
    session.members.get(memberId)?.reconnectToken ?? session.memberTokens.get(memberId)?.token;
  return expected !== undefined && reconnectTokensMatch(expected, token);
}

export interface Session {
  code: string;
  hostId: string;
  // An exact group size, set only by 1.0.9 test builds.
  expectedCount?: number;
  // Friends are still joining, so a match waits for "Everyone's here".
  gathering?: boolean;
  // Whether members were last told a match is waiting.
  readyShown?: boolean;
  // Whether members were last told they can have a final round.
  finalShown?: boolean;
  shortlist?: boolean;
  // Internal only. Stays with the original publisher when host duties move.
  recipeAuthor?: string;
  members: Map<string, SessionMember>;
  dishes: Dish[];
  // Set only during a final round: the whole deck its cards came from.
  fullDishes?: Dish[];
  status: "lobby" | "swiping" | "matched";
  mode: SessionMode;
  meal?: Meal;
  // Dine-out only: one card per place (its dishes flipped through on it) or
  // one per dish. Cook-in is always one card per recipe.
  deck?: Deck;
  radius?: number;
  // Set when a dine-out room fell back to the made-up DISHES restaurants:
  // the host sent no location, or Places found nothing (or failed).
  sample?: SampleReason;
  matchedRestaurant?: string;
  matchedDish?: Dish;
  createdAt: number;
  // Steps already added to the anonymous daily totals (server/growth.ts).
  counted?: Set<RoomStep>;
  // Last message or join from anyone, for the idle sweep.
  lastActive: number;
  // Expo push tokens by member id. Kept when a member disconnects (away),
  // since members who backgrounded the app are who match notifications are
  // for; removed when a member explicitly leaves the group.
  pushTokens: Map<string, PushTarget>;
  // Private reconnect tokens by member id, persisted for the session lifetime
  // across 15-min away expiration so offline-queued POST /leave requests can
  // still authenticate to drop pushTokens and departed userIds stay protected.
  memberTokens: Map<string, { token: string; left?: boolean }>;
  // Starts at 1; a room where everyone swiped through without a match can
  // ask for another round with fresh places (or the same deck reshuffled).
  round: number;
  // Whether this round's deck is the last one's reshuffled, because there
  // were no new places (or it's cook-in, or sample restaurants).
  repeat?: boolean;
  // Set while the next round's places are being fetched.
  refreshing?: boolean;
  // Where a real dine-out room searched, for the next round's search.
  search?: RoundSearch;
  // Place ids and lowercased names already dealt in this room, so a new
  // round doesn't deal them again.
  seenPlaces: Set<string>;
  // Every real place dealt so far with its dishes, the longest ago first, for
  // rounds that find few new places or none.
  dealtPlaces?: Map<string, Dish[]>;
  // Recipe IDs already dealt in a non-shortlist cook-in room so new rounds
  // draw unseen recipes from the bank before repeating.
  seenRecipes?: Set<string>;
}

export const sessions = new Map<string, Session>();

export function generateCode(): string {
  const chars = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 6; i++) {
    code += chars[randomInt(chars.length)];
  }
  return code;
}

/**
 * Records a member's reconnect token for the session lifetime, bounding map
 * growth to `MAX_MEMBER_TOKENS_PER_SESSION` by evicting only departed members
 * with no remaining seat or push subscription.
 */
export function rememberMemberToken(session: Session, memberId: string, token: string): void {
  session.memberTokens.delete(memberId);
  session.memberTokens.set(memberId, { token });
  while (session.memberTokens.size > MAX_MEMBER_TOKENS_PER_SESSION) {
    let evicted = false;
    for (const key of session.memberTokens.keys()) {
      if (!session.members.has(key) && !session.pushTokens.has(key)) {
        session.memberTokens.delete(key);
        evicted = true;
        break;
      }
    }
    if (!evicted) break;
  }
}

// The socket and notification subscription can both be gone by the time a
// voter reopens the result. Only an explicit leave ends their access early.
export function canReopenPersonalMatch(session: Session, memberId: string, token: unknown): boolean {
  const member = session.memberTokens.get(memberId);
  return !!member && !member.left && reconnectTokensMatch(member.token, token);
}

/**
 * Explicitly leaves a session: removes the member's push token before removing
 * their seat (so a majority-lowering match cannot push to them) while keeping
 * any member token for idempotent retry until the session ends.
 */
export function leaveSession(session: Session, memberId: string): void {
  const member = session.memberTokens.get(memberId);
  if (member) member.left = true;
  session.pushTokens.delete(memberId);
  removeMember(session, memberId);
}

/**
 * Assigns a room-unique preset food alias to a joining member, preserving the
 * existing alias across reconnects.
 */
export function assignMemberAlias(
  session: Session,
  existing?: SessionMember,
  random?: () => number
): string {
  if (existing?.name) return existing.name;
  return pickUnusedAlias(
    Array.from(session.members.values(), (member) => member.name),
    { random }
  );
}

/**
 * Replaces a member's current alias with another unused preset alias in the room.
 */
export function rerollMemberAlias(
  session: Session,
  memberId: string,
  random?: () => number
): string | undefined {
  const member = session.members.get(memberId);
  if (!member) return undefined;
  const next = pickUnusedAlias(
    Array.from(session.members.values(), (item) => item.name),
    { exclude: member.name, random }
  );
  member.name = next;
  return next;
}

export function getPublicSessionSummary(session: Session) {
  return {
    code: session.code,
    status: session.status,
    mode: session.mode,
    ...(session.status === "matched" && session.matchedDish && !session.matchedDish.notes
      ? { matchedDish: session.matchedDish }
      : {}),
  };
}

export function getSessionState(session: Session) {
  return {
    code: session.code,
    hostId: session.hostId,
    expectedCount: session.expectedCount ?? null,
    gathering: !!session.gathering,
    matchReady: matchReady(session),
    finalRound: !!session.fullDishes,
    finalReady: finalRoundReady(session),
    shortlist: session.shortlist,
    status: session.status,
    mode: session.mode,
    meal: session.meal,
    deck: session.deck,
    radius: session.radius,
    sample: session.sample,
    round: session.round,
    repeat: session.repeat,
    members: Array.from(session.members.values()).map((m) => ({
      id: m.id,
      name: m.name,
      // Lets a client that reconnects, or missed swipe_updates while its
      // socket was down, resync everyone's progress.
      swiped: Object.keys(m.swipes).length,
      away: !!m.awayTimer,
    })),
    // A private result travels once in the authenticated match message.
    matchedRestaurant: session.matchedDish?.notes ? undefined : session.matchedRestaurant,
    matchedDish: session.matchedDish?.notes ? undefined : session.matchedDish,
  };
}

export function rememberPlaces(session: Session) {
  for (const d of session.dishes) {
    if (d.placeId) session.seenPlaces.add(d.placeId);
    session.seenPlaces.add(d.restaurant.trim().toLowerCase());
  }
  // Only a searched room has real places to come back to.
  if (!session.search) return;
  const dealt = (session.dealtPlaces ??= new Map());
  for (const dishes of groupCards(session.dishes, false)) {
    const id = winnerKey(dishes[0]);
    // The first deal has all of a place's photos; a repeat can lack some.
    const first = dealt.get(id) ?? dishes;
    dealt.delete(id);
    dealt.set(id, first);
  }
}

export function rememberRecipes(session: Session) {
  if (session.mode !== "cook-in" || session.shortlist) return;
  session.seenRecipes ??= new Set();
  for (const d of session.dishes) session.seenRecipes.add(d.id);
}

export function broadcastToSession(session: Session, message: object, excludeId?: string) {
  const hasDeck = "dishes" in message && message.dishes === session.dishes;
  const encoded = new Map<string, string>();
  for (const member of session.members.values()) {
    if (member.id === excludeId || member.ws.readyState !== WebSocket.OPEN) continue;
    const compact = hasDeck && !!member.supportsMenuDeck;
    const key = `${compact}-${member.recipesKnown}`;
    let text = encoded.get(key);
    if (text === undefined) {
      const own = recipeMessageFor(message, member.recipesKnown) as { dishes?: Dish[] };
      text = JSON.stringify(compact ? { ...own, dishes: encodeDeck(own.dishes!, true) } : own);
      encoded.set(key, text);
    }
    member.ws.send(text);
  }
}

export function broadcastSwipeCount(session: Session, member: SessionMember, decreased = false) {
  const progress = JSON.stringify({
    type: "swipe_update",
    memberId: member.id,
    swiped: Object.keys(member.swipes).length,
  });
  let snapshot: string | undefined;
  for (const peer of session.members.values()) {
    if (peer === member || peer.ws.readyState !== WebSocket.OPEN) continue;
    // Build 9 increments on swipe_update. For an undo it can already read
    // absolute counts from the same public snapshot it uses on a rejoin.
    if (decreased && !peer.supportsSwipeCounts) {
      snapshot ??= JSON.stringify({ type: "member_joined", session: getSessionState(session) });
      peer.ws.send(snapshot);
    } else {
      peer.ws.send(progress);
    }
  }
}

export function announceMatch(session: Session) {
  countRoom(session, "matched");
  // No excludeId, so this already reaches the member who triggered it
  broadcastToSession(session, {
    type: "match",
    session: getSessionState(session),
    dish: session.matchedDish,
  });
  // Everyone with a token, including connected members: the app hides the
  // banner in the foreground, and a backgrounded phone's socket can look open
  // for a while after iOS suspends it.
  void sendMatchPush(
    session.pushTokens.values(),
    session.code,
    session.matchedDish!,
    session.meal,
    session.sample
  );
}

// Call after anything that can change the outcome. Announces a match, or tells
// members that one is waiting or that a final round is possible, without saying
// which dishes.
export function settleVotes(session: Session) {
  if (session.status !== "swiping" || session.refreshing) return;
  const voters = [...session.members.values()].filter((m) => Object.keys(m.swipes).length > 0);
  if (voters.length > 1) countRoom(session, "voted");
  if (checkForMatch(session)) {
    announceMatch(session);
    return;
  }
  const ready = matchReady(session);
  const final = finalRoundReady(session);
  if (ready === !!session.readyShown && final === !!session.finalShown) return;
  session.readyShown = ready;
  session.finalShown = final;
  // A snapshot also reaches older clients without a new message type.
  broadcastToSession(session, { type: "member_joined", session: getSessionState(session) });
}

function closeSession(session: Session) {
  session.members.forEach((m) => clearTimeout(m.awayTimer));
  sessions.delete(session.code);
}

export function cleanupStaleSessions() {
  const now = Date.now();
  sessions.forEach((session) => {
    if (now - session.lastActive > IDLE_SESSION_MS) closeSession(session);
  });
}

function hasSomeoneHere(session: Session): boolean {
  return [...session.members.values()].some((m) => !m.awayTimer);
}

// Makes room for a new group when the server is full. Gives up the unmatched
// room that has sat empty the longest, never one used in the last 15 minutes.
export function dropEmptiestSession() {
  let oldest: Session | undefined;
  for (const session of sessions.values()) {
    if (session.status === "matched" || hasSomeoneHere(session)) continue;
    if (Date.now() - session.lastActive <= AWAY_GRACE_MS) continue;
    if (!oldest || session.lastActive < oldest.lastActive) oldest = session;
  }
  if (oldest) closeSession(oldest);
}

export function startAway(session: Session, member: SessionMember) {
  clearTimeout(member.awayTimer);
  member.graceOver = false;
  member.awayTimer = setTimeout(() => endAway(session, member), AWAY_GRACE_MS);
}

export function endAway(session: Session, member: SessionMember) {
  if (sessions.get(session.code) !== session || session.members.get(member.id) !== member) return;
  if (session.status !== "matched" && !hasSomeoneHere(session)) {
    member.graceOver = true;
    return;
  }
  removeMember(session, member.id);
}

// Someone arrived in a room whose members had all gone quiet. Give those
// members a fresh grace period, so their votes count and they hear of a match.
export function renewAway(session: Session) {
  for (const member of session.members.values()) {
    if (member.graceOver) startAway(session, member);
  }
}

// Keep an active game's host through a temporary disconnect. On deliberate
// leave or grace expiry a connected member can adjust the planned group.
export function passHostIfAway(session: Session) {
  if (session.status === "matched") return;
  const host = session.members.get(session.hostId);
  if (host && (!host.awayTimer || session.status === "swiping")) return;
  const next = [...session.members.values()].find((m) => !m.awayTimer);
  if (next) session.hostId = next.id;
}

// Takes a member out of the room for good: they left on purpose, or stayed
// away too long. An empty room closes, unless it matched: members coming back
// to it still get the result, until the idle sweep.
export function removeMember(session: Session, memberId: string) {
  const member = session.members.get(memberId);
  if (!member) return;
  clearTimeout(member.awayTimer);
  session.members.delete(memberId);

  if (session.members.size === 0) {
    if (session.status !== "matched") sessions.delete(session.code);
    return;
  }

  passHostIfAway(session);
  // Only older apps are left, and none of them can say everyone is here.
  if (session.gathering && ![...session.members.values()].some((m) => m.supportsGathering)) {
    session.gathering = false;
  }
  broadcastToSession(session, {
    type: "member_left",
    memberId,
    session: getSessionState(session),
  });
  // One fewer member lowers the majority, so the likes already in may now
  // be enough.
  settleVotes(session);
}
