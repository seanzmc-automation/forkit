import type { Dish, Restaurant } from "../lib/food-data";

// Only negotiated for real restaurant decks. Card order (including By dish
// interleaving) and vote IDs must survive this representation unchanged.
export type MenuDeck = {
  restaurants: Restaurant[];
  items: (Omit<Dish, keyof Restaurant> & { at: number })[];
};
export type WireDeck = Dish[] | MenuDeck;

export function encodeDeck(dishes: Dish[], supported: boolean): WireDeck {
  if (!supported || !dishes.length || !dishes.every(dish => dish.placeId)) return dishes;
  const indices = new Map<string, number>();
  const restaurants: Restaurant[] = [];
  const items = dishes.map(dish => {
    const { placeId, restaurant, address, cuisine, price, rating, ratingCount,
      placeAttributions, mapsUrl, phone, website, ...item } = dish;
    const location = { placeId, restaurant, address, cuisine, price, rating, ratingCount,
      placeAttributions, mapsUrl, phone, website } satisfies Restaurant;
    // Only coalesce identical metadata. An item-specific price, for example,
    // must never overwrite another item's price even at the same location.
    const key = JSON.stringify(location);
    let at = indices.get(key);
    if (at === undefined) {
      at = restaurants.push(location) - 1;
      indices.set(key, at);
    }
    return { ...item, at };
  });
  return restaurants.length < dishes.length ? { restaurants, items } : dishes;
}

export function decodeDeck(deck: WireDeck): Dish[] {
  if (Array.isArray(deck)) return deck;
  return deck.items.map(({ at, ...item }) => ({ ...deck.restaurants[at], ...item }));
}
