import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Crypto from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { MAX_RECIPE_BLOCKS } from "../shared/recipe-safety";
import { getRoomIdentity } from "./member-id";
import { apiRequest } from "./query-client";

const PUBLISHER = "forkit_recipe_publisher";
const BLOCKS = "forkit_blocked_recipe_authors";
const sha256 = (s: string) => Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, s);
const nativeOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };
const readPublisher = () => Platform.OS === "web"
  ? AsyncStorage.getItem(PUBLISHER)
  : SecureStore.getItemAsync(PUBLISHER, nativeOptions);

// Only generate this credential after the publisher has agreed to share.
// A storage error must not silently rotate a blocked publisher's identity.
export async function recipePublisher() {
  const stored = await readPublisher();
  if (stored) return stored;
  const bytes = await Crypto.getRandomBytesAsync(32);
  const secret = Array.from(bytes, n => n.toString(16).padStart(2, "0")).join("");
  if (Platform.OS === "web") await AsyncStorage.setItem(PUBLISHER, secret);
  else await SecureStore.setItemAsync(PUBLISHER, secret, nativeOptions);
  return secret;
}

async function blockedAuthors(): Promise<string[]> {
  const keys = JSON.parse(await AsyncStorage.getItem(BLOCKS) ?? "[]");
  if (!Array.isArray(keys) || keys.some(key => typeof key !== "string" || !/^[a-f0-9]{64}$/.test(key)))
    throw new Error("Couldn’t check blocked authors.");
  return keys;
}

export async function recipeJoinOptions(code: string) {
  try {
    const keys = await blockedAuthors();
    const recipeBlocks = await Promise.all(keys.map(key => sha256(code.toUpperCase() + ":" + key)));
    return { supportsRecipeSafety: true, recipeBlocks };
  } catch {
    // Never reveal blocked recipes on storage failure. Ordinary rooms still work.
    return { supportsRecipeSafety: false };
  }
}

export async function recipeSafetyAction(code: string, action: "block" | "report", dishId?: string, reason?: string) {
  const identity = await getRoomIdentity(code);
  const response = await apiRequest("POST", "/api/sessions/recipe-safety", {
    code, userId: identity.memberId, reconnectToken: identity.reconnectToken, action, dishId, reason,
  });
  const data = await response.json();
  if (action === "report") {
    if (data.ok !== true) throw new Error("Report failed");
    return;
  }
  if (typeof data.blockKey !== "string" || !/^[a-f0-9]{64}$/.test(data.blockKey)) throw new Error("Block failed");
  const mine = await readPublisher();
  if (mine && await sha256("block:" + await sha256(mine)) === data.blockKey) return "These are your own recipes.";
  const updated = new Set(await blockedAuthors()).add(data.blockKey);
  if (updated.size > MAX_RECIPE_BLOCKS) return "Block list full. Please contact support.";
  await AsyncStorage.setItem(BLOCKS, JSON.stringify([...updated]));
  return identity;
}
