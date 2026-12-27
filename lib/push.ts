import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";
import { requireOptionalNativeModule } from "expo";
import { Platform } from "react-native";
import type * as NotificationsModule from "expo-notifications";
import { DISHES, RECIPES, matchPlaceReference, type Dish, type Meal, type SampleReason } from "./food-data";
import { BELL_CHANNEL, CHIME_CHANNEL, MATCH_SOUND_FILE, OLD_CHIME_CHANNEL, type MatchChannel } from "../shared/match-sound";
import { alertRingsForMatch, ringForMatch } from "./sounds";

// expo-notifications needs native code. Builds made before it was added (and
// the web build) don't have it, so load it defensively and treat push as
// unavailable rather than crashing on import.
let Notifications: typeof NotificationsModule | null = null;
if (Platform.OS !== "web") {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    Notifications = require("expo-notifications");
  } catch {
    Notifications = null;
  }
}

// The room whose live socket will move this device to the match screen, and
// rooms whose result has already been on screen.
let liveRoom: string | undefined;
const shownMatches = new Set<string>();

export function watchLiveRoom(code: string): () => void {
  liveRoom = code;
  return () => {
    if (liveRoom === code) liveRoom = undefined;
  };
}

export function markMatchShown(code: string) {
  shownMatches.add(code);
  if (shownMatches.size > 32) shownMatches.delete(shownMatches.values().next().value!);
}

// With the app open, a banner would only repeat a match its room is showing.
// On any other screen it is the only sign of the match. It then plays its own
// sound, because Android never pops up a silent notification.
try {
  Notifications?.setNotificationHandler({
    handleNotification: async ({ request }) => {
      const data = request.content.data;
      const code = data?.type === "match" && typeof data.code === "string" ? data.code : undefined;
      const show = !!code && code !== liveRoom && !shownMatches.has(code);
      if (code && !show) ringForMatch(code);
      return {
        shouldShowBanner: show,
        shouldShowList: show,
        shouldPlaySound: show && alertRingsForMatch(code),
        shouldSetBadge: false,
      };
    },
  });
} catch {
  // Importable but missing its native side: push stays off.
  Notifications = null;
}

// A "default" channel originally created with the bell may have since been
// switched to the system sound by its owner. Don't undo that choice.
const BELL_DEFAULT_KEY = "matchChannelHasBell";

async function androidMatchChannel(n: typeof NotificationsModule): Promise<MatchChannel | null> {
  if (Number(Platform.Version) < 26) return "default"; // Before notification channels.
  if (await n.getNotificationChannelAsync(CHIME_CHANNEL)) return CHIME_CHANNEL;

  const previous = await n.getNotificationChannelAsync(OLD_CHIME_CHANNEL)
    ?? await n.getNotificationChannelAsync(BELL_CHANNEL)
    ?? await n.getNotificationChannelAsync("default");
  const previousId = previous?.id === OLD_CHIME_CHANNEL || previous?.id === BELL_CHANNEL ? previous.id : "default";
  if (previous) {
    if (previous.bypassDnd || previous.importance !== n.AndroidImportance.HIGH || !previous.sound) return previousId;
    if (previous.sound === "custom") {
      // Expo can't distinguish our sounds from a ringtone selected in Settings.
      const inspector = requireOptionalNativeModule<{ usesBundledSound(id: string): Promise<boolean> }>("ForkItMatchChannel");
      if (!await inspector?.usesBundledSound(previousId).catch(() => false)) return previousId;
    } else if (previousId !== "default" || await AsyncStorage.getItem(BELL_DEFAULT_KEY).catch(() => "1")) {
      return previousId;
    }
  }

  // Leave the old channel available to pending pushes. Never advertise the
  // new ID if Android could not create it.
  const created = await n.setNotificationChannelAsync(CHIME_CHANNEL, {
    name: "Match chimes",
    importance: n.AndroidImportance.HIGH,
    sound: MATCH_SOUND_FILE,
    ...(previous && {
      enableVibrate: previous.enableVibrate,
      vibrationPattern: previous.vibrationPattern,
      showBadge: previous.showBadge,
      enableLights: previous.enableLights,
      lightColor: previous.lightColor,
      // UNKNOWN means no override. Writing it back would make it PUBLIC.
      ...(previous.lockscreenVisibility !== n.AndroidNotificationVisibility.UNKNOWN && {
        lockscreenVisibility: previous.lockscreenVisibility,
      }),
    }),
  }).catch(() => null);
  return created?.id === CHIME_CHANNEL ? CHIME_CHANNEL : previous ? previousId : null;
}

