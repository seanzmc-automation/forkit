import { cardKey, groupCards } from "../shared/voting";
import { BLOCKED_RECIPE_MESSAGE } from "../shared/recipe-safety";
import type { DineSettings } from "./dine-out";
import type { Dish, SessionMode } from "./food-data";
import type { OwnVotes, ReviewedSwipe, SwipeVote } from "./swipe-review";
import type { SessionState, WsMessage } from "./websocket";

export { cardKey, groupCards };

export type DeckState = {
  mode: SessionMode;
  dishes: Dish[];
  history: ReviewedSwipe[];
  dishIndex: number;
  code?: string;
  inviteOrigin?: string;
  shared: boolean;
  shortlist?: boolean;
  // Recipes picked in My Recipes. The deck may also hold ForkIt recipes.
  picks?: string[];
  plannedCount?: number;
  round: number;
  session?: SessionState;
  settings?: DineSettings;
};

export type SwipeRoomState = {
  deck: DeckState;
  lost: boolean;
  loadingRound: boolean;
  notice: string;
  pendingSave: boolean;
};

export type SwipeRoomEffects = {
  clearOutgoing?: boolean;
  clearSharePending?: boolean;
  match?: Extract<WsMessage, { type: "match" }>;
  undone?: ReviewedSwipe;
};

export type SwipeRoomTransition = {
  state: SwipeRoomState;
  changed: boolean;
  effects: SwipeRoomEffects;
};

export type PendingVoteSave = {
  code: string;
  userId: string;
  round: number;
  history: ReviewedSwipe[];
};

export type SwipeRoomAction =
  | { type: "ws_message"; message: WsMessage; sent?: OwnVotes }
  | { type: "vote"; direction: SwipeVote; dish: Dish; expectedCode?: string; expectedRound?: number }
  | { type: "undo" }
  | { type: "switch_deck"; deck: DeckState }
  | { type: "plan_group"; count: number | null }
  | { type: "share_room"; room?: { code: string; dishes: Dish[]; session: SessionState; inviteOrigin?: string } }
  | { type: "mark_shared" }
  | { type: "set_dish_index"; dishIndex: number }
  | { type: "set_loading_round"; loading: boolean }
  | { type: "set_notice"; notice: string }
  | { type: "votes_persisted" };

export function guestDeck(code: string): DeckState {
  return { mode: "cook-in", dishes: [], history: [], dishIndex: 0, shared: true, code, round: 1 };
}

export function createSwipeRoomState(deck: DeckState): SwipeRoomState {
  return { deck, lost: false, loadingRound: false, notice: "", pendingSave: false };
}

export function isByDish(deck: Pick<DeckState, "session" | "settings">): boolean {
  return (deck.session?.deck ?? deck.settings?.deck) === "dishes";
}

// A saved ForkIt recipe keeps its catalog ID. Only personal recipes carry notes.
export function recipeSource(dishes: Dish[]) {
  if (!dishes.some(dish => dish.notes)) return "ForkIt recipes";
  return dishes.every(dish => dish.notes) ? "Personal recipes" : "Mixed recipes";
}

export function remainingCards(
  deck: Pick<DeckState, "dishes" | "history" | "session" | "settings">,
  cards?: Dish[][]
): Dish[][] {
  const byDish = isByDish(deck);
  const all = cards ?? groupCards(deck.dishes, byDish);
  const voted = new Set(deck.history.map((s) => cardKey(s.dish, byDish)));
  return all.filter((group) => !voted.has(cardKey(group[0], byDish)));
}

export function choices(state: Pick<DeckState, "round" | "history">): OwnVotes {
  return { round: state.round, swipes: Object.fromEntries(state.history.map((s) => [s.dish.id, s.vote])) };
}

export function createPracticeDeck(deck: DeckState, fallback: () => DeckState): DeckState {
  if (!deck.dishes.length) return fallback();
  return remainingCards(deck).length > 0 ? deck : { ...deck, history: [], dishIndex: 0 };
}

/**
 * Applies a swipe vote to a deck if the deck is active, the dish belongs to the
 * top remaining card, and that card key has not already been voted on.
 */
export function applyVote(deck: DeckState, direction: SwipeVote, dish: Dish): DeckState | null {
  if (deck.session?.status === "lobby") return null;
  const byDish = isByDish(deck);
  const top = remainingCards(deck)[0];
  if (!top || !top.some((item) => item.id === dish.id)) return null;
  const key = cardKey(dish, byDish);
  if (deck.history.some((s) => cardKey(s.dish, byDish) === key)) return null;
  return {
    ...deck,
    history: [...deck.history, { dish, vote: direction }],
    dishIndex: 0,
  };
}

/**
 * Reverts the most recent swipe in a deck and restores the dish index within its
 * card group.
 */
export function applyUndo(deck: DeckState): { deck: DeckState; undone: ReviewedSwipe } | null {
  const last = deck.history[deck.history.length - 1];
  if (!last) return null;
  const byDish = isByDish(deck);
  const key = cardKey(last.dish, byDish);
  const group = groupCards(deck.dishes, byDish).find((c) => cardKey(c[0], byDish) === key);
  return {
    undone: last,
    deck: {
      ...deck,
      history: deck.history.slice(0, -1),
      dishIndex: Math.max(0, group?.findIndex((d) => d.id === last.dish.id) ?? 0),
    },
  };
}

