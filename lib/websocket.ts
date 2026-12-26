import { decodeDeck, type WireDeck } from "../shared/menu-deck";
import { getApiUrl } from "./query-client";
import type { Deck, Dish, Meal, SampleReason, SessionMode } from "./food-data";

export function getWsUrl(): string {
  const apiUrl = getApiUrl();
  // http -> ws, https -> wss, so local dev over plain http still connects
  const wsUrl = apiUrl.replace(/^http(s?):\/\//, "ws$1://");
  return wsUrl.replace(/\/$/, "") + "/ws";
}

export type SessionState = {
  code: string;
  hostId: string;
  // An exact size set by a 1.0.9 test build. Null when using the current
  // number of members, omitted on older servers.
  expectedCount?: number | null;
  // Friends are still joining, so a match waits for "Everyone's here".
  // matchReady says one is waiting, never which. Absent from older servers.
  gathering?: boolean;
  matchReady?: boolean;
  // finalReady: this round ended with no match but someone liked something, so
  // new_round can ask for a final one. finalRound: this round is it. Both
  // absent from older servers.
  finalReady?: boolean;
  finalRound?: boolean;
  shortlist?: boolean;
  status: "lobby" | "swiping" | "matched";
  mode: SessionMode;
  // Dine-out rooms only; absent from older servers.
  meal?: Meal;
  // Dine-out rooms only: one card per place or per dish. Absent from older
  // servers, which always dealt by place.
  deck?: Deck;
  radius?: number;
  // Dine-out rooms using made-up restaurants; absent from older servers.
  sample?: SampleReason;
  // Which round of swiping this is, from 1; repeat when this round's deck is
  // the last one's reshuffled. Absent from older servers.
  round?: number;
  repeat?: boolean;
  // swiped: how many swipes the server holds for that member; away: their
  // socket is closed but they keep their place for a while. Both absent from
  // older servers.
  members: { id: string; name: string; swiped?: number; away?: boolean }[];
  matchedRestaurant?: string;
  matchedDish?: Dish;
};

// On join the client sends its code, room-scoped userId, private reconnectToken
// (never broadcast; required to reclaim a protected member slot),
// supportsSwipeCounts, supportsMenuDeck, supportsGathering, recipeCount (how many built-in
// recipes this app has, so the server writes out newer ones) and optional
// pushToken / swipes / round.
// supportsRecipeSafety replaces supportsPersonalRecipes. Never send the legacy
// flag to servers that cannot enforce blocks. Personal decks check recipeBlocks
// (up to 128 SHA-256 room digests) before returning any shared text or replay.
// The server assigns a unique preset food alias per room (shown in members[].name) and
// ignores any free-text name from older clients. Older clients that omit
// reconnectToken can still join and reconnect as unprotected legacy members,
// but cannot replace protected ones. A join or push_token with a token may
// also send matchChannel (the channel this device has) and supportsMatchChime
// (true only for builds bundling match_chime.wav, including iOS on "default").
// Other client messages: reroll_alias (swaps the current member's alias for
// another unused preset alias; legacy set_name is ignored by the server),
// push_token, start, set_gathering (anyone: true while friends are still joining,
// false for "Everyone's here", which also clears an exact size), set_group_size
// (host only, sent by 1.0.9 test builds), swipe and undo (each with its round, so a vote on an
// earlier round's deck is dropped), new_round (once everyone who isn't away has
// swiped through with no match; with final: true, only the cards someone liked
// come back), leave (left the room on purpose, so the server drops the
// member at once instead of keeping them as away), ping. Received by the client:
export type WsMessage = RoomMessage<Dish[]>;
type RoomMessage<DeckPayload> =
  | { type: "joined"; session: SessionState; dishes: DeckPayload; isHost: boolean; inviteOrigin?: string }
  | { type: "member_joined"; session: SessionState }
  | { type: "member_left"; memberId: string; session: SessionState }
  | { type: "game_started"; session: SessionState; dishes: DeckPayload }
  | { type: "swipe_update"; memberId: string; swiped: number }
  // Older servers used deltas. Read them during a rolling update.
  | { type: "swipe_update"; memberId: string; vote: "like" | "pass" | "undo" }
  // A personal result can replay after the away timer expires, with this
  // room's original credential, until Leave group or room expiry.
  | { type: "match"; session: SessionState; dish: Dish; replayed?: boolean }
  // Someone asked for another round; its deck follows in new_round.
  | { type: "round_loading" }
  | { type: "new_round"; session: SessionState; dishes: DeckPayload }
  | { type: "error"; message: string }
  | { type: "pong" };

// From here on the screen and reducer only see the original, ordered cards.
export function readRoomMessage(raw: string): WsMessage {
  const message = JSON.parse(raw) as RoomMessage<WireDeck>;
  if ("dishes" in message) return { ...message, dishes: decodeDeck(message.dishes) };
  return message;
}
