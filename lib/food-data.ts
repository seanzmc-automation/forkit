export type SessionMode = "dine-out" | "cook-in";

// Which meal a dine-out room is deciding. Picks which places (open then) and
// which dishes (breakfast or not) make the deck.
export type Meal = "breakfast" | "lunch" | "dinner";

// Keep the lookup outcome so the room can suggest an appropriate next action.
export type SampleReason = "no-location" | "no-restaurants" | "lookup-failed" | "busy" | "closed" | "no-menu" | "examples";
export const MEALS: Meal[] = ["breakfast", "lunch", "dinner"];

// How a dine-out room deals its cards: "places" is one card per restaurant
// with its dishes flipped through on it, "dishes" is every dish its own card
// (never the same place twice in a row while others are left).
export type Deck = "places" | "dishes";
export const DECKS: Deck[] = ["places", "dishes"];

// The meal people most likely mean at this local time.
export function mealForTime(date: Date): Meal {
  const minutes = date.getHours() * 60 + date.getMinutes();
  if (minutes >= 4 * 60 && minutes < 10 * 60 + 30) return "breakfast";
  if (minutes >= 10 * 60 + 30 && minutes < 15 * 60) return "lunch";
  return "dinner";
}

export interface GroundedSource {
  title: string;
  uri: string;
}

export interface PhotoCredit {
  author: string;
  // Where the photo came from (e.g. "Wikimedia Commons", "Unsplash", "Pexels").
  // Defaults to "Wikimedia Commons" when omitted for existing cards.
  source?: string;
  cropped?: boolean;
  license: string;
  licenseUrl?: string;
  // The photo's source page when one exists.
  pageUrl?: string;
}

export interface PlacePhotoAuthor {
  displayName: string;
  uri?: string;
  photoUri?: string;
}

export interface PlacePhotoCredit {
  googleMapsUri?: string;
  authors: PlacePhotoAuthor[];
}

// Older clients receive these two parts together on every card.
export interface Restaurant {
  restaurant: string;
  cuisine: string;
  price: string;
  rating?: number;
  address?: string;
  placeId?: string;
  placeAttributions?: { provider: string; providerUri?: string }[];
  ratingCount?: number;
  // Places details for the match screen's actions.
  mapsUrl?: string;
  phone?: string;
  website?: string;
}

export interface MenuItem {
  id: string;
  name: string;
  description: string;
  image: string;
  // A match notification can outlive its room. Only the place ID is stored.
  placeReference?: boolean;
  // Legacy room payloads only. Ignore the venue photo and contributor URLs.
  photoAuthors?: string[];
  placePhotoCredit?: PlacePhotoCredit;
  // Set when `image` is an example photo of the dish (Wikimedia Commons)
  // rather than a photo of this restaurant. Its license requires this credit
  // wherever the photo is shown.
  photoCredit?: PhotoCredit;
  // True when the dish name is inferred from cuisine, not the restaurant's menu.
  suggested?: boolean;
  // Set when the dish is a real item from this chain's menu: "spoonacular"
  // when it came from spoonacular (credited wherever it's shown, and `image`
  // may be its photo), "curated" when from our own list of chain menus.
  menuSource?: "spoonacular" | "curated";
  // Set when the dish came from Gemini Maps grounding; these Google Maps links
  // must be shown right after the dish (Google's grounding terms).
  groundedSources?: GroundedSource[];
}

export interface Dish extends Restaurant, MenuItem {
  // Personal Cook In cards only. Built-in recipes are always looked up by ID.
  notes?: { ingredients: string[]; steps: string[] };
  cookTime?: string;
  servings?: string;
  difficulty?: string;
  mode?: SessionMode;
  // Made-up DISHES only: served in breakfast rooms, and only there.
  breakfast?: boolean;
}

export function matchPlaceReference(placeId: string): Dish {
  return {
    id: placeId, placeId, placeReference: true, mode: "dine-out",
    name: "Your group’s pick", restaurant: "Restaurant", cuisine: "", price: "", image: "",
    description: "Open Google Maps to see the restaurant your group picked.",
  };
}