type Registration = { pushToken: string; matchChannel: MatchChannel; supportsMatchChime: true };
let tokenPromise: Promise<Registration | null> | null = null;

// Register the token and the channel this installation can actually use.
// Permission denial and unavailable push both leave the swipe flow usable.
export function getMatchPushRegistration(): Promise<Registration | null> {
  if (!tokenPromise) {
    tokenPromise = (async () => {
      if (!Notifications) return null;
      try {
        // Android 13+ shows the permission prompt only once a channel
        // exists, and Expo needs one before it will issue a token.
        const matchChannel = Platform.OS === "android" ? await androidMatchChannel(Notifications) : "default";
        if (!matchChannel) return null;
        let { status, canAskAgain } = await Notifications.getPermissionsAsync();
        if (status !== "granted" && canAskAgain) {
          ({ status } = await Notifications.requestPermissionsAsync());
        }
        if (status !== "granted") return null;
        const projectId = Constants.expoConfig?.extra?.eas?.projectId;
        const { data } = await Notifications.getExpoPushTokenAsync({ projectId });
        return { pushToken: data, matchChannel, supportsMatchChime: true as const };
      } catch {
        return null;
      }
    })();
    // A failure (offline, simulator) shouldn't stick for the whole app run.
    tokenPromise.then((t) => {
      if (!t) tokenPromise = null;
    });
  }
  return tokenPromise;
}

export type MatchNotification = { id: string } & (
  | { code?: string; dish: Dish; meal?: Meal; sample?: SampleReason }
  | { code: string; dish?: undefined }
);

function toMatch(response: NotificationsModule.NotificationResponse | null): MatchNotification | null {
  const content = response?.notification.request.content;
  const data = content?.data as
    | { type?: string; code?: string; reopen?: boolean; dish?: Dish; meal?: Meal; sample?: SampleReason }
    | undefined;
  if (data?.type !== "match") return null;
  if (data.reopen && typeof data.code === "string" && /^[A-Z0-9]{6}$/.test(data.code)) {
    return { id: response!.notification.request.identifier, code: data.code };
  }
  if (!data.dish?.name) return null;
  // Historical notifications may still have the former provider's photo.
  const dish = data.dish.placeId
    ? matchPlaceReference(data.dish.placeId)
    : [...DISHES, ...RECIPES].find((item) => item.id === data.dish?.id) ?? data.dish;
  return {
    id: response!.notification.request.identifier,
    code: data.code,
    dish,
    meal: data.meal,
    sample: data.sample,
  };
}

const handled = new Set<string>();

// Each tapped notification opens the match screen once, whether it arrives
// through the launch check or the listener.
function claim(match: MatchNotification | null): MatchNotification | null {
  if (!match || handled.has(match.id)) return null;
  handled.add(match.id);
  return match;
}

// The match notification that launched the app, if any.
export async function takeLaunchMatch(): Promise<MatchNotification | null> {
  if (!Notifications) return null;
  try {
    return claim(toMatch(await Notifications.getLastNotificationResponseAsync()));
  } catch {
    return null;
  }
}

// Taps on match notifications while the app is running or in the background.
export function onMatchTapped(cb: (match: MatchNotification) => void): () => void {
  if (!Notifications) return () => {};
  try {
    const sub = Notifications.addNotificationResponseReceivedListener((response) => {
      const match = claim(toMatch(response));
      if (match) cb(match);
    });
    return () => sub.remove();
  } catch {
    return () => {};
  }
}
