import type { Dish, Meal, SampleReason } from "./food-data";
import type { ReviewedSwipe } from "./swipe-review";

type Result = { dish: Dish; code?: string; meal?: Meal; sample?: SampleReason; swipes?: ReviewedSwipe[] };
let pending: Result | undefined;

// Routes carry only the room code. A reload or an intentionally content-free
// push rejoins with the same device credential to retrieve a live result.
export function matchRoute(result: Result | { code: string; dish?: undefined }) {
  pending = result.dish ? result : undefined;
  if (!result.dish) return { pathname: "/swipe/[code]", params: { code: result.code } } as const;
  return { pathname: "/match", params: { code: result.code } } as const;
}

export function resultFor(code?: string) {
  return pending?.code === code ? pending : undefined;
}

// Once mounted, the screen owns the only review copy. A later visit must
// rejoin the room, even when the same tab goes back through its history.
export function releaseResult(result: Result | undefined) {
  if (pending === result) pending = undefined;
}
