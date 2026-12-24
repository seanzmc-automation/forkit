import { normalizeRoomCode } from "../shared/room-code";

// The app server: the API, rooms and invite links.
export const DEFAULT_PRODUCTION_ORIGIN = "https://forkit-server-production.up.railway.app";
export const DEFAULT_PRODUCTION_HOST = "forkit-server-production.up.railway.app";
export const PRODUCTION_BROWSER_ORIGIN = "https://play.forkit.seanzmc.com";
export const PRODUCTION_BROWSER_HOST = "play.forkit.seanzmc.com";
export const STAGING_HOST = "forkit-server-staging.up.railway.app";

export interface PublicOrigin {
  origin: string;
  host: string;
}

function parseStrictOrigin(raw: string): PublicOrigin | null {
  try {
    const url = new URL(raw);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (url.username || url.password) return null;
    if (url.pathname !== "/" || url.search || url.hash) return null;
    return { origin: url.origin, host: url.host };
  } catch {
    return null;
  }
}

// Canonical public origin for HTML templates and metadata (og:image, Expo
// preview deep links). Never derived from untrusted Host / X-Forwarded-*
// request headers.
export function resolvePublicOrigin(
  env: Record<string, string | undefined> = process.env,
  port = parseInt(env.PORT || "5000", 10)
): PublicOrigin {
  const configured = (env.PUBLIC_BASE_URL || "").trim().replace(/\/+$/, "");
  if (configured) {
    const parsed = parseStrictOrigin(configured);
    if (parsed) return parsed;
    console.warn("Ignoring invalid PUBLIC_BASE_URL; falling back to default origin");
  }

  if (env.NODE_ENV === "production") {
    return parseStrictOrigin(DEFAULT_PRODUCTION_ORIGIN)!;
  }

  const safePort = Number.isInteger(port) && port > 0 && port <= 65535 ? port : 5000;
  return { origin: `http://localhost:${safePort}`, host: `localhost:${safePort}` };
}

/** Where the separate website service lives, or null while the app server shows the pages itself. */
export function resolveWebsiteOrigin(env: Record<string, string | undefined> = process.env): string | null {
  const configured = (env.WEBSITE_ORIGIN || "").trim().replace(/\/+$/, "");
  if (!configured) return null;
  const parsed = parseStrictOrigin(configured);
  if (!parsed) console.warn("Ignoring invalid WEBSITE_ORIGIN; serving the website from the app server");
  return parsed?.origin ?? null;
}

/** Where the public website sends room invites (`/join`), defaulting to the Railway app origin until branded cutover. */
export function resolveRoomOrigin(env: Record<string, string | undefined> = process.env): string {
  const configured = (env.ROOM_ORIGIN || "").trim().replace(/\/+$/, "");
  if (configured) {
    const parsed = parseStrictOrigin(configured);
    if (parsed) return parsed.origin;
    console.warn("Ignoring invalid ROOM_ORIGIN; falling back to default origin");
  }
  return DEFAULT_PRODUCTION_ORIGIN;
}

function normalizeRequestHost(hostHeader: string | undefined): string | null {
  if (typeof hostHeader !== "string") return null;
  const trimmed = hostHeader.trim().toLowerCase();
  if (!trimmed || /[\s,@/]/.test(trimmed)) return null;
  return trimmed.replace(/:\d+$/, "");
}

/**
 * Whether the recipe review page may answer on this host. It stays off the
 * branded voting address, so a fault in the voting app can't reach the page.
 */
export function isReviewHost(
  hostHeader: string | undefined,
  env: Record<string, string | undefined> = process.env
): boolean {
  if (env.NODE_ENV !== "production") return true;
  const host = normalizeRequestHost(hostHeader);
  return host === DEFAULT_PRODUCTION_HOST || host === STAGING_HOST;
}

const LEGACY_AASA_COMPONENTS = [{ "/": "/join/*" }];
const PLAY_AASA_COMPONENTS = [{ "/": "/join" }, { "/": "/join/*" }];

