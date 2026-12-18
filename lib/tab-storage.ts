import { normalizeRoomCode } from "../shared/room-code";

export const TAB_ACTIVE_ROOM_KEY = "forkit:active-room";
export const TAB_HOSTED_ROOM_KEY = "forkit:hosted-room";
export const TAB_MATCH_ROOM_KEY = "forkit:match-room";
export const TAB_INVITE_CODE_KEY = "forkit:invite";
// Never matches ROOM_CODE_PATTERN (/^[A-Z0-9]{4,8}$/), so a solo result cannot
// be mistaken for a room code on reload.
export const TAB_MATCH_SOLO_MARKER = "solo:none";

// sessionStorage survives a reload and is isolated to an origin and tab.
// Some embedded browsers deny access; callers check the boolean result from
// tabSet / setTab*Code and keep #CODE in the URL fragment (or skip recovery)
// rather than clearing the only remaining copy of the room code.
export function tabGet(key: string): string | null {
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

export function tabSet(key: string, value: string | null): boolean {
  try {
    if (value === null) window.sessionStorage.removeItem(key);
    else window.sessionStorage.setItem(key, value);
    return true;
  } catch {
    // Storage can also become unavailable after the initial read.
    return false;
  }
}

function getScopedRoomCode(key: string): string | undefined {
  return normalizeRoomCode(tabGet(key));
}

function setScopedRoomCode(key: string, code: string): boolean {
  const normalized = normalizeRoomCode(code);
  if (!normalized) return false;
  return tabSet(key, normalized);
}

function clearScopedRoomCode(key: string, expectedCode?: string): void {
  if (expectedCode !== undefined) {
    const normalized = normalizeRoomCode(expectedCode);
    if (!normalized || getScopedRoomCode(key) !== normalized) return;
  }
  tabSet(key, null);
}

// Joined room owned by /swipe.
export function getTabRoomCode(): string | undefined {
  return getScopedRoomCode(TAB_ACTIVE_ROOM_KEY);
}

export function setTabRoomCode(code: string): boolean {
  return setScopedRoomCode(TAB_ACTIVE_ROOM_KEY, code);
}

export function clearTabRoomCode(expectedCode?: string): void {
  clearScopedRoomCode(TAB_ACTIVE_ROOM_KEY, expectedCode);
}

// Hosted room owned by Home (/?room=1). Kept separate from TAB_ACTIVE_ROOM_KEY
// so a tab that hosts one room and joins another restores each screen to its
// own room on refresh.
export function getTabHostedRoomCode(): string | undefined {
  return getScopedRoomCode(TAB_HOSTED_ROOM_KEY);
}

export function setTabHostedRoomCode(code: string): boolean {
  return setScopedRoomCode(TAB_HOSTED_ROOM_KEY, code);
}

export function clearTabHostedRoomCode(expectedCode?: string): void {
  clearScopedRoomCode(TAB_HOSTED_ROOM_KEY, expectedCode);
}

// Match result room ownership for /match reloads. Records either the room code
// that produced the result or TAB_MATCH_SOLO_MARKER for a codeless/solo result.
export function getTabMatchRecoveryCode(): string | undefined {
  return getScopedRoomCode(TAB_MATCH_ROOM_KEY);
}

export function setTabMatchRoom(code?: string): boolean {
  const normalized = normalizeRoomCode(code);
  return tabSet(TAB_MATCH_ROOM_KEY, normalized ?? TAB_MATCH_SOLO_MARKER);
}

export function clearTabMatchRoom(expectedCode?: string): void {
  clearScopedRoomCode(TAB_MATCH_ROOM_KEY, expectedCode);
}

// Clear a specific room from every screen-role key that currently points to it
// (used on explicit Leave group or reported room expiry), leaving other rooms
// in the same tab untouched.
export function forgetTabRoom(code?: string): void {
  const normalized = normalizeRoomCode(code);
  if (!normalized) return;
  clearTabRoomCode(normalized);
  clearTabHostedRoomCode(normalized);
  clearTabMatchRoom(normalized);
}

export function clearTabInviteCode(): void {
  tabSet(TAB_INVITE_CODE_KEY, null);
}

// Persist a room code arriving via /swipe#CODE and scrub the hash only when
// sessionStorage retains it (or when the hash is invalid). If a browser blocks
// sessionStorage, keeping #CODE preserves reload recovery without sending the
// code to the server.
export function syncSwipeHashUrl(
  code: string | undefined,
  fromHash: boolean,
  win: { history?: Pick<History, "state" | "replaceState"> } | undefined =
    typeof window !== "undefined" ? window : undefined,
): boolean {
  if (!fromHash) return false;
  let shouldScrub = !code;
  if (code) {
    if (setTabRoomCode(code)) {
      clearTabInviteCode();
      shouldScrub = true;
    }
  }
  if (shouldScrub && win?.history) {
    try {
      win.history.replaceState(win.history.state, "", "/swipe");
      return true;
    } catch {
      // Ignore history restrictions in embedded webviews.
    }
  }
  return false;
}

const release = new Map<string, () => void>();

// Opening or duplicating a tab can copy its initial sessionStorage. A copied
// credential must not displace the original tab's live WebSocket. Browsers
// release the lock when the document goes away, including on refresh.
export async function claimTabSeat(memberId: string): Promise<boolean> {
  // A duplicated tab can have no opener. Without an exclusive lock only a
  // reload is evidence that the same document's tab is reclaiming its seat.
  const isReload = () => {
    const nav = performance.getEntriesByType?.("navigation")[0] as PerformanceNavigationTiming | undefined;
    return nav?.type === "reload";
  };
  if (!navigator.locks) return isReload();
  return new Promise(resolve => {
    void navigator.locks.request("forkit:" + memberId, { ifAvailable: true }, lock => {
      resolve(!!lock);
      if (lock) return new Promise<void>(done => release.set(memberId, done));
    }).catch(() => resolve(isReload()));
  });
}

export function releaseTabSeat(memberId: string) {
  release.get(memberId)?.();
  release.delete(memberId);
}
