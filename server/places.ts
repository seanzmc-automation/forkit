import type { Deck, Dish, Meal, SampleReason } from "../lib/food-data";
import { shuffleDishes } from "../lib/food-data";
import { chainMenusEnabled, fetchChainDishes, type ChainDish } from "./chain-menus";
import { CUISINE_DISHES } from "./cuisine-dishes";
import { curatedChainDishes } from "./curated-chains";
import { examplePhotoFor, type DishPhoto } from "./dish-photos";
import { acquirePlacesSlot } from "./limits";
import { dealDeck, openAt, pickRandom, type OpeningPeriod } from "./matching";
import { fetchPopularDishes, menuGroundingEnabled, type GroundedMenu } from "./menu-grounding";
import { isUsAddress, withMenuArtwork } from "../shared/menu-art";
import { safeGoogleMapsUrl, safeWebUrl } from "../shared/safe-url";

const GOOGLE_API_KEY = process.env.GOOGLE_PLACES_API_KEY || "";
const PLACES_API_BASE = "https://places.googleapis.com/v1";
const PLACES_SEARCH_TIMEOUT_MS = 10_000;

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
const typeServes = (type: string, meal: Meal) => MORNING_TYPES.has(type) === (meal === "breakfast");

// Suggested dishes per place, preferring ones no other place in this room
// has been given yet.
const SUGGESTIONS_PER_PLACE = 3;
function pickSuggestions<T extends { name: string }>(pool: T[], used: Set<string>): T[] {
  const fresh = pickRandom(pool.filter((d) => !used.has(d.name)), SUGGESTIONS_PER_PLACE);
  const picked = [
    ...fresh,
    ...pickRandom(pool.filter((d) => used.has(d.name)), SUGGESTIONS_PER_PLACE - fresh.length),
  ];
  picked.forEach((d) => used.add(d.name));
  return picked;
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
): { name: string; desc: string }[] | null {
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
  return {
    image: `/assets/${example.file}?v=${example.version}`,
    photoCredit: {
      author: example.author,
      license: example.license,
      licenseUrl: example.licenseUrl,
      pageUrl: example.pageUrl,
    },
  };
}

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
    image: item.approvedPhoto ? `/assets/dishes/approved/${item.approvedPhoto}` : null,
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
): Promise<{ dishes: Dish[]; sample?: SampleReason }> {
  if (!GOOGLE_API_KEY) {
    console.warn("No Google Places API key set, using fallback dishes");
    return { dishes: shuffleDishes(meal), sample: "lookup-failed" };
  }

  const release = await acquirePlacesSlot(clientKey);
  if (!release) {
    console.warn("Dine Out lookup budget exhausted, using fallback dishes");
    return { dishes: shuffleDishes(meal), sample: "busy" };
  }

  try {
    const response = await fetch(`${PLACES_API_BASE}/places:searchNearby`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": GOOGLE_API_KEY,
        // editorialSummary already bills this call at the Enterprise +
        // Atmosphere SKU, so the phone, website, Maps URL and opening hours
        // cost nothing extra.
        "X-Goog-FieldMask":
          "places.id,places.displayName,places.formattedAddress,places.primaryType,places.location,places.types,places.rating,places.userRatingCount,places.priceLevel,places.attributions,places.editorialSummary,places.primaryTypeDisplayName,places.googleMapsUri,places.nationalPhoneNumber,places.websiteUri,places.regularOpeningHours",
      },
      body: JSON.stringify({
        includedPrimaryTypes: ["restaurant"],
        maxResultCount: 20,
        locationRestriction: {
          circle: {
            center: { latitude: lat, longitude: lng },
            radius: radiusMeters,
          },
        },
        rankPreference: "POPULARITY",
      }),
      signal: AbortSignal.timeout(PLACES_SEARCH_TIMEOUT_MS),
    });

    if (!response.ok) {
      // Never log the body: Google's error messages can quote the request,
      // coordinates included, and the privacy policy says those are never logged.
      void response.body?.cancel().catch(() => {});
      console.error(`Google Places API error: HTTP ${response.status}`);
      return { dishes: shuffleDishes(meal), sample: response.status === 429 ? "busy" : "lookup-failed" };
    }

    const data = await response.json();
    // One chain per deck is a presentation choice. Keep all candidates
    // until one actually has a dish, then use only that location's details.
    const candidates = (data.places ?? []).filter((place: {
      id?: string; displayName?: { text?: string };
    }) => {
      const name = place.displayName?.text?.trim().toLowerCase();
      return name && place.id && !exclude?.has(place.id) && !exclude?.has(name);
    });
    const places = candidates.filter((p: { regularOpeningHours?: { periods?: OpeningPeriod[] } }) =>
      !when || openAt(p.regularOpeningHours?.periods, when)
    );
    if (!places.length) {
      return { dishes: shuffleDishes(meal), sample: candidates.length ? "closed" : "no-restaurants" };
    }

    const dishes: Dish[] = [];
    const first = new Map<string, number>();
    const nameAt = (i: number): string => places[i].displayName.text.trim().toLowerCase();
    for (let i = 0; i < places.length; i++) {
      if (!first.has(nameAt(i))) first.set(nameAt(i), i);
    }
    // Keep the previous quota ceiling. Grounding is specific to the first
    // location and must never be copied across addresses.
    const indices = [...first.values()];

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
    if (grounded.size > 0) {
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
    if (chainMenusEnabled()) {
      console.log(`Chain menu items for ${chainMenus.size}/${places.length} places`);
    }

    // Suggested dishes already given to a place in this room: several
    // "American" places would otherwise all get Mac & Cheese with the same
    // example photo.
    const usedSuggestions = new Set<string>();
    const shown = new Set<string>();

    for (let pi = 0; pi < places.length; pi++) {
      const place = places[pi];
      const name = nameAt(pi);
      if (shown.has(name)) continue;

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

      if (chainItems) {
        // An empty list means the chain has no items for this meal.
        if (chainItems.length) shown.add(name);
        chainItems.forEach((item, di) => {
          const dish = {
            ...shared,
            id: `${place.id}_${di}`,
            name: item.name,
            description: "",
            menuSource: item.source,
          };
          dishes.push(item.image ? { ...dish, image: item.image } : withMenuArtwork(dish));
        });
        continue;
      }

      const suggestions = menu ? null : suggestedDishesFor(types, cuisine, meal, place.primaryType);
      if (!menu && !suggestions) continue;

      const selectedDishes = menu ? menu.dishes : pickSuggestions(suggestions!, usedSuggestions);
      if (selectedDishes.length) shown.add(name);
      selectedDishes.forEach((item, di) => {
        // Licensed examples belong only to explicitly labeled suggestions.
        const example = menu ? undefined : examplePhotoFor(item.name);
        const dish = {
          ...shared,
          id: `${place.id}_${di}`,
          name: item.name,
          description: item.desc || `Popular at ${restaurantName}`,
          suggested: !menu,
          groundedSources: menu?.sources,
        };
        dishes.push(example ? { ...dish, ...exampleImage(example) } : withMenuArtwork(dish));
      });
    }

    if (dishes.length === 0) {
      return { dishes: shuffleDishes(meal), sample: "no-menu" };
    }

    // Each place's dishes together; the room deals them in its deck's order.
    return { dishes };
  } catch (error) {
    // Type only: a JSON parse error's message quotes the response body.
    console.error(
      "Error fetching restaurants:",
      error instanceof Error ? error.name : typeof error
    );
    return { dishes: shuffleDishes(meal), sample: "lookup-failed" };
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
}

