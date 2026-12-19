import { fetch } from "expo/fetch";
import { withTimeout } from "./with-timeout";

const LOCAL_HOST = /^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;

/**
 * Whether a host should be reached over plain http/ws instead of https/wss.
 * Local and LAN addresses have no TLS certificate.
 */
export function isLocalHost(host: string): boolean {
  return LOCAL_HOST.test(host);
}

/**
 * Gets the base URL for the Express API server (e.g., "http://localhost:5000")
 * @returns {string} The API base URL
 */
export function getApiUrl(): string {
  let host = process.env.EXPO_PUBLIC_DOMAIN;

  // The guest export is served by its own room API, in staging and production.
  if (host === "same-origin" && typeof window !== "undefined" && window.location?.origin) {
    return window.location.origin + "/";
  }

  if (!host || host === "same-origin") {
    throw new Error(
      'EXPO_PUBLIC_DOMAIN is not set. Set it to the API host — "localhost:5000" for local dev, or the deployed domain for a release build.',
    );
  }

  let protocol = isLocalHost(host) ? "http" : "https";
  let url = new URL(`${protocol}://${host}`);

  return url.href;
}

/**
 * Image URLs from the server are either absolute (e.g. Unsplash) or paths on
 * the API host such as "/assets/dishes/pad-thai.jpg" (example dish photos).
 */
export function resolveImageUrl(uri: string): string {
  return uri.startsWith("/") ? new URL(uri.slice(1), getApiUrl()).href : uri;
}

async function throwIfResNotOk(res: Response) {
  if (!res.ok) {
    const text = (await res.text()) || res.statusText;
    throw new Error(`${res.status}: ${text}`);
  }
}

// Neither iOS nor Android limits a request on its own, so a stalled one would
// hold the screen's controls forever.
const REQUEST_TIMEOUT_MS = 15_000;

/** Sends a request and returns its JSON. The time limit covers the whole body. */
export async function apiRequest<T = unknown>(
  method: string,
  route: string,
  data?: unknown,
  timeoutMs = REQUEST_TIMEOUT_MS,
): Promise<T> {
  const url = new URL(route, getApiUrl());
  const controller = new AbortController();

  async function load(): Promise<T> {
    const res = await fetch(url.toString(), {
      method,
      headers: data ? { "Content-Type": "application/json" } : {},
      body: data ? JSON.stringify(data) : undefined,
      signal: controller.signal,
    });
    await throwIfResNotOk(res);
    return res.json();
  }

  try {
    return await withTimeout(load(), timeoutMs);
  } catch (error) {
    // Stops the download if it was still going when time ran out.
    controller.abort();
    throw error;
  }
}
