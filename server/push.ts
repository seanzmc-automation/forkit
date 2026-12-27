// Match notifications through Expo's push service, so members who left the
// app (or went back to Home) still hear the result. Tokens live only in the
// session's memory and are dropped with it; nothing is persisted.
//
// EXPO_ACCESS_TOKEN is optional: set it only if "enhanced push security" is
// turned on for the Expo project, which then requires it on every send.

import { matchPlaceReference, type Dish, type Meal, type SampleReason } from "../lib/food-data";
import { BELL_CHANNEL, CHIME_CHANNEL, LEGACY_BELL_FILE, MATCH_SOUND_FILE, OLD_CHIME_CHANNEL, type MatchChannel } from "../shared/match-sound";
import { recipeCardFor, recipesKnown } from "./recipe-text";

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";
const EXPO_ACCESS_TOKEN = process.env.EXPO_ACCESS_TOKEN || "";
// APNs rejects payloads over 4 KB; leave room for title, body and envelope.
const MAX_DATA_BYTES = 3000;

const TOKEN_PATTERN = /^Expo(nent)?PushToken\[[A-Za-z0-9_-]{10,100}\]$/;

export type PushTarget = {
  token: string;
  matchChannel?: MatchChannel;
  supportsMatchChime?: boolean;
  known?: number;
};

export function matchPushTarget(
  token: unknown, channel: unknown, known?: number, supportsMatchChime?: unknown,
): PushTarget | undefined {
  if (typeof token !== "string" || !TOKEN_PATTERN.test(token)) return;
  const matchChannel = channel === "default" || channel === BELL_CHANNEL
    || channel === OLD_CHIME_CHANNEL || channel === CHIME_CHANNEL
    ? channel : undefined;
  return { token, matchChannel, known, supportsMatchChime: supportsMatchChime === true };
}

const MEAL_TITLE: Record<Meal, string> = {
  breakfast: "Breakfast is decided!",
  lunch: "Lunch is decided!",
  dinner: "Dinner is decided!",
};

function matchText(dish: Dish, meal: Meal): { title: string; body: string } {
  if (dish.notes) return { title: "It's a match!", body: "Open ForkIt to see your group’s recipe." };
  if (dish.mode === "cook-in") {
    return { title: "It's a match!", body: `Tonight's recipe: ${dish.name}` };
  }
  return {
    title: MEAL_TITLE[meal],
    body: dish.placeId ? "Tap to see your group’s restaurant." : `${dish.name} at ${dish.restaurant}`,
  };
}

// Restaurant details and photos stay in the live room. The place ID can
// reopen Google Maps even after the room expires. Older app versions also
// understand the small dish object carried in the notification.
function dishForPayload(dish: Dish): Partial<Dish> {
  if (dish.placeId) return matchPlaceReference(dish.placeId);
  const fits = (d: Partial<Dish>) => Buffer.byteLength(JSON.stringify(d)) <= MAX_DATA_BYTES;
  if (fits(dish)) return dish;
  const { phone: _phone, website: _website, ...rest } = dish;
  const trimmed: Partial<Dish> = { ...rest, description: dish.description.slice(0, 140) };
  if (fits(trimmed)) return trimmed;
  const { image: _image, photoAuthors: _authors, photoCredit: _credit, placePhotoCredit: _placeCredit, ...noPhoto } = trimmed;
  return { ...noPhoto, image: "" };
}

// Expo's own error codes are single words. Anything else could repeat a token.
const errorCode = (value: unknown) =>
  typeof value === "string" && /^[A-Za-z_]{1,40}$/.test(value) ? value : "unknown";

/**
 * Counts what Expo said about each message. A message without a valid ticket
 * is unknown: it may or may not have been sent, so it is never sent again.
 */
export function countPushTickets(result: unknown, sent: number) {
  const { data, errors } = (result ?? {}) as { data?: unknown; errors?: unknown };
  const tickets: unknown[] = Array.isArray(data) ? data : [];
  const codes = new Set<string>();
  let accepted = 0;
  let rejected = 0;
  for (const ticket of tickets.slice(0, sent)) {
    const { status, details } = (ticket ?? {}) as { status?: unknown; details?: { error?: unknown } };
    if (status === "ok") accepted += 1;
    else if (status === "error") {
      rejected += 1;
      codes.add(errorCode(details?.error));
    }
  }
  if (Array.isArray(errors)) for (const error of errors) codes.add(errorCode(error?.code));
  return {
    accepted, rejected, unknown: sent - accepted - rejected,
    extra: Math.max(0, tickets.length - sent), codes: [...codes],
  };
}

export async function sendMatchPush(
  targets: Iterable<PushTarget>,
  code: string,
  dish: Dish,
  meal: Meal = "dinner",
  sample?: SampleReason
): Promise<void> {
  const recipients = new Map<string, PushTarget>();
  for (const target of targets) recipients.set(target.token, target);
  if (!recipients.size) return;
  const { title, body } = matchText(dish, meal);
  const messages = [...recipients.values()].map(({ token, matchChannel, supportsMatchChime, known }) => ({
    to: token,
    title,
    body,
    // Both generations of iOS register "default". Select only a bundled sound.
    sound: !matchChannel ? "default"
      : supportsMatchChime || matchChannel === OLD_CHIME_CHANNEL || matchChannel === CHIME_CHANNEL
        ? MATCH_SOUND_FILE : LEGACY_BELL_FILE,
    channelId: matchChannel ?? "default",
    // sample lets the match screen say why a sample room's places are made up.
    data: dish.notes ? { type: "match", code, reopen: true }
      : { type: "match", code, meal, sample, dish: dishForPayload(recipeCardFor(dish, recipesKnown(known))) },
  }));
  try {
    const res = await fetch(EXPO_PUSH_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        ...(EXPO_ACCESS_TOKEN ? { Authorization: `Bearer ${EXPO_ACCESS_TOKEN}` } : {}),
      },
      body: JSON.stringify(messages),
      signal: AbortSignal.timeout(10_000),
    });
    const count = countPushTickets(await res.json().catch(() => null), messages.length);
    // Log counts and error codes only, never the tokens or Expo's messages.
    if (!res.ok || count.accepted !== messages.length || count.extra) {
      console.warn(
        `Match push: HTTP ${res.status}, ${messages.length} sent, ${count.accepted} accepted, ` +
          `${count.rejected} rejected, ${count.unknown} unknown` +
          (count.extra ? `, ${count.extra} extra tickets` : "") +
          (count.codes.length ? ` (${count.codes.join(", ")})` : "")
      );
    }
  } catch (error) {
    console.warn(`Match push: no reply, ${messages.length} unknown (${error instanceof Error ? error.name : "unknown"})`);
  }
}
