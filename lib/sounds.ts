import { useSyncExternalStore } from "react";
import { AppState } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { playClip, prepareClips } from "./cue-player";

const clips = {
  like: require("../assets/sounds/swipe_like.wav"),
  pass: require("../assets/sounds/swipe_pass.wav"),
  match: require("../assets/sounds/dinner_bell.wav"),
};

// The speaker button on the swipe screen. Muting silences every in-app cue,
// the match bell included, and is remembered on the device. A match push
// still rings through the notification itself, which the OS controls.
const MUTE_KEY = "soundsMuted";
let muted = false;
let chosen = false;
const listeners = new Set<() => void>();

function setMuted(next: boolean) {
  muted = next;
  listeners.forEach((listener) => listener());
}

export function setSoundsMuted(next: boolean) {
  chosen = true;
  setMuted(next);
  void AsyncStorage.setItem(MUTE_KEY, next ? "1" : "0").catch(() => {});
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
const snapshot = () => muted;
export function useSoundsMuted() {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

export function warmSounds() {
  // A tap before storage answers wins over the stored choice.
  AsyncStorage.getItem(MUTE_KEY)
    .then((stored) => { if (!chosen && stored === "1") setMuted(true); })
    .catch(() => {});
  void prepareClips(Object.values(clips)).catch(() => {});
}

export function playCue(cue: keyof typeof clips) {
  if (!muted && AppState.currentState === "active") void playClip(clips[cue]).catch(() => {});
}

// A room has one final match. Its live socket and foreground push can arrive
// in either order, including after navigation to another screen.
const recentMatches = new Set<string>();
function firstRing(code: string) {
  if (recentMatches.has(code)) return false;
  recentMatches.add(code);
  if (recentMatches.size > 32) recentMatches.delete(recentMatches.values().next().value!);
  return true;
}
export function ringForMatch(code: string) {
  if (AppState.currentState === "active" && firstRing(code)) playCue("match");
}
/** Hands a match's one bell to its notification. False if it already rang or sounds are muted. */
export function alertRingsForMatch(code: string) {
  return firstRing(code) && !muted;
}
