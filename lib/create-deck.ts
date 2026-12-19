import { decodeDeck, type WireDeck } from "../shared/menu-deck";
import { choiceFor, recipeCard } from "../shared/recipe-selection";
import { choicesFor } from "./recipe-library";
import { recipePublisher } from "./recipe-safety";
import { RECIPE_TERMS } from "../shared/recipe-safety";
import { loadRecipes } from "./use-recipes";
import { apiRequest } from "./query-client";
import type { Dish } from "./food-data";
import type { SessionState } from "./websocket";
import type { DeckState } from "./swipe-deck-reducer";

type CreatedRoom = { code: string; dishes: Dish[]; session: SessionState; inviteOrigin?: string };

// The server may spend 10 seconds searching for restaurants before it answers.
const CREATE_TIMEOUT_MS = 30_000;

export async function createDeck(body: object): Promise<CreatedRoom> {
  const room = await apiRequest<Omit<CreatedRoom, "dishes"> & { dishes?: WireDeck }>(
    "POST", "/api/sessions", { ...body, swipeFirst: true, supportsMenuDeck: true }, CREATE_TIMEOUT_MS);
  const dishes = room.dishes && decodeDeck(room.dishes);
  if (room.session?.status !== "swiping" || !dishes?.length)
    throw new Error("This server couldn’t open your deck. Try again shortly.");
  return { ...room, dishes };
}

export async function shareRecipes(deck: DeckState, consent: boolean) {
  const expectedCount = deck.plannedCount ?? null;
  const ids = deck.dishes.map(dish => dish.id);
  const privateCards = deck.dishes.filter(dish => dish.notes);
  if (privateCards.length && (!consent || !deck.shortlist))
    throw new Error("Confirm which recipes to share first.");
  if (privateCards.length) {
    const saved = await loadRecipes().catch(() => undefined);
    const current = saved && choicesFor(saved.recipes, privateCards.map(dish => dish.id)).map(recipeCard);
    if (JSON.stringify(current) !== JSON.stringify(privateCards.map(dish => recipeCard(choiceFor(dish)))))
      throw new Error("Your saved recipes changed. Choose tonight’s recipes again before sharing.");
  }
  const selection = deck.shortlist
    ? { recipeSelection: deck.dishes.map(choiceFor), sharePersonalRecipes: consent }
    : { recipeOrder: ids };
  if (privateCards.length) {
    const health = await apiRequest<{ recipeModeration?: boolean }>("GET", "/api/health");
    if (health.recipeModeration !== true)
      throw new Error("Personal recipe sharing is paused. You can still invite friends to vote on ForkIt recipes.");
  }
  const safety = privateCards.length ? { recipeTerms: RECIPE_TERMS, recipePublisher: await recipePublisher() } : {};
  const room = await createDeck({ mode: "cook-in", expectedCount, ...selection, ...safety }).catch(error => {
    if (privateCards.length && error instanceof Error) {
      // The server names the recipe and the part to edit.
      if (error.message.startsWith("422:")) throw new Error(JSON.parse(error.message.slice(4)).error);
      if (error.message.startsWith("403:")) throw new Error("Recipe sharing is disabled for this device. See Terms and privacy for support.");
    }
    throw error;
  });
  if (expectedCount && room.session.expectedCount !== expectedCount)
    throw new Error("This server doesn’t support planned groups yet. Choose Automatic or try again later.");
  if (deck.shortlist && (!room.session.shortlist || room.dishes.length !== ids.length ||
      room.dishes.some((dish, i) => dish.id !== ids[i])))
    throw new Error("This server can’t open this exact shortlist yet. Your local picks are safe.");
  return room;
}
