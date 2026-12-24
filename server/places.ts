import type { Deck, Dish, Meal, Restaurant, SampleReason, SessionMode } from "../lib/food-data";
import { COOK_IN_DECK_SIZE, drawRecipeDeck, RECIPES, shuffleDishes, shuffleRecipes } from "../lib/food-data";
import { chainMenusEnabled, fetchChainDishes, type ChainDish } from "./chain-menus";
import { alsoServes, CUISINE_DISHES, type SuggestedDish } from "./cuisine-dishes";
import { curatedChainDishes } from "./curated-chains";
import { examplePhotoFor, secondPhotoFor, type DishPhoto } from "./dish-photos";
import { acquirePlacesSlot } from "./limits";
import { dealDeck, openAt, pickRandom, wholeDeck, type OpeningPeriod } from "./matching";
import { fetchPopularDishes, menuGroundingEnabled, type GroundedMenu } from "./menu-grounding";
import { isUsAddress, withMenuArtwork } from "../shared/menu-art";
import { safeGoogleMapsUrl, safeWebUrl } from "../shared/safe-url";

const GOOGLE_API_KEY = process.env.GOOGLE_PLACES_API_KEY || "";
const DINE_OUT_DIAGNOSTICS = process.env.DINE_OUT_DIAGNOSTICS === "true";
const PLACES_API_BASE = "https://places.googleapis.com/v1";
const PLACES_SEARCH_TIMEOUT_MS = 10_000;
const PLACES_PAGE_SIZE = 20;
const TARGET_RESTAURANTS = 10;

// Each new round of a dine-out room searches this much farther out (up to
// Places' 50 km limit), so it has places the last round didn't.
const ROUND_RADIUS_GROWTH = 2;
export const MAX_RADIUS_METERS = 50000;

const PRICE_MAP: Record<string, string> = {
  PRICE_LEVEL_FREE: "Free",
  PRICE_LEVEL_INEXPENSIVE: "$",
  PRICE_LEVEL_MODERATE: "$$",
  PRICE_LEVEL_EXPENSIVE: "$$$",
  PRICE_LEVEL_VERY_EXPENSIVE: "$$$$",
};

const TYPE_TO_CUISINE: Record<string, string> = {
  italian_restaurant: "Italian",
  chinese_restaurant: "Chinese",
  japanese_restaurant: "Japanese",
  mexican_restaurant: "Mexican",
  taco_restaurant: "Mexican",
  burrito_restaurant: "Mexican",
  indian_restaurant: "Indian",
  thai_restaurant: "Thai",
  french_restaurant: "French",
  korean_restaurant: "Korean",
  vietnamese_restaurant: "Vietnamese",
  greek_restaurant: "Greek",
  mediterranean_restaurant: "Mediterranean",
  middle_eastern_restaurant: "Mediterranean",
  lebanese_restaurant: "Mediterranean",
  turkish_restaurant: "Turkish",
  american_restaurant: "American",
  // Bar food (see BAR_FOOD_TYPES): burgers, wings, sandwiches. Without these,
  // popular grills and pubs (Hattricks, Dave & Buster's) got no cards at all.
  bar_and_grill: "American",
  gastropub: "American",
  pub: "American",
  sports_bar: "American",
  hamburger_restaurant: "Burgers",
  pizza_restaurant: "Pizza",
  seafood_restaurant: "Seafood",
  steak_house: "Steakhouse",
  sushi_restaurant: "Sushi",
  ramen_restaurant: "Ramen",
  barbecue_restaurant: "BBQ",
  breakfast_restaurant: "Breakfast",
  brunch_restaurant: "Brunch",
  cafe: "Cafe",
  coffee_shop: "Coffee",
  bakery: "Bakery",
  ice_cream_shop: "Ice Cream",
  sandwich_shop: "Sandwiches",
  vegetarian_restaurant: "Vegetarian",
  vegan_restaurant: "Vegan",
};

function extractCuisine(types: string[]): string {
  for (const type of types) {
    if (TYPE_TO_CUISINE[type]) return TYPE_TO_CUISINE[type];
  }
  return "Restaurant";
}