/**
 * Returns Apple App Site Association path components per configured/requested
 * host without trusting arbitrary request headers:
 * - Staging (`PUBLIC_BASE_URL` = `forkit-server-staging.up.railway.app`) serves
 *   `/join` and `/join/*` for internal preview builds.
 * - Legacy production Railway host (`forkit-server-production.up.railway.app`)
 *   always serves only `/join/*` so builds before 1.0.9 do not break on `/join#CODE`.
 * - Branded browser host (`play.forkit.seanzmc.com`) on the shared production
 *   service serves `/join` and `/join/*` for 1.0.9+ builds (both before and after
 *   `PUBLIC_BASE_URL` cutover).
 */
export function appleAppSiteAssociationComponents(
  publicOrigin: PublicOrigin,
  hostHeader?: string
): { "/": string }[] {
  if (publicOrigin.host === STAGING_HOST) return PLAY_AASA_COMPONENTS;
  const reqHost = normalizeRequestHost(hostHeader);
  if (reqHost === DEFAULT_PRODUCTION_HOST) return LEGACY_AASA_COMPONENTS;
  if (
    reqHost === PRODUCTION_BROWSER_HOST &&
    (publicOrigin.host === PRODUCTION_BROWSER_HOST || publicOrigin.host === DEFAULT_PRODUCTION_HOST)
  ) {
    return PLAY_AASA_COMPONENTS;
  }
  return LEGACY_AASA_COMPONENTS;
}

/**
 * Redirects browser voting/invite HTML routes arriving at the legacy production
 * Railway host (`forkit-server-production.up.railway.app`) to the canonical
 * branded browser origin (`publicOrigin`, e.g. `https://play.forkit.seanzmc.com`)
 * once cutover is active (`publicOrigin.host !== DEFAULT_PRODUCTION_HOST`).
 * API, WebSocket, `.well-known`, asset, and marketing routes are never redirected.
 */
export function canonicalBrowserRedirect(
  hostHeader: string | undefined,
  publicOrigin: PublicOrigin,
  url: string
): string | null {
  if (publicOrigin.host === DEFAULT_PRODUCTION_HOST) return null;
  if (normalizeRequestHost(hostHeader) !== DEFAULT_PRODUCTION_HOST) return null;

  const qIndex = url.indexOf("?");
  const rawPath = qIndex >= 0 ? url.slice(0, qIndex) : url;
  const rawQuery = qIndex >= 0 ? url.slice(qIndex + 1) : "";
  const normalizedPath = rawPath.toLowerCase().replace(/(.)\/$/, "$1") || "/";

  if (normalizedPath === "/join") return `${publicOrigin.origin}/join`;
  if (normalizedPath.startsWith("/join/")) {
    const rest = rawPath.slice("/join/".length).replace(/\/+$/, "");
    if (!rest || rest.includes("/")) return null;
    const code = normalizeRoomCode(rest);
    return code ? `${publicOrigin.origin}/join#${code}` : null;
  }

  if (normalizedPath === "/swipe") return `${publicOrigin.origin}/swipe`;
  if (normalizedPath.startsWith("/swipe/") || normalizedPath.startsWith("/session/")) {
    const prefix = normalizedPath.startsWith("/swipe/") ? "/swipe/" : "/session/";
    const rest = rawPath.slice(prefix.length).replace(/\/+$/, "");
    const code = rest && !rest.includes("/") ? normalizeRoomCode(rest) : undefined;
    return code ? `${publicOrigin.origin}/swipe#${code}` : `${publicOrigin.origin}/`;
  }

  if (normalizedPath === "/match") {
    const code = normalizeRoomCode(new URLSearchParams(rawQuery).get("code"));
    return code ? `${publicOrigin.origin}/swipe#${code}` : `${publicOrigin.origin}/match`;
  }

  if (normalizedPath === "/home" || normalizedPath === "/notices") {
    return `${publicOrigin.origin}${normalizedPath}`;
  }

  if (normalizedPath === "/") {
    const room = new URLSearchParams(rawQuery).get("room");
    if (room === "1") return `${publicOrigin.origin}/home`;
    const code = normalizeRoomCode(room);
    if (code) return `${publicOrigin.origin}/swipe#${code}`;
  }

  return null;
}

