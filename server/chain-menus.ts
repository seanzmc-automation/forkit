// Real menu items for chain restaurants, from spoonacular's menu item search
// (115K+ items from 800+ US chains, some with a photo of that item). US menus
// only, so callers skip places outside the US.
//
// Off by default for launch. Spoonacular requires prior written permission
// to cache menu results. A configured API key alone must never start lookups.

import type { DishPhoto } from "./dish-photos";
import type { Meal } from "../lib/food-data";

const API_KEY = process.env.ENABLE_SPOONACULAR_MENUS === "true"
  ? (process.env.SPOONACULAR_API_KEY || "").trim()
  : "";
const SEARCH_URL = "https://api.spoonacular.com/food/menuItems/search";
const CACHE_TTL_MS = 60 * 60 * 1000;
const TIMEOUT_MS = 8_000;
// 1 point + 0.01 per result for each page of 10. A second page is fetched
// only when the first finds the chain but too few mains after filtering, so
// a non-chain costs ~1.1 points and a chain ~1.1-2.2.
const PAGE_SIZE = 10;
const DISHES_PER_PLACE = 4;

export const chainMenusEnabled = () => !!API_KEY;

export interface ChainDish {
  name: string;
  // A breakfast item: shown only in breakfast rooms, and only those show.
  breakfast: boolean;
  // When there is no sharp photo of the item, use ForkIt artwork.
  image: string | null;
  // Our own list only: the credit for a licensed photo.
  photo?: DishPhoto;
}

interface Candidate {
  name: string;
  breakfast: boolean;
  id: number;
  // Image file type, or null when the item lists no image at all.
  ext: string | null;
}

interface MenuItem {
  id: number;
  title: string;
  restaurantChain?: string;
  image?: string;
  imageType?: string;
}

const cache = new Map<string, { at: number; dishes: ChainDish[] | null }>();


const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/&/g, "and")
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

// "Chili's Grill & Bar" (Google) vs "Chili's" (spoonacular): equal, or one
// is the other plus more words. Sharing only a first word or two is not
// enough ("The Capital Grille" is not "The Capital Burger").
export function sameChain(a: string, b: string): boolean {
  const [x, y] = [norm(a), norm(b)];
  if (!x || !y) return false;
  return x === y || x.startsWith(`${y} `) || y.startsWith(`${x} `);
}

// Items nobody picks a meal by: soft drinks, condiments, sides and desserts.
const NOT_A_MAIN =
  /\b(coke|cola|pepsi|sprite|soda|fanta|dr pepper|mountain dew|lemonade|tea|coffee|latte|cappuccino|espresso|mocha|frappe|juice|water|milk|smoothie|beverage|drink|dressing|sauce|dip|syrup|ketchup|mustard|mayo|gravy|condiment|creamer|side|fries|hash ?browns?|tots|kids?|child|toddler|add on|add-on|extra|topping|garnish|cup|packet|ice|refill|vinegar|salt|fruit|sundae|mcflurry|blizzard|shake|malt|cone|cookie|brownie|pie|cake|dessert|frosty|ice cream|custard|concrete|mixer|donuts?|doughnuts?|cinnamon rolls?)\b/i;

// Toppings and side items menus list on their own ("Red Pepper Strips",
// "Sliced Jalapeños", "Croutons"): names that end in one. Only the last
// word counts, so "Jalapeño Popper Burger" or "Chicken Caesar Salad" stay.
const GARNISH_LAST =
  /\b((?<!stuffed (bell )?)peppers?|pepper strips|tortilla strips|veggie strips|onions?|onion rings?|pickles?|jalapenos?|jalapeños?|croutons?|lettuce|tomato(es)?|avocado|guacamole|salsa|sour cream|pico de gallo|olives|cilantro|wedges?|crackers|butter|honey|nuts|seeds|sprouts|cucumbers?|carrots?|celery|coleslaw|slaw|corn|beans|steamed rice|white rice|brown rice|mashed potatoes|baked potato|chips|breadsticks?|garlic bread|dinner rolls?)$/i;

// Breakfast items: kept out of lunch and dinner rooms, and the only items
// in breakfast rooms. Menus rarely say "breakfast", so this goes by what
// the dish is.
const BREAKFAST =
  /\b(breakfast|brunch|biscuits?|bagels?|croissants?|croissanwich|muffins?|mcmuffin|mcgriddles?|pancakes?|hotcakes|waffles?|french toast|crepes?|eggs?(?! ?(rolls?|drop|fried|noodles?|foo))|omelets?|omelettes?|benedict|scramble|scrambled|frittata|quiche|grits|oatmeal|granola|yogurt|parfait|sunrise|morning|minis)\b/i;