// Which meals each place type's suggested dishes suit. The morning types'
// dishes (pancakes, eggs Benedict, avocado toast) are only for breakfast
// rooms, and the rest only for lunch and dinner: a place typed both
// breakfast_restaurant and american_restaurant (Golden Corral) gets its
// American dishes at dinner and its breakfast ones in the morning.
const MORNING_TYPES = new Set(["breakfast_restaurant", "brunch_restaurant", "cafe", "coffee_shop", "bakery"]);
// The primary types a breakfast search accepts. "restaurant" covers its more
// specific types (american_restaurant); without this list, "bakery" alone would
// also bring supermarkets.
const BREAKFAST_PRIMARY_TYPES = ["restaurant", "cafe", "coffee_shop", "bakery"];
const typeServes = (type: string, meal: Meal) => MORNING_TYPES.has(type) === (meal === "breakfast");

// Suggested dishes for every place in a deck, given each one's cuisine list.
// Every place gets its full three, a first (the one a restaurant card opens
// on) before anyone gets a second. A place takes what nobody else has: its own
// cuisine's dishes, then related ones, then a second photo of a dish. Only
// when all of those have run out does it repeat a dish without a photo, so one
// example photo never appears on two restaurants.
const SUGGESTIONS_PER_PLACE = 3;
type DealtDish = SuggestedDish & { photo?: DishPhoto };
export function dealSuggestions(pools: SuggestedDish[][]): DealtDish[][] {
  const used = new Set<string>();
  const dealt: DealtDish[][] = pools.map(() => []);
  // The shortest lists choose first: they have the fewest ways around a clash.
  const order = pools.map((_, i) => i).sort((a, b) => pools[a].length - pools[b].length);
  const withPhoto = (from: SuggestedDish[], photoFor: (name: string) => DishPhoto | undefined) =>
    from.map((dish) => ({ ...dish, photo: photoFor(dish.name) }));
  const give = (i: number, from: DealtDish[]) => {
    const fresh = from.filter(({ name, photo }) =>
      photo && !used.has(photo.file) && dealt[i].every((dish) => dish.name !== name));
    const [pick] = pickRandom(fresh, 1);
    if (!pick) return false;
    used.add(pick.photo!.file);
    dealt[i].push(pick);
    return true;
  };
  for (let turn = 0; turn < SUGGESTIONS_PER_PLACE; turn++) {
    const stillShort = order.filter((i) => !give(i, withPhoto(pools[i], examplePhotoFor)));
    for (const i of stillShort) {
      if (give(i, withPhoto(alsoServes(pools[i]), examplePhotoFor))) continue;
      if (give(i, withPhoto(pools[i], secondPhotoFor))) continue;
      const rest = pools[i].filter(({ name }) => dealt[i].every((dish) => dish.name !== name));
      dealt[i].push(...pickRandom(rest, 1));
    }
  }
  return dealt;
}

// Bar types say little about the food, so they count only when no other
// type names a cuisine: Bahama Breeze (bar_and_grill, seafood_restaurant)
// keeps its seafood.
const BAR_FOOD_TYPES = new Set(["bar_and_grill", "gastropub", "pub", "sports_bar"]);

// The place's primary type goes first: Places doesn't list types in order of
// importance, and Yard House (primary american_restaurant) lists gastropub,
// bar_and_grill and vegetarian_restaurant before it, so it got only
// vegetarian dishes.
export function suggestedDishesFor(
  types: string[],
  cuisineLabel: string,
  meal: Meal,
  primaryType?: string
): SuggestedDish[] | null {
  if (types.includes("fast_food_restaurant") || primaryType === "fast_food_restaurant") return null;
  const byPrimary = primaryType ? [primaryType, ...types.filter((t) => t !== primaryType)] : types;
  const ordered = [
    ...byPrimary.filter((t) => !BAR_FOOD_TYPES.has(t)),
    ...byPrimary.filter((t) => BAR_FOOD_TYPES.has(t)),
  ];
  for (const type of ordered.filter((t) => typeServes(t, meal))) {
    const dishes = CUISINE_DISHES[TYPE_TO_CUISINE[type]];
    if (dishes) return dishes;
  }
  // Places' display label ("Breakfast Restaurant") when no type matched;
  // same meal rule, by the type the label stands for.
  const label = cuisineLabel.toLowerCase();
  for (const [type, cuisine] of Object.entries(TYPE_TO_CUISINE)) {
    if (label.includes(cuisine.toLowerCase()) && typeServes(type, meal)) {
      return CUISINE_DISHES[cuisine] ?? null;
    }
  }
  return null;
}