export interface RoundSession {
  round: number;
  dishes: Dish[];
  deck?: Deck;
  radius?: number;
  search?: RoundSearch;
  seenPlaces: Set<string>;
}

// The next round's deck: places farther out that haven't been dealt yet, or,
// when there are none (or it's cook-in, or a sample room), the same deck
// reshuffled.
export async function dealNextRound(
  session: RoundSession,
  clientKey = "global"
): Promise<{ dishes: Dish[]; repeat: boolean }> {
  const search = session.search;
  if (search) {
    const radius = Math.min(search.radius * ROUND_RADIUS_GROWTH, MAX_RADIUS_METERS);
    console.log(`Round ${session.round + 1}: ${search.meal} restaurants within ${radius}m`);
    const { dishes, sample } = await fetchNearbyRestaurants(
      search.lat,
      search.lng,
      radius,
      search.meal,
      search.when,
      session.seenPlaces,
      clientKey
    );
    search.radius = radius;
    // A sample result means nothing new was found (or the lookup failed):
    // keep the real places from before rather than switch to made-up ones.
    if (!sample && dishes.length > 0) {
      session.radius = radius;
      return { dishes: dealDeck(dishes, session.deck), repeat: false };
    }
  }
  return { dishes: dealDeck(session.dishes, session.deck), repeat: true };
}
