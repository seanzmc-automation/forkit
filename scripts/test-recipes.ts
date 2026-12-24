import test from "node:test";
import assert from "node:assert/strict";
import { emptyDraft, importRecipe, recipeLink, recipePreview } from "../lib/recipe-import";
import { choicesFor, editedRecipe, MIN_OWN_DECK, mixedDeckSize, readLibrary, recipeDeck, removeChoice, saveChoice, saveCollection } from "../lib/recipe-library";
import { ingredientText, RECIPE_DETAILS, recipeFor, recipeLine, shoppingListText } from "../lib/recipes";
import { MAX_CHOICES, MAX_DECK_SIZE, recipeCard, selectedRecipes } from "../shared/recipe-selection";
import { COOK_IN_DECK_SIZE, drawRecipeDeck, RECIPES, shuffleRecipes } from "../lib/food-data";
import { dishPhoto } from "../lib/dish-images";
import { isOlderVersion, parseUpdateNotice } from "../shared/app-version";
import { recipeCardFor, recipeMessageFor, recipesKnown } from "../server/recipe-text";
import fs from "node:fs";
import path from "node:path";

const id = "my_" + "a".repeat(32);
const draft = { ...emptyDraft, name: "Chili" };
const url = "https://food.example.org/recipe";
const node = {
  "@type": ["Article", "Recipe"], name: "Rice &amp; beans", recipeYield: ["2", "2 servings"],
  recipeIngredient: ["1 1/2 cups beans", "2–3 peppers", "1 tsp salt"],
  recipeInstructions: [{ "@type": "HowToSection", itemListElement: [{ text: "<b>Rinse</b> beans." }, "Cook."] }],
  image: "https://cdn.example.org/not-requested",
};

test("A solo reshuffle can produce all six three-card orders without changing the shortlist", t => {
  const cards = Object.freeze(RECIPES.slice(0, 3));
  const orders = new Set<string>();
  const random = t.mock.method(Math, "random");
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 2; j++) {
      const draws = [(i + 0.5) / 3, (j + 0.5) / 2];
      random.mock.mockImplementation(() => draws.shift()!);
      const result = shuffleRecipes(cards);
      assert.deepEqual(new Set(result), new Set(cards));
      orders.add(result.map(card => card.id).join(","));
      assert.equal(draws.length, 0);
    }
  }
  assert.equal(orders.size, 6);
});

test("A local collection preserves identity across edits, restart, sorting and deletion", () => {
  const recipe = editedRecipe(id, draft);
  assert.equal(typeof recipe, "object");
  let shelf = saveChoice(saveChoice(readLibrary(null), "r3"), recipe);
  shelf.collections = [{ name: "Shift", ids: [id, "r3"] }];
  const copy = readLibrary(JSON.stringify(shelf));
  const cards = selectedRecipes(choicesFor(copy.recipes, copy.collections[0].ids), true)!;
  assert.equal(cards.length, 2);
  assert.deepEqual(recipeFor(cards[0])?.ingredients, []);
  shelf = saveChoice(copy, editedRecipe(id, { ...draft, name: "White chili" }));
  assert.equal(shelf.recipes.length, 2);
  assert.equal(cards[0].name, "Chili");
  assert.equal(recipeCard(shelf.recipes[0])?.name, "White chili");
  assert.deepEqual(shelf.collections[0].ids, [id, "r3"]);
  assert.deepEqual(removeChoice(shelf, id).collections[0].ids, ["r3"]);
  assert.deepEqual(removeChoice(removeChoice(shelf, id), "r3").collections, []);
  assert.throws(() => readLibrary("not-json"));
  assert.throws(() => readLibrary('{"recipes":["invented"],"collections":[]}'));
  assert.throws(() => readLibrary(JSON.stringify({ ...shelf, recipes: ["r3"] })));
});

test("Renaming a collection keeps its recipes, their order and its place", () => {
  const kept = { recipes: ["r1", "r2", "r3"], collections: [
    { name: "A", ids: ["r1"] }, { name: "B", ids: ["r3", "r2"] }, { name: "C", ids: ["r2"] },
  ] };
  const b = kept.collections[1];
  assert.deepEqual(saveCollection(kept, { ...b, name: "B2" }, b), {
    recipes: kept.recipes, collections: [kept.collections[0], { name: "B2", ids: ["r3", "r2"] }, kept.collections[2]],
  });
  assert.deepEqual(saveCollection(kept, { name: "New", ids: ["r1"] }).collections.map(c => c.name), ["New", "A", "B", "C"]);
});

