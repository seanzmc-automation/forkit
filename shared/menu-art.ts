import type { Dish } from "../lib/food-data";

// Original US menu illustrations. Keep the exact chain, variant and 4:3
// match crop together. A similar dish or a cuisine is never a match.
export const ILLUSTRATIONS = [
  { chain: "Burger King", dish: "Whopper", key: "bk-whopper", top: "25%" },
  { chain: "Burger King", dish: "Bacon King", key: "bk-bacon-king", top: "30%" },
  { chain: "Burger King", dish: "Original Chicken Sandwich", key: "bk-original-chicken", top: "32%" },
  { chain: "Burger King", dish: "Impossible Whopper", key: "bk-impossible-whopper", top: "28%" },
  { chain: "Burger King", dish: "Big Fish", key: "bk-big-fish", top: "34%" },
  { chain: "Burger King", dish: "Croissan'wich", key: "bk-croissanwich", top: "27%" },
  { chain: "Burger King", dish: "French Toast Sticks", key: "bk-french-toast", top: "20%" },
  { chain: "McDonald's", dish: "Big Mac", key: "mcd-big-mac", top: "30%" },
  { chain: "McDonald's", dish: "Quarter Pounder with Cheese", key: "mcd-quarter-pounder", top: "38%" },
  { chain: "McDonald's", dish: "Chicken McNuggets", key: "mcd-nuggets", top: "21%" },
  { chain: "McDonald's", dish: "McChicken", key: "mcd-mcchicken", top: "26%" },
  { chain: "McDonald's", dish: "Filet-O-Fish", key: "mcd-filet-o-fish", top: "29%" },
  { chain: "McDonald's", dish: "Double Cheeseburger", key: "mcd-double-cheeseburger", top: "31%" },
  { chain: "McDonald's", dish: "Egg McMuffin", key: "mcd-egg-mcmuffin", top: "26%" },
  { chain: "McDonald's", dish: "Sausage McGriddles", key: "mcd-sausage-mcgriddles", top: "27%" },
  { chain: "McDonald's", dish: "Hotcakes", key: "mcd-hotcakes", top: "26%" },
  { chain: "McDonald's", dish: "Sausage Burrito", key: "mcd-sausage-burrito", top: "30%" },
  { chain: "Arby's", dish: "Classic Roast Beef", key: "arb-classic-roast-beef", top: "29%" },
  { chain: "Arby's", dish: "Beef 'n Cheddar", key: "arb-beef-cheddar", top: "31%" },
  { chain: "Arby's", dish: "Smokehouse Brisket", key: "arb-smokehouse-brisket", top: "33%" },
  { chain: "Arby's", dish: "Reuben", key: "arb-reuben", top: "37%" },
  { chain: "Arby's", dish: "Classic French Dip & Swiss", key: "arb-french-dip", top: "39%" },
  { chain: "Arby's", dish: "Greek Gyro", key: "arb-greek-gyro", top: "34%" },
] as const;

const TABLES = ["table-paprika", "table-juniper", "table-saffron", "table-plum"] as const;
export type ArtworkKey = typeof ILLUSTRATIONS[number]["key"] | typeof TABLES[number];

export const isUsAddress = (address?: string) => /,\s*(USA|United States)\s*$/i.test(address || "");
export const artPath = (key: ArtworkKey) => `/assets/dishes/menu/${key}.webp`;
export const ILLUSTRATION_LABEL = "AI illustration by ForkIt";

const normalized = (s: string) =>
  s.toLowerCase().replace(/['’®™]/g, "").replace(/\s+/g, " ").trim();

export function menuArtwork(dish: Pick<Dish, "id" | "restaurant" | "name" | "address" | "suggested">) {
  // IDs end in the dish index. Rotate the four settings across a restaurant's
  // cards and keep the same background on every phone and the match screen.
  let hash = 0;
  for (const c of dish.id ?? "") hash = (hash * 31 + c.charCodeAt(0)) >>> 0;
  const table = TABLES[hash % TABLES.length];
  const chain = normalized(dish.restaurant ?? "");
  const name = normalized(dish.name ?? "");
  const illustration = !dish.suggested && isUsAddress(dish.address)
    ? ILLUSTRATIONS.find((art) => normalized(art.chain) === chain && normalized(art.dish) === name)
    : undefined;
  return { table, illustration };
}

// Older builds load paths from the server and display the description.
// New builds also carry these files locally, including behind a remote photo.
export function withMenuArtwork(dish: Omit<Dish, "image">): Dish {
  const { table, illustration } = menuArtwork(dish);
  return {
    ...dish,
    image: artPath(illustration?.key ?? table),
    description: illustration
      ? [ILLUSTRATION_LABEL, dish.description].filter(Boolean).join(" · ")
      : dish.description,
  };
}
