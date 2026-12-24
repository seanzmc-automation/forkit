// Pure version checks shared by tests and client code (no React Native imports).

const VERSION_RE = /^\s*(\d+(?:\.\d+)*)(?:-[0-9A-Za-z.-]+)?\s*$/;

function parseVersion(value: unknown): number[] | null {
  if (typeof value !== "string") return null;
  const match = VERSION_RE.exec(value);
  if (!match) return null;
  const parts = match[1].split(".").map((part) => Number.parseInt(part, 10));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
  return parts;
}

/** True when both strings are valid numeric versions and `current < minimum`. */
export function isOlderVersion(current: unknown, minimum: unknown): boolean {
  const cur = parseVersion(current);
  const min = parseVersion(minimum);
  if (!cur || !min) return false;
  const len = Math.max(cur.length, min.length);
  for (let i = 0; i < len; i++) {
    const a = cur[i] ?? 0;
    const b = min[i] ?? 0;
    if (a < b) return true;
    if (a > b) return false;
  }
  return false;
}

export interface UpdateNotice {
  version: string;
  message: string;
}

/** Extracts a soft update notice from `/api/health` when `minAppVersion` is newer. */
export function parseUpdateNotice(
  health: unknown,
  installedVersion: string | undefined,
): UpdateNotice | null {
  if (!health || typeof health !== "object") return null;
  const { minAppVersion } = health as { minAppVersion?: unknown };
  if (typeof minAppVersion !== "string") return null;
  const trimmed = minAppVersion.trim();
  if (!isOlderVersion(installedVersion, trimmed)) return null;
  return {
    version: trimmed,
    message: "Update ForkIt for the latest recipes and fixes.",
  };
}
