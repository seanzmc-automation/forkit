import { COOK_IN_DECK_SIZE, RECIPES, type Dish } from "../lib/food-data";

// Keep only editable fields on disk and on the request. A string means
// a canonical catalog ID. It can never supply a different name or image.
export interface PersonalRecipe {
  id: string;
  name: string;
  servings?: string;
  notes: NonNullable<Dish["notes"]>;
}
export type RecipeChoice = string | PersonalRecipe;
// Max recipes a user can select or store in one collection in My Recipes.
export const MAX_CHOICES = 30;
// Mixing personal picks with the base Cook In deck adds them on top of the
// session cap, up to MAX_DECK_SIZE (still bounded by the 24,000-char JSON cap).
export const MAX_DECK_SIZE = COOK_IN_DECK_SIZE + MAX_CHOICES;
export const MAX_RECIPE_NAME = 80;
const builtIn = new Map(RECIPES.map(dish => [dish.id, dish]));

function text(value: unknown, max: number): value is string {
  return typeof value === "string" && !!value.trim() && value.length <= max &&
    !/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(value);
}

function lines(value: unknown, count: number, max: number): value is string[] {
  return Array.isArray(value) && value.length <= count && value.every(line => text(line, max));
}

export function isPersonalRecipe(value: unknown): value is PersonalRecipe {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const { id, name, servings, notes } = value as PersonalRecipe;
  return typeof id === "string" && /^my_[a-f0-9]{32}$/.test(id)
    && text(name, MAX_RECIPE_NAME)
    && (servings === undefined || (typeof servings === "string" && /^[1-9]\d?$/.test(servings)))
    && !!notes && typeof notes === "object"
    && lines(notes.ingredients, 60, 240) && lines(notes.steps, 40, 1200)
    && Object.keys(value).every(key => ["id", "name", "servings", "notes"].includes(key))
    && Object.keys(notes).every(key => key === "ingredients" || key === "steps")
    && JSON.stringify(value).length <= 12000;
}

export function choiceFor({ id, name, notes, servings }: Dish): RecipeChoice {
  return notes ? { id, name, servings, notes } : id;
}

export function recipeCard(choice: unknown): Dish | undefined {
  if (typeof choice === "string") return builtIn.get(choice);
  if (!isPersonalRecipe(choice)) return;
  const { id, name, servings, notes } = choice;
  return {
    id, name, servings, mode: "cook-in", restaurant: "Home Kitchen", cuisine: "Personal recipe",
    price: "", image: "", description: "",
    notes: { ingredients: [...notes.ingredients], steps: [...notes.steps] },
  };
}

// This cap fits inside the existing 100 KiB JSON limit even at three bytes
// per UTF-16 code unit. Never substitute a different recipe or pad the deck.
export function selectedRecipes(raw: unknown, sharePersonal: boolean): Dish[] | undefined {
  if (!Array.isArray(raw) || !raw.length || raw.length > MAX_DECK_SIZE || JSON.stringify(raw).length > 24000) return;
  const cards: Dish[] = [];
  for (const entry of raw) {
    const dish = recipeCard(entry);
    if (!dish || (dish.notes && !sharePersonal) || cards.some(card => card.id === dish.id)) return;
    cards.push(dish);
  }
  return cards;
}