const WEBSITE_PATHS = new Set([
  "/", "/get", "/download", "/privacy", "/terms",
  "/iphone", "/testers", "/android", "/android-testers",
]);

/** The website URL for a request to one of its pages (`url` is path plus query), or null for any other. */
export function websiteRedirect(websiteOrigin: string, url: string): string | null {
  const path = url.split("?", 1)[0].toLowerCase().replace(/(.)\/$/, "$1");
  if (!WEBSITE_PATHS.has(path) && !path.startsWith("/home-media/")) return null;
  return websiteOrigin + url;
}

/**
 * The label in a tagged link (`/get?from=instagram-bio`), or "untagged". Shared
 * by the website, which reads it, and the app server, which counts it.
 */
export function linkTag(value: unknown): string {
  if (typeof value !== "string") return "untagged";
  const tag = value.slice(0, 80).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 30).replace(/-$/, "");
  return tag || "untagged";
}

/**
 * Resolves the allowlist of browser origins permitted for CORS and WebSocket
 * connections from `publicOrigin` and `ALLOWED_ORIGINS`.
 */
export function resolveAllowedOrigins(
  env: Record<string, string | undefined> = process.env,
  publicOrigin?: PublicOrigin
): Set<string> {
  const origins = new Set<string>();
  if (publicOrigin?.origin) {
    const parsed = parseStrictOrigin(publicOrigin.origin);
    if (parsed) origins.add(parsed.origin);
  }

  if (env.ALLOWED_ORIGINS) {
    for (const entry of env.ALLOWED_ORIGINS.split(",")) {
      const trimmed = entry.trim().replace(/\/+$/, "");
      if (!trimmed) continue;
      const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
      const parsed = parseStrictOrigin(candidate);
      if (parsed) origins.add(parsed.origin);
    }
  }

  return origins;
}

/**
 * Checks whether `origin` is a strict local HTTP development origin
 * (`http://localhost`, `http://127.0.0.1`, or `http://[::1]`).
 */
export function isLocalDevOrigin(origin: string): boolean {
  const parsed = parseStrictOrigin(origin);
  if (!parsed || parsed.origin !== origin) return false;
  const url = new URL(parsed.origin);
  return (
    url.protocol === "http:" &&
    (url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "[::1]")
  );
}

/**
 * Checks whether a browser HTTP `Origin` header is allowed under the current
 * environment policy. Localhost dev origins are permitted only outside production.
 */
export function isAllowedBrowserOrigin(
  origin: string | undefined,
  allowedOrigins: ReadonlySet<string>,
  env: Record<string, string | undefined> = process.env
): boolean {
  if (!origin) return false;
  const parsed = parseStrictOrigin(origin);
  if (!parsed || parsed.origin !== origin) return false;
  if (allowedOrigins.has(parsed.origin)) return true;
  if (env.NODE_ENV !== "production" && isLocalDevOrigin(parsed.origin)) return true;
  return false;
}

/**
 * Checks the WebSocket upgrade `Origin` header. React Native sends the address it
 * connected to as `Origin` on iOS and Android, so a request from this server's own
 * `host` always passes, whatever the invite address is. CLI clients omit `Origin`.
 * Other browser origins must be on the allowlist.
 */
export function isAllowedWebSocketOrigin(
  origin: string | undefined,
  allowedOrigins: ReadonlySet<string>,
  env: Record<string, string | undefined> = process.env,
  host?: string
): boolean {
  if (origin === undefined) return true;
  if (host && (origin === `https://${host}` || (env.NODE_ENV !== "production" && origin === `http://${host}`))) return true;
  return isAllowedBrowserOrigin(origin, allowedOrigins, env);
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Safely serializes a string literal for inline <script> blocks.
export function escapeJsString(value: string): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}
