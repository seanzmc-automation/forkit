import { claimTabSeat, releaseTabSeat, tabGet, tabSet } from "./tab-storage";
import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Crypto from "expo-crypto";
import * as SecureStore from "expo-secure-store";

export interface RoomIdentity {
  memberId: string;
  reconnectToken: string;
}

const SECURE_IDENTITY_KEY = "forkit_last_room_identity";
const LEGACY_ROOM_IDENTITY_KEY = "lastRoomIdentity";
const LEGACY_KEY = "memberId";
const SECURE_STORE_OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};
const tabKey = (code: string) => "forkit:seat:" + code;
const resolving = new Map<string, Promise<RoomIdentity>>();
const identities = new Map<string, RoomIdentity>();
let pendingWrite = Promise.resolve();

export function randomUuid(): string {
  if (typeof globalThis.crypto?.randomUUID === "function") return Crypto.randomUUID();
  // A phone reaching a dev server over Wi-Fi has getRandomValues but no
  // randomUUID. Set the UUID v4 version and variant bits on 16 random bytes.
  const bytes = Crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}

function randomReconnectToken(): string {
  const bytes = Crypto.getRandomValues(new Uint8Array(24));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function parseStoredIdentity(raw: string | null, code: string): RoomIdentity | null {
  if (!raw) return null;
  try {
    const stored = JSON.parse(raw);
    if (
      stored?.code === code &&
      typeof stored.memberId === "string" &&
      stored.memberId.length > 0 &&
      typeof stored.reconnectToken === "string" &&
      stored.reconnectToken.length >= 16
    ) {
      return { memberId: stored.memberId, reconnectToken: stored.reconnectToken };
    }
  } catch {
    return null;
  }
  return null;
}

function persistLatestIdentity(code: string, identity: RoomIdentity): Promise<void> {
  const payload = JSON.stringify({ code, ...identity });
  if (Platform.OS === "web") {
    tabSet(tabKey(code), payload);
    return Promise.resolve();
  }
  pendingWrite = pendingWrite
    .then(() => SecureStore.setItemAsync(SECURE_IDENTITY_KEY, payload, SECURE_STORE_OPTIONS))
    // Remove legacy plain-AsyncStorage credentials once persisted in Keychain/Keystore.
    .then(() => AsyncStorage.multiRemove([LEGACY_ROOM_IDENTITY_KEY, LEGACY_KEY]))
    .catch(() => {});
  return pendingWrite;
}

// Each room gets its own public memberId and a separate private reconnectToken
// that the server never broadcasts to other members. Keeping identities
// room-scoped prevents linking participation across rooms; native persists
// only the most recent room's credential in device-only Keychain/Keystore so
// an app the OS kills in the background can reclaim its slot in that room
// while other members cannot hijack it. Browser seats belong to one tab.
export function getRoomIdentity(rawCode: string): Promise<RoomIdentity> {
  const code = rawCode.toUpperCase();
  const pending = resolving.get(code);
  if (pending) return pending;
  const identity = resolveIdentity(code).finally(() => resolving.delete(code));
  resolving.set(code, identity);
  return identity;
}

async function resolveIdentity(code: string): Promise<RoomIdentity> {
  const cached = identities.get(code);
  if (cached) {
    // Refresh the persisted latest-room entry when switching back to a room
    // still in memory (e.g. A -> B -> A) so an OS kill can still reclaim it.
    await persistLatestIdentity(code, cached);
    return cached;
  }

  if (Platform.OS === "web") {
    const saved = parseStoredIdentity(tabGet(tabKey(code)), code);
    if (saved && await claimTabSeat(saved.memberId)) {
      identities.set(code, saved);
      return saved;
    }
  } else {
    try {
      await pendingWrite;
      const secureIdentity = parseStoredIdentity(
        await SecureStore.getItemAsync(SECURE_IDENTITY_KEY, SECURE_STORE_OPTIONS),
        code
      );
      if (secureIdentity) {
        identities.set(code, secureIdentity);
        void AsyncStorage.multiRemove([LEGACY_ROOM_IDENTITY_KEY, LEGACY_KEY]).catch(() => {});
        return secureIdentity;
      }

      const legacyIdentity = parseStoredIdentity(
        await AsyncStorage.getItem(LEGACY_ROOM_IDENTITY_KEY),
        code
      );
      if (legacyIdentity) {
        identities.set(code, legacyIdentity);
        await persistLatestIdentity(code, legacyIdentity);
        return legacyIdentity;
      }
      void AsyncStorage.multiRemove([LEGACY_ROOM_IDENTITY_KEY, LEGACY_KEY]).catch(() => {});
    } catch {
      /* Generate a fresh room credential if storage cannot be read. */
    }
  }

  const fresh: RoomIdentity = {
    memberId: randomUuid(),
    reconnectToken: randomReconnectToken(),
  };
  if (Platform.OS === "web") await claimTabSeat(fresh.memberId);
  identities.set(code, fresh);
  await persistLatestIdentity(code, fresh);
  return fresh;
}

export function clearRoomIdentity(rawCode?: string) {
  if (!rawCode) return;
  const code = rawCode.toUpperCase();
  const previous = identities.get(code);
  identities.delete(code);
  if (Platform.OS === "web") {
    if (previous) releaseTabSeat(previous.memberId);
    tabSet(tabKey(code), null);
  } else {
    pendingWrite = pendingWrite
      .then(async () => {
        const secureStored = parseStoredIdentity(
          await SecureStore.getItemAsync(SECURE_IDENTITY_KEY, SECURE_STORE_OPTIONS),
          code
        );
        if (secureStored) {
          await SecureStore.deleteItemAsync(SECURE_IDENTITY_KEY, SECURE_STORE_OPTIONS);
        }
        const legacyStored = parseStoredIdentity(
          await AsyncStorage.getItem(LEGACY_ROOM_IDENTITY_KEY),
          code
        );
        if (legacyStored) {
          await AsyncStorage.removeItem(LEGACY_ROOM_IDENTITY_KEY);
        }
      })
      .catch(() => {});
  }
}