/**
 * Returns a vote-persistence payload when the room has unpersisted votes and a
 * resolved code + userId, clearing `pendingSave` once handed off.
 */
export function takePendingVoteSave(
  state: SwipeRoomState,
  userId: string
): { state: SwipeRoomState; save: PendingVoteSave | null } {
  if (!state.pendingSave || !state.deck.code || !userId) return { state, save: null };
  return {
    state: { ...state, pendingSave: false },
    save: {
      code: state.deck.code,
      userId,
      round: state.deck.round,
      history: state.deck.history,
    },
  };
}

const TOO_MANY_LOOKUPS = "Too many failed attempts. Please wait a moment and try again.";
const TOO_MANY_MESSAGES = "Too many messages";

/** Throttling clears by itself. The room, seat and votes are still there. */
export function isTemporaryRoomError(message: string): boolean {
  return message === TOO_MANY_LOOKUPS || message === TOO_MANY_MESSAGES;
}

export function matchReview(deck: DeckState, userId: string) {
  if (userId && deck.code && deck.dishes.length) return deck.history;
}

function noOp(state: SwipeRoomState): SwipeRoomTransition {
  return { state, changed: false, effects: {} };
}

function reduceWsMessage(
  state: SwipeRoomState,
  msg: WsMessage,
  sent?: OwnVotes
): SwipeRoomTransition {
  const previous = state.deck;
  if ("session" in msg && msg.session.code !== previous.code) return noOp(state);

  if (msg.type === "joined" || msg.type === "game_started" || msg.type === "new_round") {
    const session = msg.session;
    const round = session.round ?? 1;
    const restored = !previous.dishes.length && sent?.round === round ? sent.swipes : {};
    const known = new Map(msg.dishes.map((dish) => [dish.id, dish]));
    const history =
      previous.dishes.length && round === previous.round
        ? previous.history.flatMap((s) =>
            known.has(s.dish.id) ? [{ dish: known.get(s.dish.id)!, vote: s.vote }] : []
          )
        : Object.entries(restored).flatMap(([id, vote]) =>
            known.has(id) ? [{ dish: known.get(id)!, vote }] : []
          );
    const nextDeck: DeckState = {
      ...previous,
      mode: session.mode,
      ...(session.shortlist ? { shortlist: true } : {}),
      ...(msg.type === "joined" && msg.inviteOrigin ? { inviteOrigin: msg.inviteOrigin } : {}),
      session,
      history,
      round,
      dishes: msg.dishes,
      dishIndex: round === previous.round ? previous.dishIndex : 0,
      shared: previous.shared || session.members.length > 1,
    };
    return {
      state: {
        ...state,
        deck: nextDeck,
        lost: false,
        loadingRound: false,
        notice: state.notice === TOO_MANY_LOOKUPS ? "" : state.notice,
        pendingSave: Boolean(nextDeck.code),
      },
      changed: true,
      effects: round !== previous.round ? { clearOutgoing: true } : {},
    };
  }

  if (msg.type === "member_joined" || msg.type === "member_left") {
    return {
      state: {
        ...state,
        deck: {
          ...previous,
          session: msg.session,
          shared: previous.shared || msg.session.members.length > 1,
        },
      },
      changed: true,
      effects: {},
    };
  }

  if (msg.type === "swipe_update") {
    if (!previous.session) return noOp(state);
    const members = previous.session.members.map((m) =>
      m.id !== msg.memberId
        ? m
        : {
            ...m,
            swiped:
              "swiped" in msg
                ? msg.swiped
                : Math.max(0, (m.swiped ?? 0) + (msg.vote === "undo" ? -1 : 1)),
          }
    );
    return {
      state: {
        ...state,
        deck: { ...previous, session: { ...previous.session, members } },
      },
      changed: true,
      effects: {},
    };
  }

  if (msg.type === "round_loading") {
    if (state.loadingRound) return noOp(state);
    return {
      state: { ...state, loadingRound: true },
      changed: true,
      effects: {},
    };
  }

  if (msg.type === "match") {
    return {
      state,
      changed: false,
      effects: { clearSharePending: true, match: msg },
    };
  }

  if (msg.type === "error" && isTemporaryRoomError(msg.message)) {
    // The connection retries on its own. Only a long wait needs explaining.
    if (msg.message !== TOO_MANY_LOOKUPS || state.notice === msg.message) return noOp(state);
    return { state: { ...state, notice: msg.message }, changed: true, effects: {} };
  }

  if (msg.type === "error") {
    if ((msg.message === "Session not found" || msg.message === BLOCKED_RECIPE_MESSAGE) && previous.dishes.some(dish => dish.notes)) {
      // Do not turn a guest's temporary room copy into their own shareable deck.
      return {
        state: {
          ...createSwipeRoomState({ ...previous, history: [], dishes: [], session: undefined, dishIndex: 0 }),
          lost: true, notice: msg.message === BLOCKED_RECIPE_MESSAGE ? msg.message : "This room has ended. The shared recipes have been cleared.",
        },
        changed: true,
        effects: { clearSharePending: true, clearOutgoing: true },
      };
    }
    if (msg.message === "Session not found" && previous.dishes.length) {
      const nextDeck: DeckState = {
        ...previous,
        code: undefined,
        shared: false,
        session: previous.mode === "cook-in" ? undefined : previous.session,
      };
      const lost = previous.mode === "dine-out";
      const notice =
        previous.mode === "cook-in"
          ? "This room has ended. Your swipes are here, and you can invite again."
          : "This room has ended. Your swipes are here. Refresh nearby places to invite again.";
      return {
        state: {
          ...state,
          deck: nextDeck,
          lost,
          loadingRound: false,
          notice,
          pendingSave: false,
        },
        changed: true,
        effects: { clearSharePending: true },
      };
    }
    return {
      state: {
        ...state,
        lost: true,
        loadingRound: false,
        notice: msg.message === "Session not found" ? "This room has ended." : msg.message,
      },
      changed: true,
      effects: { clearSharePending: true },
    };
  }

  return noOp(state);
}

