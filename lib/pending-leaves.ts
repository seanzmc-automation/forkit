import { useSyncExternalStore } from "react";
import { AppState, Platform } from "react-native";
import { fetch } from "expo/fetch";
import * as SecureStore from "expo-secure-store";
import {
  enqueuePendingLeave,
  flushPendingLeaveQueue,
  nextPendingLeaveRetryDelayMs,
  parsePendingLeaves,
  PENDING_LEAVE_REQUEST_TIMEOUT_MS,
  type PendingLeave,
} from "./pending-leaves-logic";
import { tabGet, tabSet } from "./tab-storage";
import { getApiUrl } from "./query-client";

const PENDING_LEAVES_KEY = "forkit_pending_leaves";
const SECURE_STORE_OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};

let queue: PendingLeave[] = [];
// Leaves still waiting after a delivery attempt. Every leave passes through the
// queue, so only these are worth telling the person about.
let overdue = 0;
let hydrated = false;
let hydratePromise: Promise<void> | null = null;
let flushPromise: Promise<void> | null = null;
let flushRequested = false;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let retryAttempt = 0;
let retriesPaused = false;
const listeners = new Set<() => void>();

function clearRetryTimer() {
  if (retryTimer !== null) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
}

function isAppForegrounded(): boolean {
  if (Platform.OS === "web") {
    return typeof document === "undefined" || document.visibilityState !== "hidden";
  }
  return AppState.currentState !== "background" && AppState.currentState !== "inactive";
}

function scheduleRetry() {
  clearRetryTimer();
  if (retriesPaused || !isAppForegrounded()) return;
  const delay = nextPendingLeaveRetryDelayMs(retryAttempt, queue, Date.now());
  if (delay === null) {
    if (queue.length > 0) {
      overdue = 0;
      setQueue([]);
      void persistQueue([]);
    }
    retryAttempt = 0;
    return;
  }
  retryAttempt += 1;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    void flushPendingLeaves();
  }, delay);
}

function notify() {
  listeners.forEach((listener) => listener());
}

function setQueue(next: PendingLeave[]) {
  queue = next;
  notify();
}

async function persistQueue(next: PendingLeave[]): Promise<void> {
  if (Platform.OS === "web") {
    tabSet(PENDING_LEAVES_KEY, next.length ? JSON.stringify(next) : null);
    return;
  }
  try {
    if (next.length === 0) {
      await SecureStore.deleteItemAsync(PENDING_LEAVES_KEY, SECURE_STORE_OPTIONS);
    } else {
      await SecureStore.setItemAsync(
        PENDING_LEAVES_KEY,
        JSON.stringify(next),
        SECURE_STORE_OPTIONS
      );
    }
  } catch {
    /* Best-effort persistence; in-memory queue stays active until next flush. */
  }
}

async function ensureHydrated(): Promise<void> {
  if (hydrated) return;
  if (!hydratePromise) {
    hydratePromise = (async () => {
      try {
        const raw = Platform.OS === "web" ? tabGet(PENDING_LEAVES_KEY)
          : await SecureStore.getItemAsync(PENDING_LEAVES_KEY, SECURE_STORE_OPTIONS);
        const parsed = parsePendingLeaves(raw, Date.now());
        let merged = parsed;
        for (const item of queue) {
          merged = enqueuePendingLeave(merged, item, item.queuedAt);
        }
        setQueue(merged);
        if (raw && merged.length === 0) {
          await persistQueue([]);
        }
      } catch {
        /* Keep any in-memory queue items if SecureStore cannot be read. */
      } finally {
        hydrated = true;
      }
    })();
  }
  await hydratePromise;
}

async function deliverLeave(entry: PendingLeave): Promise<number | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), PENDING_LEAVE_REQUEST_TIMEOUT_MS);
  try {
    const url = new URL("/api/sessions/leave", getApiUrl()).toString();
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code: entry.code,
        userId: entry.memberId,
        reconnectToken: entry.reconnectToken,
      }),
      signal: controller.signal,
      // Lets a browser finish the request if the tab closes right after leaving.
      keepalive: true,
    });
    return res.status;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

function mergeAfterFlush(
  snapshot: PendingLeave[],
  remaining: PendingLeave[],
  current: PendingLeave[]
): PendingLeave[] {
  const snapshotTime = new Map(
    snapshot.map((entry) => [`${entry.code}:${entry.memberId}`, entry.queuedAt])
  );
  let merged = remaining;
  for (const entry of current) {
    const prevTime = snapshotTime.get(`${entry.code}:${entry.memberId}`);
    if (prevTime === undefined || entry.queuedAt > prevTime) {
      merged = enqueuePendingLeave(merged, entry, entry.queuedAt);
    }
  }
  return merged;
}

/**
 * Pauses automatic foreground retry timers when the app leaves the active state.
 */
export function pausePendingLeaveRetries(): void {
  retriesPaused = true;
  clearRetryTimer();
}

/**
 * Resumes automatic foreground retries and triggers an immediate flush if needed.
 */
export function resumePendingLeaveRetries(): void {
  retriesPaused = false;
  if (queue.length > 0 || !hydrated) {
    void flushPendingLeaves({ resetBackoff: true });
  }
}

/**
 * Loads persisted offline leave entries on launch and flushes any unexpired ones.
 */
export async function hydratePendingLeaves(): Promise<void> {
  retriesPaused = false;
  await ensureHydrated();
  if (queue.length > 0) {
    await flushPendingLeaves({ resetBackoff: true });
  }
}

/**
 * Saves a Leave group request in protected storage, then sends it right away.
 * It stays queued and is retried until the server confirms it.
 */
export async function queuePendingLeave(item: {
  code: string;
  memberId: string;
  reconnectToken: string;
}): Promise<void> {
  setQueue(enqueuePendingLeave(queue, item, Date.now()));
  await ensureHydrated();
  const next = enqueuePendingLeave(queue, item, Date.now());
  setQueue(next);
  await persistQueue(next);
  void flushPendingLeaves({ resetBackoff: true });
}

/**
 * Sends queued leaves via `POST /api/sessions/leave` until
 * acknowledged, rejected as invalid/missing, or expired after 65 minutes.
 */
export function flushPendingLeaves(options?: { resetBackoff?: boolean }): Promise<void> {
  if (options?.resetBackoff) {
    retryAttempt = 0;
    clearRetryTimer();
  }
  if (flushPromise) {
    flushRequested = true;
    return flushPromise;
  }
  clearRetryTimer();
  flushPromise = (async () => {
    try {
      do {
        flushRequested = false;
        await ensureHydrated();
        const snapshot = queue;
        if (snapshot.length === 0) continue;
        const remaining = await flushPendingLeaveQueue(snapshot, Date.now(), deliverLeave);
        const merged = mergeAfterFlush(snapshot, remaining, queue);
        overdue = remaining.length;
        setQueue(merged);
        await persistQueue(merged);
      } while (flushRequested && queue.length > 0);
    } finally {
      flushPromise = null;
      if (queue.length === 0) {
        retryAttempt = 0;
        clearRetryTimer();
      } else {
        scheduleRetry();
      }
    }
  })();
  return flushPromise;
}

/** Leaves that have already failed to send at least once. */
export function useOverdueLeaveCount(): number {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => overdue,
    () => 0
  );
}
