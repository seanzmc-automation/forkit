import type { Dish } from "./food-data";

// Ingredients and method for each cook-in recipe in RECIPES (lib/food-data.ts),
// keyed by its id. Kept apart from the Dish so session messages and match
// push payloads stay small; the match screen looks the recipe up here.
// Written for this app. Quantities make the recipe's listed servings.
//
// Amounts that scale with servings are wrapped in braces: "{1½} cups
// ({300} ml) water". Sizes that don't (a 14 oz can, fillets of 6 oz each,
// a 3-inch piece) are left bare. ingredientText() renders an item for any
// number of servings.

export interface IngredientGroup {
  // Omitted when the recipe has one list.
  title?: string;
  items: string[];
}

export interface Recipe {
  ingredients: IngredientGroup[];
  steps: string[];
  tip?: string;
  personal?: boolean;
}

export function recipeFor(dish: Dish): Recipe | undefined {
  if (dish.mode !== "cook-in") return;
  if (!dish.notes) return RECIPE_DETAILS[dish.id];
  const { ingredients, steps } = dish.notes;
  return { ingredients: ingredients.length ? [{ items: ingredients }] : [], steps, personal: true };
}

export const RECIPE_DETAILS: Record<string, Recipe> = {
  r1: {
    ingredients: [
      {
        items: [
          "{1½} lb ({700} g) boneless, skinless chicken thighs",
          "Salt and black pepper",
          "{1} tsp dried Italian seasoning",
          "{1} tbsp olive oil",
          "{1} tbsp butter",
          "{5} cloves garlic, minced",
          "{½} cup sun-dried tomatoes in oil, drained and sliced",
          "{1} cup heavy cream",
          "{½} cup chicken broth",
          "{¾} cup grated parmesan",
          "{3} cups baby spinach",
          "Pinch of red pepper flakes (optional)",
        ],
      },
    ],
    steps: [
      "Pat the chicken dry and season both sides with salt, pepper and the Italian seasoning.",
      "Heat the oil in a large skillet over medium-high. Sear the chicken 5–6 minutes per side until golden and cooked through (165°F / 74°C). Move to a plate.",
      "Lower the heat to medium. Melt the butter, add the garlic and sun-dried tomatoes and cook 1 minute until fragrant.",
      "Pour in the broth and scrape up the browned bits, then stir in the cream and parmesan. Simmer 3–4 minutes until slightly thickened.",
      "Stir in the spinach until wilted. Taste and season with salt, pepper and red pepper flakes.",
      "Return the chicken and any juices to the pan, spoon the sauce over and simmer 2 minutes. Serve with pasta, rice or crusty bread.",
    ],
  },
  r2: {
    ingredients: [
      {
        title: "Broth",
        items: [
          "{1} tbsp sesame oil",
          "{4} cloves garlic, grated",
          "{1} tbsp grated fresh ginger",
          "{6} cups chicken broth",
          "{2} cups water",
          "{¼} cup white miso paste",
          "{2} tbsp soy sauce",
          "{1} tbsp mirin",
        ],
      },
      {
        title: "Bowls",
        items: [
          "{4} eggs",
          "{12} oz ({340} g) pork belly, thinly sliced, or store-bought chashu",
          "{1} tbsp soy sauce plus {1} tsp sugar, for the pork",
          "{4} portions fresh ramen noodles (about {1¼} lb / {560} g)",
          "{1} cup corn kernels",
          "{2} green onions, sliced",
          "{2} sheets nori, cut in strips",
        ],
      },
    ],
    steps: [
      "Bring a pot of water to a boil. Lower in the eggs and cook 6½ minutes, then move them to ice water. Peel once cool.",
      "In a large pot, warm the sesame oil over medium and cook the garlic and ginger 1 minute. Add the broth and water and bring to a simmer.",
      "Whisk the miso with a ladle of hot broth until smooth, then stir it back into the pot with the soy sauce and mirin. Keep it hot but don't let it boil.",
      "Sear the pork in a hot skillet 2–3 minutes per side until browned and cooked through. Add the soy sauce and sugar and toss until glazed.",
      "Cook the noodles according to the package, usually 2–3 minutes. Drain well.",
      "Divide the noodles among bowls and ladle the broth over. Top with the pork, a halved egg, corn, green onion and nori.",
    ],
    tip: "Soft-boiled eggs keep up to 4 days in the fridge, so make extra.",
  },
  r3: {
    ingredients: [
      {
        items: [
          "{2} salmon fillets (6 oz / 170 g each)",
          "{1} bunch asparagus, woody ends snapped off",
          "{1} cup cherry tomatoes",
          "{1} tbsp olive oil",
          "Salt and black pepper",
          "{2} tbsp butter, melted",
          "{2} cloves garlic, minced",
          "{1} lemon: zest, juice of half, other half sliced",
          "{2} tbsp chopped fresh dill",
        ],
      },
    ],
    steps: [
      "Heat the oven to 400°F (200°C) and line a sheet pan with foil or parchment.",
      "Toss the asparagus and tomatoes with the olive oil, salt and pepper and spread them on the pan, leaving room in the middle.",
      "Set the salmon in the middle and season it with salt and pepper.",
      "Mix the melted butter, garlic, lemon zest and lemon juice and spoon it over the salmon. Lay the lemon slices on top.",
      "Roast 12–15 minutes, until the salmon flakes easily (at least 125°F / 52°C for medium, 145°F / 63°C for well done).",
      "Scatter the dill over everything and serve straight from the pan.",
    ],
  },
  r4: {
    ingredients: [
      {
        title: "Marinade",
        items: [
          "{1½} lb ({700} g) boneless chicken thighs, cut in bite-size pieces",
          "{½} cup plain yogurt",
          "{1} tbsp lemon juice",
          "{2} tsp garam masala",
          "{1} tsp ground cumin",
          "{1} tsp paprika",
          "{1} tsp salt",
        ],
      },
      {
        title: "Sauce",
        items: [
          "{2} tbsp butter or ghee",
          "{1} onion, finely chopped",
          "{4} cloves garlic, minced",
          "{1} tbsp grated fresh ginger",
          "{2} tsp garam masala",
          "{1} tsp ground cumin",
          "{1} tsp ground turmeric",
          "{½} tsp chili powder",
          "{1} can (14 oz / 400 g) crushed tomatoes",
          "{¾} cup heavy cream",
          "Salt to taste",
          "Fresh cilantro, to serve",
        ],
      },
      {
        title: "To serve",
        items: ["{1½} cups basmati rice", "{4} naan breads"],
      },
    ],
    steps: [
      "Mix the chicken with all the marinade ingredients and leave it 15 minutes (or overnight in the fridge).",
      "Rinse the rice and cook it according to the package while you make the curry.",
      "Heat a large skillet over high. Cook the chicken in batches, 3–4 minutes a side, until charred in spots. It finishes cooking in the sauce. Set aside.",
      "Lower the heat to medium and melt the butter. Cook the onion 6–8 minutes until soft and golden, then add the garlic, ginger and spices and stir 1 minute.",
      "Add the tomatoes and simmer 10 minutes, stirring now and then, until thick.",
      "Stir in the cream, add the chicken and simmer 8–10 minutes until it's cooked through (165°F / 74°C). Season with salt.",
      "Warm the naan in the oven or a dry pan. Serve the curry over rice, topped with cilantro.",
    ],
  },
  r5: {
    ingredients: [
      {
        items: [
          "{1} lb ({450} g) spaghetti",
          "{6} oz ({170} g) guanciale or pancetta, cut in small strips",
          "{4} egg yolks plus {2} whole eggs",
          "{1} cup finely grated pecorino romano, plus more to serve",
          "{2} tsp freshly cracked black pepper",
          "Salt, for the pasta water",
        ],
      },
    ],
    steps: [
      "Bring a large pot of water to a boil and salt it lightly (the cheese and guanciale are salty).",
      "Whisk the yolks, whole eggs, pecorino and most of the pepper in a bowl into a thick paste.",
      "Cook the guanciale in a large cold skillet over medium heat 8–10 minutes, until crisp and the fat has rendered. Turn off the heat.",
      "Cook the spaghetti until al dente. Save 1 cup of the pasta water before draining.",
      "Tip the hot pasta into the skillet with the guanciale and toss to coat in the fat. Let it sit off the heat for 30 seconds.",
      "Whisk 2–3 tbsp of pasta water into the egg mixture, pour it over the pasta and toss fast, adding splashes of water until the sauce is glossy and creamy. Keep it off the heat so the eggs don't scramble.",
      "Serve right away with more pecorino and the rest of the pepper.",
    ],
  },
  r6: {
    ingredients: [
      {
        title: "Beef",
        items: [
          "{1} lb ({450} g) flank steak, thinly sliced against the grain",
          "{1} tbsp soy sauce",
          "{1} tbsp cornstarch",
        ],
      },
      {
        title: "Sauce",
        items: [
          "{3} tbsp soy sauce",
          "{1} tbsp oyster sauce",
          "{1} tbsp brown sugar",
          "{1} tbsp rice vinegar",
          "{1} tbsp grated fresh ginger",
          "{2} cloves garlic, minced",
          "{1} tsp cornstarch",
          "{¼} cup water",
        ],
      },
      {
        title: "Stir-fry",
        items: [
          "{2} tbsp neutral oil",
          "{2} cups broccoli florets",
          "{1} red bell pepper, sliced",
          "{1} green bell pepper, sliced",
          "{2} green onions, cut in 2-inch pieces",
          "{1} cup jasmine rice",
        ],
      },
    ],
    steps: [
      "Rinse the rice and cook it according to the package.",
      "Toss the beef with the soy sauce and cornstarch. Whisk all the sauce ingredients in a small bowl.",
      "Heat 1 tbsp oil in a wok or large skillet over high until shimmering. Sear the beef in one layer, 1–2 minutes a side, then move it to a plate.",
      "Add the rest of the oil and the broccoli with 2 tbsp water. Stir-fry 3 minutes, then add the peppers and cook 2 minutes more until crisp-tender.",
      "Return the beef, add the green onions, stir the sauce and pour it in. Toss 1 minute until glossy and thick.",
      "Serve over the rice.",
    ],
  },
  r7: {
    ingredients: [
      {
        title: "Dough (2 pizzas)",
        items: [
          "{3¼} cups ({400} g) bread flour or 00 flour",
          "{1¼} cups ({300} ml) warm water",
          "{2¼} tsp ({1} packet) instant yeast",
          "{1½} tsp salt",
          "{1} tbsp olive oil",
        ],
      },
      {
        title: "Toppings",
        items: [
          "{1} can (14 oz / 400 g) San Marzano tomatoes",
          "{1} clove garlic, grated",
          "{½} tsp salt",
          "{8} oz ({225} g) fresh mozzarella, torn and patted dry",
          "Fresh basil leaves",
          "Extra-virgin olive oil, to drizzle",
        ],
      },
    ],
    steps: [
      "Put a pizza stone, steel or upside-down baking sheet in the oven and heat it as hot as it goes, 500–550°F (260–290°C), for at least 30 minutes.",
      "Mix the flour, yeast and salt, then add the water and oil. Knead 5 minutes until smooth. Cover and rest while the oven heats (about 30 minutes).",
      "Crush the tomatoes by hand with the garlic and salt. Don't cook the sauce.",
      "Halve the dough. On a floured surface, press each half from the middle out into a 12-inch round, leaving a thicker edge.",
      "Move one round to floured parchment. Spread on a thin layer of sauce and scatter half the mozzarella.",
      "Slide it (parchment and all) onto the hot stone and bake 7–10 minutes until the crust is blistered and the cheese bubbles. Repeat with the second pizza.",
      "Top with basil and a drizzle of olive oil and slice.",
    ],
    tip: "Short on time? Store-bought pizza dough works; let it come to room temperature first.",
  },
  r8: {
    ingredients: [
      {
        items: [
          "{1½} cups jasmine rice",
          "{1} tbsp neutral oil",
          "{3}–{4} tbsp green curry paste",
          "{2} cans (13.5 oz / 400 ml each) coconut milk",
          "{1½} lb ({700} g) boneless chicken thighs, thinly sliced",
          "{1} can (8 oz) bamboo shoots, drained",
          "{1} red bell pepper, sliced",
          "{2} tbsp fish sauce",
          "{1} tbsp brown or palm sugar",
          "{1} cup Thai basil leaves (or regular basil)",
          "{1} lime, cut in wedges",
        ],
      },
    ],
    steps: [
      "Rinse the rice and cook it according to the package.",
      "Heat the oil in a large pot over medium. Fry the curry paste 1 minute, stirring, until fragrant.",
      "Pour in the thick cream from the top of one can of coconut milk and simmer 2 minutes, until the oil starts to separate.",
      "Add the chicken and stir to coat, then add the rest of the coconut milk. Simmer 8–10 minutes until the chicken is cooked through.",
      "Stir in the bamboo shoots, bell pepper, fish sauce and sugar and simmer 3 minutes more.",
      "Taste: add fish sauce for salt, sugar for sweetness or more paste for heat. Stir in the basil off the heat.",
      "Serve over rice with lime wedges.",
    ],
  },
  r9: {
    ingredients: [
      {
        title: "Special sauce",
        items: [
          "{½} cup mayonnaise",
          "{2} tbsp ketchup",
          "{1} tbsp yellow mustard",
          "{2} tbsp finely chopped pickles plus {1} tsp pickle juice",
        ],
      },
      {
        title: "Burgers",
        items: [
          "{1½} lb ({700} g) ground beef, 80/20",
          "Salt and black pepper",
          "{8} slices American cheese",
          "{4} brioche buns, split",
          "{1} tbsp butter, softened",
          "Pickle chips",
          "{½} onion, very thinly sliced (optional)",
        ],
      },
    ],
    steps: [
      "Stir the sauce ingredients together and refrigerate.",
      "Divide the beef into 8 loose balls (3 oz each). Don't pack them tight. Keep them cold until cooking.",
      "Butter the cut sides of the buns and toast them in a large cast-iron skillet over medium until golden. Set aside.",
      "Turn the heat to high and wait until the pan is smoking hot. Add 2–3 balls with space between them and smash each flat with a sturdy spatula. Season with salt and pepper.",
      "Cook 2 minutes without moving, until a deep brown crust forms. Scrape under each patty, flip, add a slice of cheese and cook 1 minute more, until cooked through.",
      "Stack two patties per bun with sauce, pickles and onion. Repeat with the rest of the beef.",
    ],
  },
  r10: {
    ingredients: [
      {
        items: [
          "{12} oz ({340} g) linguine",
          "{1} lb ({450} g) large shrimp, peeled and deveined",
          "Salt and black pepper",
          "{2} tbsp olive oil",
          "{4} tbsp butter, divided",
          "{5} cloves garlic, thinly sliced",
          "{½} tsp red pepper flakes",
          "{½} cup dry white wine (or chicken broth)",
          "{1} lemon: zest and juice",
          "{¼} cup chopped fresh parsley",
        ],
      },
    ],
    steps: [
      "Cook the linguine in salted boiling water until al dente. Save ½ cup of the pasta water before draining.",
      "Pat the shrimp dry and season with salt and pepper.",
      "Heat the oil and 1 tbsp butter in a large skillet over medium-high. Cook the shrimp 1–2 minutes a side until just pink, then move to a plate.",
      "Lower the heat to medium. Add 1 tbsp butter, the garlic and pepper flakes and cook 1 minute without browning.",
      "Pour in the wine and simmer 2 minutes until reduced by half. Stir in the remaining butter, the lemon zest and juice.",
      "Add the linguine, shrimp and a splash of pasta water and toss until glossy. Finish with parsley and season to taste.",
    ],
  },
  r11: {
    ingredients: [
      {
        title: "Sauce",
        items: [
          "{2} tbsp gochujang",
          "{1} tbsp sesame oil",
          "{1} tbsp water",
          "{1} tsp sugar",
          "{1} tsp rice vinegar",
          "{1} tsp toasted sesame seeds",
        ],
      },
      {
        title: "Quick-pickled radish",
        items: [
          "{1} cup daikon radish, cut in matchsticks",
          "{¼} cup rice vinegar",
          "{1} tbsp sugar",
          "{½} tsp salt",
        ],
      },
      {
        title: "Bowls",
        items: [
          "{1} cup short-grain rice",
          "{2} tbsp neutral oil, divided",
          "{1} carrot, cut in matchsticks",
          "{1} zucchini, cut in matchsticks",
          "{4} oz ({115} g) shiitake mushrooms, sliced",
          "{3} cups spinach",
          "{1} cup bean sprouts",
          "{2} cloves garlic, minced",
          "Soy sauce and sesame oil, for the vegetables",
          "{2} eggs",
        ],
      },
    ],
    steps: [
      "Rinse the rice and cook it according to the package.",
      "Mix the radish with the vinegar, sugar and salt and set aside. Stir the sauce ingredients together.",
      "Heat 1 tbsp oil in a skillet over medium-high. Cook each vegetable separately, 1–3 minutes, with a pinch of garlic and a few drops of soy sauce: carrot, zucchini, mushrooms, then spinach and sprouts. Set each aside.",
      "Toss the cooked vegetables with a few drops of sesame oil.",
      "Add the remaining oil to the pan and fry the eggs sunny side up until the whites are set.",
      "Divide the rice between bowls, arrange the vegetables and drained radish around the top and finish with an egg. Mix in the sauce at the table.",
    ],
  },
  r12: {
    ingredients: [
      {
        title: "Chicken",
        items: [
          "{1½} lb ({700} g) boneless chicken breasts or thighs, sliced in strips",
          "{2} tbsp olive oil",
          "{1} lime, juiced",
          "{2} tsp chili powder",
          "{1} tsp ground cumin",
          "{1} tsp smoked paprika",
          "{½} tsp garlic powder",
          "{1} tsp salt",
        ],
      },
      {
        title: "Vegetables and to serve",
        items: [
          "{1} tbsp oil",
          "{3} bell peppers, mixed colors, sliced",
          "{1} large onion, sliced",
          "{8}–{12} flour tortillas",
          "Guacamole",
          "Sour cream",
          "Salsa, cilantro and lime wedges",
        ],
      },
    ],
    steps: [
      "Toss the chicken with the oil, lime juice, spices and salt. Leave 10 minutes.",
      "Heat a large cast-iron skillet over high. Cook the chicken in one layer, 5–6 minutes, turning, until charred and cooked through (165°F / 74°C). Move to a plate.",
      "Add the oil, peppers and onion and cook 5–7 minutes, stirring now and then, until soft with charred edges.",
      "Return the chicken to the pan and toss.",
      "Warm the tortillas in a dry pan or wrapped in foil in the oven.",
      "Bring the skillet to the table with the tortillas, guacamole, sour cream and toppings.",
    ],
  },
  r13: {
    ingredients: [
      {
        items: [
          "{6} cups chicken or vegetable broth",
          "{3} tbsp butter, divided",
          "{1} tbsp olive oil",
          "{1} lb ({450} g) mixed mushrooms (cremini, shiitake, oyster), sliced",
          "Salt and black pepper",
          "{1} shallot or small onion, finely chopped",
          "{2} cloves garlic, minced",
          "{1½} cups arborio rice",
          "{½} cup dry white wine",
          "{1} tsp fresh thyme leaves",
          "{¾} cup grated parmesan",
        ],
      },
    ],
    steps: [
      "Warm the broth in a saucepan and keep it at a bare simmer.",
      "In a wide pan over medium-high, heat the oil and 1 tbsp butter. Cook the mushrooms 6–8 minutes until browned, season with salt and pepper and set aside.",
      "Melt 1 tbsp butter in the same pan over medium. Cook the shallot 3 minutes, add the garlic and rice and stir 2 minutes until the grains look translucent at the edges.",
      "Pour in the wine and stir until absorbed.",
      "Add the hot broth a ladle at a time, stirring often and waiting until each is mostly absorbed before adding the next. After 18–20 minutes the rice should be creamy and tender with a little bite.",
      "Off the heat, stir in the mushrooms, thyme, parmesan and last tbsp of butter. Season, cover for 2 minutes and serve.",
    ],
  },
  r14: {
    ingredients: [
      {
        title: "Pickled onion and lime crema",
        items: [
          "{1} red onion, thinly sliced",
          "{½} cup lime juice or vinegar, {1} tsp sugar, {½} tsp salt",
          "{½} cup sour cream",
          "{1} lime: zest and juice",
        ],
      },
      {
        title: "Chipotle slaw",
        items: [
          "{3} cups shredded cabbage",
          "{¼} cup mayonnaise",
          "{1}–{2} chipotle peppers in adobo, chopped, plus {1} tsp adobo sauce",
          "{1} tbsp lime juice",
        ],
      },
      {
        title: "Beer-battered cod",
        items: [
          "{1½} lb ({700} g) cod, cut in finger-size strips",
          "{1} cup flour, plus {¼} cup for dredging",
          "{1} tsp baking powder",
          "{1} tsp salt",
          "{1} cup cold light beer (or sparkling water)",
          "Neutral oil, for frying",
          "{12} corn tortillas",
          "Cilantro, to serve",
        ],
      },
    ],
    steps: [
      "Mix the onion with the lime juice, sugar and salt and leave it to pickle. Stir together the crema. Toss the slaw ingredients.",
      "Heat 2 inches of oil in a heavy pot to 375°F (190°C).",
      "Whisk the 1 cup flour, baking powder and salt, then whisk in the beer until just smooth.",
      "Pat the fish dry, dredge it in the extra flour, then dip it in the batter and let the excess drip off.",
      "Fry in batches 3–4 minutes, turning once, until golden and cooked through. Drain on a rack and sprinkle with salt.",
      "Warm the tortillas in a dry pan. Fill each with slaw and fish and top with crema, pickled onion and cilantro.",
    ],
    tip: "Not up for frying? Season the cod with chili powder and salt and pan-sear it 3 minutes a side instead.",
  },
  r15: {
    ingredients: [
      {
        items: [
          "{2} large chicken breasts, halved horizontally into {4} cutlets",
          "Salt and black pepper",
          "{½} cup flour",
          "{2} eggs, beaten",
          "{1} cup panko breadcrumbs",
          "{½} cup grated parmesan",
          "{1} tsp dried Italian seasoning",
          "Olive oil, for frying",
          "{2} cups marinara sauce",
          "{1½} cups shredded mozzarella",
          "{12} oz ({340} g) spaghetti",
          "Fresh basil, to serve",
        ],
      },
    ],
    steps: [
      "Heat the oven to 425°F (220°C). Start a pot of salted water for the spaghetti.",
      "Pound the cutlets to an even ½ inch thick and season with salt and pepper.",
      "Set up three plates: flour; eggs; panko mixed with parmesan and Italian seasoning. Coat each cutlet in flour, then egg, then the crumbs, pressing to stick.",
      "Heat ¼ inch of oil in a large skillet over medium-high. Fry the cutlets 2–3 minutes a side until golden. Move to a baking sheet.",
      "Spoon a little marinara over each cutlet and top with mozzarella. Bake 10 minutes until the cheese bubbles and the chicken is cooked through (165°F / 74°C).",
      "Meanwhile cook the spaghetti, drain and toss with the remaining marinara, warmed.",
      "Serve the chicken over the spaghetti with torn basil.",
    ],
  },
  r16: {
    ingredients: [
      {
        title: "Broth",
        items: [
          "{1} large onion, halved",
          "3-inch piece fresh ginger, halved lengthwise",
          "{3} star anise",
          "{1} cinnamon stick",
          "{4} whole cloves",
          "{1} tsp coriander seeds",
          "{8} cups beef broth",
          "{2} cups water",
          "{3} tbsp fish sauce",
          "{1} tbsp sugar",
        ],
      },
      {
        title: "Bowls",
        items: [
          "{14} oz ({400} g) dried flat rice noodles",
          "{12} oz ({340} g) beef eye of round or sirloin, partly frozen and sliced paper-thin",
          "{2} cups bean sprouts",
          "Fresh Thai basil, cilantro and mint",
          "{2} limes, cut in wedges",
          "{1} jalapeño, sliced",
          "Hoisin and sriracha, to serve",
        ],
      },
    ],
    steps: [
      "Char the onion and ginger, cut side down, in a dry pot over high heat, or directly over a gas flame, until blackened in spots, about 5 minutes.",
      "Add the star anise, cinnamon, cloves and coriander and toast 1 minute, until fragrant.",
      "Pour in the broth and water, bring to a boil, then simmer gently, partly covered, for 40 minutes.",
      "Meanwhile soak the noodles in hot water for 20–30 minutes until pliable, then cook them in boiling water 30–60 seconds until tender. Drain.",
      "Strain the broth and stir in the fish sauce and sugar. Taste and adjust, then bring it back to a rolling boil.",
      "Divide the noodles among bowls, lay the raw beef on top and ladle the boiling broth straight over the beef so it cooks.",
      "Serve with the sprouts, herbs, lime, jalapeño, hoisin and sriracha for everyone to add.",
    ],
    tip: "The broth must be at a full boil when it hits the beef. If anyone prefers it cooked more, dip their slices in the pot for 30 seconds first.",
  },
  r17: {
    ingredients: [
      {
        items: [
          "{2} tbsp olive oil",
          "{1} onion, chopped",
          "{1} red bell pepper, chopped",
          "{3} cloves garlic, minced",
          "{1} tsp ground cumin",
          "{1} tsp smoked paprika",
          "{¼} tsp chili flakes or cayenne",
          "{1} can (28 oz / 800 g) crushed tomatoes",
          "Salt and black pepper",
          "{6} eggs",
          "{½} cup crumbled feta",
          "Chopped parsley or cilantro",
          "Crusty sourdough bread, to serve",
        ],
      },
    ],
    steps: [
      "Heat the oil in a large skillet over medium. Cook the onion and pepper 6–8 minutes until soft.",
      "Add the garlic and spices and stir 1 minute.",
      "Pour in the tomatoes, season with salt and pepper and simmer 10 minutes until slightly thickened.",
      "Make 6 wells in the sauce with a spoon and crack an egg into each.",
      "Cover and cook on low 5–8 minutes, until the whites are set and the yolks still soft.",
      "Scatter the feta and herbs over and serve from the pan with toasted sourdough.",
    ],
  },
  r18: {
    ingredients: [
      {
        title: "Bulgogi",
        items: [
          "{1} lb ({450} g) ribeye or sirloin, partly frozen and sliced very thin",
          "{¼} cup soy sauce",
          "{2} tbsp brown sugar",
          "{1} tbsp sesame oil",
          "{½} Asian pear or {1} small apple, grated",
          "{4} cloves garlic, minced",
          "{1} tsp grated fresh ginger",
          "{2} green onions, sliced",
          "{1} tbsp neutral oil",
        ],
      },
      {
        title: "Sesame spinach",
        items: [
          "{1} bunch spinach",
          "{1} tsp sesame oil",
          "{1} tsp soy sauce",
          "{1} tsp toasted sesame seeds",
        ],
      },
      {
        title: "Quick pickles and to serve",
        items: [
          "{1} cucumber and {1} carrot, thinly sliced",
          "{¼} cup rice vinegar, {1} tbsp sugar, {½} tsp salt",
          "{1½} cups short-grain rice",
          "{1} cup kimchi",
        ],
      },
    ],
    steps: [
      "Mix the soy sauce, sugar, sesame oil, pear, garlic, ginger and half the green onions. Toss with the beef and leave 15 minutes.",
      "Rinse the rice and cook it according to the package.",
      "Mix the cucumber and carrot with the vinegar, sugar and salt and set aside.",
      "Blanch the spinach in boiling water 30 seconds, rinse under cold water and squeeze dry. Toss with sesame oil, soy sauce and sesame seeds.",
      "Heat the oil in a large skillet over high. Cook the beef in batches in one layer, 1–2 minutes a side, until caramelized.",
      "Fill bowls with rice and top with the beef, spinach, drained pickles and kimchi. Finish with the rest of the green onions.",
    ],
  },
  r19: {
    ingredients: [
      {
        title: "Chicken and pasta",
        items: [
          "{2} chicken breasts",
          "{1} tbsp olive oil",
          "Salt, black pepper and {½} tsp garlic powder",
          "{1} lb ({450} g) fettuccine",
          "{2} cups broccoli florets",
        ],
      },
      {
        title: "Alfredo sauce",
        items: [
          "{4} tbsp butter",
          "{3} cloves garlic, minced",
          "{1½} cups heavy cream",
          "{1½} cups finely grated parmesan",
          "Pinch of nutmeg",
        ],
      },
      {
        title: "Garlic bread",
        items: [
          "{1} baguette, halved lengthwise",
          "{4} tbsp butter, softened, mixed with {2} cloves grated garlic and chopped parsley",
        ],
      },
    ],
    steps: [
      "Heat the oven to 400°F (200°C) and start a large pot of salted water.",
      "Season the chicken with salt, pepper and garlic powder. Cook it in the oil in a skillet or grill pan over medium-high, 6–7 minutes a side, until cooked through (165°F / 74°C). Rest 5 minutes, then slice.",
      "Spread the garlic butter on the baguette and bake 8–10 minutes until golden.",
      "Cook the fettuccine. Add the broccoli for the last 3 minutes. Save 1 cup of pasta water and drain.",
      "Meanwhile melt the butter in a wide pan over medium, add the garlic for 1 minute, then the cream. Simmer 3–4 minutes. Off the heat, stir in the parmesan a handful at a time with the nutmeg.",
      "Toss the pasta and broccoli in the sauce, loosening with pasta water as needed. Top with the chicken and serve with the garlic bread.",
    ],
  },
  r20: {
    ingredients: [
      {
        title: "Salmon and teriyaki",
        items: [
          "{2} salmon fillets (6 oz / 170 g each), skin removed, cut in cubes",
          "{¼} cup soy sauce",
          "{2} tbsp mirin",
          "{1} tbsp honey or brown sugar",
          "{1} tsp grated fresh ginger",
          "{1} tsp cornstarch mixed with {1} tbsp water",
          "{1} tbsp neutral oil",
        ],
      },
      {
        title: "Bowls",
        items: [
          "{1} cup sushi rice",
          "{1} tbsp rice vinegar, {1} tsp sugar, {¼} tsp salt",
          "{1} cup shelled edamame, thawed",
          "{1} avocado, sliced",
          "{½} cucumber, sliced",
          "Toasted sesame seeds and sliced green onion",
        ],
      },
    ],
    steps: [
      "Rinse the rice until the water runs clear and cook it according to the package. Stir in the vinegar, sugar and salt while it's hot.",
      "Whisk the soy sauce, mirin, honey and ginger in a small bowl.",
      "Heat the oil in a nonstick skillet over medium-high. Sear the salmon 2 minutes a side until browned.",
      "Pour in the sauce and simmer 1 minute, then stir in the cornstarch mixture and cook until thick and glossy, turning the salmon to coat.",
      "Fill bowls with rice and top with the salmon, edamame, avocado and cucumber. Spoon over any extra sauce and sprinkle with sesame seeds and green onion.",
    ],
  },
  r21: {
    ingredients: [
      {
        title: "Marinade and pork",
        items: [
          "{1½} lb ({700} g) pork shoulder or tenderloin, cut in 1½-inch cubes",
          "{3} tbsp olive oil",
          "{1} lemon: zest and juice",
          "{4} cloves garlic, minced",
          "{2} tsp dried oregano",
          "{1} tsp salt",
          "{½} tsp black pepper",
          "{8} wooden or metal skewers",
        ],
      },
      {
        title: "To serve",
        items: [
          "{4} pita flatbreads",
          "Tzatziki, sliced tomato and red onion",
          "Lemon wedges",
        ],
      },
    ],
    steps: [
      "If using wooden skewers, soak them in water 20 minutes so they don't scorch.",
      "Whisk the olive oil, lemon zest and juice, garlic, oregano, salt and pepper. Toss with the pork and marinate 15–20 minutes on the counter while everything else is prepped.",
      "Thread the pork onto the skewers without packing the pieces too tightly.",
      "Heat a large skillet or cast-iron pan over medium-high and sear the skewers 3–4 minutes per side until browned and cooked through (145°F / 63°C). Or broil 6 inches from the heat for 8–10 minutes, turning once.",
      "Warm the pitas in a dry skillet or wrapped in a damp towel in the microwave for 20 seconds. Serve with tzatziki, tomato, onion and lemon.",
    ],
    tip: "Grilling outside? Cook over medium-high direct heat 8–10 minutes, turning often, for smoky edges.",
  },
  r22: {
    ingredients: [
      {
        title: "Eggplant and potato",
        items: [
          "{2} medium eggplants, sliced ½ inch thick",
          "{1½} lb ({700} g) russet or Yukon gold potatoes, sliced ¼ inch thick",
          "{3} tbsp olive oil",
          "Salt and black pepper",
        ],
      },
      {
        title: "Meat sauce",
        items: [
          "{1} tbsp olive oil",
          "{1} onion, finely chopped",
          "{3} cloves garlic, minced",
          "{1½} lb ({700} g) ground beef or lamb",
          "{1} tsp dried oregano",
          "{½} tsp ground cinnamon",
          "{1} can (14 oz / 400 g) crushed tomatoes",
          "{1} tbsp tomato paste",
        ],
      },
      {
        title: "Béchamel topping",
        items: [
          "{4} tbsp butter",
          "{¼} cup all-purpose flour",
          "{2½} cups milk, warmed",
          "{½} cup grated parmesan",
          "{2} egg yolks",
          "Pinch of nutmeg",
        ],
      },
    ],
    steps: [
      "Heat the oven to 400°F (200°C). Toss the eggplant and potato slices with 3 tbsp olive oil, salt and pepper on two sheet pans. Roast 25 minutes until tender and lightly golden.",
      "Meanwhile cook the onion in 1 tbsp oil in a large skillet over medium 5 minutes. Add the garlic, meat, oregano and cinnamon; cook 6–8 minutes until browned. Stir in the tomatoes, tomato paste, salt and pepper and simmer 10 minutes.",
      "In a saucepan over medium, melt the butter and whisk in the flour for 1 minute. Slowly whisk in the warm milk and cook 4–5 minutes until thick. Remove from heat and whisk in parmesan, nutmeg, salt and pepper, then the egg yolks.",
      "Spread the potatoes in a 9×13-inch baking dish, then the meat sauce, then the eggplant. Pour the béchamel evenly over the top.",
      "Bake 30–35 minutes until puffed and deeply golden. Rest 10–15 minutes before slicing.",
    ],
    tip: "Short on oven space? Microwave the sliced potatoes covered 5–6 minutes until just tender, then roast only the eggplant.",
  },
  r23: {
    ingredients: [
      {
        title: "Flatbreads",
        items: [
          "{4} large thin flatbreads, lavash or flour tortillas",
        ],
      },
      {
        title: "Spiced topping",
        items: [
          "{1} lb ({450} g) ground beef or lamb",
          "{1} small onion, finely grated or minced",
          "{1} red bell pepper, finely chopped",
          "{2} tomatoes, grated or finely diced",
          "{2} tbsp tomato paste",
          "{3} cloves garlic, minced",
          "{½} cup chopped fresh parsley",
          "{1½} tsp paprika",
          "{1} tsp ground cumin",
          "{½} tsp red pepper flakes",
          "{1} tsp salt",
        ],
      },
      {
        title: "To serve",
        items: [
          "Extra parsley, sliced red onion, chopped tomato and lemon wedges",
        ],
      },
    ],
    steps: [
      "Heat the oven to 475°F (245°C) with a large baking sheet inside (or a pizza stone if you have one).",
      "Mix the meat, onion, bell pepper, tomatoes, tomato paste, garlic, parsley, spices and salt into a smooth, spreadable paste.",
      "Press a very thin layer of the meat mixture all the way to the edges of each flatbread.",
      "Transfer to the hot baking sheet (in batches) and bake 7–9 minutes until the meat is cooked through and the edges turn crisp.",
      "Top with parsley, red onion, tomato and a squeeze of lemon. Fold or roll up and eat right away.",
    ],
    tip: "No oven heat needed: cook each flatbread in a covered cast-iron skillet over medium 4–5 minutes until crisp underneath and cooked on top.",
  },
  r24: {
    ingredients: [
      {
        title: "Palak paneer",
        items: [
          "{1} lb ({450} g) baby spinach, finely chopped",
          "{12} oz ({340} g) paneer, cut in 1-inch cubes",
          "{2} tbsp ghee, butter or neutral oil",
          "{1} tsp cumin seeds",
          "{1} onion, finely chopped",
          "{4} cloves garlic, minced",
          "{1} tbsp grated fresh ginger",
          "{1} tomato, finely chopped",
          "{1} tsp garam masala",
          "{½} tsp ground turmeric",
          "{½} tsp chili powder (optional)",
          "{½} cup water or broth",
          "{⅓} cup heavy cream or plain yogurt",
          "Salt to taste",
        ],
      },
      {
        title: "Pea rice",
        items: [
          "{1½} cups basmati rice",
          "{¾} cup frozen green peas",
        ],
      },
    ],
    steps: [
      "Rinse the rice and cook according to the package, stirring the peas in during the last 5 minutes.",
      "Warm 1 tbsp ghee in a large skillet over medium-high. Sear the paneer cubes 2–3 minutes until golden on a couple of sides, then move to a plate.",
      "Lower heat to medium and add the rest of the ghee and cumin seeds for 30 seconds. Cook the onion 6 minutes until soft, then add the garlic, ginger and tomato for 3 minutes.",
      "Stir in the garam masala, turmeric, chili powder and salt. Add the chopped spinach and water; simmer 5 minutes until very soft.",
      "Mash lightly with a potato masher or fork for a rustic sauce (or blend briefly if you have an immersion blender). Stir in the cream and paneer and simmer 3 minutes.",
      "Serve hot with the pea rice.",
    ],
    tip: "Frozen chopped spinach (16 oz, thawed in the microwave and squeezed dry) skips chopping completely.",
  },
  r25: {
    ingredients: [
      {
        title: "Lamb and marinade",
        items: [
          "{1½} lb ({700} g) boneless lamb shoulder or leg, cut in 1½-inch chunks",
          "{½} cup plain yogurt",
          "{1} tbsp grated fresh ginger",
          "{4} cloves garlic, minced",
          "{2} tsp garam masala",
          "{1} tsp ground cumin",
          "{½} tsp ground turmeric",
          "{1} tsp salt",
        ],
      },
      {
        title: "Rice and pot",
        items: [
          "{2} cups basmati rice, rinsed and soaked 15 minutes",
          "{3} tbsp ghee or neutral oil",
          "{2} onions, thinly sliced",
          "{1} cinnamon stick and {4} cardamom pods (optional)",
          "{2½} cups water or broth",
          "Pinch of saffron soaked in {3} tbsp warm milk (or {¼} tsp turmeric in warm milk)",
          "Fresh cilantro and mint, to serve",
        ],
      },
    ],
    steps: [
      "Toss the lamb with the yogurt, ginger, garlic, spices and salt. Let it sit 15 minutes while you slice the onions and soak the rice.",
      "Heat the ghee in a heavy pot over medium-high. Cook the onions 10–12 minutes until deep golden brown; set half aside.",
      "Add the whole spices (if using) and lamb to the pot. Brown 5 minutes, then pour in ½ cup water, cover and simmer gently 25 minutes until tender.",
      "Drain the rice and scatter it evenly over the lamb. Pour in the remaining 2 cups water, half the crispy onions and the saffron milk. Bring to a simmer, cover tightly and cook on the lowest heat 15 minutes.",
      "Turn off the heat and let rest covered 10 minutes. Fluff gently, top with the remaining crispy onions and herbs, and serve.",
    ],
    tip: "A cast-iron Dutch oven holds even steam best; if using a thin pot, slip a baking sheet underneath on low heat so the bottom doesn't scorch.",
  },
  r26: {
    ingredients: [
      {
        items: [
          "{14} oz ({400} g) soft or silken tofu, cut in ¾-inch cubes",
          "{8} oz ({225} g) ground pork (or finely chopped shiitake mushrooms)",
          "{2} tbsp neutral oil",
          "{2} tbsp chili bean paste (doubanjiang) or {1} tbsp miso + {1} tbsp chili crisp",
          "{3} cloves garlic, minced",
          "{1} tbsp grated fresh ginger",
          "{1} cup chicken or vegetable broth",
          "{1} tbsp soy sauce",
          "{1} tsp sugar",
          "{1} tbsp cornstarch mixed with {2} tbsp water",
          "{½} tsp ground Sichuan peppercorns (or black pepper)",
          "{2} green onions, sliced",
          "{1½} cups steamed jasmine rice, to serve",
        ],
      },
    ],
    steps: [
      "Cook the rice according to the package. Gently slide the tofu into a bowl of salted hot water from the kettle or microwave to warm and firm it slightly, then drain.",
      "Heat the oil in a large skillet over medium-high. Cook the pork (or mushrooms) 4–5 minutes until browned and crisp.",
      "Lower to medium. Add the chili bean paste, garlic and ginger; stir 1 minute until the oil turns red and fragrant.",
      "Pour in the broth, soy sauce and sugar and bring to a simmer. Slide in the tofu and simmer gently 4 minutes without breaking the cubes.",
      "Stir the cornstarch slurry in a splash at a time until the sauce is glossy and clings to the tofu. Scatter with Sichuan pepper and green onions and serve over rice.",
    ],
    tip: "Go completely vegetarian by using mushrooms and vegetable broth; miso plus chili garlic sauce works if your market doesn't carry doubanjiang.",
  },
  r27: {
    ingredients: [
      {
        title: "Chicken",
        items: [
          "{1¼} lb ({560} g) boneless chicken thighs or breasts, cut in ¾-inch cubes",
          "{1} tbsp soy sauce",
          "{1} tbsp cornstarch",
          "{1} tbsp neutral oil",
        ],
      },
      {
        title: "Sauce",
        items: [
          "{3} tbsp soy sauce",
          "{2} tbsp black vinegar or rice vinegar",
          "{1} tbsp brown sugar",
          "{1} tbsp hoisin sauce",
          "{1} tsp cornstarch",
          "{¼} cup water",
        ],
      },
      {
        title: "Stir-fry",
        items: [
          "{1} tbsp neutral oil",
          "{6}–{8} dried red chilies (or {½} tsp red pepper flakes)",
          "{3} cloves garlic, minced",
          "{1} tbsp grated fresh ginger",
          "{1} red bell pepper, diced",
          "{4} green onions, white and green parts cut in 1-inch pieces",
          "{½} cup roasted unsalted peanuts",
          "{1½} cups jasmine rice, to serve",
        ],
      },
    ],
    steps: [
      "Cook the rice according to the package. Toss the chicken with 1 tbsp soy sauce and 1 tbsp cornstarch. Whisk the sauce ingredients in a small bowl.",
      "Heat 1 tbsp oil in a large skillet or wok over high. Sear the chicken 3–4 minutes until browned; move to a plate.",
      "Add the remaining oil, dried chilies, garlic and ginger over medium-high and stir 30 seconds until fragrant.",
      "Toss in the bell pepper and white parts of the green onions; cook 2 minutes.",
      "Return the chicken, stir the sauce and pour it in with the peanuts and green onion tops. Toss 1–2 minutes until glossy and cooked through (165°F / 74°C). Serve with rice.",
    ],
    tip: "Use fewer chilies (or shake out the seeds) for a milder stir-fry, or leave the chilies whole so everyone can eat around them.",
  },
  r28: {
    ingredients: [
      {
        title: "Pork topping",
        items: [
          "{1} tbsp neutral oil",
          "{12} oz ({340} g) ground pork",
          "{1} tbsp soy sauce",
          "{1} tbsp hoisin or sweet bean sauce",
          "{2} cloves garlic, minced",
          "{1} tsp grated fresh ginger",
        ],
      },
      {
        title: "Broth and bowls",
        items: [
          "{4} cups chicken broth",
          "{3} tbsp creamy peanut butter or Chinese sesame paste",
          "{2} tbsp soy sauce",
          "{2} tbsp chili oil (adjust to heat)",
          "{1} tbsp rice vinegar",
          "{1} tsp sugar",
          "{12} oz ({340} g) thin wheat noodles (or spaghetti)",
          "{3} green onions, thinly sliced",
        ],
      },
    ],
    steps: [
      "Bring a pot of water to a boil for the noodles. In a skillet over medium-high, cook the pork in oil 5–6 minutes until crisp and browned.",
      "Add the garlic, ginger, 1 tbsp soy sauce and hoisin to the pork; stir 1 minute and remove from heat.",
      "Warm the chicken broth in a saucepan. Divide the peanut butter, 2 tbsp soy sauce, chili oil, rice vinegar and sugar among 4 bowls.",
      "Whisk a ladle of hot broth into each bowl until smooth, then pour in the rest of the broth.",
      "Cook the noodles until tender, drain and divide among the bowls. Top with the crispy pork and sliced green onions.",
    ],
    tip: "Prefer dry-style noodles? Use just ¼ cup hot noodle water per bowl instead of chicken broth.",
  },
  r29: {
    ingredients: [
      {
        items: [
          "{6} cups chicken broth",
          "{2} stalks lemongrass, smashed and cut in 2-inch pieces (or {1} tbsp grated lemon zest)",
          "{1} knob fresh ginger (2 inches), sliced",
          "{3} tbsp Thai red curry paste or tom yum paste",
          "{8} oz ({225} g) mushrooms, halved",
          "{1} cup cherry tomatoes, halved",
          "{1} lb ({450} g) large shrimp, peeled and deveined",
          "{3} tbsp fish sauce",
          "{3} tbsp lime juice",
          "{1} tsp sugar",
          "Fresh cilantro and {2} green onions, sliced",
          "Sliced red chili (optional)",
        ],
      },
    ],
    steps: [
      "Bring the broth, lemongrass and ginger to a boil in a large pot, then simmer 10 minutes to infuse the flavor.",
      "Stir in the curry or tom yum paste until dissolved, then add the mushrooms and tomatoes and simmer 5 minutes.",
      "Drop in the shrimp and cook 2–3 minutes until just pink and curled.",
      "Turn off the heat. Stir in the fish sauce, lime juice and sugar. Taste and adjust for sour, salty and spicy.",
      "Ladle into bowls (avoiding the woody lemongrass stalks) and garnish with cilantro, green onions and chili.",
    ],
    tip: "To make it heartier for dinner, spoon the soup over cooked jasmine rice or rice noodles.",
  },
  r30: {
    ingredients: [
      {
        items: [
          "{1½} cups jasmine rice",
          "{1} tbsp neutral oil",
          "{3}–{4} tbsp massaman curry paste",
          "{2} cans (13.5 oz / 400 ml each) coconut milk",
          "{1½} lb ({700} g) boneless chicken thighs, cut in 1½-inch chunks",
          "{1} lb ({450} g) Yukon gold potatoes, cut in 1-inch cubes",
          "{1} onion, cut in wedges",
          "{3} tbsp creamy peanut butter",
          "{2} tbsp fish sauce",
          "{2} tbsp brown sugar",
          "{1} tbsp lime juice or tamarind paste",
          "{¼} cup roasted peanuts, to serve",
        ],
      },
    ],
    steps: [
      "Rinse and cook the jasmine rice according to the package.",
      "Heat the oil in a large pot over medium. Fry the curry paste 1 minute until fragrant, then stir in the thick cream from the top of one can of coconut milk and simmer 2 minutes.",
      "Add the chicken, potatoes, onion and the rest of the coconut milk. Bring to a simmer and cook gently 20–25 minutes until the potatoes are tender and chicken is cooked through.",
      "Whisk in the peanut butter, fish sauce, brown sugar and lime juice. Simmer 3 minutes to thicken.",
      "Serve over rice topped with roasted peanuts.",
    ],
    tip: "Swap chicken for cubed beef chuck only if you simmer an extra 45 minutes; for weeknights, thighs stay juicy and fast.",
  },
  r31: {
    ingredients: [
      {
        title: "Curry sauce",
        items: [
          "{1} tbsp oil or butter",
          "{1} onion, sliced",
          "{2} carrots, sliced",
          "{3} cups water or chicken broth",
          "{4} cubes Japanese curry roux (about half a 7 oz box)",
        ],
      },
      {
        title: "Katsu chicken",
        items: [
          "{2} large chicken breasts, halved horizontally into {4} cutlets",
          "Salt and black pepper",
          "{½} cup flour",
          "{2} eggs, beaten",
          "{1½} cups panko breadcrumbs",
          "Neutral oil, for shallow frying",
        ],
      },
      {
        title: "Bowls",
        items: [
          "{1½} cups short-grain rice",
          "{2} cups baby spinach",
          "{1} carrot, shredded",
          "{2} green onions, sliced",
        ],
      },
    ],
    steps: [
      "Cook the rice according to the package. In a saucepan, cook the sliced onion and carrots in 1 tbsp oil 5 minutes until softened. Add the water and simmer 10 minutes until carrots are tender.",
      "Remove the curry pot from heat, dissolve the curry roux cubes, then simmer on low 5 minutes until thick.",
      "Season the chicken cutlets with salt and pepper. Dredge in flour, dip in beaten egg and coat firmly in panko.",
      "Heat ¼ inch of oil in a large skillet over medium-high. Fry the cutlets 3–4 minutes per side until crisp, golden and cooked through (165°F / 74°C). Drain and slice into strips.",
      "Divide rice among bowls with spinach, shredded carrot and sliced katsu. Ladle the curry beside the chicken and garnish with green onions.",
    ],
    tip: "No frying? Mist the breaded cutlets with oil and bake on a wire rack at 425°F (220°C) for 18–20 minutes, flipping halfway.",
  },
  r32: {
    ingredients: [
      {
        items: [
          "{1} tbsp sesame oil",
          "{8} oz ({225} g) pork belly or pork shoulder, thinly sliced",
          "{2} cups aged napa kimchi, chopped, plus {¼} cup kimchi juice",
          "{1} tbsp gochujang (or gochugaru chili flakes)",
          "{2} cloves garlic, minced",
          "{1} tsp sugar",
          "{3½} cups water, chicken broth or vegetable broth",
          "{14} oz ({400} g) firm or soft tofu, sliced ½ inch thick",
          "{2} green onions, sliced",
          "{1½} cups steamed short-grain rice, to serve",
        ],
      },
    ],
    steps: [
      "Cook the rice according to the package.",
      "Heat the sesame oil in a heavy pot over medium-high. Sauté the pork 3–4 minutes until lightly browned.",
      "Add the kimchi, garlic, gochujang and sugar; cook 3 minutes until softened and fragrant.",
      "Pour in the kimchi juice and water or broth. Bring to a boil, then simmer covered 15 minutes.",
      "Lay the tofu slices on top and simmer uncovered 5 minutes more. Top with green onions and serve bubbling alongside bowls of rice.",
    ],
    tip: "A cast-iron pot keeps the stew piping hot at the table; use extra mushrooms and vegetable broth for a meatless version.",
  },
  r33: {
    ingredients: [
      {
        items: [
          "{1} lb ({450} g) cylindrical Korean rice cakes (tteok)",
          "{2½} cups water or vegetable broth",
          "{3} tbsp gochujang",
          "{2} tbsp brown sugar or honey",
          "{1} tbsp soy sauce",
          "{2} cloves garlic, minced",
          "{½} red onion, cut in chunks",
          "{1} bell pepper or {2} green onions, cut in 1-inch pieces",
          "{1} tsp toasted sesame oil",
          "{1} tbsp toasted sesame seeds",
        ],
      },
    ],
    steps: [
      "If the rice cakes are refrigerated or firm, soak them in warm water for 10 minutes and drain.",
      "In a wide skillet over medium, whisk the water or broth, gochujang, sugar, soy sauce and garlic until smooth, then bring to a simmer.",
      "Add the rice cakes and red onion. Simmer 8–10 minutes, stirring frequently so the rice cakes don't stick, until chewy and the sauce thickens.",
      "Stir in the bell pepper or green onions and cook 2 minutes more.",
      "Remove from heat, drizzle with sesame oil and scatter with toasted sesame seeds.",
    ],
    tip: "Add a couple of jammy eggs or melted mozzarella right on top for an extra-filling dinner.",
  },
  r34: {
    ingredients: [
      {
        title: "Quick-pickled carrots",
        items: [
          "{2} carrots, cut in thin matchsticks",
          "{¼} cup rice vinegar",
          "{1} tbsp sugar",
          "{½} tsp salt",
        ],
      },
      {
        title: "Marinade and pork",
        items: [
          "{1} lb ({450} g) pork tenderloin or shoulder, thinly sliced",
          "{2} tbsp soy sauce",
          "{1} tbsp fish sauce",
          "{1} tbsp brown sugar",
          "{1} tbsp neutral oil",
          "{2} cloves garlic, minced",
          "{1} tbsp minced lemongrass (or {1} tsp grated lime zest)",
        ],
      },
      {
        title: "Sandwiches",
        items: [
          "{4} crusty baguette sections (6–7 inches each), split",
          "{¼} cup mayonnaise mixed with {1} tbsp sriracha",
          "{1} cucumber, thinly sliced",
          "{1} jalapeño, thinly sliced (optional)",
          "Fresh cilantro sprigs",
        ],
      },
    ],
    steps: [
      "Toss the carrots with the vinegar, sugar and salt; set aside to pickle while you cook.",
      "Mix the pork with the soy sauce, fish sauce, brown sugar, oil, garlic and lemongrass for 15 minutes.",
      "Sear the pork in a hot skillet or cast-iron pan 2–3 minutes per side until caramelized and cooked through (145°F / 63°C). Or broil on a foil-lined sheet pan 6–8 minutes.",
      "Toast the cut sides of the bread briefly under the broiler or in the oven.",
      "Spread spicy mayo on the bread, pile in the pork, drained pickled carrots, cucumber, jalapeño and cilantro.",
    ],
    tip: "Grilling outside? Skewer or lay the pork on a hot grill grate 2 minutes per side for smoky char.",
  },
  r35: {
    ingredients: [
      {
        items: [
          "{4} slices bacon, chopped",
          "{2} lb ({900} g) bone-in or boneless chicken thighs",
          "Salt and black pepper",
          "{1} tbsp olive oil",
          "{8} oz ({225} g) cremini mushrooms, halved",
          "{1} cup frozen pearl onions, thawed (or {1} onion, chopped)",
          "{3} cloves garlic, minced",
          "{2} tbsp tomato paste",
          "{2} tbsp all-purpose flour",
          "{1½} cups dry red wine (such as Pinot Noir)",
          "{1½} cups chicken broth",
          "{2} sprigs fresh rosemary or thyme",
          "{1} tbsp butter, to finish",
        ],
      },
    ],
    steps: [
      "Crisp the bacon in a large Dutch oven or deep skillet over medium heat; transfer to a plate.",
      "Pat the chicken dry and season with salt and pepper. Sear in the bacon fat (adding oil if needed) 4–5 minutes per side until golden; move to a plate.",
      "Cook the mushrooms and pearl onions 6–7 minutes until browned. Stir in the garlic, tomato paste and flour for 1 minute.",
      "Pour in the wine and scrape up the browned bits. Add the broth, rosemary and bacon, then nestle the chicken back in.",
      "Cover and simmer gently on the stove (or bake covered at 350°F / 175°C) for 35–40 minutes until tender and cooked through. Finish with the butter off the heat.",
    ],
    tip: "A cast-iron Dutch oven moves straight from stovetop to oven. Serve with mashed potatoes, egg noodles or crusty bread.",
  },
  r36: {
    ingredients: [
      {
        items: [
          "{3} tbsp butter",
          "{1} tbsp olive oil",
          "{4} large yellow onions, thinly sliced",
          "{1} tsp salt",
          "{½} tsp sugar",
          "{2} cloves garlic, minced",
          "{2} tbsp all-purpose flour",
          "{½} cup dry white wine (or extra broth)",
          "{6} cups beef or rich vegetable broth",
          "{1} tsp fresh thyme leaves (or {½} tsp dried)",
          "{8} thick slices baguette, toasted",
          "{1½} cups grated Gruyère cheese",
          "Chopped chives, to serve",
        ],
      },
    ],
    steps: [
      "Melt the butter with the olive oil in a heavy pot over medium heat. Add the onions and salt; stir often for 30–35 minutes until deep golden brown and jammy (sprinkling the sugar halfway).",
      "Stir in the garlic and flour for 1 minute, then deglaze with the wine until nearly dry.",
      "Pour in the broth and thyme. Simmer gently 20 minutes and season to taste with salt and black pepper.",
      "Heat the oven broiler. Ladle the soup into 4 ovenproof bowls on a sheet pan, top with toasted baguette slices and pile on the Gruyère.",
      "Broil 2–4 minutes until bubbling and browned in spots. Scatter with chives and let cool 2 minutes before eating.",
    ],
    tip: "No ovenproof bowls? Broil the Gruyère-topped baguette slices on a sheet pan and float them right onto regular soup bowls.",
  },
  r37: {
    ingredients: [
      {
        items: [
          "{1} frozen or refrigerated 9-inch deep-dish pie crust",
          "{1} tbsp olive oil",
          "{1} cup jarred roasted red peppers, drained and sliced",
          "{1} shallot or small onion, thinly sliced",
          "{1} cup shredded Swiss or Gruyère cheese",
          "{4} eggs",
          "{1¼} cups milk or half-and-half",
          "{¼} cup chopped fresh herbs (parsley, basil or chives)",
          "{½} tsp salt and {¼} tsp black pepper",
          "Pinch of nutmeg",
        ],
      },
    ],
    steps: [
      "Heat the oven to 375°F (190°C). Prick the bottom of the pie crust with a fork and bake 8 minutes until just set (skip if your crust instructions say not to).",
      "Soften the shallot in olive oil in a small skillet 3 minutes. Scatter the shallot, roasted red peppers, half the herbs and the cheese over the crust.",
      "Whisk the eggs, milk, salt, pepper and nutmeg until smooth, then pour slowly into the crust. Scatter the remaining herbs over the top.",
      "Bake 32–38 minutes until puffed around the edges and just barely set in the center.",
      "Let rest 10 minutes before slicing. Serve warm or at room temperature with a green salad.",
    ],
    tip: "Set the pie pan on a baking sheet so it slides easily in and out of the oven and catches any drips.",
  },
  r38: {
    ingredients: [
      {
        items: [
          "{2} cups cooked shredded chicken (rotisserie works great)",
          "{1} can (15 oz / 425 g) red enchilada sauce, divided",
          "{2} cups shredded Monterey Jack or cheddar cheese, divided",
          "{½} tsp ground cumin",
          "{8} corn tortillas",
          "Optional toppings: shredded lettuce, diced tomato, sour cream",
        ],
      },
    ],
    steps: [
      "Heat the oven to 375°F (190°C). Spread ½ cup enchilada sauce across the bottom of a 9×13-inch baking dish.",
      "Toss the shredded chicken with ½ cup sauce, ½ cup cheese and the cumin.",
      "Wrap the tortillas in a damp paper towel and microwave 30–45 seconds until soft and pliable (so they don't crack).",
      "Fill each tortilla with the chicken mix, roll snugly and lay seam-side down in the dish. Pour the remaining sauce over top and scatter with the rest of the cheese.",
      "Bake 20–25 minutes until hot and bubbling; broil 1–2 minutes for browned cheese spots if you like.",
    ],
    tip: "Make them vegetarian by swapping the chicken for a drained can of black beans and a cup of corn.",
  },
  r39: {
    ingredients: [
      {
        items: [
          "{12} oz ({340} g) elbow macaroni or cavatappi",
          "{3} tbsp butter",
          "{3} tbsp all-purpose flour",
          "{2½} cups milk, warmed",
          "{2½} cups freshly shredded sharp cheddar",
          "{½} cup shredded Monterey Jack or mozzarella",
          "{½} tsp mustard powder",
          "{½} tsp salt and pinch of cayenne",
          "{½} cup panko breadcrumbs tossed with {1} tbsp melted butter",
          "{2} green onions, sliced",
        ],
      },
    ],
    steps: [
      "Cook the macaroni in salted boiling water until just al dente; drain.",
      "In the same pot or a cast-iron skillet over medium, melt the butter and whisk in the flour for 1 minute. Slowly whisk in the warm milk and cook 4–5 minutes until thick.",
      "Remove from heat and stir in the cheeses a handful at a time with the mustard powder, salt and cayenne until smooth.",
      "Fold in the cooked macaroni and taste for seasoning.",
      "Toast the buttered panko in a dry skillet 2–3 minutes until golden, then scatter over the pasta with sliced green onions.",
    ],
    tip: "Want a bubbly crust? Put it in an oven-safe cast-iron skillet, top with the buttered panko and broil 2 minutes.",
  },
  r40: {
    ingredients: [
      {
        title: "Crab cakes",
        items: [
          "{1} lb ({450} g) jumbo lump crab meat, picked over for shells",
          "{⅓} cup mayonnaise",
          "{1} egg, lightly beaten",
          "{1} tsp Dijon mustard",
          "{1} tsp Worcestershire sauce",
          "{1} tsp Old Bay seasoning",
          "{1} tbsp lemon juice",
          "{⅔} cup panko breadcrumbs or crushed saltines",
          "{2} tbsp chopped fresh parsley",
          "{2} tbsp butter or neutral oil, for searing",
        ],
      },
      {
        title: "To serve",
        items: [
          "{4} soft burger buns, toasted",
          "Tartar sauce, lemon wedges and pickles",
        ],
      },
    ],
    steps: [
      "Whisk the mayonnaise, egg, Dijon, Worcestershire, Old Bay and lemon juice in a bowl.",
      "Gently fold in the crab, panko and parsley without breaking up the lumps. Shape into 4 thick patties and chill 15 minutes if you have time (helps them hold together).",
      "Heat the butter or oil in a large skillet over medium. Cook the crab cakes 4–5 minutes per side until deeply golden brown and heated through.",
      "Serve on toasted buns with tartar sauce, pickles and lemon wedges.",
    ],
    tip: "Prefer the oven? Place the patties on a lightly oiled sheet pan, dot with butter and broil 6 inches from the heat 7–9 minutes until golden.",
  },
};

