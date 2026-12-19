import { MAX_MEMBERS_PER_SESSION } from "../shared/voting";
import type { IncomingMessage } from "node:http";

// Server-wide resource budgets to bound paid upstream Places work and protect
// the single-process in-memory server against bursty or abusive traffic.
export const MAX_ACTIVE_SESSIONS = 500;
export { MAX_MEMBERS_PER_SESSION };
export const MAX_MEMBER_TOKENS_PER_SESSION = MAX_MEMBERS_PER_SESSION * 4;

export const MAX_WS_PAYLOAD_BYTES = 16 * 1024;
export const MAX_WS_CONNECTIONS = 1000;
export const MAX_WS_CONNECTIONS_PER_IP = 30;
export const WS_MESSAGES_PER_WINDOW = 60;
export const WS_WINDOW_MS = 10_000;

export const SESSION_CREATE_PER_IP = 20;
export const SESSION_CREATE_WINDOW_MS = 10 * 60_000;

export const FAILED_LOOKUP_PER_IP = 30;
export const FAILED_LOOKUP_WINDOW_MS = 10 * 60_000;

export const PLACES_SEARCH_PER_IP = 8;
export const PLACES_SEARCH_WINDOW_MS = 10 * 60_000;
export const PLACES_SEARCH_GLOBAL = 60;
export const PLACES_SEARCH_GLOBAL_WINDOW_MS = 10 * 60_000;
export const MAX_CONCURRENT_PLACES_SEARCHES = 4;
export const PLACES_CONCURRENCY_WAIT_MS = 4_500;
export const MAX_QUEUED_PLACES_SEARCHES = 16;

export class SlidingWindowLimiter {
  private readonly buckets = new Map<string, number[]>();

  constructor(
    private readonly maxCount: number,
    private readonly windowMs: number,
    private readonly maxKeys = 5000
  ) {}

  private activeTimestamps(key: string, now: number): number[] {
    const cutoff = now - this.windowMs;
    const prev = this.buckets.get(key);
    if (!prev) return [];
    const active = prev.filter((ts) => ts > cutoff);
    if (active.length === 0) {
      this.buckets.delete(key);
    } else if (active.length !== prev.length) {
      this.buckets.set(key, active);
    }
    return active;
  }

  private pruneIfNeeded(now: number) {
    if (this.buckets.size <= this.maxKeys) return;
    const cutoff = now - this.windowMs;
    for (const [key, timestamps] of this.buckets) {
      if (timestamps.every((ts) => ts <= cutoff)) {
        this.buckets.delete(key);
      }
    }
    while (this.buckets.size > this.maxKeys) {
      const oldest = this.buckets.keys().next().value;
      if (oldest === undefined) break;
      this.buckets.delete(oldest);
    }
  }

  canAllow(key: string, now = Date.now()): boolean {
    return this.activeTimestamps(key, now).length < this.maxCount;
  }

  record(key: string, now = Date.now()): void {
    const active = this.activeTimestamps(key, now);
    active.push(now);
    this.buckets.set(key, active);
    this.pruneIfNeeded(now);
  }

  allow(key: string, now = Date.now()): boolean {
    if (!this.canAllow(key, now)) return false;
    this.record(key, now);
    return true;
  }

  // Drops every key whose requests have all left the window. Without this, a
  // client that never returns keeps its key (a raw IP address) until the
  // process restarts.
  sweep(now = Date.now()): void {
    const cutoff = now - this.windowMs;
    for (const [key, timestamps] of this.buckets) {
      const active = timestamps.filter((ts) => ts > cutoff);
      if (active.length === 0) this.buckets.delete(key);
      else if (active.length !== timestamps.length) this.buckets.set(key, active);
    }
  }

  get size(): number {
    return this.buckets.size;
  }

  reset(): void {
    this.buckets.clear();
  }
}

export class ConcurrencyGate {
  private current = 0;
  private readonly waiters: {
    resolve: (release: (() => void) | null) => void;
    timer: ReturnType<typeof setTimeout>;
  }[] = [];