test("Retired built-ins leave personal recipes and the rest of a collection usable", () => {
  const meal = editedRecipe(id, { ...draft, servings: "6" });
  const shelf = { recipes: ["r1", "r9999", meal], collections: [
    { name: "Mixed", ids: [id, "r9999", "r1"] }, { name: "Gone", ids: ["r9999"] },
  ] };
  const copy = readLibrary(JSON.stringify(shelf));
  assert.deepEqual(copy.recipes, ["r1", meal]);
  assert.deepEqual(copy.collections, [{ name: "Mixed", ids: [id, "r1"] }]);
  assert.throws(() => readLibrary(JSON.stringify({ ...shelf, recipes: ["r1", "r9999", { id, name: "" }] })));
});

test("Use one structured recipe, never markup, images or script from the publisher", () => {
  const script = '<script type="application/ld+json">{broken}</script>' +
    "<SCRIPT type='application/ld+json'>" + JSON.stringify([{ "@graph": [node] }]) + "</script>";
  assert.deepEqual(recipePreview(script), {
    name: "Rice & beans", servings: "2", ingredients: node.recipeIngredient.join("\n"), steps: "Rinse beans.\nCook.",
  });
  assert.equal(recipePreview("<script>" + JSON.stringify(node) + "</script>"), undefined);
  assert.equal(recipePreview('{"@type":"Recipe","name":"no method or ingredients"}'), undefined);
  assert.equal(recipePreview(JSON.stringify({ "@type": "Recipe", name: "Test", recipeInstructions: "Add &#189; cup." }))?.steps, "Add ½ cup.");
  const ambiguous = recipePreview(JSON.stringify({ ...node, recipeYield: "4–6 servings" }))!;
  assert.equal(ambiguous.servings, "4–6 servings");
  assert.match(String(editedRecipe(id, ambiguous)), /serving count/);
  assert.equal(typeof editedRecipe(id, { ...ambiguous, servings: "" }), "object");
  assert.match(String(editedRecipe(id, { ...draft, ingredients: "a".repeat(241) })), /ingredients/);
});

test("Import visits one public HTTPS link with no credentials or redirects and stops at 2 MiB", async () => {
  for (const bad of ["http://food.org/", "https://me:pass@food.org/", "file:///etc/example", "https://[::1]",
    "https://127.0.0.1", "https://0x7f000001/", "https://work.local", "https://localhost/",
    "https://site.lan/", "https://food.org:8123", "https://host.home.arpa/"]) assert.equal(recipeLink(bad), undefined);
  const controller = new AbortController();
  const headers = { "content-type": "application/ld+json" };
  let calls = 0;
  const result = await importRecipe(url + "#photo", async (input, init) => {
    calls++;
    assert.equal(input, url);
    assert.equal(init?.credentials, "omit");
    assert.equal(init?.redirect, "error");
    assert.equal(init?.referrerPolicy, "no-referrer");
    return new Response(JSON.stringify(node), { headers });
  }, controller);
  assert.equal(calls, 1);
  assert.equal(result?.name, "Rice & beans");
  const oversized = JSON.stringify(node) + " ".repeat(2 * 1024 * 1024);
  assert.equal(await importRecipe(url, async () => new Response(oversized, { headers }), new AbortController()), undefined);
  assert.equal(await importRecipe(url, async () => { throw new Error("offline"); }, new AbortController()), undefined);
});