const FRACTIONS: [number, string][] = [
  [0, ""],
  [1 / 8, "⅛"],
  [1 / 4, "¼"],
  [1 / 3, "⅓"],
  [1 / 2, "½"],
  [2 / 3, "⅔"],
  [3 / 4, "¾"],
  [1, ""],
];
// Spoons and things you count come in quarters; only cups and pounds have thirds.
const QUARTERS = FRACTIONS.filter(([f]) => f !== 1 / 3 && f !== 2 / 3);

// Count nouns whose form follows the amount ("1 cup", "2 cups").
const PLURALS: Record<string, string> = {
  apple: "apples",
  avocado: "avocados",
  baguette: "baguettes",
  bread: "breads",
  breast: "breasts",
  bun: "buns",
  bunch: "bunches",
  can: "cans",
  carrot: "carrots",
  clove: "cloves",
  cucumber: "cucumbers",
  cup: "cups",
  cutlet: "cutlets",
  egg: "eggs",
  eggplant: "eggplants",
  fillet: "fillets",
  jalapeño: "jalapeños",
  knob: "knobs",
  lemon: "lemons",
  lime: "limes",
  onion: "onions",
  packet: "packets",
  pear: "pears",
  pepper: "peppers",
  portion: "portions",
  shallot: "shallots",
  sheet: "sheets",
  skewer: "skewers",
  slice: "slices",
  sprig: "sprigs",
  stalk: "stalks",
  stick: "sticks",
  tomato: "tomatoes",
  tortilla: "tortillas",
  yolk: "yolks",
};
const SINGULARS = Object.fromEntries(Object.entries(PLURALS).map(([s, p]) => [p, s]));