// Alcohol counts only as the last word of the name or of a section label
// ("Signature Wine Cocktails", "House Margarita (Frozen)", "Wine: Merlot"),
// so entrées cooked with it stay: "Beer-Battered Fish", "Bourbon Street
// Chicken", "Red Wine Braised Short Ribs".
const ALCOHOL_LAST =
  /\b(cocktails?|wines?|beers?|margaritas?|sangria|mimosas?|martinis?|mojitos?|spritz|sake|whiskey|bourbon|vodka|tequila|rum|ale|lager|ipa|seltzer|spirits?|liqueur|daiquiri|bellini|moscato|sparkling|draft|pitcher)$/i;

function isDrink(name: string): boolean {
  const [label, rest] = name.includes(":") ? name.split(/:(.*)/s) : ["", name];
  const plain = (s: string) => s.replace(/\s*\([^)]*\)\s*$/, "").trim();
  return ALCOHOL_LAST.test(plain(rest)) || (label !== "" && ALCOHOL_LAST.test(plain(label)));
}

// "Carrabba's Italian Grill Lunch - Fish Chowder" -> "Fish Chowder";
// "The Culver's Bacon Deluxe ButterBurger" -> "Bacon Deluxe ButterBurger".
function cleanTitle(title: string, chain: string, placeName: string): string {
  // spoonacular's chain may be just "Chili's" while titles carry the rest
  // ("Grill and Bar ..."), so strip words from Google's name too.
  const chainWords = new Set(
    `${norm(chain)} ${norm(placeName)}`.split(" ").filter(Boolean).concat("the", "and")
  );
  const words = title.split(/\s+/);
  // A word like "Chick-fil-A" normalizes to several tokens; drop it only if
  // every one belongs to the chain's name.
  const isChainWord = (w: string) => {
    const tokens = norm(w).split(" ").filter(Boolean);
    return tokens.length > 0 && tokens.every((t) => chainWords.has(t));
  };
  while (words.length > 1 && isChainWord(words[0])) words.shift();
  return words
    .join(" ")
    .replace(/^(lunch|dinner|breakfast|brunch|late night)\s*[-:]\s*/i, "")
    .replace(/\s*\((small|medium|large|regular|cup|bowl|lunch|dinner|\d[^)]*)\)\s*$/i, "")
    .replace(/,\s*for .*$/i, "")
    .replace(/\s+w\/o\s.*$/i, "")
    // Regional variants: "Turkey Club - FL", "Pulled Pork - North Carolina only".
    .replace(/\s+-\s+[A-Z]{2}$/, "")
    .replace(/\s+-\s+[^-]*\bonly$/i, "")
    .trim();
}

// Menu sections some chains prefix titles with: "Country Dinner Plate:
// Chicken n' Dumplings", "Side Dish: Tossed Salad". Removed after the
// not-a-main filter has seen them, so "Side Dish:" still filters the item.
const stripSection = (name: string) => name.replace(/^[^:]{2,30}:\s+/, "").trim();

export const isBreakfastDish = (name: string) => BREAKFAST.test(name);

async function searchPage(query: string, offset: number): Promise<MenuItem[]> {
  const url = `${SEARCH_URL}?${new URLSearchParams({
    query,
    number: String(PAGE_SIZE),
    offset: String(offset),
    apiKey: API_KEY,
  })}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) {
    // 402 = daily points used up. Never log the URL: it carries the key.
    const detail = await res.json().then((b) => String(b?.message || "")).catch(() => "");
    throw new Error(`spoonacular ${res.status}${detail ? `: ${detail.slice(0, 120)}` : ""}`);
  }
  return ((await res.json()).menuItems || []) as MenuItem[];
}

// The smallest photo, by its shorter side, that still looks like a photo
// on the swipe card (about 360x500 pt, over 1000 px wide on a 3x phone).
// Many chains only gave spoonacular thumbnails: every Wawa item is 90x90.
const MIN_PHOTO_PX = 600;
// Enough of the file to hold its size: the PNG header, or the JPEG frame
// header after any metadata.
const HEADER_BYTES = 64 * 1024;

// Width and height from a PNG or JPEG file's first bytes, or null.
function imageSize(b: Uint8Array): { width: number; height: number } | null {
  const u16 = (i: number) => (b[i] << 8) | b[i + 1];
  const u32 = (i: number) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
  if (b.length >= 24 && u32(0) === 0x89504e47 && u32(12) === 0x49484452) {
    return { width: u32(16), height: u32(20) };
  }
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) return null;
    const marker = b[i + 1];
    // Fill bytes, and markers with no length.
    if (marker === 0xff) {
      i++;
      continue;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      i += 2;
      continue;
    }
    // Start of frame (any SOFn; C4, C8 and CC are other segments).
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { width: u16(i + 7), height: u16(i + 5) };
    }
    i += 2 + u16(i + 2);
  }
  return null;
}

// Many items list an image that was never uploaded (about two in three in a
// test near Tampa), or only a thumbnail, so check what the file really is.
// Use the original: spoonacular's sized copies only ever fit it into a box,
// so "636x393" is a 90x90 thumbnail stretched to 393x393, or a wide photo
// shrunk to 636x265, both soft on a card 1500 px tall.
async function workingImage(id: number, ext: string | null): Promise<string | null> {
  if (!ext || !/^[a-z0-9]{1,8}$/i.test(ext)) return null;
  const url = `https://img.spoonacular.com/menu-items/${id}.${ext}`;
  try {
    const res = await fetch(url, {
      headers: { Range: `bytes=0-${HEADER_BYTES - 1}` },
      signal: AbortSignal.timeout(4_000),
    });
    // A missing file is a 404, an empty one a 416.
    if (!res.ok) return null;
    const size = imageSize(new Uint8Array(await res.arrayBuffer()));
    return size && Math.min(size.width, size.height) >= MIN_PHOTO_PX ? url : null;
  } catch {
    return null;
  }
}

