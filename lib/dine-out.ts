import { AppState, Platform } from "react-native";
import * as Location from "expo-location";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { mealForTime, type Deck, type Meal } from "./food-data";
import { TimeoutError, withTimeout } from "./with-timeout";

const LOCATION_TIMEOUT_MS = 15_000;

// Set once someone says "No thanks" to Android's Location Accuracy dialog,
// so it isn't shown again on every tap for the rest of the app run.
let accuracyDeclined = false;

// On Android, ForkIt requests coarse location only (ACCESS_FINE_LOCATION is
// blocked in app.json for Google Play's location policy). A Balanced fix works
// with network/coarse location; if Google's Location Accuracy dialog is
// declined, fall back to a recent known fix, then a short coarse watch.
// Neither platform promises an answer, so a fix that never arrives falls back too.
async function currentCoords(): Promise<{ lat: number; lng: number } | null> {
  const toCoords = (loc: Location.LocationObject) => ({
    lat: loc.coords.latitude,
    lng: loc.coords.longitude,
  });
  try {
    const fix = Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.Balanced,
      mayShowUserSettingsDialog: !accuracyDeclined,
    });
    // Android's Location Accuracy dialog covers the app. Don't time out on
    // someone who is still reading it.
    return toCoords(await withTimeout(fix, LOCATION_TIMEOUT_MS,
      () => AppState.currentState !== "active"));
  } catch (error) {
    if (!(error instanceof TimeoutError)) {
      if (Platform.OS !== "android") return null;
      accuracyDeclined = true;
    }
  }
  try {
    const last = await withTimeout(
      Location.getLastKnownPositionAsync({ maxAge: 30 * 60 * 1000 }),
      LOCATION_TIMEOUT_MS
    );
    if (last) return toCoords(last);
    return Platform.OS === "android" ? await coarseWatchFix(LOCATION_TIMEOUT_MS) : null;
  } catch {
    return null;
  }
}

// One coarse fix, or null after `ms`. A subscription rather than
// getCurrentPositionAsync, so the location request stops when the time runs
// out instead of running on after the promise is abandoned.
async function coarseWatchFix(ms: number): Promise<{ lat: number; lng: number } | null> {
  let sub: Location.LocationSubscription | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let done = false;
  try {
    return await new Promise((resolve, reject) => {
      timer = setTimeout(() => resolve(null), ms);
      Location.watchPositionAsync(
        { accuracy: Location.Accuracy.Low, mayShowUserSettingsDialog: false },
        (loc) => resolve({ lat: loc.coords.latitude, lng: loc.coords.longitude })
      ).then((s) => {
        // Settled before the subscription arrived: stop it right away.
        if (done) s.remove();
        else sub = s;
      }, reject);
    });
  } finally {
    done = true;
    clearTimeout(timer);
    sub?.remove();
  }
}

export const RADII = [
  { miles: 1, meters: 1609 },
  { miles: 3, meters: 4828 },
  { miles: 5, meters: 8047 },
  { miles: 10, meters: 16093 },
  { miles: 25, meters: 40234 },
];
export type DineSettings = { meal: Meal; radius: number; deck: Deck };

export async function preferredDineSettings(): Promise<DineSettings> {
  const values = await AsyncStorage.multiGet(["selectedRadius", "deckStyle"]).catch(() => []);
  const prefs = Object.fromEntries(values);
  const radius = RADII[Number(prefs.selectedRadius ?? 2)] ?? RADII[2];
  return {
    meal: mealForTime(new Date()),
    radius: radius.meters,
    deck: prefs.deckStyle === "dishes" ? "dishes" : "places",
  };
}

export async function dineRequest(settings: DineSettings, sampleOnly = false) {
  let coords: { lat: number; lng: number } | null = null;
  if (!sampleOnly && Platform.OS === "web") {
    if (navigator.geolocation) {
      coords = await new Promise((resolve) =>
        navigator.geolocation.getCurrentPosition(
          (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
          () => resolve(null),
          { timeout: LOCATION_TIMEOUT_MS, maximumAge: 300000 }
        )
      );
    }
  } else if (!sampleOnly) {
    const permission = await Location.requestForegroundPermissionsAsync();
    if (permission.granted) coords = await currentCoords();
  }
  const now = new Date();
  return {
    mode: "dine-out",
    ...(sampleOnly && { examples: true }),
    ...settings,
    ...coords,
    day: now.getDay(),
    minutes: now.getHours() * 60 + now.getMinutes(),
  };
}

export function rememberDineSettings(settings: DineSettings) {
  const index = RADII.findIndex((r) => r.meters === settings.radius);
  return AsyncStorage.multiSet([
    ["selectedRadius", String(index < 0 ? 2 : index)],
    ["deckStyle", settings.deck],
  ]).catch(() => {});
}
