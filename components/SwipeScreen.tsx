import { matchRoute } from "@/lib/match-route";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AccessibilityInfo, ActivityIndicator, AppState, BackHandler, Platform, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from "react-native";
import { SwipeTextLimit, Text, useTabletLayout } from "@/components/Reading";
import { router, Stack, useIsFocused } from "expo-router";
import { SafeAreaView, useSafeAreaFrame, useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, { FadeIn, FadeOut, useSharedValue } from "react-native-reanimated";
import AsyncStorage from "@react-native-async-storage/async-storage";
import Ionicons from "@expo/vector-icons/Ionicons";
import * as Haptics from "expo-haptics";
import Colors from "@/constants/colors";
import { DishCard, type DishCardHandle } from "./DishCard";
import { GroundedSource } from "./GroundedSource";
import { PlacesAttribution } from "./PlacesAttribution";
import { SuggestedDishLabel } from "./SuggestedDishLabel";
import { createDeck, shareRecipes } from "@/lib/create-deck";
import { MyRecipes } from "./MyRecipes";
import { likesNeeded } from "@/shared/voting";
import { DineOptions } from "./DineOptions";
import { HowItWorks, type TourStep } from "./HowItWorks";
import { CuePressable, ModePage, ModeSwitch, useModeSlide } from "./ModeSwitch";
import { MatchActions } from "./MatchActions";
import { PressScale } from "./PressScale";
import { RecipeDetails } from "./RecipeDetails";
import { RollingNumber } from "./RollingNumber";
import { SampleRoomNotice } from "./SampleRoomNotice";
import { SessionPanel } from "./SessionPanel";
import { SheetButton, SwipeSheet, sheetStyles } from "./SwipeSheet";
import { SwipeCoach, type SwipeCue } from "./SwipeCoach";
import { LikedList, SwipeReview } from "./SwipeReview";
import { dineRequest, preferredDineSettings, rememberDineSettings, type DineSettings } from "@/lib/dine-out";
import { drawRecipeDeck, mealForTime, shuffleDishes, shuffleRecipes, type Dish, type SessionMode } from "@/lib/food-data";
import { getRoomIdentity, type RoomIdentity } from "@/lib/member-id";
import { recipeFor } from "@/lib/recipes";
import { RecipeSafety } from "./RecipeSafety";
import { getMatchPushRegistration, watchLiveRoom } from "@/lib/push";
import { flushPendingLeaves, useOverdueLeaveCount } from "@/lib/pending-leaves";
import { playCue, ringForMatch, setSoundsMuted, useSoundsMuted } from "@/lib/sounds";
import { apiRequest } from "@/lib/query-client";
import { keptPlacesNotice } from "@/lib/sample-notice";
import { shareSessionCode } from "@/lib/share-session";
import { clearTabHostedRoomCode, forgetTabRoom, setTabHostedRoomCode, setTabRoomCode } from "@/lib/tab-storage";
import { rememberSwipes, type OwnVotes, type SwipeVote } from "@/lib/swipe-review";
import {
  applyUndo,
  applyVote,
  choices,
  createPracticeDeck,
  createSwipeRoomState,
  everyoneFinished,
  groupCards,
  guestDeck,
  matchReview,
  recipeSource,
  reduceSwipeRoom,
  remainingCards,
  takePendingVoteSave,
  type DeckState,
  type SwipeRoomAction,
  type SwipeRoomState,
  type SwipeRoomTransition,
} from "@/lib/swipe-deck-reducer";
import { useSwipeRoom } from "@/lib/use-swipe-room";
import { useAppUpdate } from "@/lib/use-app-update";
import type { SessionState, WsMessage } from "@/lib/websocket";

type Panel = "recipes" | "friends" | "settings" | "round" | "switch" | "leave" | "likes" | "history" | "detail" | "sample" | null;
type Tour = { step: TourStep; deck: DeckState };
const LAST_MODE = "lastSoloMode";

// A card left alone this long leans right then left, for anyone who skipped
// the tour. A second nudge comes after a longer wait, then it stops until
// the next card or the next touch.
const NUDGE_DELAYS = [7000, 15000];
const SOLO_INVITE_SWIPES = 5;
const INVITE_TIP = "Tap Friends to invite someone to this room.";
const TOUR_LABEL = "How it works";

const INITIAL_SETTINGS: DineSettings = { meal: "dinner", deck: "places", radius: 8047 };
function diningLabels({ meal, radius }: Pick<DineSettings, "meal" | "radius">) {
  return { mealLabel: meal[0].toUpperCase() + meal.slice(1), radiusLabel: Math.round(radius / 1609) + " mi" };
}
function cardPrefix(deck: DeckState, practice: boolean) {
  return (practice ? "practice-" : "") + (deck.mode === "dine-out" ? `${deck.code}-${deck.round}-` : `cook-${deck.round}-`);
}
function cookDeck(): DeckState {
  return { mode: "cook-in", dishes: drawRecipeDeck(), history: [], dishIndex: 0, shared: false, round: 1 };
}
function resolveUserId(identity: (RoomIdentity & { code: string }) | null, code?: string): string {
  const normalized = code?.toUpperCase();
  return normalized && identity?.code === normalized ? identity.memberId : "";
}

export function SwipeScreen({
  initialCode,
  hosted,
  onLeaveHosted,
}: {
  initialCode?: string;
  hosted?: boolean;
  onLeaveHosted?: () => void;
}) {
  const focused = useIsFocused();
  const [roomState, setRoomState] = useState<SwipeRoomState>(() =>
    createSwipeRoomState(initialCode ? guestDeck(initialCode) : cookDeck())
  );
  const roomStateRef = useRef(roomState);
  const { deck: liveDeck, lost, loadingRound, notice } = roomState;
  const [tour, setTour] = useState<Tour | null>(null);
  const [cue, setCue] = useState<SwipeCue | null>(initialCode ? null : "cook");
  const tourHistory = useRef<Tour[]>([]);
  const target = useRef<React.ComponentRef<typeof View>>(null);
  const modeTabs = useRef<React.ComponentRef<typeof View>>(null);
  const deck = tour?.deck ?? liveDeck;
  const { progress, leaving } = useModeSlide(deck);
  const card = useRef<DishCardHandle>(null);
  const reveal = useSharedValue(0);
  const [outgoing, setOutgoing] = useState<{ dishes: Dish[]; index: number; key: string } | null>(null);
  const personal = useRef<Partial<Record<SessionMode, DeckState>>>({});
  const mounted = useRef(true);
  const locked = useRef(false);
  const sharePending = useRef(false);
  // The room that was opened for a group and hasn't been told yet.
  const gatherPending = useRef<string | undefined>(undefined);
  const hostedCodeRef = useRef<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [panel, setPanel] = useState<Panel>(null);
  const [detail, setDetail] = useState<Dish | null>(null);
  const identityRef = useRef<(RoomIdentity & { code: string }) | null>(null);
  const [roomIdentityState, setRoomIdentityState] = useState<(RoomIdentity & { code: string }) | null>(null);
  const activeRoomCode = liveDeck.code?.toUpperCase();
  const roomIdentity = activeRoomCode && roomIdentityState?.code === activeRoomCode ? roomIdentityState : null;
  const userId = roomIdentity?.memberId ?? "";
  const reconnectToken = roomIdentity?.reconnectToken ?? "";
  const [showHint, setShowHint] = useState(true);
  const overdueLeaves = useOverdueLeaveCount();
  const muted = useSoundsMuted();
  const appUpdate = useAppUpdate(!tour);
  const [soundToast, setSoundToast] = useState<{ id: number; muted: boolean } | null>(null);
  const [touched, setTouched] = useState(0);
  const soloSwipes = useRef(0);
  const [inviteTip, setInviteTip] = useState<"unseen" | "visible" | "dismissed">("unseen");
  const insets = useSafeAreaInsets();
  const { height, width } = useSafeAreaFrame();
  const { fontScale } = useWindowDimensions();
  const tablet = useTabletLayout();
  const compact = height - insets.top - insets.bottom < 620;
  // The closed display and open landscape layout put system controls
  // on one side. Let UIKit position the toolbar below them and clear
  // the rounded top corners without changing ordinary phones or iPad.
  const sideBar = Platform.OS === "ios" && !Platform.isPad && parseInt(Platform.Version, 10) >= 27
    && (height > width || tablet) && insets.top === 0 && Math.max(insets.left, insets.right) > 0;
  const dispatchRoom = useCallback((action: SwipeRoomAction): SwipeRoomTransition => {
    const result = reduceSwipeRoom(roomStateRef.current, action);
    const { state: nextState, save } = takePendingVoteSave(
      result.state,
      resolveUserId(identityRef.current, result.state.deck.code)
    );
    if (save) rememberSwipes(save.code, save.userId, save.round, save.history);
    if (nextState !== roomStateRef.current) {
      roomStateRef.current = nextState;
      setRoomState(nextState);
    }
    if (result.effects.clearOutgoing) setOutgoing(null);
    if (result.effects.clearSharePending) sharePending.current = false;
    return { ...result, state: nextState };
  }, []);
  useEffect(() => {
    mounted.current = true;
    void AsyncStorage.removeItem("userName").catch(() => {});
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    // Restore the mode, never a location. A fresh restaurant search always
    // needs a tap, even if the OS would silently grant permission.
    if (initialCode) return;
    const first = roomStateRef.current.deck;
    let active = true;
    void AsyncStorage.getItem(LAST_MODE).then(async mode => {
      if (!active || mode !== "dine-out") return;
      const settings = await preferredDineSettings();
      if (!active || locked.current || roomStateRef.current.deck !== first) return;
      personal.current["cook-in"] = first;
      setCue(null);
      dispatchRoom({ type: "switch_deck", deck: {
        mode: "dine-out", settings, dishes: [], history: [], dishIndex: 0, shared: false, round: 1,
      } });
    }).catch(() => {});
    return () => { active = false; };
  }, [initialCode, dispatchRoom]);
  useEffect(() => {
    if (!activeRoomCode) return;
    let active = true;
    void getRoomIdentity(activeRoomCode).then((id) => {
      if (!active) return;
      const resolved = { code: activeRoomCode, ...id };
      identityRef.current = resolved;
      const current = roomStateRef.current;
      if (current.deck.code?.toUpperCase() === activeRoomCode) {
        const { state: nextState, save } = takePendingVoteSave(current, resolved.memberId);
        if (save) rememberSwipes(save.code, save.userId, save.round, save.history);
        if (nextState !== current) {
          roomStateRef.current = nextState;
          setRoomState(nextState);
        }
      }
      setRoomIdentityState(resolved);
    });
    return () => {
      active = false;
    };
  }, [activeRoomCode]);
  const startTour = useCallback(() => {
    // Keep the current card and group visible. A completed deck needs a card
    // to practice on. Room updates continue to go to the live deck throughout.
    const practice = createPracticeDeck(roomStateRef.current.deck, cookDeck);
    setCue(null);
    setOutgoing(null);
    dispatchRoom({ type: "set_notice", notice: "" });
    setPanel(null);
    sharePending.current = false;
    tourHistory.current = [];
    setTour({ step: "swipe", deck: practice });
  }, [dispatchRoom]);
  const resumeDine = !tour && liveDeck.mode === "dine-out" && !liveDeck.code && !liveDeck.dishes.length;
  const waitingForDeck = !!liveDeck.code && (!liveDeck.dishes.length || liveDeck.session?.status === "lobby");

  const closeTutorial = useCallback(() => {
    setCue(null);
    tourHistory.current = [];
    setOutgoing(null);
    setPanel(null);
    setTour(null);
  }, []);
  function advanceTour(step: TourStep, practiceDeck = deck) {
    if (!tour) return;
    tourHistory.current.push(tour);
    setTour({ step, deck: practiceDeck });
  }
  function backInTour() {
    const previous = tourHistory.current.pop();
    if (!previous) return;
    setOutgoing(null);
    setPanel(previous.step === "round" ? "switch" : null);
    setTour(previous);
  }
  const touring = !!tour;
  useEffect(() => {
    if (!touring || !focused || panel) return;
    if (Platform.OS === "web") {
      const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") closeTutorial(); };
      window.addEventListener("keydown", onKey);
      return () => window.removeEventListener("keydown", onKey);
    }
    const sub = BackHandler.addEventListener("hardwareBackPress", () => { closeTutorial(); return true; });
    return () => sub.remove();
  }, [touring, focused, panel, closeTutorial]);
  function open(which: Panel) {
    if (which !== "friends") sharePending.current = false;
    setCue(null);
    dispatchRoom({ type: "set_notice", notice: "" });
    setPanel(which);
  }
  function receive(msg: WsMessage, sent?: OwnVotes) {
    const { state, effects } = dispatchRoom({ type: "ws_message", message: msg, sent });
    if (effects.match) {
      const matchMsg = effects.match;
      setTour(null);
      setPanel(null);
      if (!matchMsg.replayed) ringForMatch(matchMsg.session.code);
      router.replace(matchRoute({
        dish: matchMsg.dish,
        code: matchMsg.session.code,
        swipes: matchReview(state.deck, resolveUserId(identityRef.current, state.deck.code)),
        meal: matchMsg.session.meal,
        sample: matchMsg.session.sample,
      }));
    }
  }
  const room = useSwipeRoom(
    focused ? liveDeck.code : undefined,
    userId,
    reconnectToken,
    () => {
      const current = roomStateRef.current.deck;
      return {
        votes: current.dishes.length ? choices(current) : undefined,
      };
    },
    receive
  );
  const connected =
    focused && room.status === "connected" && !!liveDeck.session?.members.some((m) => m.id === userId) && !lost;
  useEffect(() => connected && liveDeck.code ? watchLiveRoom(liveDeck.code) : undefined, [connected, liveDeck.code]);
  // Cook In starts locally. For a room with a code, wait for confirmed
  // membership and count away members too.
  const solo = !lost && (!liveDeck.code ||
    (connected && liveDeck.session?.status === "swiping" && liveDeck.session.members.length === 1));
  const canSuggestInvite = focused && solo && !touring && !panel && !busy && !loadingRound && !waitingForDeck;
  if (inviteTip === "visible" && !canSuggestInvite) setInviteTip("dismissed");
  useEffect(() => {
    soloSwipes.current = 0;
  }, [liveDeck.code, liveDeck.mode, liveDeck.round, solo]);
  useEffect(() => {
    if (inviteTip !== "visible") return;
    if (Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(INVITE_TIP);
    const timer = setTimeout(() => setInviteTip("dismissed"), 8000);
    return () => clearTimeout(timer);
  }, [inviteTip]);
  const send = room.send;
  // Only rooms from older apps wait in a lobby (this app's rooms start
  // swiping when created). Hosting one can fall to this device when the old
  // host steps away, so starting is left to a tap: others may still be joining.
  const canStart = connected && deck.session?.status === "lobby" && deck.session.hostId === userId;
  const count = deck.history.length;
  useEffect(() => {
    // Runs before the link goes out, so an early pair can't decide for friends
    // who are still joining. Closing the menu first doesn't lose the choice.
    if (!connected || !liveDeck.shared || !liveDeck.code || gatherPending.current !== liveDeck.code) return;
    if (send({ type: "set_gathering", gathering: true })) gatherPending.current = undefined;
  }, [connected, liveDeck.code, liveDeck.shared, send]);
  useEffect(() => {
    if (touring || !liveDeck.code || !liveDeck.shared || !connected || !sharePending.current || panel !== "friends") return;
    sharePending.current = false;
    const code = liveDeck.code;
    void shareSessionCode(code, liveDeck.inviteOrigin).then((hint) => {
      if (mounted.current && roomStateRef.current.deck.code === code) {
        dispatchRoom({ type: "set_notice", notice: hint });
      }
    });
  }, [connected, dispatchRoom, liveDeck.code, liveDeck.inviteOrigin, liveDeck.shared, panel, touring]);
  useEffect(() => {
    if (Platform.OS !== "web" || !focused) return;
    if (initialCode) {
      if (hosted) {
        if (liveDeck.shared && liveDeck.code) {
          hostedCodeRef.current = liveDeck.code;
          setTabHostedRoomCode(liveDeck.code);
        } else {
          if (hostedCodeRef.current) {
            clearTabHostedRoomCode(hostedCodeRef.current);
            hostedCodeRef.current = undefined;
          }
          router.setParams({ room: undefined });
        }
      }
      return;
    }
    if (liveDeck.shared && liveDeck.code) {
      hostedCodeRef.current = liveDeck.code;
      if (setTabHostedRoomCode(liveDeck.code)) {
        router.setParams({ room: "1" });
      }
    } else {
      if (hostedCodeRef.current) {
        clearTabHostedRoomCode(hostedCodeRef.current);
        hostedCodeRef.current = undefined;
      }
      router.setParams({ room: undefined });
    }
  }, [focused, hosted, initialCode, liveDeck.shared, liveDeck.code]);
  const hasVotes = liveDeck.history.length > 0;
  useEffect(() => {
    if (touring || !liveDeck.shared || !connected || !hasVotes || panel) return;
    let active = true;
    getMatchPushRegistration().then((registration) => {
      if (active && registration) send({ type: "push_token", ...registration });
    });
    return () => {
      active = false;
    };
  }, [connected, liveDeck.code, liveDeck.shared, hasVotes, panel, send, touring]);
  useEffect(() => {
    if (!loadingRound) return;
    const timer = setTimeout(() => dispatchRoom({ type: "set_loading_round", loading: false }), 40000);
    return () => clearTimeout(timer);
  }, [dispatchRoom, loadingRound]);

  async function run(action: () => Promise<void>) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    dispatchRoom({ type: "set_notice", notice: "" });
    try {
      await action();
    } catch (e) {
      sharePending.current = false;
      if (mounted.current)
        dispatchRoom({
          type: "set_notice",
          notice:
            e instanceof Error && !/^\d{3}:/.test(e.message)
              ? e.message
              : "Couldn’t open the room. Check the code or try again.",
        });
    } finally {
      locked.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  function switchDeck(next: DeckState) {
    if (inviteTip === "visible") setInviteTip("dismissed");
    setShowHint(true);
    if (next.mode !== roomStateRef.current.deck.mode && !next.shared && !initialCode) {
      setCue(next.mode === "cook-in" ? "back" : "dine");
      void AsyncStorage.setItem(LAST_MODE, next.mode).catch(() => {});
    }
    setPanel(null);
    dispatchRoom({ type: "switch_deck", deck: next });
  }
  async function loadPlaces(settings: DineSettings, sample = false) {
    const source = roomStateRef.current.deck;
    function stillCurrent() {
      if (!mounted.current) return false;
      const current = roomStateRef.current.deck;
      if (!current.shared && current.mode === source.mode && current.code === source.code && current.round === source.round) return true;
      dispatchRoom({ type: "set_notice", notice: "Your deck changed. Search again to see nearby places." });
      return false;
    }
    if (!stillCurrent()) return;
    const request = await dineRequest(settings, sample);
    if (!stillCurrent()) return;
    const found = await createDeck(request);
    if (!stillCurrent()) return;
    const previous = roomStateRef.current.deck;
    const kept = keptPlacesNotice(previous, found.session.sample, sample);
    if (kept) throw new Error(kept);
    if (previous.mode === "cook-in") personal.current["cook-in"] = previous;
    else {
      room.leave();
      identityRef.current = null;
      setRoomIdentityState(null);
    }
    if (resumeDine) setCue("dine");
    void rememberDineSettings(settings);
    switchDeck({
      mode: "dine-out",
      dishes: found.dishes,
      settings,
      code: found.code,
      inviteOrigin: found.inviteOrigin,
      session: found.session,
      history: [],
      dishIndex: 0,
      round: 1,
      shared: false,
    });
  }
  function selectMode(mode: SessionMode) {
    if (locked.current || outgoing || mode === deck.mode) return;
    if (tour) {
      if (tour.step !== "mode") return;
      if (deck.shared) {
        advanceTour("round");
        setPanel("switch");
      } else {
        const settings = { ...INITIAL_SETTINGS, meal: mealForTime(new Date()) };
        const next = personal.current[mode] ?? (mode === "cook-in" ? cookDeck() : {
          mode, dishes: shuffleDishes(settings.meal), settings, history: [], dishIndex: 0, round: 1, shared: false,
        });
        advanceTour("friends", next);
      }
      return;
    }
    if (deck.shared) {
      open("switch");
      return;
    }
    const cached = personal.current[mode];
    if (cached || mode === "cook-in") {
      if (!resumeDine) personal.current[deck.mode] = roomStateRef.current.deck;
      switchDeck(cached ?? cookDeck());
    } else {
      void run(async () => loadPlaces(await preferredDineSettings()));
    }
  }
  const settings: DineSettings = {
    meal: deck.session?.meal ?? deck.settings?.meal ?? mealForTime(new Date()),
    deck: deck.session?.deck ?? deck.settings?.deck ?? INITIAL_SETTINGS.deck,
    radius: deck.session?.radius ?? deck.settings?.radius ?? INITIAL_SETTINGS.radius,
  };
  const noLocation = deck.session?.sample === "no-location";
  const canRefresh = resumeDine || !!deck.session?.sample || lost;
  function applySettings(next: DineSettings) {
    if (
      !canRefresh &&
      next.meal === settings.meal &&
      next.radius === settings.radius &&
      next.deck === settings.deck
    ) {
      open(null);
      return;
    }
    void run(() => loadPlaces(next));
  }
  async function invite(who: "friend" | "group", consent: boolean) {
    if (deck.shared && connected && deck.code) {
      dispatchRoom({ type: "set_notice", notice: await shareSessionCode(deck.code, deck.inviteOrigin) });
      return;
    }
    await run(async () => {
      sharePending.current = true;
      const current = roomStateRef.current.deck;
      let createdRoom: { code: string; dishes: Dish[]; session: SessionState; inviteOrigin?: string } | undefined;
      if (!current.code && current.mode === "cook-in") {
        createdRoom = await shareRecipes(current, consent);
        if (!mounted.current) return;
      } else if (roomStateRef.current.lost || !current.code) {
        throw new Error("This restaurant deck expired. Refresh nearby places to start another.");
      }
      const { state } = dispatchRoom({ type: "share_room", room: createdRoom });
      gatherPending.current = who === "group" ? state.deck.code : undefined;
      if (!connected && state.deck.code === deck.code) room.retry();
    });
  }
  function join(input: string) {
    const code = input.trim().toUpperCase();
    void run(async () => {
      await apiRequest("POST", "/api/sessions/lookup", { code });
      if (!mounted.current) return;
      const current = roomStateRef.current.deck;
      if (current.code === code) {
        dispatchRoom({ type: "mark_shared" });
        open(null);
        return;
      }
      personal.current[current.mode] = current;
      if (Platform.OS === "web") {
        if (setTabRoomCode(code)) {
          router.push("/swipe");
        } else if (typeof window !== "undefined") {
          window.location.assign(`/swipe#${code}`);
        }
      } else {
        router.push({ pathname: "/swipe/[code]", params: { code } });
      }
      open(null);
    });
  }
  function leaveGroup() {
    forgetTabRoom(roomStateRef.current.deck.code ?? initialCode);
    hostedCodeRef.current = undefined;
    room.leave();
    identityRef.current = null;
    setRoomIdentityState(null);
    sharePending.current = false;
    if (hosted) {
      if (onLeaveHosted) onLeaveHosted();
      else router.replace("/");
      return;
    }
    if (initialCode) {
      if (router.canGoBack()) router.back();
      else router.replace("/");
      return;
    }
    const previous = roomStateRef.current.deck;
    if (previous.mode === "cook-in" && previous.dishes.length) {
      switchDeck({ ...previous, code: undefined, session: undefined, shared: false, round: 1 });
    } else {
      delete personal.current["dine-out"];
      switchDeck(personal.current["cook-in"] ?? cookDeck());
    }
  }
  function askToLeave() {
    // A room that has ended has nothing left to lose.
    if (lost) leaveGroup();
    else open("leave");
  }
  function leaveBlockedRoom() {
    // A block may finish after the voter has moved to a different room.
    if (mounted.current && roomStateRef.current.deck.code === deck.code) leaveGroup();
  }
  function everyoneHere() {
    if (!send({ type: "set_gathering", gathering: false })) room.retry();
  }
  function rerollAlias() {
    if (deck.code) room.send({ type: "reroll_alias" });
  }
  const byDish = settings.deck === "dishes";
  const cards = useMemo(() => groupCards(deck.dishes, byDish), [deck.dishes, byDish]);
  const remaining = remainingCards(deck, cards);
  const top = remaining[0];
  const dish = top?.[deck.dishIndex] ?? top?.[0];
  const likes = deck.history.filter((s) => s.vote === "like");
  const waitingForHost = deck.session?.status === "lobby";
  const canVote = !!dish && !waitingForHost && !loadingRound;
  const cardKeyPrefix = cardPrefix(deck, !!tour);
  const topKey = top ? cardKeyPrefix + top[0].id : "";
  const nudgeable = focused && !tour && !panel && !busy && canVote && !outgoing && !!topKey;
  useEffect(() => {
    if (!nudgeable) return;
    let nudges = 0;
    let timer: ReturnType<typeof setTimeout>;
    const wait = () => {
      timer = setTimeout(() => {
        if (AppState.currentState === "active") card.current?.nudge();
        if (++nudges < NUDGE_DELAYS.length) wait();
      }, NUDGE_DELAYS[nudges]);
    };
    wait();
    return () => clearTimeout(timer);
  }, [nudgeable, topKey, deck.dishIndex, touched]);
  useEffect(() => {
    if (!soundToast) return;
    const timer = setTimeout(() => setSoundToast(null), 1600);
    return () => clearTimeout(timer);
  }, [soundToast]);
  function vote(direction: SwipeVote, item: Dish) {
    if (!canVote || leaving || outgoing || panel || !top || !top.includes(item)) return false;
    if (tour) {
      if (tour.step !== "swipe") return false;
      const next = applyVote(tour.deck, direction, item);
      if (!next) return false;
      // Count the vote immediately (including for an invite or reconnect) and
      // keep its card in front until the slide has actually finished.
      setOutgoing({ dishes: top, index: deck.dishIndex, key: cardKeyPrefix + top[0].id });
      advanceTour("undo", next);
    } else {
      const current = roomStateRef.current.deck;
      if (current.code !== deck.code || current.round !== deck.round) return false;
      const { changed } = dispatchRoom({
        type: "vote",
        direction,
        dish: item,
        expectedCode: deck.code,
        expectedRound: deck.round,
      });
      if (!changed) return false;
      setOutgoing({ dishes: top, index: deck.dishIndex, key: cardKeyPrefix + top[0].id });
      setCue(current.history.length ? null : "undo");
      if (inviteTip === "unseen" && canSuggestInvite) {
        soloSwipes.current += 1;
        if (soloSwipes.current === SOLO_INVITE_SWIPES) setInviteTip("visible");
      } else if (inviteTip === "visible") {
        setInviteTip("dismissed");
      }
      if (current.code) room.send({ type: "swipe", dishId: item.id, vote: direction, round: current.round });
    }
    playCue(direction);
    void Haptics.impactAsync(direction === "like" ? Haptics.ImpactFeedbackStyle.Medium : Haptics.ImpactFeedbackStyle.Light);
    return true;
  }
  function undo() {
    if (loadingRound || outgoing || leaving) return;
    setCue(null);
    if (tour) {
      if (tour.step !== "undo") return;
      const result = applyUndo(tour.deck);
      if (!result) return;
      advanceTour("mode", result.deck);
    } else {
      const current = roomStateRef.current.deck;
      const { changed, effects } = dispatchRoom({ type: "undo" });
      if (!changed || !effects.undone) return;
      if (solo && inviteTip === "unseen") soloSwipes.current = Math.max(0, soloSwipes.current - 1);
      if (current.code) room.send({ type: "undo", dishId: effects.undone.dish.id, round: current.round });
    }
    void Haptics.selectionAsync();
  }
  function toggleSounds() {
    const next = !muted;
    setSoundsMuted(next);
    setSoundToast({ id: Date.now(), muted: next });
    AccessibilityInfo.announceForAccessibility(next ? "Sounds muted" : "Sounds on");
    void Haptics.selectionAsync();
  }
  function newRound(final = false) {
    if (!deck.code) {
      switchDeck(deck.shortlist
        ? { ...deck, dishes: shuffleRecipes(deck.dishes), dishIndex: 0, history: [], round: deck.round + 1 }
        : cookDeck());
      return;
    }
    if (room.send({ type: "new_round", ...(final ? { final } : {}) })) dispatchRoom({ type: "set_loading_round", loading: true });
    else room.retry();
  }
  function viewDetails(item: Dish) {
    setDetail(item);
    open("detail");
  }
  function openFriends() {
    if (tour) advanceTour("invite");
    open("friends");
  }
  const members = deck.session?.members ?? [];
  const complete = !top && cards.length > 0;
  const expected = deck.session?.expectedCount;
  const stillJoining = members.length < (expected ?? 2);
  // A gathering room holds its match until someone says everyone is here.
  const matchReady = deck.shared && !lost && !!deck.session?.matchReady;
  const everyoneDone = complete && !matchReady && everyoneFinished(deck, userId, cards.length);
  const someAway = members.some((m) => m.away);
  const finalReady = everyoneDone && !lost && !!deck.session?.finalReady;
  const finalRound = !!deck.session?.finalRound;
  const canDeal = !deck.shared || everyoneDone;
  const { mealLabel, radiusLabel } = diningLabels(settings);
  const cook = deck.mode === "cook-in";
  const otherMode = cook ? "Dine Out" : "Cook In";
  const unit = cook ? "recipe" : byDish ? "dish" : "place";
  // Count the friends who joined, not this person. Zero means nobody has yet.
  const friends = members.filter((m) => m.id !== userId).length;
  const waitingForFriends = deck.shared && !lost && members.length > 0 && !friends;
  const groupLabel = deck.shared && members.length ? `Friends (${friends})` : "Friends";
  const available = width - insets.left - insets.right;
  // On small phones and at larger text sizes, keep the full tap target
  // by putting help in the existing row above the card.
  const helpBesideSound = !sideBar && available >= (fontScale > 1.05 ? 410 : 375);
  const helpInDeckBar = !sideBar && !helpBesideSound;
  const headerWidth = available - (helpBesideSound ? 46 : 0);
  const compactGroupHeader = headerWidth < (deck.shared ? 420 : 380) || fontScale > 1.05;
  const compactFriends = headerWidth < 360 || (headerWidth < 400 && fontScale > 1);
  const countOnly = deck.shared && compactFriends && (fontScale > 1 || available < (friends > 9 ? 400 : 390));
  const narrow = available < 360 || (available < 400 && fontScale > 1.1);
  const friendsIconOnly = !deck.shared && available < 345 && fontScale > 1.05;
  // Dim only for waits a person can notice. A card sliding away or a mode
  // switch also blocks the tour, but briefly enough that dimming would flicker.
  const tourUnavailable = busy || loadingRound || waitingForHost;
  const tourDisabled = tourUnavailable || !!outgoing || !!leaving || !!tour;
  const help = !sideBar && (
    <PressScale
      accessibilityRole="button"
      accessibilityLabel={TOUR_LABEL}
      disabled={tourDisabled}
      style={[s.headerIcon, helpInDeckBar && s.deckHelp, tourUnavailable && s.dim]}
      onPress={startTour}
    >
      <Ionicons name="help-circle-outline" size={tablet ? 28 : 24} color={Colors.textSecondary} />
    </PressScale>
  );
  const guide = focused && tour && <HowItWorks key={tour.step} step={tour.step} target={target} modeTabs={modeTabs}
    cook={cook} shared={deck.shared} sideBar={sideBar} onBack={tour.step !== "swipe" && !outgoing ? backInTour : undefined} onClose={closeTutorial} />;
  const practiceCard = !tour || tour.step === "swipe";
  const progressLead = (waitingForFriends ? "No friends here yet · " : "") +
    (finalRound ? "Final round · " : deck.round > 1 ? "Round " + deck.round + " · " : "");
  const progressTail = `/${cards.length} ${unit}${cards.length === 1 ? "" : unit === "dish" ? "es" : "s"}`;
  const titles = {
    recipes: "My Recipes",
    history: "Your swipes",
    friends: deck.shared ? "Your group" : "Swipe together",
    settings: "Nearby restaurants",
    round: "This round",
    switch: `Switch to ${otherMode}?`,
    leave: "Leave this group?",
    likes: sideBar ? "Your likes (" + likes.length + ")" : "Your likes",
    sample: "Sample restaurants",
    detail: detail?.name ?? "",
  };
  function deckBar(page: DeckState) {
    const recipes = page.mode === "cook-in";
    const sourceLines = helpInDeckBar ? 2 : 1;
    const meal = page.session?.meal ?? page.settings?.meal ?? settings.meal;
    const radius = page.session?.radius ?? page.settings?.radius ?? settings.radius;
    const { mealLabel, radiusLabel } = diningLabels({ meal, radius });
    return (
      <View pointerEvents={tour ? "none" : "auto"} aria-hidden={!!tour} style={s.deckBar}>
        {recipes ? (
          <Text style={s.source} numberOfLines={sourceLines} adjustsFontSizeToFit>
            {page.dishes.length ? recipeSource(page.dishes) + "\u00a0·\u00a0" + page.dishes.length : "Recipes"}
          </Text>
        ) : page.session?.sample || (tour && !page.code) ? (
          <Pressable accessibilityRole="button" onPress={() => open("sample")} style={s.sampleLink}>
            <Text style={s.sample} numberOfLines={sourceLines} adjustsFontSizeToFit>Sample places</Text>
          </Pressable>
        ) : (
          <Text style={s.source} numberOfLines={sourceLines} adjustsFontSizeToFit>Nearby places</Text>
        )}
        {/* Only the incoming page carries help, so a mode switch shows one.
            The outgoing page keeps an empty slot so its row does not reflow. */}
        {helpInDeckBar && (page === deck ? help : <View style={[s.headerIcon, s.deckHelp]} />)}
        {(!recipes || !page.shared) && <PressScale
          accessibilityRole="button"
          accessibilityLabel={recipes ? "My Recipes" : mealLabel + " · " + radiusLabel}
          disabled={recipes && (busy || !!outgoing)}
          hitSlop={{ top: 4, bottom: 4 }}
          style={[s.control, s.deckControl, tablet && s.tabletControl, helpInDeckBar && narrow && s.narrowControl]}
          onPress={() => open(recipes ? "recipes" : page.shared ? "round" : "settings")}
        >
          <Ionicons name={recipes ? (page.shortlist ? "bookmark" : "bookmark-outline") : "options-outline"}
            size={tablet ? 22 : 17} color={Colors.accent} />
          <Text style={s.controlText} maxFontSizeMultiplier={tablet ? 1.6 : narrow ? 1.1 : 1.25}>
            {recipes ? "My Recipes" : mealLabel + " · " + radiusLabel}
          </Text>
        </PressScale>}
      </View>
    );
  }
  function resumeSearch() {
    applySettings(settings);
  }
  function showSamples() {
    void run(() => loadPlaces(settings, true));
  }
  function renderPage(page: DeckState) {
    const current = page === deck;
    const cardsLeft = current ? remaining : remainingCards(page);
    const front = current && outgoing ? outgoing.dishes : cardsLeft[0];
    const behind = current && outgoing ? cardsLeft[0] : cardsLeft[1];
    const prefix = cardPrefix(page, !!tour);
    return (
      <ModePage key={page.mode} mode={page.mode} progress={progress} width={width}
        active={current && !leaving} compact={compact}>
        {deckBar(page)}
        {current && busy && !panel && (
          <View style={s.status}>
            <ActivityIndicator color={Colors.accent} />
            <Text style={s.hint}>Finding places…</Text>
          </View>
        )}
        {current && !panel && !!notice && (
          <Text accessibilityLiveRegion="polite" style={sheetStyles.error}>
            {notice}
          </Text>
        )}
        {current && !tour && deck.code && !lost && (room.status === "offline" || room.status === "reconnecting") && (
          <View style={s.context}>
            <Text style={s.hint}>{room.status === "offline" ? "Room offline" : "Reconnecting…"}</Text>
            <Pressable accessibilityRole="button" style={s.quiet} onPress={room.retry}>
              <Text style={s.link}>Retry connection</Text>
            </Pressable>
          </View>
        )}
        {current && !tour && !panel && overdueLeaves > 0 && (
          <View style={s.context}>
            <Text style={s.hint}>Finishing leaving your last group when back online…</Text>
            <Pressable
              accessibilityRole="button"
              style={s.quiet}
              onPress={() => {
                void flushPendingLeaves({ resetBackoff: true });
              }}
            >
              <Text style={s.link}>Retry</Text>
            </Pressable>
          </View>
        )}
        {current && !tour && matchReady && !complete && (
          <View style={s.ready}>
            <Text accessibilityLiveRegion="polite" style={s.readyText}>You have a match! Is everyone here?</Text>
            <SheetButton primary label="Everyone’s here" disabled={!connected} onPress={everyoneHere} />
          </View>
        )}
        {current && !tour && !panel && !!appUpdate.update && (
          <View style={s.context}>
            <Text style={s.hint}>{appUpdate.update.message}</Text>
            <Pressable accessibilityRole="link" style={s.quiet} onPress={appUpdate.openUpdate}>
              <Text style={s.link}>Update</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Dismiss update notice"
              style={s.quiet}
              onPress={appUpdate.dismiss}
            >
              <Text style={s.hint}>Later</Text>
            </Pressable>
          </View>
        )}
        <View ref={current && tour?.step === "swipe" ? target : undefined} collapsable={false} style={s.stack}
          pointerEvents={practiceCard ? "auto" : "none"} aria-hidden={!practiceCard} importantForAccessibility={practiceCard ? "auto" : "no-hide-descendants"}>
          {front && (!current || canVote || outgoing) ? (
            <>
              {behind && (
                <DishCard
                  key={prefix + behind[0].id}
                  dishes={behind}
                  isTop={false}
                  reveal={reveal}
                />
              )}
              <DishCard
                key={current && outgoing ? outgoing.key : prefix + front[0].id}
                ref={current ? card : undefined}
                dishes={front}
                index={current && outgoing ? outgoing.index : page.dishIndex}
                onIndexChange={!current || outgoing || tour ? undefined : (index) => {
                  dispatchRoom({ type: "set_dish_index", dishIndex: index });
                  setShowHint(false);
                }}
                showHint={showHint}
                onSwipe={current ? vote : undefined}
                onSwipeEnd={finished => setOutgoing(current => current?.dishes === finished ? null : current)}
                onGrab={() => setTouched(n => n + 1)}
                onViewDetails={viewDetails}
                recipeDisabled={!!tour || !!leaving}
                isTop
                reveal={reveal}
              />
            </>
          ) : (
            <ScrollView contentContainerStyle={s.empty}>
              {resumeDine ? (
                <>
                  <Ionicons name="location-outline" size={34} color={Colors.accent} />
                  <Text style={s.title}>Where to eat?</Text>
                  <Text style={s.hint}>Use your current location for this search.</Text>
                  <SheetButton primary label="Find nearby restaurants" disabled={busy} onPress={resumeSearch} />
                  <SheetButton label="Show sample places" disabled={busy} onPress={showSamples} />
                </>
              ) : loadingRound || (!deck.dishes.length && !lost) ? (
                <>
                  <ActivityIndicator color={Colors.accent} />
                  <Text style={s.hint}>{loadingRound ? "Dealing the next round…" : "Joining the room…"}</Text>
                </>
              ) : waitingForHost ? (
                canStart ? (
                  <>
                    <Text style={s.title}>You’re the host</Text>
                    <Text style={s.hint}>Start once everyone has joined.</Text>
                    <SheetButton primary label="Start swiping" onPress={() => send({ type: "start" })} />
                  </>
                ) : (
                  <Text style={s.title}>Waiting for the host to start</Text>
                )
              ) : lost && !deck.dishes.length ? (
                <SheetButton label="Back to swiping" onPress={leaveGroup} />
              ) : (
                <>
                  <Text style={s.title}>
                    {matchReady ? "You have a match!" : deck.shared && everyoneDone ? finalRound ? "Still no match" : "No match yet" : "All caught up"}
                  </Text>
                  {deck.shared && (
                    <Text style={s.hint}>
                      {matchReady
                        ? "See it once everyone has joined."
                        : stillJoining
                        ? expected
                          ? `${members.length} of ${expected} joined. A match needs ${likesNeeded(members.length, expected)} likes.`
                          : "Your votes are ready for a friend to join."
                        : finalReady
                          ? "Settle it with a final round. Everyone votes again on just the ones someone liked."
                        : everyoneDone
                          ? someAway
                            ? "Everyone here has finished. Anyone away can join the next round."
                            : "Everyone has finished this round."
                          : `Your votes are in. A match needs ${likesNeeded(members.length, expected)} people to agree.`}
                    </Text>
                  )}
                  {(matchReady || (deck.shared && !!expected && stillJoining && members.length > 1)) && (
                    <SheetButton primary label="Everyone’s here" disabled={!connected} onPress={everyoneHere} />
                  )}
                  {finalReady && <SheetButton primary label="Final round" disabled={!connected} onPress={() => newRound(true)} />}
                  {canDeal && !lost && (
                    <SheetButton
                      label={cook || deck.session?.sample ? "Shuffle again" : "Find new places"}
                      onPress={() => newRound()}
                    />
                  )}
                  {deck.shared && stillJoining && (
                    <SheetButton label="Invite a friend" onPress={() => open("friends")} />
                  )}
                  {deck.history.length > 0 && (
                    <SheetButton label="Review your swipes" onPress={() => open("history")} />
                  )}
                </>
              )}
            </ScrollView>
          )}
          {current && !tour && !panel && !busy && !outgoing && !leaving && !soundToast && canVote && cue &&
            <SwipeCoach key={cue} cue={cue} />}
          {current && soundToast && (
            <Animated.View
              key={soundToast.id}
              entering={FadeIn.duration(150)}
              exiting={FadeOut.duration(250)}
              pointerEvents="none"
              style={s.toast}
            >
              <Ionicons
                name={soundToast.muted ? "volume-mute" : "volume-high"}
                size={16}
                color={Colors.text}
              />
              <Text style={s.toastText}>{soundToast.muted ? "Sounds Muted" : "Sounds On"}</Text>
            </Animated.View>
          )}
        </View>
      </ModePage>
    );
  }
  return (
    <SafeAreaView style={s.screen}>
      {sideBar && focused && !tour && (
        <Stack.Toolbar placement="bottom" tintColor={Colors.accent}>
          <Stack.Toolbar.Spacer />
          {/* Only SF Symbol buttons stay in the Duo's vertical toolbar. */}
          <Stack.Toolbar.Button icon="questionmark.circle" accessibilityLabel={TOUR_LABEL}
            disabled={tourDisabled} onPress={startTour} />
          <Stack.Toolbar.Button icon={muted ? "speaker.slash" : "speaker.wave.2"}
            accessibilityLabel={muted ? "Unmute sounds" : "Mute sounds"} onPress={toggleSounds} />
          {likes.length > 0 && <Stack.Toolbar.Button icon="heart.fill"
            accessibilityLabel={titles.likes} onPress={() => open("likes")} />}
        </Stack.Toolbar>
      )}
      <SwipeTextLimit value={tablet ? 1.8 : available < 360 ? 1.25 : 1.5}>
      <View style={[s.inner, tablet && s.tablet, compact && s.compact, sideBar && s.sideBar]}>
        <View style={s.header}>
          <ModeSwitch mode={deck.mode} progress={progress} tabs={modeTabs}
            target={tour?.step === "mode" ? target : undefined}
            disabled={busy || !!outgoing || (!!tour && tour.step !== "mode")}
            compact={compactGroupHeader} onSelect={selectMode} />
          <View style={s.headerEnd}>
          {helpBesideSound && help}
          {!sideBar && <PressScale
            accessibilityRole="button"
            accessibilityLabel={muted ? "Unmute sounds" : "Mute sounds"}
            disabled={!!tour}
            style={s.headerIcon}
            onPress={toggleSounds}
          >
            <Ionicons
              name={muted ? "volume-mute-outline" : "volume-high-outline"}
              size={tablet ? 26 : 21}
              color={Colors.textSecondary}
            />
          </PressScale>}
          <CuePressable
            ref={tour?.step === "friends" ? target : undefined}
            accessibilityRole="button"
            accessibilityLabel={groupLabel}
            disabled={busy || (!!tour && tour.step !== "friends")}
            hitSlop={{ top: 4, bottom: 4 }}
            pressedScale={0.94}
            style={[s.control, tablet && s.tabletControl, compactFriends && s.narrowControl]}
            onPress={openFriends}
          >
            <Ionicons name="people-outline" size={tablet ? 24 : 19} color={Colors.accent} />
            {!friendsIconOnly && <Text maxFontSizeMultiplier={tablet ? 1.6 : compactFriends ? 1.1 : 1.15} style={s.controlText}>
              {countOnly && members.length ? friends : groupLabel}
            </Text>}
          </CuePressable>
          </View>
        </View>
        <View style={s.stack}>
          {leaving && renderPage(leaving)}
          {renderPage(deck)}
          {/* Keep the entire tap target within its parent's bounds on native. */}
          {inviteTip === "visible" && canSuggestInvite && (
            <Pressable accessibilityRole="button" accessibilityLabel={INVITE_TIP}
              style={s.inviteTipAnchor} onPress={openFriends}>
              <Text accessibilityLiveRegion="polite" style={s.inviteTip}>{INVITE_TIP}</Text>
              <View pointerEvents="none" style={s.inviteTipPointer} />
            </Pressable>
          )}
        </View>
        <View style={s.actions}>
          <PressScale
            accessibilityRole="button"
            accessibilityLabel="Pass"
            disabled={!canVote || !!leaving || !!outgoing || !practiceCard}
            style={[s.vote, tablet && s.tabletVote, !canVote && s.dim]}
            onPress={() => card.current?.swipe("pass")}
          >
            <Ionicons name="close" size={tablet ? 29 : 23} color={Colors.red} />
            <Text style={s.actionText}>Pass</Text>
          </PressScale>
          <PressScale
            ref={tour?.step === "undo" ? target : undefined}
            accessibilityRole="button"
            accessibilityLabel="Undo last swipe"
            disabled={!count || loadingRound || !!leaving || !!outgoing || (!!tour && tour.step !== "undo")}
            style={[s.undo, tablet && s.tabletUndo, (!count || loadingRound) && s.dim]}
            onPress={undo}
          >
            <Ionicons name="arrow-undo" size={tablet ? 24 : 20} color={Colors.accentGold} />
          </PressScale>
          <PressScale
            accessibilityRole="button"
            accessibilityLabel="Like"
            disabled={!canVote || !!leaving || !!outgoing || !practiceCard}
            style={[s.vote, tablet && s.tabletVote, !canVote && s.dim]}
            onPress={() => card.current?.swipe("like")}
          >
            <Ionicons name="heart" size={tablet ? 26 : 21} color={Colors.green} />
            <Text style={s.actionText}>Like</Text>
          </PressScale>
        </View>
        {(!sideBar || deck.shared) && <View pointerEvents={tour ? "none" : "auto"} aria-hidden={!!tour} style={s.footer}>
          {deck.shared && cards.length > 0 && (
            <View accessible accessibilityLabel={progressLead + count + progressTail} style={s.progress}>
              {!!progressLead && <Text style={s.hint}>{progressLead}</Text>}
              <RollingNumber value={count} style={s.hint} />
              <Text style={s.hint}>{progressTail}</Text>
            </View>
          )}
          {!sideBar && (likes.length ? (
            <PressScale accessibilityRole="button" accessibilityLabel={`Your likes (${likes.length})`}
              style={[s.quiet, s.likes]} onPress={() => open("likes")}>
              <Text style={s.link} maxFontSizeMultiplier={1.6}>Your likes (</Text>
              <RollingNumber value={likes.length} style={s.link} maxFontSizeMultiplier={1.6} />
              <Text style={s.link} maxFontSizeMultiplier={1.6}>)</Text>
            </PressScale>
          ) : (
            !deck.shared && !resumeDine && <Text style={s.hint}>{cook ? "Swipe left to pass, right to like." : "Like a dish. Match on the restaurant."}</Text>
          ))}
        </View>}
        {!panel && guide}
      </View>
      </SwipeTextLimit>
      <SwipeSheet open={!!panel} title={panel ? titles[panel] : ""} onClose={tour ? closeTutorial : () => open(null)} overlay={guide}>
        {!!notice && (
          <Text accessibilityLiveRegion="polite" style={sheetStyles.error}>
            {notice}
          </Text>
        )}
        {panel === "recipes" && !deck.shared && (
          <MyRecipes active={deck.shortlist ? deck.dishes : []} picks={deck.picks ?? []} hasVotes={!!count}
            onStart={(dishes, picks) => switchDeck(dishes ? { ...cookDeck(), dishes, picks, shortlist: true } : cookDeck())} />
        )}
        {panel === "friends" && !tour && deck.shared && deck.code && (
          <RecipeSafety key={deck.code} code={deck.code} dishes={deck.dishes} onBlock={leaveBlockedRoom} />
        )}
        {panel === "friends" && (
          <SessionPanel
            canInvite={!resumeDine}
            session={deck.session ?? null}
            expected={expected}
            shared={deck.shared}
            connected={tour ? true : connected}
            offline={room.status === "offline"}
            lost={!tour && lost}
            onRetry={room.retry}
            userId={userId}
            total={cards.length}
            count={count}
            busy={!tour && (busy || loadingRound || (!!liveDeck.code && !userId))}
            tourTarget={tour?.step === "invite" ? target : undefined}
            onRerollAlias={() => {
              if (!tour) rerollAlias();
            }}
            onGathering={(gathering) => {
              if (!send({ type: "set_gathering", gathering })) room.retry();
            }}
            personalNames={!tour && !deck.shared ? deck.dishes.filter(d => d.notes).map(d => d.name) : []}
            onInvite={(who, consent) => {
              if (tour) closeTutorial();
              else void invite(who, consent);
            }}
            onJoin={join}
            onLeave={askToLeave}
            onHistory={() => open("history")}
            onClose={() => open(null)}
          />
        )}
        {panel === "settings" && (
          <DineOptions
            settings={settings}
            busy={busy}
            hasVotes={!!count}
            canRefresh={canRefresh}
            noLocation={noLocation}
            onApply={applySettings}
          />
        )}
        {(panel === "round" || panel === "switch") && (
          <>
            {panel === "switch" ? (
              <>
                <Text style={sheetStyles.label}>Your friends stay in this {cook ? "Cook In" : "Dine Out"} room.</Text>
                <Text style={s.switchCopy}>
                  To switch together, leave the group, choose <Text style={sheetStyles.label}>{otherMode}</Text>,{" "}
                  then invite everyone to a <Text style={sheetStyles.label}>new room</Text>.
                </Text>
              </>
            ) : (
              <>
                <Text style={sheetStyles.label}>
                  Dine Out · {mealLabel} · {radiusLabel} · {byDish ? "By dish" : "By place"}
                </Text>
                <Text style={sheetStyles.secondary}>
                  Everyone in your group swipes on this deck. Leave the group to choose a different one.
                </Text>
              </>
            )}
            <SheetButton ref={tour?.step === "round" ? target : undefined} label="Keep swiping" primary={panel === "switch"} onPress={() => {
              if (tour) advanceTour("friends");
              open(null);
            }} />
            <SheetButton label="Leave group" onPress={askToLeave} disabled={!!tour} />
          </>
        )}
        {panel === "leave" && (
          <>
            <Text style={s.switchCopy}>
              {friends
                ? `Your group keeps swiping without you, and your votes stop counting. You can come back with the code ${deck.code}.`
                : "No one else is here. Leaving closes this room, and its invite link stops working."}
            </Text>
            <SheetButton primary label="Stay in the group" onPress={() => open("friends")} />
            <SheetButton label="Leave group" onPress={leaveGroup} />
          </>
        )}
        {panel === "likes" && <LikedList dishes={likes.map((like) => like.dish)} onOpen={viewDetails} />}
        {panel === "history" && <SwipeReview swipes={deck.history} onOpen={viewDetails} />}
        {panel === "detail" &&
          detail &&
          (detail.mode === "cook-in" ? (
            <>
              <RecipeDetails dish={detail} />
              {!tour && deck.shared && deck.code && detail.notes && (
                <RecipeSafety key={detail.id} code={deck.code} dishes={[detail]} onBlock={leaveBlockedRoom} />
              )}
              {/* A recipe newer than this app arrives written out in its description. */}
              {!recipeFor(detail) && <Text style={sheetStyles.secondary}>{detail.description}</Text>}
              {fontScale > 1.4 && !detail.notes && !!recipeFor(detail) && <>
                <Text style={sheetStyles.label}>{[detail.cuisine, detail.cookTime, detail.difficulty, detail.price && "~" + detail.price + "/serving"].filter(Boolean).join(" · ")}</Text>
                <Text style={sheetStyles.secondary}>{detail.description}</Text>
              </>}
            </>
          ) : (
            <>
              <Text style={sheetStyles.label}>{detail.restaurant}</Text>
              <SuggestedDishLabel dish={detail} photoShown={false} />
              {!!detail.description && <Text style={sheetStyles.secondary}>{detail.description}</Text>}
              <GroundedSource dish={detail} />
              {!!detail.address && <Text style={sheetStyles.secondary}>{detail.address}</Text>}
              <PlacesAttribution dish={detail} photoShown={false} />
              {deck.session?.sample ? (
                <SampleRoomNotice reason={deck.session.sample} isHost={deck.session.hostId === userId} />
              ) : (
                <MatchActions dish={detail} />
              )}
            </>
          ))}
        {panel === "sample" && (
          <>
            <SampleRoomNotice
              reason={deck.session?.sample}
              isHost={!deck.shared || deck.session?.hostId === userId}
            />
            {!deck.shared && <SheetButton label="Nearby settings" onPress={() => open("settings")} />}
          </>
        )}
      </SwipeSheet>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.background },
  inner: { flex: 1, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 4, gap: 9, overflow: "hidden" },
  tablet: { paddingHorizontal: 24, paddingTop: 12, gap: 14 },
  tabletVote: { minHeight: 60, maxWidth: 220, borderRadius: 30, gap: 9 },
  tabletUndo: { minWidth: 56, height: 56, borderRadius: 28 },
  compact: { gap: 3, paddingTop: 2 },
  sideBar: { paddingTop: 24, paddingHorizontal: 24, paddingBottom: 4 },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 4, zIndex: 1 },
  switchCopy: { color: "#E8E4DE", fontFamily: "Poppins_400Regular", fontSize: 15, lineHeight: 22 },
  headerEnd: { flexDirection: "row", alignItems: "center", gap: 2, minHeight: 44 },
  headerIcon: { width: 44, minHeight: 44, alignItems: "center", justifyContent: "center" },
  deckHelp: { marginLeft: "auto" },
  control: {
    minHeight: 36, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12,
    backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border,
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6,
  },
  controlText: { color: Colors.text, fontFamily: "Poppins_600SemiBold", fontSize: 14 },
  narrowControl: { minWidth: 44, paddingHorizontal: 5, gap: 4 },
  tabletControl: { minHeight: 44, paddingHorizontal: 14 },
  deckBar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 44, gap: 6 },
  deckControl: { minWidth: 136 },
  source: { flexShrink: 1, color: Colors.textSecondary, fontSize: 13, fontFamily: "Poppins_400Regular" },
  sampleLink: { flexShrink: 1, minHeight: 44, justifyContent: "center" },
  inviteTipAnchor: { position: "absolute", top: 0, right: 0, paddingTop: 6, zIndex: 1 },
  inviteTip: {
    alignSelf: "flex-end", width: 210, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 9,
    backgroundColor: Colors.surfaceElevated, borderWidth: 1, borderColor: Colors.accent,
    color: Colors.text, fontFamily: "Poppins_500Medium", fontSize: 14, lineHeight: 20,
  },
  inviteTipPointer: {
    position: "absolute", top: 1, right: 32, width: 11, height: 11, transform: [{ rotate: "45deg" }],
    backgroundColor: Colors.surfaceElevated, borderColor: Colors.accent, borderTopWidth: 1, borderLeftWidth: 1,
  },
  link: { color: Colors.accent, fontFamily: "Poppins_600SemiBold", fontSize: 14 },
  hint: { color: Colors.textSecondary, fontSize: 13, fontFamily: "Poppins_400Regular", textAlign: "center" },
  sample: { color: Colors.accentGold, fontFamily: "Poppins_500Medium", fontSize: 13, textDecorationLine: "underline" },
  context: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 6 },
  ready: { gap: 6, padding: 10, borderRadius: 14, backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.accent },
  readyText: { color: Colors.text, fontFamily: "Poppins_600SemiBold", fontSize: 15, textAlign: "center" },
  quiet: {
    flexDirection: "row",
    minHeight: 44,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 4,
    gap: 5,
  },
  likes: { gap: 0 },
  progress: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", flexShrink: 1 },
  stack: { flex: 1, position: "relative", minHeight: 0 },
  toast: {
    // Mid-photo, clear of the View recipe button and the dish pager.
    position: "absolute",
    top: "38%",
    alignSelf: "center",
    zIndex: 10,
    elevation: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 18,
    backgroundColor: "rgba(15,15,15,0.88)",
    borderWidth: 1,
    borderColor: Colors.border,
  },
  toastText: { color: Colors.text, fontFamily: "Poppins_600SemiBold", fontSize: 14 },
  empty: { flexGrow: 1, gap: 12, alignItems: "center", justifyContent: "center", padding: 12 },
  title: { color: Colors.text, fontSize: 20, fontFamily: "Poppins_700Bold", textAlign: "center" },
  status: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  actions: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, marginTop: 4 },
  vote: {
    flex: 1,
    maxWidth: 162,
    minHeight: 48,
    borderRadius: 24,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  actionText: { color: Colors.text, fontFamily: "Poppins_600SemiBold", fontSize: 15 },
  undo: {
    minWidth: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: Colors.surface,
    justifyContent: "center",
    alignItems: "center",
  },
  dim: { opacity: 0.4 },
  footer: { minHeight: 44, flexWrap: "wrap", flexDirection: "row", justifyContent: "space-evenly", alignItems: "center", gap: 8 },
});
