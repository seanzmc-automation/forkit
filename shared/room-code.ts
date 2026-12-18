export const ROOM_CODE_PATTERN = /^[A-Z0-9]{4,8}$/;

/**
 * Normalizes a candidate room code (trimmed, uppercase) when it matches the
 * 4-8 alphanumeric character format; returns undefined otherwise.
 */
export function normalizeRoomCode(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const normalized = value.trim().toUpperCase();
  return ROOM_CODE_PATTERN.test(normalized) ? normalized : undefined;
}

/**
 * Extracts a room code from legacy path URLs (`/join/CODE`, `/swipe/CODE`,
 * `/session/CODE`, `forkit://join/CODE`) and fragment URLs (`/join#CODE`,
 * `/join/#CODE`, `/swipe#CODE`, `forkit://join#CODE`).
 */
export function extractRoomCodeFromUrlPath(path: string): string | undefined {
  const match = /(?:^|\/)(?:join|swipe|session)(?:\/|\/?#)([A-Za-z0-9]{4,8})(?:[/?#]|$)/i.exec(path);
  return match ? normalizeRoomCode(match[1]) : undefined;
}