// An example photo of the dish and the credit its license requires.
function exampleImage(example: DishPhoto) {
  return { image: `/assets/${example.file}?v=${example.version}`, photoCredit: creditFor(example) };
}

const creditFor = ({ author, license, licenseUrl, pageUrl, cropped }: DishPhoto) => ({
  author, license, licenseUrl, pageUrl, ...(cropped ? { cropped } : {}),
});

/**
 * Sanitizes third-party place attributions while preserving provider text.
 */
export function sanitizePlaceAttributions(
  attributions: { provider?: unknown; providerUri?: unknown }[] | undefined
): { provider: string; providerUri?: string }[] | undefined {
  const sanitized: { provider: string; providerUri?: string }[] = [];
  for (const attr of attributions ?? []) {
    const provider = typeof attr?.provider === "string" ? attr.provider.trim() : "";
    if (!provider) continue;
    const providerUri = safeWebUrl(attr.providerUri);
    sanitized.push({
      provider,
      ...(providerUri ? { providerUri } : {}),
    });
  }
  return sanitized.length > 0 ? sanitized : undefined;
}

export function logIntegrations() {
  // Which optional integrations this process can see. Missing keys fall back
  // silently at request time, so this is the one place a misconfigured env
  // shows up in the logs. Never logs the keys themselves.
  console.log(
    `Integrations: Google Places ${GOOGLE_API_KEY ? "on" : "OFF (curated fallback)"}, ` +
      `Gemini menu grounding ${menuGroundingEnabled() ? "on" : "OFF (suggested dishes)"}, ` +
      `spoonacular chain menus ${chainMenusEnabled() ? "on" : "OFF (suggested dishes)"}`
  );
}

function curatedMenu(name: string, meal: Meal) {
  return curatedChainDishes(name, meal)?.map(item => ({
    name: item.name, breakfast: !!item.breakfast, source: "curated" as const,
    image: item.photo ? `/assets/${item.photo.file}` : null,
    photo: item.photo,
  }));
}

export async function fetchNearbyRestaurants(
  lat: number,
  lng: number,
  radiusMeters: number,
  meal: Meal,
  when: { day: number; minutes: number } | null,
  // Place ids and lowercased names to leave out: ones an earlier round of
  // the room already dealt.
  exclude?: Set<string>,
  clientKey = "global"
): Promise<{ dishes: Dish[]; sample?: SampleReason; partial?: true }> {
  if (!GOOGLE_API_KEY) {
    console.warn("No Google Places API key set, using fallback dishes");
    return { dishes: shuffleDishes(meal), sample: "lookup-failed" };
  }

  const startedAt = DINE_OUT_DIAGNOSTICS ? performance.now() : 0;
  const search = { lat, lng, radius: radiusMeters, meal, when };
  const deadline = AbortSignal.timeout(PLACES_SEARCH_TIMEOUT_MS);
  const popular = await searchBatch(search, clientKey, exclude, deadline);
  const popularDone = DINE_OUT_DIAGNOSTICS ? performance.now() : 0;
  // Only a full page suggests there are more results inside this circle. A
  // breakfast page leaves fast food out, so it says nothing about that.
  // Count restaurants after menu selection, not dishes or raw Places hits.
  const wantsMore = !!popular.counts && (meal === "breakfast" || popular.counts.returned === PLACES_PAGE_SIZE) &&
    popular.counts.kept < TARGET_RESTAURANTS;
  const extra = wantsMore && !deadline.aborted
    ? await searchBatch(search, clientKey, exclude, deadline, popular.dishes)
    : undefined;
  const extraDone = DINE_OUT_DIAGNOSTICS && extra ? performance.now() : 0;
  const dishes = extra ? popular.dishes.concat(extra.dishes) : popular.dishes;
  const result = {
    ...(dishes.length ? { dishes } : { dishes: shuffleDishes(meal), sample: popular.sample }),
    // The fast-food search was needed but got no answer.
    ...(wantsMore && !extra?.counts ? { partial: true as const } : {}),
  };
  if (DINE_OUT_DIAGNOSTICS) {
    // Include queueing, filtering and menus in each phase. No query or room identifiers.
    console.info(JSON.stringify({
      event: "dine-out-search",
      popular: popular.counts ?? popular.sample,
      fastFood: extra?.counts ?? extra?.sample,
      popularMs: Math.round(popularDone - startedAt),
      fastFoodMs: extra ? Math.round(extraDone - popularDone) : null,
      totalMs: Math.round(performance.now() - startedAt),
      additionalRestaurants: extra?.counts?.kept ?? 0,
    }));
  }
  return result;
}

