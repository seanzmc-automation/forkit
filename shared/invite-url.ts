export const PRODUCTION_API_HOST = "forkit-server-production.up.railway.app";
export const PRODUCTION_BROWSER_ORIGIN = "https://play.forkit.seanzmc.com";

const TRUSTED_PRODUCTION_INVITE_ORIGINS = new Set([PRODUCTION_BROWSER_ORIGIN]);

function normalizeTrustedOrigin(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== "https:") return undefined;
    if (url.username || url.password || url.pathname !== "/" || url.search || url.hash) return undefined;
    return TRUSTED_PRODUCTION_INVITE_ORIGINS.has(url.origin) ? url.origin : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Resolves the base URL for shareable room invite links. Only production native
 * clients talking to `PRODUCTION_API_HOST` may switch to a trusted branded
 * browser origin, keeping staging, local dev, and same-origin tabs isolated.
 */
export function resolveInviteBaseUrl(apiUrl: string, candidateOrigin?: string): string {
  const base = new URL(apiUrl);
  if (base.protocol === "https:" && base.host === PRODUCTION_API_HOST) {
    const trusted = normalizeTrustedOrigin(candidateOrigin);
    if (trusted) return `${trusted}/`;
  }
  return base.href;
}

export function buildJoinLink(code: string, apiUrl: string, candidateOrigin?: string): string {
  return new URL(`join#${code.toUpperCase()}`, resolveInviteBaseUrl(apiUrl, candidateOrigin)).href;
}
