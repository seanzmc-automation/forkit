import type { Deck, Dish, Meal, SessionMode } from "../lib/food-data";
import { cardKey, groupCards, likesNeeded, winnerKey } from "../shared/voting";

export interface MatchableMember {
  id: string;
  swipes: Record<string, "like" | "pass">;
  // Set while this member's socket is closed.
  awayTimer?: unknown;
}

export interface MatchableSession {
  mode: SessionMode;
  expectedCount?: number;
  // Friends are still joining. A match waits until someone says everyone is here.
  gathering?: boolean;
  deck?: Deck;
  dishes: Dish[];
  // The whole deck, kept while a final round deals only part of it.
  fullDishes?: Dish[];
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

function findWinner(session: MatchableSession, expectedCount?: number): Dish | undefined {
  if (session.status !== "swiping") return;
  const majority = likesNeeded(session.members.size, expectedCount);
  if (majority > session.members.size) return;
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
  return winner?.dish;
}

// Whether a gathering room would match right now if everyone were here.
export function matchReady(session: MatchableSession): boolean {
  return !!session.gathering && !!findWinner(session);
}

export function checkForMatch(session: MatchableSession): boolean {
  if (session.gathering) return false;
  const dish = findWinner(session, session.expectedCount);
  if (!dish) return false;
  session.status = "matched";
  session.matchedRestaurant = session.mode === "cook-in" ? dish.name : dish.restaurant;
  session.matchedDish = dish;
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

// Everyone here has swiped every card (each swipe is one card), and nothing
// matched. Members who are away join the next round when they come back, so one
// person who put their phone down can't hold up the rest.
export function roundFinished(session: MatchableSession): boolean {
  const cards = cardCount(session);
  const here = [...session.members.values()].filter((m) => !m.awayTimer);
  return (
    session.status === "swiping" &&
    !matchReady(session) &&
    here.length > 0 &&
    session.members.size >= (session.expectedCount ?? 1) &&
    here.every((m) => Object.keys(replayedSwipes(session, m.swipes)).length === cards)
  );
}

// Everything in play in the room, including cards a final round leaves out for
// now. Rules about what a room contains must use this, not the current cards.
export function wholeDeck(session: { dishes: Dish[]; fullDishes?: Dish[] }): Dish[] {
  return session.fullDishes ?? session.dishes;
}

// Short enough to settle dinner, long enough for a big group's favorites.
export const FINAL_ROUND_CARDS = 8;

// The cards at least one member liked, the most liked first when there are too
// many. A place keeps all its dishes, as it had on its card. Dealt in a shuffled
// order, so the deck doesn't say which ones are ahead.
export function finalRoundDishes(session: Pick<MatchableSession, "deck" | "dishes" | "members">): Dish[] {
  const members = [...session.members.values()];
  const cards = groupCards(session.dishes, session.deck === "dishes")
    .map((dishes) => ({
      dishes,
      likes: members.filter((m) => dishes.some((dish) => m.swipes[dish.id] === "like")).length,
    }))
    .filter((card) => card.likes > 0);
  const kept = pickRandom(cards, cards.length)
    .sort((a, b) => b.likes - a.likes)
    .slice(0, FINAL_ROUND_CARDS);
  return dealDeck(kept.flatMap((card) => card.dishes), session.deck);
}

// Whether a round that ended without a match can go to a final one. A final
// round never leads to another, or the same few cards could come up forever.
export function finalRoundReady(session: MatchableSession): boolean {
  return (
    !session.fullDishes &&
    session.members.size > 1 &&
    roundFinished(session) &&
    [...session.members.values()].some((m) => Object.values(m.swipes).includes("like"))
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
