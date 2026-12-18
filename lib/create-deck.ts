import { decodeDeck } from "../shared/menu-deck";
import { choiceFor, recipeCard } from "../shared/recipe-selection";
import { choicesFor } from "./recipe-library";
import { loadRecipes } from "./use-recipes";
import { apiRequest } from "./query-client";
import type { Dish } from "./food-data";
import type { SessionState } from "./websocket";
import type { DeckState } from "./swipe-deck-reducer";

export async function createDeck(body: object): Promise<{ code: string; dishes: Dish[]; session: SessionState; inviteOrigin?: string }> {
  const res = await apiRequest("POST", "/api/sessions", { ...body, swipeFirst: true, supportsMenuDeck: true });
  const room = await res.json();
  if (room.dishes) room.dishes = decodeDeck(room.dishes);
  if (room.session?.status !== "swiping" || !room.dishes?.length)
    throw new Error("This server couldn’t open your deck. Try again shortly.");
  return room;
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
  const room = await createDeck({ mode: "cook-in", expectedCount, ...selection });
  if (expectedCount && room.session.expectedCount !== expectedCount)
    throw new Error("This server doesn’t support planned groups yet. Choose Automatic or try again later.");
  if (deck.shortlist && (!room.session.shortlist || room.dishes.length !== ids.length ||
      room.dishes.some((dish, i) => dish.id !== ids[i])))
    throw new Error("This server can’t open this exact shortlist yet. Your local picks are safe.");
  return room;
}