  constructor(
    private readonly maxConcurrent: number,
    private readonly maxQueued = MAX_QUEUED_PLACES_SEARCHES
  ) {}

  get inFlight(): number {
    return this.current;
  }

  get queued(): number {
    return this.waiters.length;
  }

  private makeRelease(): () => void {
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const next = this.waiters.shift();
      if (next) {
        clearTimeout(next.timer);
        // Transfer the in-flight slot directly so queued callers keep FIFO order.
        next.resolve(this.makeRelease());
        return;
      }
      this.current = Math.max(0, this.current - 1);
    };
  }

  tryAcquire(): (() => void) | null {
    if (this.current >= this.maxConcurrent) return null;
    this.current += 1;
    return this.makeRelease();
  }

  /**
   * Acquires a concurrency slot, waiting up to `waitMs` in a bounded FIFO
   * queue if all slots are currently in use.
   */
  acquire(waitMs = 0): Promise<(() => void) | null> {
    const immediate = this.tryAcquire();
    if (immediate) return Promise.resolve(immediate);
    if (waitMs <= 0 || this.waiters.length >= this.maxQueued) {
      return Promise.resolve(null);
    }
    return new Promise((resolve) => {
      const entry = {
        resolve,
        timer: setTimeout(() => {
          const idx = this.waiters.indexOf(entry);
          if (idx !== -1) this.waiters.splice(idx, 1);
          resolve(null);
        }, waitMs),
      };
      entry.timer.unref?.();
      this.waiters.push(entry);
    });
  }
}

export const sessionCreateLimiter = new SlidingWindowLimiter(
  SESSION_CREATE_PER_IP,
  SESSION_CREATE_WINDOW_MS
);
export const recipeSafetyLimiter = new SlidingWindowLimiter(40, SESSION_CREATE_WINDOW_MS);
// Counts wrong passwords only, on the private recipe review page.
export const reviewSignInLimiter = new SlidingWindowLimiter(10, FAILED_LOOKUP_WINDOW_MS);
export const failedLookupLimiter = new SlidingWindowLimiter(
  FAILED_LOOKUP_PER_IP,
  FAILED_LOOKUP_WINDOW_MS
);
export const placesIpLimiter = new SlidingWindowLimiter(
  PLACES_SEARCH_PER_IP,
  PLACES_SEARCH_WINDOW_MS
);
export const placesGlobalLimiter = new SlidingWindowLimiter(
  PLACES_SEARCH_GLOBAL,
  PLACES_SEARCH_GLOBAL_WINDOW_MS,
  1
);
export const placesConcurrency = new ConcurrencyGate(
  MAX_CONCURRENT_PLACES_SEARCHES,
  MAX_QUEUED_PLACES_SEARCHES
);

// The IP-keyed limiters hold a client's IP address in memory only while it
// can still count against a budget: at most the 10-minute window plus one
// sweep interval after its last request. The privacy policy states this
// bound ("How long it is kept"); change both together.
export const LIMITER_SWEEP_MS = 60_000;
export const IP_RETENTION_MAX_MS =
  Math.max(SESSION_CREATE_WINDOW_MS, PLACES_SEARCH_WINDOW_MS, FAILED_LOOKUP_WINDOW_MS) +
  LIMITER_SWEEP_MS;
setInterval(() => {
  const now = Date.now();
  sessionCreateLimiter.sweep(now);
  recipeSafetyLimiter.sweep(now);
  failedLookupLimiter.sweep(now);
  reviewSignInLimiter.sweep(now);
  placesIpLimiter.sweep(now);
  placesGlobalLimiter.sweep(now);
}, LIMITER_SWEEP_MS).unref();

