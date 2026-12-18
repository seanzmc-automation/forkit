import type { Dish, Meal, SampleReason } from "./food-data";
import type { ReviewedSwipe } from "./swipe-review";
import { getTabMatchRecoveryCode, setTabMatchRoom } from "./tab-storage";

type Result = { dish: Dish; code?: string; meal?: Meal; sample?: SampleReason; swipes?: ReviewedSwipe[] };
let pending: Result | undefined;

// Result routes carry no room code so browser URLs and history stay free of
// active codes. On web, record either the room code that produced the result
// or a solo marker in tab storage so reloading /match only recovers a matching
// room and never falls back to an unrelated active room.
export function matchRoute(result: Result | { code: string; dish?: undefined }) {
  pending = result.dish ? result : undefined;
  if (!result.dish) return { pathname: "/swipe/[code]", params: { code: result.code } } as const;
  setTabMatchRoom(result.code);
  return { pathname: "/match" } as const;
}

export function resolveMatchRecoveryCode(paramCode: string | undefined, isWeb: boolean): string | undefined {
  if (paramCode) return paramCode;
  return isWeb ? getTabMatchRecoveryCode() : undefined;
}

export function resultFor(code?: string) {
  if (!pending) return undefined;
  if (code !== undefined) return pending.code === code ? pending : undefined;
  return pending;
}

// Once mounted, the screen owns the only review copy. A later visit must
// rejoin the room, even when the same tab goes back through its history.
export function releaseResult(result: Result | undefined) {
  if (pending === result) pending = undefined;
}