export function reduceSwipeRoom(
  state: SwipeRoomState,
  action: SwipeRoomAction
): SwipeRoomTransition {
  switch (action.type) {
    case "ws_message":
      return reduceWsMessage(state, action.message, action.sent);

    case "vote": {
      if (state.loadingRound) return noOp(state);
      if ("expectedCode" in action && state.deck.code !== action.expectedCode) return noOp(state);
      if ("expectedRound" in action && state.deck.round !== action.expectedRound) return noOp(state);
      const nextDeck = applyVote(state.deck, action.direction, action.dish);
      if (!nextDeck) return noOp(state);
      return {
        state: {
          ...state,
          deck: nextDeck,
          pendingSave: state.pendingSave || Boolean(nextDeck.code),
        },
        changed: true,
        effects: {},
      };
    }

    case "undo": {
      if (state.loadingRound) return noOp(state);
      const result = applyUndo(state.deck);
      if (!result) return noOp(state);
      return {
        state: {
          ...state,
          deck: result.deck,
          pendingSave: state.pendingSave || Boolean(result.deck.code),
        },
        changed: true,
        effects: { undone: result.undone },
      };
    }

    case "switch_deck": {
      // Changing solo recipes doesn't change who is coming. Keep the planned
      // size until the host picks Automatic. A room's own plan never carries.
      const plannedCount = !state.deck.code && !action.deck.code &&
        state.deck.mode === "cook-in" && action.deck.mode === "cook-in"
        ? state.deck.plannedCount : undefined;
      return {
        state: {
          deck: plannedCount ? { plannedCount, ...action.deck } : action.deck,
          lost: false,
          loadingRound: false,
          notice: "",
          pendingSave: Boolean(action.deck.code && action.deck.history.length > 0),
        },
        changed: true,
        effects: { clearOutgoing: true, clearSharePending: true },
      };
    }

    case "plan_group":
      if (state.deck.code || state.deck.mode !== "cook-in") return noOp(state);
      return {
        state: { ...state, deck: { ...state.deck, plannedCount: action.count ?? undefined } },
        changed: true,
        effects: {},
      };

    case "share_room": {
      const nextDeck: DeckState = action.room
        ? {
            ...state.deck,
            code: action.room.code,
            ...(action.room.inviteOrigin ? { inviteOrigin: action.room.inviteOrigin } : {}),
            plannedCount: undefined,
            // A reshuffled local shortlist may be several rounds ahead of the new room.
            round: action.room.session.round ?? 1,
            dishes: action.room.dishes,
            session: action.room.session,
            shared: true,
          }
        : { ...state.deck, shared: true };
      return {
        state: {
          ...state,
          deck: nextDeck,
          lost: false,
          pendingSave: Boolean(nextDeck.code),
        },
        changed: true,
        effects: {},
      };
    }

    case "mark_shared":
      if (state.deck.shared) return noOp(state);
      return {
        state: { ...state, deck: { ...state.deck, shared: true } },
        changed: true,
        effects: {},
      };

    case "set_dish_index":
      if (state.deck.dishIndex === action.dishIndex) return noOp(state);
      return {
        state: { ...state, deck: { ...state.deck, dishIndex: action.dishIndex } },
        changed: true,
        effects: {},
      };

    case "set_loading_round":
      if (state.loadingRound === action.loading) return noOp(state);
      return {
        state: { ...state, loadingRound: action.loading },
        changed: true,
        effects: {},
      };

    case "set_notice":
      if (state.notice === action.notice) return noOp(state);
      return {
        state: { ...state, notice: action.notice },
        changed: true,
        effects: {},
      };

    case "votes_persisted":
      if (!state.pendingSave) return noOp(state);
      return {
        state: { ...state, pendingSave: false },
        changed: true,
        effects: {},
      };
  }
}
