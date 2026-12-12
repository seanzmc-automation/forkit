import type { Deck, Dish, Meal, SessionMode } from "../lib/food-data";
import { cardKey, groupCards, likesNeeded, winnerKey } from "../shared/voting";

export interface MatchableMember {
  id: string;
  swipes: Record<string, "like" | "pass">;
}

export interface MatchableSession {
  mode: SessionMode;
  expectedCount?: number;
  deck?: Deck;
  dishes: Dish[];
  members: Map<string, MatchableMember>;
  status: "lobby" | "swiping" | "matched";
  matchedRestaurant?: string;
  matchedDish?: Dish;
}

export interface OpeningPeriod {
  open?: { day: number; hour?: number; minute?: number };
  close?: { day: number; hour?: number; minute?: number };
}

export function pickRandom<T>(arr: T[], count: number): T[] {
  const shuffled = [...arr].sort(() => Math.random() - 0.5);
  return shuffled.slice(0, Math.min(count, shuffled.length));
}

export function checkForMatch(session: MatchableSession): boolean {
  if (session.status !== "swiping") return false;
  const majority = likesNeeded(session.members.size, session.expectedCount);
  if (majority > session.members.size) return false;
  // Each person counts once per winner, even in a by-dish deck. Pick an
  // actual liked dish to show. Resolve ties independently of join/replay order.
  const choices = new Map<string, { voters: Set<string>; dish: Dish; likes: number }>();
  for (const dish of session.dishes) {
    const key = winnerKey(dish);
    let likes = 0;
    for (const member of session.members.values()) {
      if (member.swipes[dish.id] !== "like") continue;
      let choice = choices.get(key);
      if (!choice) {
        choice = { voters: new Set(), dish, likes: 0 };
        choices.set(key, choice);
      }
      choice.voters.add(member.id);
      ++likes;
      if (likes > choice.likes || (likes === choice.likes && dish.id < choice.dish.id)) {
        choice.likes = likes;
        choice.dish = dish;
      }
    }
  }
  const winner = [...choices.values()].filter(item => item.voters.size >= majority)
    .sort((a, b) => b.voters.size - a.voters.size || a.dish.id.localeCompare(b.dish.id))[0];
  if (!winner) return false;
  session.status = "matched";
  session.matchedRestaurant = session.mode === "cook-in" ? winner.dish.name : winner.dish.restaurant;
  session.matchedDish = winner.dish;
  return true;
}

// Swipes a reconnecting swipe screen replays in its join. Only votes on this
// room's dishes count; anything else in the message is ignored.
export function replayedSwipes(
  session: Pick<MatchableSession, "status" | "dishes" | "deck">,
  raw: unknown
): Record<string, "like" | "pass"> {
  const swipes: Record<string, "like" | "pass"> = {};
  if (session.status !== "swiping" || !raw || typeof raw !== "object") return swipes;
  const known = new Map(session.dishes.map(dish => [dish.id, cardKey(dish, session.deck === "dishes")]));
  const seen = new Set<string>();
  for (const [dishId, vote] of Object.entries(raw)) {
    const key = known.get(dishId);
    if (key === undefined || seen.has(key) || (vote !== "like" && vote !== "pass")) continue;
    swipes[dishId] = vote;
    seen.add(key);
  }
  return swipes;
}

// Prevent a second vote on a different dish on an already-swiped card.
// A user can undo the first vote before choosing a different dish.
export function mayVoteOn(session: Pick<MatchableSession, "deck" | "dishes">, member: MatchableMember, dishId: string) {
  const dish = session.dishes.find(item => item.id === dishId);
  if (!dish) return false;
  if (session.deck === "dishes" || dish.mode === "cook-in") return true;
  const place = winnerKey(dish);
  return !session.dishes.some(other => other.id !== dishId && winnerKey(other) === place &&
    Object.hasOwn(member.swipes, other.id));
}

// How many cards the deck has: one per dish in a dish deck, one per
// restaurant in a place deck (the app shows a place's dishes together), one
// per recipe in cook-in.
export function cardCount(session: Pick<MatchableSession, "deck" | "dishes">): number {
  if (session.deck === "dishes") return session.dishes.length;
  return new Set(session.dishes.map(winnerKey)).size;
}