// A few random dishes for the meal, those with their own photo first.
function pickDishes(all: ChainDish[], meal: Meal): ChainDish[] {
  const dishes = all.filter((d) => d.breakfast === (meal === "breakfast"));
  const withPhoto = pickRandom(dishes.filter((d) => d.image), DISHES_PER_PLACE);
  const rest = pickRandom(dishes.filter((d) => !d.image), DISHES_PER_PLACE - withPhoto.length);
  return [...withPhoto, ...rest];
}

function pickRandom<T>(items: T[], count: number): T[] {
  return [...items].sort(() => Math.random() - 0.5).slice(0, count);
}

// Dishes for the meal, [] when the chain has none for it, or null when the
// place isn't a chain spoonacular knows (or the lookup failed).
export async function fetchChainDishes(placeName: string, meal: Meal): Promise<ChainDish[] | null> {
  if (!API_KEY || !placeName) return null;
  const key = norm(placeName);
  // The whole filtered list is cached; each room gets its own random few.
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
    return hit.dishes ? pickDishes(hit.dishes, meal) : null;
  }

  try {
    const seen = new Set<string>();
    const candidates: Candidate[] = [];
    let chainFound = false;
    const take = (items: MenuItem[]) => {
      for (const item of items) {
        if (!item.restaurantChain || !sameChain(item.restaurantChain, placeName)) continue;
        chainFound = true;
        // Filter the cleaned name, not the raw title: titles can start with
        // the chain's own name ("Waffle House Patty Melt"), which would
        // otherwise reject every item from such chains.
        const cleaned = cleanTitle(item.title, item.restaurantChain, placeName);
        if (NOT_A_MAIN.test(cleaned) || isDrink(cleaned)) continue;
        const name = stripSection(cleaned);
        if (name.length < 3 || name.length > 60 || seen.has(norm(name))) continue;
        if (GARNISH_LAST.test(name.replace(/\s*\([^)]*\)\s*$/, "").trim())) continue;
        seen.add(norm(name));
        candidates.push({
          name,
          // The section label counts too ("Breakfast: Chicken Biscuit").
          breakfast: BREAKFAST.test(cleaned),
          id: item.id,
          ext: item.image ? item.imageType || "png" : null,
        });
      }
    };
    take(await searchPage(placeName, 0));
    if (chainFound && candidates.length < DISHES_PER_PLACE * 2) {
      // A second page gives more items to choose from and more chances of
      // one with a photo.
      take(await searchPage(placeName, PAGE_SIZE));
    }
    const images = await Promise.all(candidates.map((c) => workingImage(c.id, c.ext)));
    const dishes: ChainDish[] = candidates.map((c, i) => ({
      name: c.name,
      breakfast: c.breakfast,
      image: images[i],
    }));
    cache.set(key, { at: Date.now(), dishes: dishes.length ? dishes : null });
    return dishes.length ? pickDishes(dishes, meal) : null;
  } catch (error) {
    console.warn(`Chain menu lookup failed for ${placeName}:`, error instanceof Error ? error.message : error);
    return null;
  }
}

// Drop expired entries so the cache never outlives the 1-hour limit.
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of cache) if (now - v.at >= CACHE_TTL_MS) cache.delete(k);
}, 10 * 60 * 1000).unref();