function searchCounts(returned: number) {
  return {
    returned, invalid: 0, seen: 0, closed: 0, duplicate: 0, noMenu: 0, kept: 0,
    fastFoodReturned: 0, fastFoodClosed: 0, fastFoodNoMenu: 0, fastFoodKept: 0,
  };
}

async function searchBatch(
  { lat, lng, radius, meal, when }: RoundSearch,
  clientKey: string,
  exclude: Set<string> | undefined,
  deadline: AbortSignal,
  previous?: Dish[]
): Promise<{ dishes: Dish[]; counts?: ReturnType<typeof searchCounts>; sample?: SampleReason }> {
  const supplement = previous !== undefined;
  // Every request uses a separate budget slot. Don't queue optional work.
  const release = await acquirePlacesSlot(clientKey, supplement ? 0 : undefined);
  if (!release) {
    console.warn("Dine Out lookup budget exhausted");
    return { dishes: [], sample: "busy" };
  }

  try {
    const response = await fetch(`${PLACES_API_BASE}/places:searchNearby`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": GOOGLE_API_KEY,
        // Only request fields used by discovery and the restaurant cards.
        "X-Goog-FieldMask":
          "places.id,places.displayName,places.formattedAddress,places.primaryType,places.location,places.types,places.rating,places.userRatingCount,places.priceLevel,places.attributions,places.businessStatus,places.primaryTypeDisplayName,places.googleMapsUri,places.nationalPhoneNumber,places.websiteUri,places.regularOpeningHours",
      },
      body: JSON.stringify({
        ...(supplement
          ? { includedTypes: ["fast_food_restaurant"], rankPreference: "DISTANCE" }
          : meal === "breakfast"
            // Most popular restaurants serve no breakfast, so a plain search
            // spends nearly its whole page on places that get no cards.
            ? { includedTypes: [...MORNING_TYPES], includedPrimaryTypes: BREAKFAST_PRIMARY_TYPES, rankPreference: "POPULARITY" }
            : { includedPrimaryTypes: ["restaurant"], rankPreference: "POPULARITY" }),
        maxResultCount: PLACES_PAGE_SIZE,
        locationRestriction: {
          circle: {
            center: { latitude: lat, longitude: lng },
            radius,
          },
        },
      }),
      signal: deadline,
    });

    if (!response.ok) {
      // Never log the body: Google's error messages can quote the request,
      // coordinates included, and the privacy policy says those are never logged.
      void response.body?.cancel().catch(() => {});
      console.error(`Google Places API error: HTTP ${response.status}`);
      return { dishes: [], sample: response.status === 429 ? "busy" : "lookup-failed" };
    }

    const { places: results = [] } = await response.json();
    const shown = new Set(previous?.map(d => d.restaurant.trim().toLowerCase()));
    const ids = new Set(previous?.map(d => d.placeId));
    // One reason per rejected result, with fast food also counted as a subset.
    const counts = searchCounts(results.length);
    // One chain per deck is a presentation choice. Keep all candidates
    // until one actually has a dish, then use only that location's details.
    const places = results.filter((place: {
      id?: string; displayName?: { text?: string }; types?: string[];
      businessStatus?: string; regularOpeningHours?: { periods?: OpeningPeriod[] };
    }) => {
      const name = place.displayName?.text?.trim().toLowerCase();
      const fastFood = place.types?.includes("fast_food_restaurant");
      if (fastFood) counts.fastFoodReturned++;
      if (!name || !place.id) counts.invalid++;
      else if (exclude?.has(place.id) || exclude?.has(name)) counts.seen++;
      else if (ids.has(place.id) || shown.has(name)) counts.duplicate++;
      else if (place.businessStatus?.startsWith("CLOSED_") ||
        (when && !openAt(place.regularOpeningHours?.periods, when))) {
        counts.closed++;
        if (fastFood) counts.fastFoodClosed++;
      } else return true;
      return false;
    });

    const dishes: Dish[] = [];
    const first = new Map<string, number>();
    const nameAt = (i: number): string => places[i].displayName.text.trim().toLowerCase();
    for (let i = 0; i < places.length; i++) {
      if (!first.has(nameAt(i))) first.set(nameAt(i), i);
    }
    // Keep the previous quota ceiling. Grounding is specific to the first
    // location and must never be copied across addresses.
    // Supplemental fast food uses local menus only, never extra paid menu lookups.
    const indices = supplement ? [] : [...first.values()];

    // Ask Gemini (grounded in Google Maps) for real popular dishes at every
    // place that will produce cards, in parallel. Places it can't answer for
    // fall back to cuisine-based suggestions below.
    const grounded = new Map<number, GroundedMenu>();
    await Promise.all(
      indices.map(async (pi) => {
        const place = places[pi];
        const menu = await fetchPopularDishes(
          {
            id: place.id,
            name: place.displayName?.text || "",
            address: place.formattedAddress || "",
            // The restaurant's own coordinates, never the user's: App Review
            // guideline 5.1.2(i) requires explicit permission to share
            // personal data with third-party AI.
            lat: place.location?.latitude,
            lng: place.location?.longitude,
          },
          meal
        );
        if (menu) grounded.set(pi, menu);
      })
    );
    if (DINE_OUT_DIAGNOSTICS && grounded.size > 0) {
      console.log(`Grounded dishes for ${grounded.size}/${places.length} places`);
    }

    // Real menu items for chains, only where grounding found nothing and
    // only in the US (a UK McDonald's serves something else): our own list
    // of the big chains first, then spoonacular for the rest (lookups cost
    // quota points). A chain with nothing for this meal gets [] and no cards.
    const chainMenus = new Map<
      string,
      (ChainDish & { source: "curated" | "spoonacular" })[]
    >();
    await Promise.all(
      indices
        .filter((pi) => !grounded.has(pi) && isUsAddress(places[pi].formattedAddress))
        .map(async (pi) => {
          const name = places[pi].displayName?.text || "";
          const items = curatedMenu(name, meal) ??
            (await fetchChainDishes(name, meal))?.map(item => ({ ...item, source: "spoonacular" as const }));
          if (items) chainMenus.set(nameAt(pi), items);
        })
    );
    if (DINE_OUT_DIAGNOSTICS && chainMenusEnabled() && !supplement) {
      console.log(`Chain menu items for ${chainMenus.size}/${places.length} places`);
    }

    // Suggestions are dealt once every place that needs them is known, so
    // several "American" places can't all open on the same example photo.
    const cards: { shared: Restaurant; menu?: GroundedMenu; pool?: SuggestedDish[]; ready?: Dish[] }[] = [];

    for (let pi = 0; pi < places.length; pi++) {
      const place = places[pi];
      const name = nameAt(pi);
      if (shown.has(name) || ids.has(place.id)) {
        counts.duplicate++;
        continue;
      }

      const types = place.types || [];
      const cuisine = place.primaryTypeDisplayName?.text || extractCuisine(types);
      const price = PRICE_MAP[place.priceLevel] || "$$";
      const restaurantName = place.displayName.text.trim();
      const rating = place.rating || 0;
      const address = place.formattedAddress || "";

      const shared = {
        restaurant: restaurantName,
        cuisine,
        price,
        rating,
        ratingCount: place.userRatingCount || 0,
        address,
        placeId: place.id,
        placeAttributions: sanitizePlaceAttributions(place.attributions),
        mapsUrl: safeGoogleMapsUrl(place.googleMapsUri),
        phone: place.nationalPhoneNumber || undefined,
        website: safeWebUrl(place.websiteUri),
      };

      const menu = grounded.get(pi);
      const chainItems = menu || !isUsAddress(address) ? undefined
        : chainMenus.get(name) ?? curatedMenu(restaurantName, meal);

      const suggestions = menu || chainItems || supplement ? null : suggestedDishesFor(types, cuisine, meal, place.primaryType);
      if (!menu?.dishes.length && !chainItems?.length && !suggestions?.length) {
        counts.noMenu++;
        if (types.includes("fast_food_restaurant")) counts.fastFoodNoMenu++;
        continue;
      }
      shown.add(name);
      ids.add(place.id);
      counts.kept++;
      if (types.includes("fast_food_restaurant")) counts.fastFoodKept++;

      if (chainItems) {
        cards.push({ shared, ready: chainItems.map((item, di) => {
          const dish = {
            ...shared,
            id: `${place.id}_${di}`,
            name: item.name,
            description: "",
            menuSource: item.source,
          };
          if (!item.image) return withMenuArtwork(dish);
          return { ...dish, image: item.image, ...(item.photo ? { photoCredit: creditFor(item.photo) } : {}) };
        }) });
        continue;
      }
      cards.push({ shared, menu, pool: menu ? undefined : suggestions! });
    }

    const suggested = dealSuggestions(cards.flatMap(({ pool }) => (pool ? [pool] : [])));
    for (const { shared, menu, pool, ready } of cards) {
      if (ready) {
        dishes.push(...ready);
        continue;
      }
      const selected: DealtDish[] = pool ? suggested.shift()! : menu!.dishes;
      selected.forEach((item, di) => {
        // Licensed examples belong only to explicitly labeled suggestions.
        const example = menu ? undefined : item.photo;
        const dish = {
          ...shared,
          id: `${shared.placeId}_${di}`,
          name: item.name,
          description: item.desc || `Popular at ${shared.restaurant}`,
          suggested: !menu,
          groundedSources: menu?.sources,
        };
        dishes.push(example ? { ...dish, ...exampleImage(example) } : withMenuArtwork(dish));
      });
    }

    // Each place's dishes together; the room deals them in its deck's order.
    return {
      dishes, counts,
      sample: dishes.length ? undefined : places.length ? "no-menu" : counts.closed ? "closed" : "no-restaurants",
    };
  } catch (error) {
    // Type only: a JSON parse error's message quotes the response body.
    console.error(
      "Error fetching restaurants:",
      error instanceof Error ? error.name : typeof error
    );
    return { dishes: [], sample: "lookup-failed" };
  } finally {
    release();
  }
}