// Everyone still in the room has swiped every card (each swipe is one card),
// and nothing matched.
export function roundFinished(
  session: Pick<MatchableSession, "status" | "deck" | "dishes" | "members" | "expectedCount">
): boolean {
  const cards = cardCount(session);
  return (
    session.status === "swiping" &&
    session.members.size >= (session.expectedCount ?? 1) &&
    [...session.members.values()].every((m) => Object.keys(replayedSwipes(session, m.swipes)).length === cards)
  );
}

// The places in a shuffled order, each with its dishes in their order.
function shuffledPlaces(dishes: Dish[]): Dish[][] {
  const places = groupCards(dishes, false);
  return pickRandom(places, places.length);
}

// Whether dishes still to deal can go out with no place twice in a row when
// the next one can't be `banned` (the place just dealt): no place may have
// more dishes left than the others have to go between them.
function canSpread(left: number[], banned: number): boolean {
  const total = left.reduce((a, b) => a + b, 0);
  return left.every((n, p) => n <= total - n + (p === banned ? 0 : 1));
}

// A deck in the order to deal it. By place: the places shuffled, each one's
// dishes kept together for its card. By dish: one dish from each place in
// turn, so the same place (and its photo, often the same storefront) never
// comes up twice in a row unless it's the only one left. A place with more
// dishes than the rest jumps its turn when waiting would leave it alone at
// the end.
export function dealDeck(dishes: Dish[], deck: Deck | undefined): Dish[] {
  const places = shuffledPlaces(dishes);
  if (deck !== "dishes") return places.flat();
  const left = places.map((p) => p.length);
  const dealt: Dish[] = [];
  let turn = 0;
  let last = -1;
  while (dealt.length < dishes.length) {
    const order = places.map((_, i) => (turn + i) % places.length);
    const open = order.filter((p) => left[p] > 0 && p !== last);
    // With no way around a repeat (one place has most of the deck), the
    // biggest goes first so it's split up as much as it can be.
    const pick =
      open.find((p) => {
        left[p]--;
        const ok = canSpread(left, p);
        left[p]++;
        return ok;
      }) ??
      open.reduce<number | undefined>((a, p) => (a === undefined || left[p] > left[a] ? p : a), undefined) ??
      last;
    dealt.push(places[pick][places[pick].length - left[pick]]);
    left[pick]--;
    last = pick;
    turn = pick + 1;
  }
  return dealt;
}

// When a room's meal is: today at the meal's usual hour, or right now when
// that falls within the meal, or tomorrow when today's has passed. In the
// client's local time, which is the nearby places' time too.
const MEAL_WINDOWS: Record<Meal, { from: number; to: number; usual: number }> = {
  breakfast: { from: 4 * 60, to: 10 * 60 + 30, usual: 8 * 60 + 30 },
  lunch: { from: 10 * 60 + 30, to: 15 * 60, usual: 12 * 60 + 30 },
  dinner: { from: 15 * 60, to: 24 * 60, usual: 18 * 60 + 30 },
};

export function mealTime(meal: Meal, day: number, minutes: number): { day: number; minutes: number } {
  const w = MEAL_WINDOWS[meal];
  if (minutes >= w.from && minutes < w.to) return { day, minutes };
  // Just past midnight still counts as the evening before.
  if (meal === "dinner" && minutes < 2 * 60) return { day, minutes };
  if (minutes < w.from) return { day, minutes: w.usual };
  return { day: (day + 1) % 7, minutes: w.usual };
}

const WEEK = 7 * 24 * 60;

// Whether a place is open at a time of the week, from Places'
// regularOpeningHours periods (day 0 = Sunday, like Date.getDay()). No
// hours listed counts as open: better a card than a missing restaurant.
export function openAt(periods: OpeningPeriod[] | undefined, at: { day: number; minutes: number }): boolean {
  if (!periods?.length) return true;
  const t = at.day * 24 * 60 + at.minutes;
  const toWeek = (p: { day: number; hour?: number; minute?: number }) =>
    p.day * 24 * 60 + (p.hour ?? 0) * 60 + (p.minute ?? 0);
  return periods.some((p) => {
    if (!p.open) return false;
    // An open with no close is open around the clock.
    if (!p.close) return true;
    const open = toWeek(p.open);
    let close = toWeek(p.close);
    if (close <= open) close += WEEK;
    return (t >= open && t < close) || (t + WEEK >= open && t + WEEK < close);
  });
}