// Checks concurrency, per-IP budget, and global budget before recording any
// usage so a rejected client neither consumes global quota nor penalizes
// another user. Returns a release callback for the concurrency slot.
export function tryAcquirePlacesSlot(clientKey: string, now = Date.now()): (() => void) | null {
  if (!placesIpLimiter.canAllow(clientKey, now) || !placesGlobalLimiter.canAllow("global", now)) {
    return null;
  }
  const release = placesConcurrency.tryAcquire();
  if (!release) return null;
  placesIpLimiter.record(clientKey, now);
  placesGlobalLimiter.record("global", now);
  return release;
}

/**
 * Acquires a Places search slot, waiting briefly in the bounded queue for
 * bursts before checking and recording per-IP and global rate limits.
 */
export async function acquirePlacesSlot(
  clientKey: string,
  waitMs = PLACES_CONCURRENCY_WAIT_MS
): Promise<(() => void) | null> {
  const initialNow = Date.now();
  if (
    !placesIpLimiter.canAllow(clientKey, initialNow) ||
    !placesGlobalLimiter.canAllow("global", initialNow)
  ) {
    return null;
  }
  const release = await placesConcurrency.acquire(waitMs);
  if (!release) return null;
  const acquiredAt = Date.now();
  if (
    !placesIpLimiter.canAllow(clientKey, acquiredAt) ||
    !placesGlobalLimiter.canAllow("global", acquiredAt)
  ) {
    release();
    return null;
  }
  placesIpLimiter.record(clientKey, acquiredAt);
  placesGlobalLimiter.record("global", acquiredAt);
  return release;
}

export function isValidCoords(lat: unknown, lng: unknown): boolean {
  return (
    typeof lat === "number" &&
    typeof lng === "number" &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

// Extracts the client IP consistently across Express requests (trust proxy = TRUST_PROXY_HOPS)
// and raw HTTP upgrade requests for WebSockets. Railway Hikari Edge sends two
// public X-Forwarded-For entries ([clientIp, hikariEdgeNodeIp]), verified live.
export const DEFAULT_TRUST_PROXY_HOPS = 2;
export const MAX_TRUST_PROXY_HOPS = 10;

/**
 * Resolves the reverse-proxy hop count from `TRUST_PROXY_HOPS` (0-10),
 * falling back to `DEFAULT_TRUST_PROXY_HOPS` on invalid values without
 * logging raw user input.
 */
export function resolveTrustProxyHops(
  env: Record<string, string | undefined> = process.env
): number {
  const raw = env.TRUST_PROXY_HOPS?.trim();
  if (!raw) return DEFAULT_TRUST_PROXY_HOPS;
  if (!/^\d+$/.test(raw)) {
    console.warn("Invalid TRUST_PROXY_HOPS; falling back to default");
    return DEFAULT_TRUST_PROXY_HOPS;
  }
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isSafeInteger(parsed) || parsed < 0 || parsed > MAX_TRUST_PROXY_HOPS) {
    console.warn("Out-of-range TRUST_PROXY_HOPS; falling back to default");
    return DEFAULT_TRUST_PROXY_HOPS;
  }
  return parsed;
}

export const TRUST_PROXY_HOPS = resolveTrustProxyHops();

/** Splits an `X-Forwarded-For` header (single string or header array) left-to-right. */
export function parseForwardedFor(header: string | string[] | undefined): string[] {
  if (!header) return [];
  const items = Array.isArray(header) ? header : [header];
  const entries: string[] = [];
  for (const item of items) {
    if (typeof item !== "string") continue;
    for (const part of item.split(",")) {
      const trimmed = part.trim();
      if (trimmed) entries.push(trimmed);
    }
  }
  return entries;
}

export function clientIpFromIncoming(
  req: IncomingMessage & { ip?: string },
  trustProxyHops?: number
): string {
  if (trustProxyHops === undefined && typeof req.ip === "string" && req.ip) {
    return req.ip;
  }
  const hops = trustProxyHops ?? TRUST_PROXY_HOPS;
  const remote = req.socket?.remoteAddress || "unknown";
  if (hops <= 0) return remote;
  const xff = parseForwardedFor(req.headers?.["x-forwarded-for"]);
  if (xff.length === 0) return remote;
  return xff[Math.max(0, xff.length - hops)];
}
