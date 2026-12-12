import AsyncStorage from "@react-native-async-storage/async-storage";
import { tabGet, tabSet } from "./tab-storage";
import { Platform } from "react-native";
import type { Dish } from "./food-data";

export type SwipeVote = "like" | "pass";
export interface ReviewedSwipe {
  dish: Dish;
  vote: SwipeVote;
}
export type OwnVotes = { round: number; swipes: Record<string, SwipeVote> };

let last: { code: string; userId: string; votes: OwnVotes } | undefined;
let pendingWrite = Promise.resolve();
const KEY = "lastSwipeRound";
const tabKey = (code: string) => "forkit:votes:" + code;

export function rememberSwipes(code: string, userId: string, round: number, history: ReviewedSwipe[]) {
  const votes = { round, swipes: Object.fromEntries(history.map(({ dish, vote }) => [dish.id, vote])) };
  last = { code, userId, votes };
  // Persist only identifiers and votes. Never cache personal recipe content
  // or a provider's menu when restoring a room.
  const stored = JSON.stringify({ code, userId, votes });
  if (Platform.OS === "web") tabSet(tabKey(code), stored);
  else {
    pendingWrite = pendingWrite.then(() => AsyncStorage.setItem(KEY, stored)).catch(() => {});
  }
}

export async function ownVotesFor(code: string, userId: string): Promise<OwnVotes | undefined> {
  if (last?.code === code && last.userId === userId) return last.votes;
  try {
    await pendingWrite;
    const raw = Platform.OS === "web" ? tabGet(tabKey(code)) : await AsyncStorage.getItem(KEY);
    const saved = JSON.parse(raw ?? "null");
    if (
      saved?.code === code &&
      saved.userId === userId &&
      Number.isInteger(saved.votes?.round) &&
      saved.votes.swipes &&
      typeof saved.votes.swipes === "object" && !Array.isArray(saved.votes.swipes) &&
      Object.values(saved.votes.swipes).every(value => value === "like" || value === "pass")
    )
      return saved.votes;
  } catch {
    /* The room can still be joined without a local copy. */
  }
}

export function forgetSwipes(code: string) {
  if (last?.code === code) last = undefined;
  if (Platform.OS === "web") tabSet(tabKey(code), null);
  else {
    pendingWrite = pendingWrite.then(async () => {
      const saved = JSON.parse((await AsyncStorage.getItem(KEY)) ?? "null");
      if (saved?.code === code) await AsyncStorage.removeItem(KEY);
    }).catch(() => {});
  }
}