export interface RoundSearch {
  lat: number;
  lng: number;
  radius: number;
  meal: Meal;
  when: { day: number; minutes: number } | null;
  // The widest circle has nothing left that this room hasn't seen.
  exhausted?: boolean;
}

export interface RoundSession {
  mode?: SessionMode;
  shortlist?: boolean;
  round: number;
  dishes: Dish[];
  // The whole deck, when the round that just ended was a final one.
  fullDishes?: Dish[];
  deck?: Deck;
  radius?: number;
  search?: RoundSearch;
  seenPlaces: Set<string>;
  // Every real place dealt so far with its dishes, the longest ago first.
  dealtPlaces?: Map<string, Dish[]>;
  seenRecipes?: Set<string>;
  members?: ReadonlyMap<string, { recipesKnown: number }>;
}

// Up to `count` places from earlier rounds, the longest ago first, to go with
// `fresh`. Two places in a deck never show the same example photo: places that
// would are the last choice, and then show the dish without its photo.
function earlierPlaces(session: RoundSession, fresh: Dish[], count: number): Dish[] {
  const used = new Set(fresh.flatMap((d) => (d.photoCredit ? [d.image] : [])));
  const clashes = (dish: Dish) => !!dish.photoCredit && used.has(dish.image);
  const picked: Dish[] = [];
  let left = count;
  const add = (dishes: Dish[]) => {
    for (const dish of dishes) {
      picked.push(clashes(dish) ? withMenuArtwork({ ...dish, photoCredit: undefined }) : dish);
    }
    for (const dish of dishes) if (dish.photoCredit) used.add(dish.image);
    left--;
  };
  const later: Dish[][] = [];
  for (const dishes of session.dealtPlaces?.values() ?? []) {
    if (left <= 0) break;
    if (dishes.some(clashes)) later.push(dishes);
    else add(dishes);
  }
  for (const dishes of later) if (left > 0) add(dishes);
  return picked;
}

