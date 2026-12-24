import { RECIPES, type Dish } from "../lib/food-data";
import { RECIPE_DETAILS, ingredientText } from "../lib/recipes";

// Apps look a built-in recipe up in their own copy of RECIPES, so an installed
// app has no ingredients or steps for one added after it was built. Every app
// shows a dish's description in full on its match screen, so those recipes travel
// to it written out there. Later rounds avoid them (dealNextRound), but a friend
// can still join a deck that has some. RECIPES only ever grows at the end, which
// lets a count say exactly which ones an app has.

// Apps from before recipeCount bundle r1 to r20.
const FIRST_RECIPES = 20;
const position = new Map(RECIPES.map((dish, i) => [dish.id, i]));

/** How many built-in recipes a client has, from the recipeCount it sent. */
export function recipesKnown(recipeCount: unknown): number {
  return typeof recipeCount === "number" && Number.isInteger(recipeCount)
    ? Math.min(RECIPES.length, Math.max(FIRST_RECIPES, recipeCount))
    : FIRST_RECIPES;
}

/** The dish as an app with this many recipes needs it. */
export function recipeCardFor(dish: Dish, known: number): Dish {
  const recipe = RECIPE_DETAILS[dish.id];
  if (dish.notes || !recipe || (position.get(dish.id) ?? 0) < known) return dish;
  const ingredients = recipe.ingredients.map(({ title, items }) =>
    [title ?? "Ingredients", ...items.map((item) => `• ${ingredientText(item)}`)].join("\n"));
  const steps = ["Steps", ...recipe.steps.map((step, i) => `${i + 1}. ${step}`)].join("\n");
  return {
    ...dish,
    description: [dish.description, ...ingredients, steps, recipe.tip && `Tip: ${recipe.tip}`]
      .filter(Boolean).join("\n\n"),
  };
}

/** A room message with every dish in it as that app needs it. */
export function recipeMessageFor<T extends object>(message: T, known: number): T {
  if (known >= RECIPES.length) return message;
  const { dishes, dish, session } = message as { dishes?: Dish[]; dish?: Dish; session?: { matchedDish?: Dish } };
  return {
    ...message,
    ...(dishes && { dishes: dishes.map((d) => recipeCardFor(d, known)) }),
    ...(dish && { dish: recipeCardFor(dish, known) }),
    ...(session?.matchedDish && {
      session: { ...session, matchedDish: recipeCardFor(session.matchedDish, known) },
    }),
  };
}