// Things nobody buys or cooks half of.
const WHOLE = new Set(["anise", "bun", "clove", "cutlet", "egg", "fillet", "sheet", "skewer", "slice", "sprig", "stalk", "tortilla", "yolk"]);

function parseAmount(text: string): number {
  const frac = FRACTIONS.find(([, f]) => f && text.endsWith(f));
  if (!frac) return Number(text);
  const whole = text.slice(0, -frac[1].length);
  return (whole ? Number(whole) : 0) + frac[0];
}

function formatAmount(
  value: number,
  kind: "metric" | "whole" | "measure",
  thirds: boolean
): { text: string; value: number } {
  if (kind === "metric") {
    const step = value >= 50 ? 10 : 5;
    const v = Math.max(step, Math.round(value / step) * step);
    return { text: String(v), value: v };
  }
  if (kind === "whole" || value >= 10) {
    const v = Math.max(1, Math.round(value));
    return { text: String(v), value: v };
  }
  let whole = Math.floor(value);
  let [frac, glyph] = (thirds ? FRACTIONS : QUARTERS).reduce((best, f) =>
    Math.abs(value - whole - f[0]) < Math.abs(value - whole - best[0]) ? f : best
  );
  if (frac === 1) {
    whole += 1;
    frac = 0;
    glyph = "";
  }
  if (whole === 0 && frac === 0) return { text: "⅛", value: 1 / 8 };
  return { text: (whole ? String(whole) : "") + glyph, value: whole + frac };
}