// The next round's deck: places farther out that haven't been dealt yet for
// dine-out (with earlier ones when there are only a few), unseen recipes from
// the bank for non-shortlist cook-in, or a reshuffle when there is nothing new.
// Older apps can't open a recipe they don't have while swiping, so a room
// holding one gets only recipes every member's app has.
export async function dealNextRound(
  session: RoundSession,
  clientKey = "global"
): Promise<{ dishes: Dish[]; repeat: boolean }> {
  if (session.mode === "cook-in" && !session.shortlist && RECIPES.length > COOK_IN_DECK_SIZE) {
    const known = [...(session.members?.values() ?? [])].map((m) => m.recipesKnown);
    const bank = RECIPES.slice(0, Math.min(RECIPES.length, ...known));
    const seen = session.seenRecipes ?? new Set(session.dishes.map((d) => d.id));
    const unseen = bank.filter((d) => !seen.has(d.id));
    if (unseen.length > 0) {
      const fresh = shuffleRecipes(unseen).slice(0, COOK_IN_DECK_SIZE);
      if (fresh.length === COOK_IN_DECK_SIZE) return { dishes: fresh, repeat: false };
      const fill = drawRecipeDeck(
        bank.filter((d) => seen.has(d.id)),
        COOK_IN_DECK_SIZE - fresh.length
      );
      return { dishes: [...fresh, ...fill], repeat: false };
    }
    session.seenRecipes?.clear();
    return { dishes: drawRecipeDeck(bank, COOK_IN_DECK_SIZE), repeat: true };
  }
  const search = session.search;
  if (search) {
    const radius = Math.min(search.radius * ROUND_RADIUS_GROWTH, MAX_RADIUS_METERS);
    if (!search.exhausted) {
      const { dishes, sample, partial } = await fetchNearbyRestaurants(
        search.lat,
        search.lng,
        radius,
        search.meal,
        search.when,
        session.seenPlaces,
        clientKey
      );
      // A search that never got an answer is tried again next round.
      if (sample !== "busy" && sample !== "lookup-failed") {
        search.radius = radius;
        search.exhausted = !!sample && !partial && radius === MAX_RADIUS_METERS;
      }
      // A sample result means nothing new was found (or the lookup failed):
      // keep the real places from before rather than switch to made-up ones.
      if (!sample && dishes.length > 0) {
        session.radius = radius;
        const missing = TARGET_RESTAURANTS - new Set(dishes.map((d) => d.placeId)).size;
        const earlier = earlierPlaces(session, dishes, missing);
        // New places first, so nobody swipes through old ones to reach them.
        return { dishes: [...dealDeck(dishes, session.deck), ...dealDeck(earlier, session.deck)], repeat: false };
      }
    }
    // Not just the last round: that can be one or two places.
    const earlier = earlierPlaces(session, [], PLACES_PAGE_SIZE);
    if (earlier.length > 0) return { dishes: dealDeck(earlier, session.deck), repeat: true };
  }
  return { dishes: dealDeck(wholeDeck(session), session.deck), repeat: true };
}