export const DISHES: Dish[] = [
  {
    id: "d1",
    name: "Truffle Margherita",
    restaurant: "Bella Napoli",
    cuisine: "Italian",
    description: "Wood-fired crust, San Marzano tomato, fresh mozzarella, black truffle shavings",
    image: "https://images.unsplash.com/photo-1574071318508-1cdbab80d002?w=800&q=80",
    price: "$22",
    mode: "dine-out",
  },
  {
    id: "d2",
    name: "Wagyu Burger",
    restaurant: "The Grill House",
    cuisine: "American",
    description: "A5 Wagyu beef patty, aged cheddar, caramelized onions, truffle aioli, brioche bun",
    image: "https://images.unsplash.com/photo-1568901346375-23c9450c58cd?w=800&q=80",
    price: "$28",
    mode: "dine-out",
  },
  {
    id: "d3",
    name: "Salmon Sashimi Platter",
    restaurant: "Sakura Japanese",
    cuisine: "Japanese",
    description: "Premium Atlantic salmon, soy glaze, pickled ginger, wasabi, cucumber rolls",
    image: "https://images.unsplash.com/photo-1580822184713-fc5400e7fe10?w=800&q=80",
    price: "$32",
    mode: "dine-out",
  },
  {
    id: "d4",
    name: "Spicy Pad Thai",
    restaurant: "Bangkok Street",
    cuisine: "Thai",
    description: "Rice noodles, tiger prawns, bean sprouts, peanuts, tamarind sauce, lime",
    image: "https://images.unsplash.com/photo-1559314809-0d155014e29e?w=800&q=80",
    price: "$18",
    mode: "dine-out",
  },
  {
    id: "d5",
    name: "Lamb Shawarma Bowl",
    restaurant: "Zara Mediterranean",
    cuisine: "Mediterranean",
    description: "Slow-roasted lamb, saffron rice, hummus, tzatziki, pickled cabbage",
    image: "https://images.unsplash.com/photo-1541014741259-de529411b96a?w=800&q=80",
    price: "$20",
    mode: "dine-out",
  },
  {
    id: "d6",
    name: "Lobster Bisque",
    restaurant: "Harbor & Co.",
    cuisine: "Seafood",
    description: "Maine lobster, cream, sherry, tarragon oil, toasted sourdough croutons",
    image: "https://images.unsplash.com/photo-1547592180-85f173990554?w=800&q=80",
    price: "$24",
    mode: "dine-out",
  },
  {
    id: "d7",
    name: "Shrimp Ramen",
    restaurant: "Noodle Lab",
    cuisine: "Japanese",
    description: "Savory broth, curly noodles, grilled shrimp, soft-boiled egg, snap peas, black sesame",
    image: "https://images.unsplash.com/photo-1569718212165-3a8278d5f624?w=800&q=80",
    price: "$17",
    mode: "dine-out",
  },
  {
    id: "d8",
    name: "BBQ Brisket Tacos",
    restaurant: "Smoke & Barrel",
    cuisine: "Mexican",
    description: "12-hour smoked brisket, pickled jalapeño, cotija cheese, cilantro, corn tortillas",
    image: "https://images.unsplash.com/photo-1565299585323-38d6b0865b47?w=800&q=80",
    price: "$16",
    mode: "dine-out",
  },
  {
    id: "d9",
    name: "Butter Chicken",
    restaurant: "Spice Route",
    cuisine: "Indian",
    description: "Tender chicken in creamy tomato gravy, aromatic spices, garlic naan",
    image: "https://images.unsplash.com/photo-1565557623262-b51c2513a641?w=800&q=80",
    price: "$19",
    mode: "dine-out",
  },
  {
    id: "d10",
    name: "Avocado Toast Deluxe",
    restaurant: "Green Bowl Cafe",
    cuisine: "Brunch",
    description: "Sourdough, smashed avocado, poached eggs, everything bagel seasoning, microgreens",
    image: "https://images.unsplash.com/photo-1525351484163-7529414344d8?w=800&q=80",
    price: "$15",
    mode: "dine-out",
    breakfast: true,
  },
  {
    id: "d11",
    name: "Duck Confit",
    restaurant: "Maison Française",
    cuisine: "French",
    description: "Slow-cooked duck leg, cherry gastrique, pomme purée, haricots verts",
    image: "https://images.unsplash.com/photo-1504674900247-0877df9cc836?w=800&q=80",
    price: "$36",
    mode: "dine-out",
  },
  {
    id: "d12",
    name: "Ceviche Tostada",
    restaurant: "La Playa",
    cuisine: "Mexican",
    description: "Fresh sea bass, citrus cure, mango, red onion, avocado cream, crispy tostada",
    image: "/assets/dishes/ceviche-tostada.jpg?v=5675f4e4b2",
    photoCredit: {
      author: "John Comeau",
      cropped: true,
      license: "CC BY-SA 3.0",
      licenseUrl: "https://creativecommons.org/licenses/by-sa/3.0/",
      pageUrl: "https://commons.wikimedia.org/wiki/File:Tostadas_de_ceviche.jpg",
    },
    price: "$14",
    mode: "dine-out",
  },
  {
    id: "d13",
    name: "Pepperoni Deep Dish",
    restaurant: "Chicago Style Co.",
    cuisine: "Italian",
    description: "Thick crust loaded with pepperoni, mozzarella, house marinara, Italian sausage",
    image: "https://images.unsplash.com/photo-1513104890138-7c749659a591?w=800&q=80",
    price: "$26",
    mode: "dine-out",
  },
  {
    id: "d14",
    name: "Prawn Laksa",
    restaurant: "Singapore Kitchen",
    cuisine: "Asian",
    description: "Coconut curry broth, fat prawns, rice noodles, tofu puffs, sambal",
    image: "https://images.unsplash.com/photo-1617093727343-374698b1b08d?w=800&q=80",
    price: "$21",
    mode: "dine-out",
  },
  {
    id: "d15",
    name: "Steak Frites",
    restaurant: "The Grill House",
    cuisine: "American",
    description: "8oz ribeye, crispy shoestring fries, compound butter, red wine jus",
    image: "https://images.unsplash.com/photo-1544025162-d76694265947?w=800&q=80",
    price: "$42",
    mode: "dine-out",
  },  {
    id: "d16",
    name: "Buttermilk Pancake Stack",
    restaurant: "Sunny Side Diner",
    cuisine: "American",
    description: "Three fluffy buttermilk pancakes, maple syrup, whipped butter, fresh blueberries",
    image: "https://images.unsplash.com/photo-1528207776546-365bb710ee93?w=800&q=80",
    price: "$13",
    mode: "dine-out",
    breakfast: true,
  },
  {
    id: "d17",
    name: "Classic Eggs Benedict",
    restaurant: "The Morning Table",
    cuisine: "Brunch",
    description: "Poached eggs, Canadian bacon, hollandaise, toasted English muffin, home fries",
    image: "https://images.unsplash.com/photo-1608039829572-78524f79c4c7?w=800&q=80",
    price: "$17",
    mode: "dine-out",
    breakfast: true,
  },
  {
    id: "d18",
    name: "Brioche French Toast",
    restaurant: "Golden Crust Bakery",
    cuisine: "Bakery",
    description: "Thick-cut brioche, vanilla custard, caramelized banana, berries, maple syrup",
    image: "https://images.unsplash.com/photo-1484723091739-30a097e8f929?w=800&q=80",
    price: "$14",
    mode: "dine-out",
    breakfast: true,
  },
  {
    id: "d19",
    name: "Shakshuka",
    restaurant: "Little Levant",
    cuisine: "Mediterranean",
    description: "Eggs baked in spiced tomato and pepper sauce, feta, herbs, warm pita",
    image: "https://images.unsplash.com/photo-1590412200988-a436970781fa?w=800&q=80",
    price: "$16",
    mode: "dine-out",
    breakfast: true,
  },
  {
    id: "d20",
    name: "Butter Croissant Basket",
    restaurant: "Le Petit Matin",
    cuisine: "French",
    description: "Two flaky butter croissants, house jam, cultured butter, fresh fruit",
    image: "https://images.unsplash.com/photo-1555507036-ab1f4038808a?w=800&q=80",
    price: "$11",
    mode: "dine-out",
    breakfast: true,
  },
  {
    id: "d21",
    name: "Chorizo Breakfast Burrito",
    restaurant: "Casa Amanecer",
    cuisine: "Mexican",
    description: "Scrambled eggs, chorizo, potatoes, cheddar, pico de gallo, flour tortilla",
    image: "https://images.unsplash.com/photo-1626700051175-6818013e1d4f?w=800&q=80",
    price: "$12",
    mode: "dine-out",
    breakfast: true,
  },
];