test("A private shopping list preserves original units and flags ambiguous lines", () => {
  const entry = editedRecipe(id, { ...draft, servings: "2", ingredients: node.recipeIngredient.join("\n") });
  const recipe = recipeFor(recipeCard(entry)!)!;
  assert.equal(recipeLine(recipe, "1½ cups flour", 2), "3 cups flour");
  assert.equal(recipeLine(recipe, "1 1/2 cups beans", 2), "3 cups beans");
  assert.equal(recipeLine(recipe, "½ tsp salt", 2), "1 tsp salt");
  assert.equal(recipeLine(recipe, "25 g beans", 1.5), "37.5 g beans");
  assert.equal(recipeLine(recipe, "{1} cups beans", 1), "{1} cups beans");
  for (const line of ["2–3 peppers", "1 cup plus 1 tbsp flour", "1/0 cup milk", "2 oz each", "Salt to taste", "1 cup (200 g) beans"]) {
    assert.equal(recipeLine(recipe, line, 2), "Check original amount · " + line);
  }
  assert.match(shoppingListText("Chili", recipe, 4, 2), /3 cups beans\n• Check original amount · 2–3 peppers\n• 2 tsp salt/);
  assert.equal(ingredientText("{2} tsp salt", 3), "2 tbsp salt");
});

test("My Recipes picks join a 20-card ForkIt draw and raise the cap per personal recipe", () => {
  const own = (n: number) => recipeCard({
    id: "my_" + n.toString(16).padStart(32, "0"), name: "Station chili " + n, notes: { ingredients: [], steps: [] },
  })!;
  const one = [own(1)];
  assert.equal(recipeDeck(one, false), undefined);
  const mixed = recipeDeck(one, true)!;
  assert.equal(mixed.length, COOK_IN_DECK_SIZE + 1);
  assert.equal(mixed.length, mixedDeckSize(one));
  assert.equal(new Set(mixed.map(d => d.id)).size, mixed.length);
  assert.ok(mixed.some(d => d.id === one[0].id));
  // A saved ForkIt favorite is kept in the draw without raising the cap beyond the personal count.
  const withFav = recipeDeck([...one, RECIPES[0]], true)!;
  assert.equal(withFav.length, COOK_IN_DECK_SIZE + 1);
  assert.equal(new Set(withFav.map(d => d.id)).size, withFav.length);
  assert.ok(withFav.some(d => d.id === one[0].id) && withFav.some(d => d.id === RECIPES[0].id));
  const picks = Array.from({ length: MIN_OWN_DECK }, (_, n) => own(n));
  assert.deepEqual(recipeDeck(picks, false)!.map(d => d.id), picks.map(d => d.id));
  assert.equal(recipeDeck(picks.slice(1), false), undefined);
  // Adding 14 personal recipes raises the cap to 20 + 14 = 34 (past the old 30 limit).
  const many = Array.from({ length: 14 }, (_, n) => own(n));
  const raised = recipeDeck(many, true)!;
  assert.equal(raised.length, COOK_IN_DECK_SIZE + 14);
  assert.equal(raised.length, mixedDeckSize(many));
  assert.ok(many.every(d => raised.some(card => card.id === d.id)));
  // Mixing MAX_CHOICES personal recipes reaches MAX_DECK_SIZE (50).
  const maxPersonal = Array.from({ length: MAX_CHOICES }, (_, n) => own(n));
  const full = recipeDeck(maxPersonal, true)!;
  assert.equal(full.length, MAX_DECK_SIZE);
  assert.equal(full.length, mixedDeckSize(maxPersonal));
  assert.ok(maxPersonal.every(d => full.some(card => card.id === d.id)));
  // Picking more built-ins than the base cap never undercounts mixedDeckSize.
  const manyBuiltIns = [...one, ...RECIPES.slice(0, 25)];
  assert.equal(mixedDeckSize(manyBuiltIns), manyBuiltIns.length);
  assert.equal(recipeDeck(manyBuiltIns, true)!.length, manyBuiltIns.length);
});