// The words an amount applies to: up to the next comma, bracket or joining word.
function clauseAfter(rest: string): string {
  return rest.split(/[,():;]| plus | and | or | mixed | for | to /)[0];
}

// Move small or large spoon and cup amounts to the unit a cook would use:
// ¼ tbsp is ¾ tsp, 6 tsp is 2 tbsp, ⅛ cup is 2 tbsp, 12 tbsp is ¾ cup.
function convertUnit(value: number, unit: string): [number, string] {
  if (unit === "tsp" && value >= 3) return convertUnit(value / 3, "tbsp");
  if (unit === "tbsp" && value < 1) return [value * 3, "tsp"];
  if (unit === "tbsp" && value >= 8) return [value / 16, "cup"];
  if (unit === "cup" && value < 1 / 4) return [value * 16, "tbsp"];
  return [value, unit];
}

// A count noun used as a description ("lemon juice", "black pepper") keeps
// its form.
function isDescriptive(words: string[], i: number): boolean {
  return /^(juice|flakes|zest|powder)$/.test(words[i + 1] ?? "") || words[i - 1] === "black";
}

// One ingredient line for `factor` times the recipe's servings.
export function ingredientText(item: string, factor = 1): string {
  if (factor === 1) return item.replace(/[{}]/g, "");
  const parts = item.split(/\{([^}]+)\}/);
  // parts alternates text, amount, text, amount, ..., text.
  for (let i = 1; i < parts.length; i += 2) {
    let rest = parts[i + 1];
    let value = parseAmount(parts[i]) * factor;
    const unit = rest.match(/^ (cups?|tbsp|tsp)\b/)?.[1];
    let thirds = /^ lb\b/.test(rest);
    // Both ends of a range ("3–4 tbsp") keep the unit they share.
    const inRange = rest.startsWith("–") || parts[i - 1].endsWith("–");
    if (unit && !inRange) {
      const [v, u] = convertUnit(value, unit.replace(/s$/, ""));
      value = v;
      thirds = u === "cup";
      rest = rest.replace(/^ (cups?|tbsp|tsp)\b/, ` ${u}`);
    }
    const words = clauseAfter(rest).split(/\s+/).filter(Boolean);
    // The last count noun is the thing counted: "4 egg yolks" counts yolks.
    let noun: string | undefined;
    for (let w = words.length - 1; w >= 0 && !noun; w--) {
      if ((words[w] in PLURALS || words[w] in SINGULARS) && !isDescriptive(words, w)) noun = words[w];
    }
    const singular = noun ? (SINGULARS[noun] ?? noun) : undefined;
    const kind = /^ (g|ml)\b/.test(rest)
      ? "metric"
      : words.some((w) => WHOLE.has(SINGULARS[w] ?? w))
        ? "whole"
        : "measure";
    const scaled = formatAmount(value, kind, thirds || (inRange && !!unit?.startsWith("cup")));
    parts[i] = scaled.text;
    // A range ("1–2 chipotle peppers") takes its form from the upper end.
    if (noun && singular && !rest.startsWith("–")) {
      const form = scaled.value > 1 ? PLURALS[singular] : singular;
      rest = rest.replace(new RegExp(`(^|\\s)${noun}(?=\\s|$|[,():;])`), `$1${form}`);
    }
    parts[i + 1] = rest;
  }
  return parts.join("");
}