// Only ever add to the end: apps tell the server how many of these they have
// (server/recipe-text.ts), so moving or removing one breaks installed apps.
export const RECIPES: Dish[] = [
  {
    id: "r1",
    name: "Creamy Garlic Tuscan Chicken",
    restaurant: "Home Kitchen",
    cuisine: "Italian",
    description: "Pan-seared chicken thighs in a sun-dried tomato, spinach & parmesan cream sauce",
    image: "https://images.unsplash.com/photo-1532550907401-a500c9a57435?w=800&q=80",
    price: "$12",
    cookTime: "35 min",
    servings: "4",
    difficulty: "Easy",
    mode: "cook-in",
  },
  {
    id: "r2",
    name: "Homemade Ramen",
    restaurant: "Home Kitchen",
    cuisine: "Japanese",
    description: "Rich miso broth, fresh noodles, soft-boiled egg, chashu pork, corn, nori",
    image: "/assets/dishes/miso-ramen.jpg?v=30b027b5e4",
    photoCredit: {
      author: "Douglas Perkins",
      license: "CC0",
      licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/deed.en",
      pageUrl: "https://commons.wikimedia.org/wiki/File:Bowl_of_miso_ramen.jpg",
    },
    price: "$8",
    cookTime: "45 min",
    servings: "4",
    difficulty: "Medium",
    mode: "cook-in",
  },
  {
    id: "r3",
    name: "One-Pan Lemon Herb Salmon",
    restaurant: "Home Kitchen",
    cuisine: "Seafood",
    description: "Baked salmon fillet, lemon butter, asparagus, cherry tomatoes, fresh dill",
    image: "https://images.unsplash.com/photo-1467003909585-2f8a72700288?w=800&q=80",
    price: "$14",
    cookTime: "25 min",
    servings: "2",
    difficulty: "Easy",
    mode: "cook-in",
  },
  {
    id: "r4",
    name: "Chicken Tikka Masala",
    restaurant: "Home Kitchen",
    cuisine: "Indian",
    description: "Marinated chicken in rich tomato-cream curry, garam masala, basmati rice, naan",
    image: "https://images.unsplash.com/photo-1565557623262-b51c2513a641?w=800&q=80",
    price: "$10",
    cookTime: "50 min",
    servings: "4",
    difficulty: "Medium",
    mode: "cook-in",
  },
  {
    id: "r5",
    name: "Classic Carbonara",
    restaurant: "Home Kitchen",
    cuisine: "Italian",
    description: "Spaghetti, guanciale, pecorino romano, egg yolks, cracked black pepper",
    image: "https://images.unsplash.com/photo-1764586119076-61711e8ed25a?w=800&q=80",
    price: "$7",
    cookTime: "20 min",
    servings: "4",
    difficulty: "Easy",
    mode: "cook-in",
  },
  {
    id: "r6",
    name: "Beef Stir-Fry",
    restaurant: "Home Kitchen",
    cuisine: "Chinese",
    description: "Sliced beef, bell peppers, broccoli, soy-ginger glaze, steamed jasmine rice",
    image: "https://images.unsplash.com/photo-1512058564366-18510be2db19?w=800&q=80",
    price: "$9",
    cookTime: "20 min",
    servings: "3",
    difficulty: "Easy",
    mode: "cook-in",
  },
  {
    id: "r7",
    name: "Homemade Margherita Pizza",
    restaurant: "Home Kitchen",
    cuisine: "Italian",
    description: "Hand-stretched dough, San Marzano sauce, fresh mozzarella, basil, olive oil",
    image: "https://images.unsplash.com/photo-1574071318508-1cdbab80d002?w=800&q=80",
    price: "$6",
    cookTime: "30 min",
    servings: "4",
    difficulty: "Medium",
    mode: "cook-in",
  },
  {
    id: "r8",
    name: "Thai Green Curry",
    restaurant: "Home Kitchen",
    cuisine: "Thai",
    description: "Coconut milk, green curry paste, chicken, bamboo shoots, Thai basil, jasmine rice",
    image: "https://images.unsplash.com/photo-1455619452474-d2be8b1e70cd?w=800&q=80",
    price: "$8",
    cookTime: "30 min",
    servings: "4",
    difficulty: "Easy",
    mode: "cook-in",
  },
  {
    id: "r9",
    name: "Smash Burgers",
    restaurant: "Home Kitchen",
    cuisine: "American",
    description: "Double-smashed beef patties, American cheese, pickles, special sauce, brioche bun",
    image: "https://images.unsplash.com/photo-1568901346375-23c9450c58cd?w=800&q=80",
    price: "$8",
    cookTime: "15 min",
    servings: "4",
    difficulty: "Easy",
    mode: "cook-in",
  },
  {
    id: "r10",
    name: "Shrimp Scampi Linguine",
    restaurant: "Home Kitchen",
    cuisine: "Italian",
    description: "Garlic butter shrimp, white wine, lemon, red pepper flakes, fresh parsley",
    image: "https://images.unsplash.com/photo-1563379926898-05f4575a45d8?w=800&q=80",
    price: "$12",
    cookTime: "20 min",
    servings: "3",
    difficulty: "Easy",
    mode: "cook-in",
  },
  {
    id: "r11",
    name: "Korean Bibimbap",
    restaurant: "Home Kitchen",
    cuisine: "Korean",
    description: "Rice bowl, gochujang, fried egg, sautéed vegetables, pickled radish, sesame",
    image: "https://images.unsplash.com/photo-1553163147-622ab57be1c7?w=800&q=80",
    price: "$7",
    cookTime: "35 min",
    servings: "2",
    difficulty: "Medium",
    mode: "cook-in",
  },
  {
    id: "r12",
    name: "Chicken Fajitas",
    restaurant: "Home Kitchen",
    cuisine: "Mexican",
    description: "Sizzling chicken, bell peppers, onions, guacamole, sour cream, warm tortillas",
    image: "https://images.unsplash.com/photo-1565299585323-38d6b0865b47?w=800&q=80",
    price: "$9",
    cookTime: "25 min",
    servings: "4",
    difficulty: "Easy",
    mode: "cook-in",
  },
  {
    id: "r13",
    name: "Mushroom Risotto",
    restaurant: "Home Kitchen",
    cuisine: "Italian",
    description: "Arborio rice, mixed mushrooms, white wine, parmesan, butter, fresh thyme",
    image: "https://images.unsplash.com/photo-1476124369491-e7addf5db371?w=800&q=80",
    price: "$8",
    cookTime: "40 min",
    servings: "4",
    difficulty: "Medium",
    mode: "cook-in",
  },
  {
    id: "r14",
    name: "Fish Tacos",
    restaurant: "Home Kitchen",
    cuisine: "Mexican",
    description: "Beer-battered cod, chipotle slaw, lime crema, pickled onion, corn tortillas",
    image: "https://images.unsplash.com/photo-1551504734-5ee1c4a1479b?w=800&q=80",
    price: "$10",
    cookTime: "25 min",
    servings: "4",
    difficulty: "Easy",
    mode: "cook-in",
  },
  {
    id: "r15",
    name: "Chicken Parmesan",
    restaurant: "Home Kitchen",
    cuisine: "Italian",
    description: "Crispy breaded chicken, marinara, melted mozzarella, spaghetti, fresh basil",
    image: "https://images.unsplash.com/photo-1632778149955-e80f8ceca2e8?w=800&q=80",
    price: "$9",
    cookTime: "35 min",
    servings: "4",
    difficulty: "Easy",
    mode: "cook-in",
  },
  {
    id: "r16",
    name: "Pho Bo",
    restaurant: "Home Kitchen",
    cuisine: "Vietnamese",
    description: "Aromatic beef broth, rice noodles, rare beef slices, fresh herbs, bean sprouts",
    image: "https://images.unsplash.com/photo-1582878826629-29b7ad1cdc43?w=800&q=80",
    price: "$8",
    cookTime: "60 min",
    servings: "4",
    difficulty: "Hard",
    mode: "cook-in",
  },
  {
    id: "r17",
    name: "Shakshuka",
    restaurant: "Home Kitchen",
    cuisine: "Mediterranean",
    description: "Poached eggs in spiced tomato sauce, feta, herbs, crusty sourdough bread",
    image: "https://images.unsplash.com/photo-1590412200988-a436970781fa?w=800&q=80",
    price: "$6",
    cookTime: "25 min",
    servings: "3",
    difficulty: "Easy",
    mode: "cook-in",
  },
  {
    id: "r18",
    name: "Beef Bulgogi Bowl",
    restaurant: "Home Kitchen",
    cuisine: "Korean",
    description: "Marinated beef, steamed rice, kimchi, sesame spinach, pickled vegetables",
    image: "https://images.unsplash.com/photo-1590301157890-4810ed352733?w=800&q=80",
    price: "$10",
    cookTime: "30 min",
    servings: "3",
    difficulty: "Medium",
    mode: "cook-in",
  },
  {
    id: "r19",
    name: "Chicken Alfredo",
    restaurant: "Home Kitchen",
    cuisine: "Italian",
    description: "Fettuccine, grilled chicken, creamy parmesan sauce, garlic bread, broccoli",
    image: "https://images.unsplash.com/photo-1645112411341-6c4fd023714a?w=800&q=80",
    price: "$8",
    cookTime: "25 min",
    servings: "4",
    difficulty: "Easy",
    mode: "cook-in",
  },
  {
    id: "r20",
    name: "Teriyaki Salmon Bowl",
    restaurant: "Home Kitchen",
    cuisine: "Japanese",
    description: "Glazed salmon, sushi rice, edamame, avocado, cucumber, sesame seeds",
    image: "https://images.unsplash.com/photo-1633862472152-e3873eb1b3ff?w=800&q=80",
    price: "$12",
    cookTime: "25 min",
    servings: "2",
    difficulty: "Easy",
    mode: "cook-in",
  },
  {
    id: "r21",
    name: "Greek Pork Souvlaki",
    restaurant: "Home Kitchen",
    cuisine: "Greek",
    description: "Lemon-oregano marinated pork skewers seared in a skillet, broiler or on the grill",
    image: "/assets/dishes/souvlaki-platter.jpg?v=c226ab4090",
    photoCredit: {
      author: "EntaXoyas",
      license: "CC BY-SA 3.0",
      licenseUrl: "https://creativecommons.org/licenses/by-sa/3.0",
      pageUrl: "https://commons.wikimedia.org/wiki/File:%CE%95%CE%BB%CE%BB%CE%B7%CE%BD%CE%B9%CE%BA%CF%8C_%CE%A3%CE%BF%CF%85%CE%B2%CE%BB%CE%AC%CE%BA%CE%B9_-_panoramio.jpg",
    },
    price: "$8",
    cookTime: "40 min",
    servings: "4",
    difficulty: "Easy",
    mode: "cook-in",
  },
  {
    id: "r22",
    name: "Greek Moussaka",
    restaurant: "Home Kitchen",
    cuisine: "Greek",
    description: "Layered roasted eggplant, potatoes, spiced beef or lamb sauce and golden béchamel",
    image: "/assets/dishes/moussaka.jpg?v=1932d63f9b",
    photoCredit: {
      author: "Robert Kindermann aka RobertK",
      license: "CC BY-SA 2.5",
      licenseUrl: "https://creativecommons.org/licenses/by-sa/2.5",
      pageUrl: "https://commons.wikimedia.org/wiki/File:MussakasMeMelitsanesKePatates01.JPG",
    },
    price: "$9",
    cookTime: "95 min",
    servings: "6",
    difficulty: "Medium",
    mode: "cook-in",
  },
  {
    id: "r23",
    name: "Turkish Lahmacun",
    restaurant: "Home Kitchen",
    cuisine: "Turkish",
    description: "Crisp spiced beef flatbreads baked hot and topped with parsley, tomato, onion and lemon",
    image: "/assets/dishes/lahmacun.jpg?v=5732961537",
    photoCredit: {
      author: "Rainer Zenz",
      license: "CC BY-SA 3.0",
      licenseUrl: "http://creativecommons.org/licenses/by-sa/3.0/",
      pageUrl: "https://commons.wikimedia.org/wiki/File:Lahmacun.jpg",
    },
    price: "$6",
    cookTime: "40 min",
    servings: "4",
    difficulty: "Medium",
    mode: "cook-in",
  },
  {
    id: "r24",
    name: "Palak Paneer",
    restaurant: "Home Kitchen",
    cuisine: "Indian",
    description: "Golden paneer cubes simmered in spiced creamed spinach with pea basmati rice",
    image: "/assets/dishes/palak-paneer.jpg?v=09a40ac460",
    photoCredit: {
      author: "Lopanayak",
      license: "CC BY-SA 4.0",
      licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0",
      pageUrl: "https://commons.wikimedia.org/wiki/File:Palakpaneer_Rayagada_Odisha_0009.jpg",
    },
    price: "$7",
    cookTime: "35 min",
    servings: "4",
    difficulty: "Easy",
    mode: "cook-in",
  },
  {
    id: "r25",
    name: "Lamb Biryani",
    restaurant: "Home Kitchen",
    cuisine: "Indian",
    description: "One-pot fragrant basmati rice layered with tender spiced lamb, crispy onion and yogurt",
    image: "/assets/dishes/lamb-biryani.jpg?v=e0ee09f3a2",
    photoCredit: {
      author: "Alpha",
      license: "CC BY-SA 2.0",
      licenseUrl: "https://creativecommons.org/licenses/by-sa/2.0",
      pageUrl: "https://commons.wikimedia.org/wiki/File:Lamb_Biryani_-_Biryani_House_AUD8.50_(3643374430).jpg",
    },
    price: "$11",
    cookTime: "90 min",
    servings: "4",
    difficulty: "Medium",
    mode: "cook-in",
  },
  {
    id: "r26",
    name: "Mapo Tofu",
    restaurant: "Home Kitchen",
    cuisine: "Chinese",
    description: "Silky tofu in savory chili-bean sauce with garlic, ginger, pork or mushrooms and rice",
    image: "/assets/dishes/mapo-tofu.jpg?v=1830f36d36",
    photoCredit: {
      author: "ZhengZhou",
      license: "CC BY-SA 4.0",
      licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0",
      pageUrl: "https://commons.wikimedia.org/wiki/File:Chen_Mapo_Tofu.jpg",
    },
    price: "$6",
    cookTime: "25 min",
    servings: "4",
    difficulty: "Easy",
    mode: "cook-in",
  },
  {
    id: "r27",
    name: "Kung Pao Chicken",
    restaurant: "Home Kitchen",
    cuisine: "Chinese",
    description: "Velvety chicken stir-fried with toasted peanuts, dried chilies, scallions and tangy glaze",
    image: "/assets/dishes/kung-pao-chicken.jpg?v=bacfbb61b1",
    photoCredit: {
      author: "Steven G. Johnson",
      license: "CC BY-SA 3.0",
      licenseUrl: "https://creativecommons.org/licenses/by-sa/3.0",
      pageUrl: "https://commons.wikimedia.org/wiki/File:Kung-pao-shanghai.jpg",
    },
    price: "$8",
    cookTime: "30 min",
    servings: "4",
    difficulty: "Easy",
    mode: "cook-in",
  },
  {
    id: "r28",
    name: "Dan Dan Noodles",
    restaurant: "Home Kitchen",
    cuisine: "Chinese",
    description: "Springy noodles in savory chili-sesame broth topped with crispy spiced pork and scallions",
    image: "/assets/dishes/dan-dan-noodles.jpg?v=560b322cdb",
    photoCredit: {
      author: "Steven G. Johnson",
      license: "CC BY-SA 3.0",
      licenseUrl: "https://creativecommons.org/licenses/by-sa/3.0",
      pageUrl: "https://commons.wikimedia.org/wiki/File:Dan-dan_noodles,_Shanghai.jpg",
    },
    price: "$7",
    cookTime: "25 min",
    servings: "4",
    difficulty: "Easy",
    mode: "cook-in",
  },
  {
    id: "r29",
    name: "Tom Yum Shrimp Soup",
    restaurant: "Home Kitchen",
    cuisine: "Thai",
    description: "Hot-and-sour broth with shrimp, mushrooms, lemongrass, chili paste, lime and fresh herbs",
    image: "/assets/dishes/tom-yum-soup.jpg?v=e45bb1d3a2",
    photoCredit: {
      author: "Takeaway",
      license: "CC BY-SA 3.0",
      licenseUrl: "https://creativecommons.org/licenses/by-sa/3.0",
      pageUrl: "https://commons.wikimedia.org/wiki/File:Tom_yam_kung_maenam.jpg",
    },
    price: "$9",
    cookTime: "30 min",
    servings: "4",
    difficulty: "Easy",
    mode: "cook-in",
  },
  {
    id: "r30",
    name: "Thai Massaman Curry",
    restaurant: "Home Kitchen",
    cuisine: "Thai",
    description: "Mild coconut-peanut curry simmered with chicken thighs, tender potatoes and jasmine rice",
    image: "/assets/dishes/massaman-curry.jpg?v=b583779845",
    photoCredit: {
      author: "Takeaway",
      license: "CC BY-SA 3.0",
      licenseUrl: "https://creativecommons.org/licenses/by-sa/3.0",
      pageUrl: "https://commons.wikimedia.org/wiki/File:Kaeng_matsaman_kai.JPG",
    },
    price: "$8",
    cookTime: "50 min",
    servings: "4",
    difficulty: "Easy",
    mode: "cook-in",
  },
  {
    id: "r31",
    name: "Chicken Katsu Curry",
    restaurant: "Home Kitchen",
    cuisine: "Japanese",
    description: "Crispy panko chicken over rice with rich Japanese curry, shredded carrot and spinach",
    image: "/assets/dishes/chicken-katsu-curry.jpg?v=184e23b99d",
    photoCredit: {
      author: "Andy Li",
      license: "CC0",
      licenseUrl: "http://creativecommons.org/publicdomain/zero/1.0/deed.en",
      pageUrl: "https://commons.wikimedia.org/wiki/File:Pumpkin_Katsu_Curry_and_Chicken_Katsu_Curry_-_Sunoso.jpg",
    },
    price: "$9",
    cookTime: "45 min",
    servings: "4",
    difficulty: "Medium",
    mode: "cook-in",
  },
  {
    id: "r32",
    name: "Kimchi Jjigae",
    restaurant: "Home Kitchen",
    cuisine: "Korean",
    description: "Bubbling one-pot kimchi, pork and tofu stew served with hot steamed rice",
    image: "/assets/dishes/kimchi-jjigae.jpg?v=50e04deea4",
    photoCredit: {
      author: "avlxyz",
      license: "CC BY-SA 2.0",
      licenseUrl: "https://creativecommons.org/licenses/by-sa/2.0",
      pageUrl: "https://commons.wikimedia.org/wiki/File:Korean.cuisine-Kimchi_jjigae-01.jpg",
    },
    price: "$7",
    cookTime: "35 min",
    servings: "4",
    difficulty: "Easy",
    mode: "cook-in",
  },
  {
    id: "r33",
    name: "Tteokbokki",
    restaurant: "Home Kitchen",
    cuisine: "Korean",
    description: "Chewy rice cakes glazed in spicy-sweet gochujang sauce with onions and sesame seeds",
    image: "/assets/dishes/tteokbokki.jpg?v=fa1a7cc074",
    photoCredit: {
      author: "Fumikas Sagisavas",
      license: "CC0",
      licenseUrl: "http://creativecommons.org/publicdomain/zero/1.0/deed.en",
      pageUrl: "https://commons.wikimedia.org/wiki/File:Korean_rice_cake_(tteokbokki).jpg",
    },
    price: "$5",
    cookTime: "25 min",
    servings: "3",
    difficulty: "Easy",
    mode: "cook-in",
  },
  {
    id: "r34",
    name: "Grilled Pork Bánh Mì",
    restaurant: "Home Kitchen",
    cuisine: "Vietnamese",
    description: "Caramelized pork, quick-pickled carrots, cucumber, cilantro and spicy mayo on baguette",
    image: "/assets/dishes/banh-mi.jpg?v=34ed7272bf",
    photoCredit: {
      author: "Nsaum75 at English Wikipedia",
      license: "CC BY-SA 3.0",
      licenseUrl: "https://creativecommons.org/licenses/by-sa/3.0",
      pageUrl: "https://commons.wikimedia.org/wiki/File:B%C3%A1nh_m%C3%AC_th%E1%BB%8Bt_n%C6%B0%E1%BB%9Bng.png",
    },
    price: "$8",
    cookTime: "40 min",
    servings: "4",
    difficulty: "Medium",
    mode: "cook-in",
  },
  {
    id: "r35",
    name: "Weeknight Coq au Vin",
    restaurant: "Home Kitchen",
    cuisine: "French",
    description: "Chicken thighs braised in red wine with mushrooms, pearl onions, garlic and rosemary",
    image: "/assets/dishes/coq-au-vin.jpg?v=fcd96a94f5",
    photoCredit: {
      author: "Beck",
      license: "CC BY 2.0",
      licenseUrl: "https://creativecommons.org/licenses/by/2.0",
      pageUrl: "https://commons.wikimedia.org/wiki/File:Gourmet_coq_au_vin.jpg",
    },
    price: "$11",
    cookTime: "70 min",
    servings: "4",
    difficulty: "Medium",
    mode: "cook-in",
  },
  {
    id: "r36",
    name: "French Onion Soup",
    restaurant: "Home Kitchen",
    cuisine: "French",
    description: "Sweet caramelized onions in rich broth topped with toasted baguette and broiled Gruyère",
    image: "/assets/dishes/french-onion-soup.jpg?v=2c94a37bdd",
    photoCredit: {
      author: "Daderot",
      license: "CC0",
      licenseUrl: "http://creativecommons.org/publicdomain/zero/1.0/deed.en",
      pageUrl: "https://commons.wikimedia.org/wiki/File:French_onion_soup_-_Boston,_MA.jpg",
    },
    price: "$7",
    cookTime: "65 min",
    servings: "4",
    difficulty: "Medium",
    mode: "cook-in",
  },
  {
    id: "r37",
    name: "Roasted Red Pepper Quiche",
    restaurant: "Home Kitchen",
    cuisine: "French",
    description: "Flaky store-bought crust baked with roasted red peppers, fresh herbs, cheese and custard",
    image: "/assets/dishes/quiche-lorraine.jpg?v=7fc600a725",
    photoCredit: {
      author: "Ghouston",
      license: "CC0",
      licenseUrl: "http://creativecommons.org/publicdomain/zero/1.0/deed.en",
      pageUrl: "https://commons.wikimedia.org/wiki/File:Quiche.jpg",
    },
    price: "$6",
    cookTime: "70 min",
    servings: "6",
    difficulty: "Easy",
    mode: "cook-in",
  },
  {
    id: "r38",
    name: "Red Chile Cheese Enchiladas",
    restaurant: "Home Kitchen",
    cuisine: "Mexican",
    description: "Corn tortillas rolled with spiced chicken and cheese, baked in red chile sauce",
    image: "/assets/dishes/enchiladas-suizas.jpg?v=b5543e8510",
    photoCredit: {
      author: "Jon Sullivan",
      license: "Public domain",
      pageUrl: "https://commons.wikimedia.org/wiki/File:Enchilada_Rice_Beans.jpg",
    },
    price: "$7",
    cookTime: "45 min",
    servings: "4",
    difficulty: "Easy",
    mode: "cook-in",
  },
  {
    id: "r39",
    name: "Skillet Mac and Cheese",
    restaurant: "Home Kitchen",
    cuisine: "American",
    description: "Extra-creamy sharp cheddar macaroni finished with toasted panko crumbs and scallions",
    image: "/assets/dishes/mac-and-cheese.jpg?v=11c1fe35ba",
    photoCredit: {
      author: "Texasfoodgawker",
      license: "CC BY-SA 4.0",
      licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0",
      pageUrl: "https://commons.wikimedia.org/wiki/File:Original_Mac_n_Cheese_.jpg",
    },
    price: "$6",
    cookTime: "30 min",
    servings: "4",
    difficulty: "Easy",
    mode: "cook-in",
  },
  {
    id: "r40",
    name: "Maryland Crab Cakes",
    restaurant: "Home Kitchen",
    cuisine: "Seafood",
    description: "Golden lump crab cakes with Old Bay and lemon, pan-seared or broiled on toasted buns",
    image: "/assets/dishes/crab-cakes.jpg?v=d62fb00c1d",
    photoCredit: {
      author: "Kathleen Conklin",
      license: "CC BY 2.0",
      licenseUrl: "https://creativecommons.org/licenses/by/2.0",
      pageUrl: "https://commons.wikimedia.org/wiki/File:A_Delicious_Crabcake_at_the_Middleton_Tavern.jpg",
    },
    price: "$14",
    cookTime: "30 min",
    servings: "4",
    difficulty: "Easy",
    mode: "cook-in",
  },
];

// The made-up restaurants for a sample room: breakfast dishes in breakfast
// rooms, everything else at lunch and dinner, like the real deck.
export function shuffleDishes(meal: Meal): Dish[] {
  return DISHES.filter((d) => !!d.breakfast === (meal === "breakfast")).sort(
    () => Math.random() - 0.5
  );
}

// Maximum number of built-in recipes dealt in a single Cook In session.
export const COOK_IN_DECK_SIZE = 20;

export function shuffleRecipes(recipes: readonly Dish[] = RECIPES): Dish[] {
  const deck = [...recipes];
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

/** Draw up to `size` random recipes from `recipes` without duplicates. */
export function drawRecipeDeck(
  recipes: readonly Dish[] = RECIPES,
  size = COOK_IN_DECK_SIZE
): Dish[] {
  return shuffleRecipes(recipes).slice(0, Math.max(0, size));
}