test("Cook In bank rotates 20 unique recipes and every entry has details, valid images and scaling", () => {
  assert.ok(RECIPES.length >= COOK_IN_DECK_SIZE * 2);
  const drawn = drawRecipeDeck();
  assert.equal(drawn.length, COOK_IN_DECK_SIZE);
  assert.equal(new Set(drawn.map(d => d.id)).size, COOK_IN_DECK_SIZE);
  assert.equal(shuffleRecipes().length, RECIPES.length);
  assert.equal(new Set(RECIPES.map(d => d.id)).size, RECIPES.length);
  const manifest = JSON.parse(fs.readFileSync(path.resolve("server/dish-photos.json"), "utf-8"));
  for (const dish of RECIPES) {
    assert.equal(dish.mode, "cook-in");
    assert.ok(RECIPE_DETAILS[dish.id], `missing details for ${dish.id}`);
    assert.equal(dishPhoto(dish), dish.image, `blocked image for ${dish.id}`);
    if (dish.image.startsWith("/assets/dishes/")) {
      const [filePath, query] = dish.image.split("?");
      const diskPath = path.resolve("." + filePath);
      assert.ok(fs.existsSync(diskPath), `missing asset for ${dish.id}: ${filePath}`);
      const slug = path.basename(filePath, ".jpg");
      assert.ok(manifest[slug], `missing manifest entry for ${dish.id}: ${slug}`);
      assert.equal(query, `v=${manifest[slug].version}`, `stale version for ${dish.id}`);
      assert.equal(dish.photoCredit?.author, manifest[slug].author);
      assert.equal(dish.photoCredit?.license, manifest[slug].license);
    }
    const base = Number.parseInt(dish.servings ?? "", 10);
    assert.ok(base >= 1 && base <= 12, `invalid servings for ${dish.id}`);
    for (const target of [1, 2, 3, 4, 6, 8, 12]) {
      const factor = target / base;
      for (const group of RECIPE_DETAILS[dish.id].ingredients) {
        for (const line of group.items) {
          const rendered = ingredientText(line, factor);
          assert.ok(!/[{}]/.test(rendered), `stray brace in ${dish.id} @ ${target}: ${rendered}`);
          assert.ok(!/\bNaN\b|\bInfinity\b/.test(rendered), `bad number in ${dish.id} @ ${target}: ${rendered}`);
        }
      }
    }
  }
});

test("App update check compares versions safely and stays silent when up to date", () => {
  assert.equal(isOlderVersion("1.0.9", "1.0.10"), true);
  assert.equal(isOlderVersion("1.0.10", "1.0.9"), false);
  assert.equal(isOlderVersion("1.0.9", "1.0.9"), false);
  assert.equal(isOlderVersion("1.0", "1.0.1"), true);
  assert.equal(isOlderVersion("1.0.9-beta.1", "1.0.10"), true);
  assert.equal(isOlderVersion("invalid", "1.0.10"), false);
  assert.equal(isOlderVersion("1.0.9", null), false);
  assert.equal(parseUpdateNotice({ minAppVersion: "1.0.9" }, "1.0.9"), null);
  assert.equal(parseUpdateNotice({ minAppVersion: null }, "1.0.9"), null);
  assert.deepEqual(parseUpdateNotice({ minAppVersion: "1.0.10" }, "1.0.9"), {
    version: "1.0.10",
    message: "Update ForkIt for the latest recipes and fixes.",
  });
});

test("Recipes an installed app doesn't have arrive written out in full", () => {
  // The count an app sends only means something while the order never changes.
  assert.deepEqual(RECIPES.map(d => d.id), RECIPES.map((_, i) => `r${i + 1}`));
  assert.equal(recipesKnown(undefined), 20);
  assert.equal(recipesKnown("40"), 20);
  assert.equal(recipesKnown(3), 20);
  assert.equal(recipesKnown(9999), RECIPES.length);
  for (const [i, dish] of RECIPES.entries()) {
    const card = recipeCardFor(dish, 20);
    if (i < 20) {
      assert.equal(card, dish);
      continue;
    }
    const recipe = RECIPE_DETAILS[dish.id];
    // The swipe card shows two lines, so its own description has to come first.
    assert.ok(card.description.startsWith(`${dish.description}\n\n`));
    for (const line of [...recipe.ingredients.flatMap(g => g.items), ...recipe.steps, recipe.tip ?? ""])
      assert.ok(card.description.includes(ingredientText(line)), `${dish.id} lost: ${line}`);
    assert.ok(!/[{}]|undefined/.test(card.description), dish.id);
    // Past this a match notification drops the recipe (MAX_DATA_BYTES in server/push.ts).
    assert.ok(Buffer.byteLength(JSON.stringify(card)) <= 3000, `${dish.id} is too long for a notification`);
    assert.equal(recipeCardFor(dish, i + 1), dish);
  }
  const message = { type: "new_round", dishes: RECIPES };
  assert.equal(recipeMessageFor(message, RECIPES.length), message);
});