// User text is never a template. Scale just one unambiguous leading
// measure, preserving the unit and marking the original for all other lines.
export function recipeLine(recipe: Recipe, item: string, factor: number) {
  if (!recipe.personal) return ingredientText(item, factor);
  if (factor === 1) return item;
  const match = /^((?:\d+ )?\d+\/\d+|\d*[⅛¼⅓½⅔¾]|\d+(?:\.\d+)?)\s+(cups?|tbsp|tsp|teaspoons?|tablespoons?|g|kg|ml|l|oz|lbs?|eggs?)\b(.*)$/i.exec(item);
  const keep = "Check original amount · " + item;
  if (!match || /[\d⅛¼⅓½⅔¾{}]|\b(?:plus|or|each|per|another|half|double)\b/i.test(match[3])) return keep;
  const [, quantity, unit, rest] = match;
  const fraction = /^(?:(\d+) )?(\d+)\/(\d+)$/.exec(quantity);
  const amount = fraction
    ? Number(fraction[1] || 0) + Number(fraction[2]) / Number(fraction[3])
    : parseAmount(quantity);
  const scaled = amount * factor;
  if (!Number.isFinite(scaled) || scaled < 0.01 || scaled > 100000) return keep;
  const shown = Number(scaled.toFixed(2));
  const form = /^(cups?|eggs?|tablespoons?|teaspoons?)$/i.test(unit)
    ? unit.replace(/s$/i, "") + (shown === 1 ? "" : "s") : unit;
  return (scaled === shown ? "" : "≈") + shown + " " + form + rest;
}

// The ingredients as plain text, for sharing as a shopping list.
export function shoppingListText(name: string, recipe: Recipe, servings?: number, factor = 1): string {
  const sections = recipe.ingredients.map((g) =>
    [g.title, ...g.items.map((i) => `• ${recipeLine(recipe, i, factor)}`)].filter(Boolean).join("\n")
  );
  const title = `ForkIt shopping list: ${name}` + (servings ? ` (serves ${servings})` : "");
  return [title, ...sections].join("\n\n");
}
