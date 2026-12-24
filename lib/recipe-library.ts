import { COOK_IN_DECK_SIZE, RECIPES, shuffleRecipes, type Dish } from "./food-data";
import {
  choiceFor, isPersonalRecipe, recipeCard, selectedRecipes, MAX_CHOICES, MAX_DECK_SIZE, MAX_RECIPE_NAME,
  type PersonalRecipe, type RecipeChoice,
} from "../shared/recipe-selection";
import type { RecipeDraft } from "./recipe-import";

export type Collection = { name: string; ids: string[] };
export type Library = { recipes: RecipeChoice[]; collections: Collection[] };
export const recipeId = (recipe: RecipeChoice) => typeof recipe === "string" ? recipe : recipe.id;

export function readLibrary(raw: string | null): Library {
  if (raw === null) return { recipes: [], collections: [] };
  const data: Library = JSON.parse(raw);
  if (Array.isArray(data?.recipes) && Array.isArray(data.collections) &&
      data.recipes.every(item => typeof item === "string" ? /^r[1-9]\d*$/.test(item) : isPersonalRecipe(item))) {
    const ids = new Set(data.recipes.map(recipeId));
    if (ids.size === data.recipes.length && data.collections.every(group =>
      typeof group?.name === "string" && group.name.trim() && Array.isArray(group.ids) &&
      group.ids.length > 0 && group.ids.length <= MAX_CHOICES && group.ids.every(id => ids.has(id))
      && new Set(group.ids).size === group.ids.length)
      && new Set(data.collections.map(c => c.name.toLowerCase())).size === data.collections.length) {
      // Retired catalog entries should not block access to a user's own recipes.
      const recipes = data.recipes.filter(item => typeof item !== "string" || recipeCard(item));
      if (recipes.length === data.recipes.length) return data;
      const kept = new Set(recipes.map(recipeId));
      const collections = data.collections.map(group => ({
        ...group, ids: group.ids.filter(id => kept.has(id)),
      })).filter(group => group.ids.length);
      return { recipes, collections };
    }
  }
  throw new Error("Couldn’t read My Recipes.");
}

export function saveChoice(library: Library, recipe: RecipeChoice): Library {
  const recipes = library.recipes.filter(item => recipeId(item) !== recipeId(recipe));
  return { ...library, recipes: [recipe, ...recipes] };
}

export function removeChoice(library: Library, id: string): Library {
  return {
    recipes: library.recipes.filter(item => recipeId(item) !== id),
    collections: library.collections.map(group =>
      ({ ...group, ids: group.ids.filter(key => key !== id) })).filter(group => group.ids.length),
  };
}

/** Adds a collection, or updates one in place so a rename never moves or refills it. */
export function saveCollection(library: Library, next: Collection, original?: Collection): Library {
  return {
    ...library,
    collections: original
      ? library.collections.map(group => group === original ? next : group)
      : [next, ...library.collections],
  };
}

export function choicesFor(recipes: RecipeChoice[], ids: string[]) {
  return ids.map(id => recipes.find(item => recipeId(item) === id));
}

// Fewer cards than this leaves a group nothing to choose between.
export const MIN_OWN_DECK = 5;

/** How many cards a deck of these picks plus random ForkIt recipes holds. */
export function mixedDeckSize(picks: Dish[]) {
  const base = Math.min(COOK_IN_DECK_SIZE, RECIPES.length);
  const personal = picks.filter(dish => dish.notes).length;
  return Math.max(picks.length, Math.min(MAX_DECK_SIZE, base + personal));
}

/** The picks alone, or shuffled in with random ForkIt recipes. Undefined if too few or too long to share. */
export function recipeDeck(picks: Dish[], mix: boolean): Dish[] | undefined {
  let dishes = picks;
  if (mix) {
    const others = RECIPES.filter(dish => !picks.some(pick => pick.id === dish.id));
    const fill = Math.max(0, mixedDeckSize(picks) - picks.length);
    dishes = shuffleRecipes([...picks, ...shuffleRecipes(others).slice(0, fill)]);
  }
  if (dishes.length < MIN_OWN_DECK) return;
  return selectedRecipes(dishes.map(choiceFor), true);
}

export function editedRecipe(id: string, draft: RecipeDraft): PersonalRecipe | string {
  const split = (value: string) => value.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const recipe = {
    id, name: draft.name.trim(), servings: draft.servings.trim() || undefined,
    notes: { ingredients: split(draft.ingredients), steps: split(draft.steps) },
  };
  if (!recipe.name || recipe.name.length > MAX_RECIPE_NAME)
    return "Give your recipe a name up to " + MAX_RECIPE_NAME + " characters.";
  if (recipe.servings && !/^[1-9]\d?$/.test(recipe.servings))
    return "Enter a serving count from 1 to 99 or leave it blank if you’re unsure.";
  if (recipe.notes.ingredients.length > 60 || recipe.notes.ingredients.some(line => line.length > 240))
    return "Use up to 60 ingredients, each 240 characters or fewer.";
  if (recipe.notes.steps.length > 40 || recipe.notes.steps.some(line => line.length > 1200))
    return "Use up to 40 steps, each 1,200 characters or fewer.";
  return isPersonalRecipe(recipe) ? recipe : "Shorten the recipe or remove special control characters.";
}
