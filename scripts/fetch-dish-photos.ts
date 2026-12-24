// Downloads one example photo per suggested dish from Wikimedia Commons into
// assets/dishes/<slug>.jpg and records author and license in
// server/dish-photos.json. Run once, and again to replace a bad pick; the app
// never calls Wikimedia. No API key needed.
//
//   npx tsx scripts/fetch-dish-photos.ts                        # missing dishes only
//   npx tsx scripts/fetch-dish-photos.ts --chains                # missing chain menu photos
//   npx tsx scripts/fetch-dish-photos.ts --only pad-thai         # refetch one
//   npx tsx scripts/fetch-dish-photos.ts --source "pad-thai=search:pad thai plate" --pick pad-thai=1
//
// Each dish's source is "wiki:<English Wikipedia title>" (the article's lead
// photo, usually exactly the dish), "search:<words>" (a Commons file search)
// or "file:<Commons file name>" (that exact file).
// Only freely licensed Commons files are used (CC0, public domain, CC BY,
// CC BY-SA); photos are resized but not cropped.
//
// --chains              work on CHAIN_SOURCES (assets/dishes/approved and
//                       server/chain-photos.json) instead of suggested dishes
// --only <slug,...>     (re)fetch just these dishes
// --source <slug>=<src> use a different source for this run
// --pick <slug>=<n>     take the nth acceptable search result (0-based)

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { CUISINE_DISHES } from "../server/cuisine-dishes";
import { slugify, type DishPhoto } from "../server/dish-photos";

// Wikimedia asks API clients to identify themselves.
const UA = "ForkIt/1.0 (https://github.com/seanzmc/forkit)";
const ROOT = process.cwd(); // run from the repo root
const OUT_DIR = path.join(ROOT, "assets", "dishes");
const MANIFEST = path.join(ROOT, "server", "dish-photos.json");
const COMMONS_API = "https://commons.wikimedia.org/w/api.php";

// Credits that Commons imageinfo gets wrong. Sarah Stierch's file pages ask for
// her name, not her account name; the Arby's page lists two people in one field.
// Match the source, never the dish.
const requestedAuthor = (author: string, pageUrl: string) =>
  author === "Missvain" && /Stierch/.test(pageUrl) ? "Sarah Stierch"
    : /File:Arbys_Roast_Beef_Sandwich\.jpg$/.test(pageUrl) ? "Lenin and McCarthy, BillyTFried"
      : author.replace(/^I, /, "");

// Default is "wiki:<dish name>". Generic names map to the closest article or
// a Commons search.
const SOURCES: Record<string, string> = {
  "acai-bowl": "search:acai bowl granola banana",
  "artisan-bread-board": "search:sliced sourdough bread loaf",
  "bacon-bbq-burger": "search:bacon cheeseburger onion rings",
  "banh-mi": "wiki:Bánh mì",
  "bbq-ribs": "search:barbecue pork ribs plate",
  "bibimbap": "search:dolsot bibimbap",
  "birria-tacos": "search:birria tacos consomme",
  "breakfast-sandwich": "search:egg bacon breakfast sandwich",
  "buddha-bowl": "search:quinoa bowl avocado",
  "buffalo-wings": "search:buffalo wings blue cheese celery",
  "bun-bo-hue": "wiki:Bún bò Huế",
  "carne-asada-burrito": "wiki:Burrito",
  "cauliflower-steak": "search:roasted cauliflower",
  "chicken-fried-steak": "wiki:Chicken fried steak",
  "chicken-katsu-curry": "search:katsu curry rice",
  "chicken-tenders": "wiki:Chicken fingers",
  "classic-cheeseburger": "wiki:Cheeseburger",
  "cobb-salad": "wiki:Cobb salad",
  "cold-brew-float": "search:coffee ice cream float",
  "crab-cakes": "wiki:Crab cake",
  "dan-dan-noodles": "wiki:Dandan noodles",
  "dim-sum-platter": "search:dim sum steamer basket",
  "dragon-roll": "search:dragon roll sushi",
  "duck-confit": "wiki:Duck confit",
  "eggs-benedict": "search:eggs benedict hollandaise",
  "enchiladas-suizas": "wiki:Enchilada",
  "falafel-platter": "search:falafel plate hummus",
  "filet-mignon": "search:filet mignon steak plate",
  "fish-tacos": "search:baja fish tacos",
  "fresh-croissant-plate": "wiki:Croissant",
  "green-curry": "wiki:Green curry",
  "grilled-cheese-deluxe": "search:grilled cheese sandwich tomato soup",
  "reuben-sandwich": "wiki:Reuben sandwich",
  "grilled-salmon": "search:grilled salmon fillet plate",
  "grilled-sea-bass": "search:grilled sea bass plate",
  "impossible-burger": "wiki:Veggie burger",
  "iskender-kebab": "wiki:İskender kebap",
  "italian-sub": "wiki:Submarine sandwich",
  "jackfruit-tacos": "search:vegan tacos",
  "kebab-platter": "search:kebab plate rice",
  "kimchi-jjigae": "search:kimchi jjigae stew",
  "korean-bbq-platter": "search:samgyeopsal grill",
  "lamb-biryani": "wiki:Biryani",
  "lamb-gyro": "wiki:Gyros",
  "lamb-shawarma": "search:shawarma plate",
  "latte-and-pastry": "search:cappuccino croissant",
  "mac-and-cheese": "wiki:Macaroni and cheese",
  "margherita-pizza": "wiki:Pizza Margherita",
  "meat-lovers-pizza": "search:pepperoni sausage pizza",
  "meatloaf": "wiki:Meatloaf",
  "mezze-board": "wiki:Meze",
  "miso-ramen": "search:miso ramen bowl",
  "mixed-grill-platter": "wiki:Mixed grill",
  "mushroom-swiss-burger": "search:mushroom swiss burger",
  "nashville-hot-chicken": "wiki:Hot chicken",
  "omakase-selection": "search:nigiri sushi platter",
  "osso-buco": "wiki:Ossobuco",
  "pancake-stack": "search:stack of pancakes syrup",
  "pasta-carbonara": "wiki:Carbonara",
  "pepperoni-pizza": "search:pepperoni pizza slice",
  "philly-cheesesteak": "wiki:Cheesesteak",
  "pho-bo": "wiki:Phở",
  "pot-roast": "wiki:Pot roast",
  "pulled-pork-sandwich": "search:pulled pork sandwich",
  "quiche-lorraine": "wiki:Quiche",
  "rainbow-roll": "search:rainbow roll sushi",
  "ribeye-steak": "wiki:Rib eye steak",
  "risotto-ai-funghi": "search:risotto ai funghi",
  "salmon-sashimi": "search:salmon sashimi",
  "shakshuka": "wiki:Shakshouka",
  "shrimp-scampi": "search:shrimp scampi linguine",
  "smash-burger": "file:Double Smash Burger with Fries.jpg",
  "smoked-brisket": "search:smoked beef brisket barbecue",
  "smoked-wings": "wiki:Buffalo wing",
  "souvlaki-platter": "wiki:Souvlaki",
  "spicy-tantanmen": "search:tantanmen ramen",
  "spicy-tuna-roll": "search:tuna maki sushi",
  "spring-rolls": "wiki:Gỏi cuốn",
  "steak-frites": "search:steak frites",
  "stuffed-bell-peppers": "search:stuffed bell peppers baked",
  "sundae-supreme": "file:Chocolate Ice Cream Sundae (5076304681).jpg",
  "tandoori-platter": "wiki:Tandoori chicken",
  "tom-yum-soup": "wiki:Tom yum",
  "tomahawk-steak": "search:grilled ribeye steak bone",
  "tteokbokki": "search:tteokbokki rice cakes",
  "veggie-burger": "file:Veggie burger on plate (Unsplash).jpg",
  "waffle-cone-duo": "wiki:Ice cream cone",
  "wagyu-beef-don": "search:gyudon beef bowl",
  // Chosen by eye from Commons categories on December 23, 2026.
  "adana-kebab": "file:Adana kebab.jpg",
  "almond-croissant": "file:Almond croissant - Coffee Club 2025-03-12.jpg",
  "bacon-and-eggs": "file:Big brekkie at La Cachette cafe December 2022.jpg",
  "banh-xeo": "file:Bahn Xeo (24061366245).jpg",
  "bbq-chicken": "file:Chicken BBQ.jpg",
  "beef-and-broccoli": "file:Beef and broccoli stir fry.jpg",
  "beef-bourguignon": "file:Assiette de bœuf bourguignon en janvier 2022.JPG",
  "beef-chow-fun": "file:Beef chow fun.jpg",
  "belgian-waffle": "file:Waffles with Strawberries.jpg",
  "biscuits-and-gravy": "file:Gfp-biscuits-and-gravy.jpg",
  "blt-sandwich": "file:Mmm... BLT for me! (5487341380).jpg",
  "blueberry-muffin": "file:2019-11-25 10 11 48 A homemade blueberry muffin with the wrapper taken off in the Dulles section of Sterling, Loudoun County, Virginia.jpg",
  "bouillabaisse": "file:Bouillabaisse at restaurant Palmia Greenport.jpg",
  "bowl-of-chili": "file:Bowl of chili.jpg",
  "bulgogi": "file:Bulgogi 2.jpg",
  "bun-cha": "file:Bún chả Hàng Mành (2).jpg",
  "bun-thit-nuong": "file:Bun thit nuong.jpg",
  "burnt-ends": "file:Beef brisket burnt ends.jpg",
  "cacio-e-pepe": "file:Cacio e pepe.jpg",
  "caesar-salad": "file:Caesar salad (2).jpg",
  "california-roll": "file:3 pieces of Sushi.jpg",
  "calzone": "file:Pizza Katowice (1).jpg",
  "caprese-salad": "file:Caprese-1 (tigher crop).jpg",
  "carnitas-plate": "file:Carnitas, Food in Antigua.jpg",
  "cha-gio": "file:Vietnamese fried spring rolls in Ho Chi Minh City, Vietnam.jpg",
  "cheese-quesadilla": "file:01 Quesadillas con guacamole.jpg",
  "chicken-fajitas": "file:4004 - Zermatt - Restaurant Weisshorn.JPG",
  "chicken-pot-pie": "file:191-365 Chicken Pot Pie.jpg",
  "chicken-tikka-masala": "file:Chicken tikka masala (cropped).jpg",
  "chili-dog": "file:Chili dog with fries.jpg",
  "chirashi-bowl": "file:Chirashi 01.jpg",
  "cinnamon-roll": "file:Baker Boys - Cinnamon Apple Pull Apart.jpg",
  "cioppino": "file:Cioppino.jpg",
  "clam-chowder": "file:Quail 07 bg 041506.jpg",
  "com-tam": "file:Cơm tấm SG ở chợ BL ng8th4n2023 (dĩa cơm sườn trứng chả) (3).jpg",
  "corned-beef-hash": "file:9215Corned beef hash 01 (cropped).jpg",
  "croque-madame": "file:Croque Madame (405043479).jpg",
  "croque-monsieur": "file:Croque monsieur.jpg",
  "cuban-sandwich": "file:Tampa Cuban Sandwich.jpg",
  "dal-makhani": "file:Dal makhani.JPG",
  "deep-dish-pizza": "file:Chicago-style Pizza Slice.jpg",
  "double-cheeseburger": "file:Double Cheeseburger.jpg",
  "eggplant-parmesan": "file:Parmiggiana - Pizza 500 2024-11-16.jpg",
  "fattoush": "file:Fattoush 1.JPG",
  "fettuccine-alfredo": "file:Fettuccine Alfredo originals.jpg",
  "four-cheese-pizza": "file:Pizza argentina de cuatro quesos con aceitunas verdes y negras.jpg",
  "french-dip": "file:Cheddar French Dips with Simple Au Jus.jpg",
  "fresh-baked-scones": "file:Cheddar thyme scones.jpg",
  "fried-calamari": "file:Fried squid rings calamari served with lemon wedges and dipping sauce.jpg",
  "fried-chicken": "file:2 Piece Fried Chicken (Dark meat) - Hominy Grill, Charleston.jpg",
  "fried-egg-burger": "file:Sausage egg with cheese hamburger in home.jpg",
  "fried-shrimp": "file:Fried Shrimp, July 2025.jpg",
  "frozen-yogurt": "file:Cup of Frozen Yogurt (15840156083).jpg",
  "fruit-danish": "file:Glazed apple Danish.jpg",
  "galbi": "file:Korean beef short ribs.jpg",
  "gelato": "file:Enjoying some gelato.jpeg",
  "gemista": "file:Gemista.jpg",
  "general-tso-s-chicken": "file:Flickr spine 472065553--General Tso's Chicken.jpg",
  "gnocchi": "file:Gnocchi di ricotta burro e salvia.jpg",
  "grilled-octopus": "file:Grilled octopus - Other Mama - March 2019 02.jpg",
  "grilled-pork-chop": "file:Alex Munsell 2015-05-20 (Unsplash Yr4n8O 3UPc).jpg",
  "gyoza": "file:Gyoza (52769973678).jpg",
  "hawaiian-pizza": "file:\" (a picture by david adam kess, amazing pizza, pic. bb2 Photography by David Adam Kess.jpg",
  "huevos-rancheros": "file:Huevos rancheros with carnitas.jpg",
  "ice-cream-sandwich": "file:Ice Cream Sandwich (7623691206).jpg",
  "imam-bayildi": "file:Imam bayıldı.jpg",
  "khao-soi": "file:JOH 5227 - Lotus of Siam.jpg",
  "kibbeh": "file:Kibbeh3.jpg",
  "kimbap": "file:Gimbap (pixabay).jpg",
  "korean-fried-chicken": "file:BBQ Yangnyeom chicken Korean fried chicken.jpg",
  "lasagna": "file:Lasagne - stonesoup.jpg",
  "lentil-soup": "file:EgFoodLentilSoup.jpg",
  "loaded-nachos": "file:Nachos-cheese.jpg",
  "lobster-tail": "file:Lobster tail with sides.JPG",
  "manti": "file:Manti 20100213 008.jpg",
  "masala-dosa": "file:Ghee Masala Dosa.jpg",
  "meatball-sub": "file:Mmm...meatball sub (5183008075).jpg",
  "mole-poblano": "file:Comidas de méxico 02.jpg",
  "moules-frites": "file:Moules frites wth rose and pastis.JPG",
  "new-york-strip": "file:Chili-rubbed NY strip steak from Eddie V's in Boca Raton, Florida.jpg",
  "okonomiyaki": "file:Okonomiyaki (4542720537).jpg",
  "pad-kra-pao": "file:2017 0426 Mu krop phat kaphrao khai dao rat khao in Ayutthaya.jpg",
  "pad-see-ew": "file:Beef Pad See Eiw Noodles, Egg, Chinese Broccoli ($10.95).jpg",
  "papaya-salad": "file:Som Tom (Papaya Salad) - Little Thai 2024-06-14.jpg",
  "pastitsio": "file:Pastitsio homemade.jpg",
  "pastrami-on-rye": "file:Ben's Best Deli Rego Park pastrami sandwich.jpg",
  "patty-melt": "file:Finished patty melt, cut open.jpg",
  "penne-alla-vodka": "file:PenneAllaVodka.jpg",
  "philadelphia-roll": "file:Philly roll.jpg",
  "pide": "file:Exotic vegetable pide, Bengaluru (2026).jpg",
  "pozole": "file:El pozole de Jalisco.JPG",
  "ratatouille": "file:Ratatouille home cooked.jpg",
  "red-curry": "file:Kaeng phet mu.jpg",
  "rogan-josh": "file:Rogan Josh Kashmiri.jpg",
  "salmon-nigiri": "file:Mississauga - 3 (15110658833).jpg",
  "samosas": "file:Samosa 4.jpg",
  "seafood-boil": "file:Cajun Seafood Boil, Dec 2025.jpg",
  "seared-scallops": "file:Bistro Jeanty - Sarah Stierch - May 2018 07.jpg",
  "shio-ramen": "file:Bowl of shio ramen with pork.jpg",
  "shish-tawook": "file:Tavuk Şiş.jpg",
  "shrimp-and-grits": "file:Shrimp and grits at the Green Goddess.jpg",
  "sicilian-pizza": "file:Noble Roman's Craft Pizza & Pub, Greenwood - June 2022 - Sarah Stierch 09.jpg",
  "smoked-salmon-bagel": "file:Liat Portal for Foodie Disorder - Homemade Lox Bagel with Israeli Salad.jpg",
  "smoked-sausage-plate": "file:Pulled pork, jalapeno sausage, collard greens, and baked beans - Cambridge, MA.jpg",
  "soft-serve-cone": "file:Soft Ice cream.jpg",
  "soup-dumplings": "file:Xiaolongbao by Miya.m in YongKang Street, Taipei.jpg",
  "spaghetti-and-meatballs": "file:Spaghetti and meatballs 1.jpg",
  "spanakopita": "file:Spanakopita.jpg",
  "steamed-mussels": "file:Portarlington Mussels.jpg",
  "strawberry-crepes": "file:Crepe with LaFrance and strawberries and fresh cream in it.jpg",
  "stuffed-grape-leaves": "file:Yaprak sarma, Kayseri style.jpg",
  "supreme-pizza": "file:Pesto Tossed Supreme Pizza Mmmm! (28582258724).jpg",
  "surf-and-turf": "file:Surf and turf (1).JPG",
  "sweet-and-sour-pork": "file:Sweet and Sour Pork with Mint.jpg",
  "t-bone-steak": "file:2018-02-19 212112 T-Bone Steak in Sydney anagoria.jpg",
  "tacos-al-pastor": "file:Al pastor tacos 2.jpg",
  "takoyaki": "file:Niku Tokidoki Lemon Sour Foods 20220807-09.jpg",
  "tamales": "file:Tamales out of the back of a car, Shady Hills, Florida.jpg",
  "temaki": "file:Ikura temaki zushi by Adonis Chen in Taipei.jpg",
  "tempura-udon": "file:Niku-gobo-ten Udon in Sukesan Udon JR Nagoya Station Pop-Up Restaurant - 1.jpg",
  "tofu-stir-fry": "file:Stir-fry spinach with tofu - Golden white jade and Green Parrot (菠菜炒豆腐 - 金鑲白玉板，紅嘴綠鸚哥)(1).jpg",
  "tsukemen": "file:Tsukemen bowls.jpg",
  "tuna-melt": "file:Tuna Melt - Cafe de la mer 2024-04-17.jpg",
  "turkey-burger": "file:Turkey and cranberry burger from Ingrid's in Whistler (12209834745).jpg",
  "unagi-don": "file:Tokyo Chikuyotei Unadon01s2100.jpg",
  "vegetable-curry": "file:Vegetable curried rice (8321906892).jpg",
  "veggie-omelette": "file:At New York City 2024 137.jpg",
  "veggie-pizza": "file:Vegetarian pizza.jpg",
  "vindaloo": "file:Beef Vindaloo - Chilli Mama, Chadstone (3014236693).jpg",
  "wedge-salad": "file:Wedge salad with blue cheese dressing - San Francisco, CA.jpg",
  "wonton-soup": "file:Bowl of wonton soup.JPG",
  "yakisoba": "file:Yakisoba - 01.jpg",
  "yangzhou-fried-rice": "file:Chinese fried rice by stu spivack in Cleveland, OH.jpg",
  // Second photos of a dish, dealt only once a crowded cuisine runs out.
  "banh-xeo-2": "file:Một đĩa bánh xèo.jpg",
  "beef-chow-fun-2": "file:Beefchowfoon.jpg",
  "bun-thit-nuong-2": "file:Saigon Bun thit nuong.jpg",
  "carnitas-plate-2": "file:CarnitasMercadodeAntojitos.JPG",
  "cheese-quesadilla-2": "file:01 Blue Corn Quesadillas.jpg",
  "chicken-tikka-masala-2": "file:Chicken Tikka Masala on White Plate with Spoon.jpg",
  "com-tam-2": "file:Cơm tấm sườn chả ở quán Quê hương đường NS, ng28th8n2022 (4).jpg",
  "dal-makhani-2": "file:Dal Makhani 01.jpg",
  "general-tso-s-chicken-2": "file:General Tso's Chicken, The Great Wall Bar & Restaurant, Tilbury, Ontario, 2026-09-07 01.jpg",
  "khao-soi-2": "file:Khao soi (5357376871).jpg",
  "kimbap-2": "file:Gimbap 7.jpg",
  "korean-fried-chicken-2": "file:Korean fried chicken yangnyeom.jpg",
  "masala-dosa-2": "file:A plate of South Indian Masala Dosa.jpg",
  "pad-kra-pao-2": "file:Ka-phrao mu (basil fried pork) with rice & egg, Bangkok, 2019-03-31 (2).jpg",
  "pad-see-ew-2": "file:Pad See Ew.jpg",
  "papaya-salad-2": "file:Som tam 1.jpg",
  "pozole-2": "file:Pozole Rojo Mexicano.jpg",
  "red-curry-2": "file:Roast Duck Red Curry - Siam Siam 2025-09-07.jpg",
  "rogan-josh-2": "file:Mutton rogan josh in blue bowl.jpg",
  "soup-dumplings-2": "file:Xiaolongbao Shanghai.jpg",
  "tacos-al-pastor-2": "file:Bakersfield – November 2023 - Sarah Stierch 08.jpg",
  "tamales-2": "file:Tamales in Clarksdale, MS.jpg",
  "wonton-soup-2": "file:Wonton Noodles Soup (Clovis Ca. 93612).jpg",
  "yangzhou-fried-rice-2": "file:Yangzhou fried rice and drinks 25-09-2019.jpg",
};

// Photos of a US chain's own menu item, chosen by eye on December 23, 2026.
// The file or its Commons category must name the chain and the exact item: no
// other country's version, no look-alike, no substituted ingredients. `crop`
// is the left, top, width and height to keep, as fractions.
const CHAIN_SOURCES: Record<string, { file: string; crop?: [number, number, number, number] }> = {
  "mcdonald-s-big-mac": { file: "Big Mac hamburger edit.jpg" },
  "mcdonald-s-quarter-pounder-with-cheese": { file: "McDonald's Quarter Pounder with Cheese, United States.jpg" },
  "mcdonald-s-chicken-mcnuggets": { file: "6 chicken Mcnuggets.JPG" },
  "mcdonald-s-mcchicken": { file: "McD-McChicken.jpg" },
  "mcdonald-s-filet-o-fish": { file: "McDonald's Filet-O-Fish sandwich (1).jpg" },
  "mcdonald-s-double-cheeseburger": { file: "McDonald's Double Cheeseburger.JPG" },
  "mcdonald-s-egg-mcmuffin": { file: "McD-Egg-McMuffin.jpg" },
  "chick-fil-a-chick-fil-a-chicken-sandwich": { file: "ChickFilA-ChickenSandwich.jpg" },
  "chick-fil-a-chick-fil-a-nuggets": { file: "2022-04-13 19 17 09 Chicken nuggets from Chick-fil-A at the Wingate by Wyndham hotel in Chantilly, Fairfax County, Virginia.jpg" },
  "taco-bell-chalupa-supreme": { file: "Chalupa taco bell.jpg" },
  "taco-bell-mexican-pizza": { file: "2019-01-22 21 07 29 A Mexican pizza from Taco Bell in the Franklin Farm section of Oak Hill, Fairfax County, Virginia.jpg" },
  "taco-bell-nachos-bellgrande": { file: "2021-10-09 21 29 14 Taco Bell nachos at the Royal Kona Resort in Kailua-Kona, Hawaii County, Hawaii.jpg" },
  "wendy-s-spicy-chicken-sandwich": { file: "2020-03-25 20 29 59 A Spicy Chicken Sandwich from Wendy's in the Franklin Farm section of Oak Hill, Fairfax County, Virginia.jpg" },
  "wendy-s-jr-bacon-cheeseburger": { file: "Wendy's Junior Bacon Cheeseburger (25966851986).jpg" },
  "burger-king-whopper-with-cheese": { file: "WHOPPER with Cheese, at Burger King (2014.05.04).jpg" },
  "burger-king-original-chicken-sandwich": { file: "BK Original Chicken Sandwich.JPG" },
  "burger-king-impossible-whopper": { file: "Impossible Whopper 1.jpg" },
  "burger-king-croissan-wich": { file: "Burger King Sausage Croissanwich (23381873185).jpg" },
  "subway-meatball-marinara": { file: "Meatball Sub.jpg", crop: [0.34, 0.1, 0.66, 0.9] },
  "subway-spicy-italian": { file: "Footlong Spicy Italian from Subway (51960675099).jpg" },
  "subway-turkey-breast": { file: "6 inch Subway turkey sandwich - September 2022 - Sarah Stierch.jpg" },
  "panda-express-the-original-orange-chicken": { file: "Panda Express side of Orange Chicken (27627715120).jpg" },
  "popeyes-bonafide-chicken": { file: "Popeyes Louisiana Kitchen Fried Chicken (27521491564).jpg" },
  "popeyes-chicken-tenders": { file: "Popeye's Louisiana Kitchen Chicken Tenders (16142076466).jpg" },
  "kfc-original-recipe-chicken": { file: "Original Recipe Kentucky Fried Chicken (16987782867).jpg" },
  "kfc-extra-crispy-chicken": { file: "2021-05-28 20 42 09 An extra crispy fried chicken breast from Kentucky Fried Chicken in Rochelle Park Township, Bergen County, New Jersey.jpg" },
  "kfc-kfc-chicken-sandwich": { file: "KFC Chicken sandwich - October 2024 - Sarah Stierch.jpg" },
  "arby-s-classic-roast-beef": { file: "Arbys Roast Beef Sandwich.jpg" },
  "jack-in-the-box-jumbo-jack": { file: "Jack In The Box Jumbo Jack (close up) (15620925278).jpg" },
  "five-guys-cheeseburger": { file: "Five Guys cheeseburger.jpg" },
  "five-guys-bacon-cheeseburger": { file: "Regular bacon cheeseburger from Five Guys 3.jpg" },
  "five-guys-veggie-sandwich": { file: "Veggie Sandwich with Cheese - Five Guys 2023-10-21.jpg" },
  "in-n-out-double-double": { file: "In n out double-double.jpg" },
  "in-n-out-cheeseburger": { file: "In-N-Out Cheeseburger.jpg" },
  "culver-s-crispy-chicken-sandwich": { file: "Culver's Crispy Chicken Sandwich with Cheese curds (2).jpg", crop: [0.1, 0.05, 0.55, 0.95] },
  "culver-s-north-atlantic-cod-filet-sandwich": { file: "Culver's Cod Filet Sandwich.jpg" },
  "raising-cane-s-the-box-combo": { file: "The Box Combo.jpg" },
  "raising-cane-s-3-finger-combo": { file: "Raising Cane's 3 Finger Combo.jpg" },
  "raising-cane-s-caniac-combo": { file: "The Caniac Combo.jpg" },
  "carl-s-jr-western-bacon-cheeseburger": { file: "Carl's Jr. Western bacon cheeseburger.JPG" },
  "hardee-s-frisco-burger": { file: "Hardee's Frisco Angus Burger (51428238908).jpg" },
  "shake-shack-shackburger": { file: "Shake Shack burger and fries (14129412503).jpg", crop: [0, 0, 0.62, 1] },
  "shake-shack-chicken-shack": { file: "Chick'n Shack, Crispy chicken breast with lettuce, pickles and buttermilk herb mayo - 25358869034.jpg", crop: [0.5, 0.3, 0.5, 0.7] },
  "shake-shack-shroom-burger": { file: "'Shroom Burger (Shake Shack) 2024.JPG" },
  "pizza-hut-meat-lover-s-pizza": { file: "Pizza Hut Meat Lover's pizza.JPG" },
  "dairy-queen-crispy-chicken-sandwich": { file: "DQ Crispy Chicken sandwich.JPG" },
  "dairy-queen-chili-cheese-dog": { file: "Chili Cheese Dog at the Dairy Queen Grill and Chill, New Georgia GA.jpg", crop: [0.2, 0.3, 0.6, 0.65] },
  "ihop-original-buttermilk-pancakes": { file: "IHOP pancakes and hashbrowns 20130714-136-of-365.jpg" },
  "denny-s-club-sandwich": { file: "Club house sandwich from Denny's (3313737164).jpg" },
  "denny-s-moons-over-my-hammy": { file: "MOONS OVER MY HAMMY.jpg" },
  "olive-garden-fettuccine-alfredo": { file: "2020-03-14 21 40 07 Fettuccine Alfredo at the Olive Garden in Fair Lakes, Fairfax County, Virginia.jpg" },
  "olive-garden-lasagna-classico": { file: "2020-03-14 21 43 03 Lasagna Classico at the Olive Garden in Fair Lakes, Fairfax County, Virginia.jpg" },
  "applebee-s-boneless-wings": { file: "2017-10-04 21 29 29 Honey-barbecue boneless buffalo wings with ranch dressing and celery stalks at the Applebee's on Virginia State Route 7 (Harry Byrd Highway) in Countryside, Loudoun County, Virginia.jpg" },
  "outback-steakhouse-bloomin-onion": { file: "Bloomin' Onion (4217304091).jpg" },
  "longhorn-steakhouse-flo-s-filet": { file: "Flo's Filet at Longhorn Steakhouse.jpg" },
  "longhorn-steakhouse-outlaw-ribeye": { file: "Longhorn Outlaw Ribeye with Broccoli.jpg" },
  "longhorn-steakhouse-renegade-sirloin": { file: "Longhorn Renegade Sirloin.jpg" },
  "longhorn-steakhouse-parmesan-crusted-chicken": { file: "Longhorn Parmesan Crusted Chicken.jpg" },
  "jack-in-the-box-breakfast-jack": { file: "Jack In The Box Breakfast Sandwich (close up) (15299810211).jpg" },
  "jack-in-the-box-supreme-croissant": { file: "Jack In The Box Supreme and Sausage Croissants (26120987648).jpg", crop: [0.07, 0.28, 0.42, 0.65] },
  "chipotle-chicken-burrito-bowl": { file: "Chipotle burrito bowl - October 2024 - Sarah Stierch.jpg" },
  "wingstop-classic-wings": { file: "Wingstop wings.jpg", crop: [0.28, 0.3, 0.55, 0.62] },
  "firehouse-subs-firehouse-meatball": { file: "Firehouse Subs medium meatball sub.jpeg" },
  "el-pollo-loco-fire-grilled-chicken": { file: "El Pollo Loco Meal.jpg", crop: [0.05, 0.35, 0.8, 0.6] },
  "cracker-barrel-chicken-n-dumplins": { file: "Chicken & dumplings 953.jpg", crop: [0.15, 0.2, 0.7, 0.6] },
  "cracker-barrel-southern-fried-chicken": { file: "Southern Fried 3951.jpg" },
  "applebee-s-bourbon-street-chicken-and-shrimp": { file: "Applebee's meal.jpg" },
  "buffalo-wild-wings-boneless-wings": { file: "Buffalo Wild Wings Parmesan Garlic Boneless Wings (16083476037).jpg" },
  "the-cheesecake-factory-avocado-eggrolls": { file: "Avocado Eggrolls from Cheesecake Factory.jpeg" },
  "red-robin-gourmet-cheeseburger": { file: "Red Robin burger.jpg" },
  "portillo-s-italian-beef": { file: "Portillos Italian Beef Sandwich.jpg" },
  "portillo-s-chicago-style-hot-dog": { file: "Chicago-style hot dog.jpg" },
  "portillo-s-maxwell-street-polish": { file: "Maxwell Street Polish from Portillo's 01.jpg" },
  "wendy-s-bacon-egg-and-cheese-english-muffin": { file: "Bacon Egg and Cheese Sandwich at Wendys, Lost Mountain GA.jpg", crop: [0.18, 0.4, 0.46, 0.52] },
  "popeyes-classic-chicken-sandwich": { file: "Popeyes chicken sandwich.jpg", crop: [0.05, 0.22, 0.88, 0.6] },
  "arby-s-beef-n-cheddar": { file: "Arby's cheddar melt.jpg" },
  "whataburger-whataburger": { file: "Whataburger food.jpg", crop: [0.36, 0.22, 0.54, 0.78] },
  "in-n-out-hamburger": { file: "In-N-Out Hamburger (43652597142).jpg" },
  "five-guys-hamburger": { file: "2020-04-19 18 54 47 A hamburger and french fries on a paper plate from Five Guys in the Franklin Farm section of Oak Hill, Fairfax County, Virginia.jpg", crop: [0.18, 0.04, 0.76, 0.68] },
  "raising-cane-s-the-sandwich-combo": { file: "The 3 Finger Combo at Raising Cane’s in Bloomington, Indiana.jpg", crop: [0, 0.27, 0.92, 0.64] },
  "jersey-mike-s-jersey-shore-s-favorite": { file: "Jersey Shore's Favorite at Jersey Mike's (provolone, ham, and cappacuolo).jpg", crop: [0.12, 0.24, 0.82, 0.62] },
  "jimmy-john-s-j-j-b-l-t": { file: "Jimmy John's 8-inch JJBLT (29822324851).jpg" },
  "noodles-and-company-wisconsin-mac-and-cheese": { file: "Noodles & Company macaroni.jpg" },
  "waffle-house-classic-waffle": { file: "Waffle, Baytree Waffle House, Remerton.jpg" },
  "waffle-house-all-star-special": { file: "Waffle House All Star.jpg" },
  "tgi-fridays-loaded-potato-skins": { file: "Loaded potato skins topped with cheese and bacon bits and served with ranch dressing.jpg" },
  "steak-n-shake-single-steakburger-with-cheese": { file: "Steak 'n Shake - October 2023 - Sarah Stierch 03.jpg", crop: [0.03, 0.24, 0.95, 0.58] },
  "texas-roadhouse-steak-kabob": { file: "Texas Roadhouse 2.jpg", crop: [0, 0.34, 0.74, 0.66] },
  "buffalo-wild-wings-traditional-wings": { file: "Buffalo Wild Wings - 33549464081.jpg" },
  "smashburger-bbq-bacon-cheddar": { file: "Smashburger BBQ bacon cheddar burger with deep-fried onions (1).jpg" },
  "smashburger-truffle-mushroom-swiss": { file: "Smashburger (8739484384).jpg", crop: [0.02, 0.36, 0.96, 0.62] },
  "subway-black-forest-ham": { file: "2019-10-19 19 31 55 A black forest ham foot-long sandwich from Subway with American cheese, black olives, cucumbers, lettuce, pickles, tomatoes, red onions, regular mayonnaise, oil, red wine vinegar.jpg" },
  "taco-bell-cheese-quesadilla": { file: "2019-01-22 21 01 02 A cheese quesadilla from Taco Bell in the Franklin Farm section of Oak Hill, Fairfax County, Virginia.jpg" },
  "white-castle-cheese-slider": { file: "2021-07-23 18 53 02 A slider at the White Castle on Piaget Avenue in Clifton, Passaic County, New Jersey.jpg" },
};

// Chains and brands whose cups, wrappers or plates show up in Commons food
// photos. Matched against the file title; still look at every new pick.
const BRANDED =
  /burger[ _-]?king|smash[ _-]?burger[ _,-]+(village|restaurant|store|location)|smashburger|mcdonald|mcdouble|big[ _-]?mac|wendy'?s|kfc|taco[ _-]?bell|subway|chipotle|five[ _-]?guys|in-n-out|shake[ _-]?shack|starbucks|dunkin|ben[ _-]?(and|&|_)[ _-]?jerry|baskin|dairy[ _-]?queen|omaha[ _-]?steaks|domino|pizza[ _-]?hut|papa[ _-]?john|applebee|chili'?s|olive[ _-]?garden|denny|ihop|waffle[ _-]?house|panda[ _-]?express|popeyes|chick-fil-a|white[ _-]?castle|sonic|arby|jack[ _-]?in[ _-]?the[ _-]?box|carl'?s[ _-]?jr|hardee/i;

const FREE_LICENSE = /^(cc0|public domain|pd\b|cc[ -]by(-sa)?[ -][\d.]+)/i;

interface CommonsFile {
  title: string;
  thumbUrl: string;
  pageUrl: string;
  mime: string;
  width: number;
  height: number;
  author: string;
  license: string;
  licenseUrl?: string;
}

function parseArgs() {
  const chains = process.argv.includes("--chains");
  const args = process.argv.slice(2).filter((arg) => arg !== "--chains");
  const only = new Set<string>();
  const pick: Record<string, number> = {};
  const source: Record<string, string> = {};
  for (let i = 0; i < args.length; i += 2) {
    const [flag, value] = [args[i], args[i + 1] ?? ""];
    const [slug, ...rest] = value.split("=");
    if (flag === "--only") value.split(",").forEach((s) => only.add(s.trim()));
    else if (flag === "--pick") {
      pick[slug] = Number(rest[0]);
      only.add(slug);
    } else if (flag === "--source") {
      source[slug] = rest.join("=");
      only.add(slug);
    }
  }
  return { chains, only, pick, source };
}

async function getJson(url: string): Promise<any> {
  const res = await fetch(url, { headers: { "User-Agent": UA } });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}

const stripHtml = (html: string) =>
  html.replace(/<[^>]*>/g, "").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();

// Flickr imports read "Name from City, Country"; bot-filled ones read "No
// machine-readable author provided. Name assumed (...)". Keep just the name.
function cleanAuthor(raw: string): string {
  const assumed = /^No machine-readable author provided\. (.+?) assumed/.exec(raw);
  const name = (assumed ? assumed[1] : raw)
    .replace(/^by\s+/i, "")
    .replace(/( - https?:|The original uploader was| at (the )?English Wiki).*$/, "")
    .replace(/ from [^,]+(,.*)?$/, "")
    .split(" / ")[0]
    .trim();
  return name.slice(0, 60);
}

function toFile(page: any): CommonsFile | null {
  const info = page?.imageinfo?.[0];
  const meta = info?.extmetadata;
  if (!info || !meta) return null;
  return {
    title: page.title,
    thumbUrl: info.thumburl || info.url,
    pageUrl: info.descriptionurl,
    mime: info.mime,
    width: info.width,
    height: info.height,
    author: stripHtml(meta.Attribution?.value || "") || cleanAuthor(stripHtml(meta.Artist?.value || "")),
    license: stripHtml(meta.LicenseShortName?.value || ""),
    licenseUrl: meta.LicenseUrl?.value,
  };
}

function usable(f: CommonsFile | null, ownBrand = false): f is CommonsFile {
  return (
    !!f &&
    /jpe?g|png|webp/.test(f.mime) &&
    FREE_LICENSE.test(f.license) &&
    f.width >= 500 &&
    // CC BY licenses need a name to credit.
    !!f.author &&
    !/^unknown/i.test(f.author) &&
    // Very wide panoramas crop badly onto a portrait card.
    f.width / f.height < 2.2 &&
    // A suggested dish sits on a real restaurant's card, so its example photo
    // must not show (or be titled after) another brand's packaging or plates.
    // A chain's own item is the exception.
    (ownBrand || !BRANDED.test(f.title))
  );
}

const IMAGEINFO = {
  prop: "imageinfo",
  iiprop: "url|mime|size|extmetadata",
  iiurlwidth: "900",
  iiextmetadatafilter: "Artist|Attribution|LicenseShortName|LicenseUrl",
  format: "json",
};

async function fromFile(name: string, ownBrand = false): Promise<CommonsFile[]> {
  const data = await getJson(
    `${COMMONS_API}?${new URLSearchParams({ action: "query", titles: `File:${name}`, ...IMAGEINFO })}`
  );
  return Object.values<any>(data.query?.pages || {}).map(toFile).filter((f) => usable(f, ownBrand));
}

async function fromWikipedia(title: string): Promise<CommonsFile[]> {
  const summary = await getJson(
    `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, "_"))}`
  ).catch(() => null);
  const src: string | undefined = summary?.originalimage?.source;
  // Only files hosted on Commons are freely licensed; English Wikipedia's own
  // uploads can be non-free.
  if (!src || !src.includes("/wikipedia/commons/")) return [];
  // The URL carries tracking parameters; the file name is the last path part.
  return fromFile(decodeURIComponent(new URL(src).pathname.split("/").pop()!));
}

async function fromSearch(query: string): Promise<CommonsFile[]> {
  const data = await getJson(
    `${COMMONS_API}?${new URLSearchParams({
      action: "query",
      generator: "search",
      gsrsearch: `${query} filetype:bitmap`,
      gsrnamespace: "6",
      gsrlimit: "15",
      ...IMAGEINFO,
    })}`
  );
  return Object.values<any>(data.query?.pages || {})
    .sort((a, b) => a.index - b.index)
    .map(toFile)
    .filter((f) => usable(f));
}

async function fetchChains(only: Set<string>) {
  const manifestPath = path.join(ROOT, "server", "chain-photos.json");
  const manifest: Record<string, DishPhoto> = JSON.parse(fs.readFileSync(manifestPath, "utf-8"));
  fs.mkdirSync(path.join(OUT_DIR, "approved"), { recursive: true });
  for (const [key, { file: name, crop }] of Object.entries(CHAIN_SOURCES)) {
    if (only.size ? !only.has(key) : manifest[key]) continue;
    const [file] = await fromFile(name, true);
    const res = file && (await fetch(file.thumbUrl, { headers: { "User-Agent": UA } }));
    if (!res?.ok) {
      console.warn(`  ${key}: ${file ? `download failed (HTTP ${res.status})` : `nothing usable for "${name}"`}`);
      continue;
    }
    const tmp = path.join(OUT_DIR, "approved", `${key}.tmp`);
    fs.writeFileSync(tmp, Buffer.from(await res.arrayBuffer()));
    const cut: string[] = [];
    if (crop) {
      const [w, h] = execFileSync("magick", ["identify", "-format", "%w %h", tmp], { encoding: "utf-8" }).split(" ").map(Number);
      const [x, y, cw, ch] = [crop[0] * w, crop[1] * h, crop[2] * w, crop[3] * h].map(Math.round);
      cut.push("-crop", `${cw}x${ch}+${x}+${y}`, "+repage");
    }
    execFileSync("magick", [tmp, ...cut, "-resize", "900x1200>", "-strip", "-background", "white", "-flatten", "-quality", "75", `jpg:${tmp}`]);
    const version = createHash("sha1").update(fs.readFileSync(tmp)).digest("hex").slice(0, 10);
    const out = `dishes/approved/${key}-${version}.jpg`;
    fs.renameSync(tmp, path.join(ROOT, "assets", out));
    if (manifest[key] && manifest[key].file !== out) fs.rmSync(path.join(ROOT, "assets", manifest[key].file), { force: true });
    manifest[key] = {
      file: out,
      author: requestedAuthor(file.author, file.pageUrl),
      license: file.license,
      licenseUrl: file.licenseUrl,
      pageUrl: file.pageUrl,
      version,
      ...(crop ? { cropped: true } : {}),
    };
    console.log(`  ${key}: ${file.title} (${file.license})`);
    await new Promise((r) => setTimeout(r, 300));
  }
  const sorted = Object.fromEntries(Object.entries(manifest).sort(([a], [b]) => a.localeCompare(b)));
  fs.writeFileSync(manifestPath, JSON.stringify(sorted, null, 2) + "\n");
  console.log(`Saved ${Object.keys(sorted).length} chain photos.`);
}

async function main() {
  const { chains, only, pick, source } = parseArgs();
  if (chains) return fetchChains(only);
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const manifest: Record<string, DishPhoto> = fs.existsSync(MANIFEST)
    ? JSON.parse(fs.readFileSync(MANIFEST, "utf-8"))
    : {};

  const names = [...new Set(Object.values(CUISINE_DISHES).flat().map((d) => d.name))];
  names.push(...Object.keys(SOURCES).filter((slug) => slug.endsWith("-2")));
  const todo = names.filter((n) => (only.size ? only.has(slugify(n)) : !manifest[slugify(n)]));
  console.log(`${todo.length} dish(es) to fetch`);

  for (const name of todo) {
    const slug = slugify(name);
    const src = source[slug] ?? SOURCES[slug] ?? `wiki:${name}`;
    const [kind, ...rest] = src.split(":");
    const q = rest.join(":");
    let files =
      kind === "wiki" ? await fromWikipedia(q) : kind === "file" ? await fromFile(q) : await fromSearch(q);
    // An article with no usable lead photo falls back to a search.
    if (!files.length && kind === "wiki") files = await fromSearch(`${name} food`);
    const taken = new Set(
      Object.entries(manifest).filter(([s]) => s !== slug).map(([, p]) => p.pageUrl)
    );
    const file = files.filter((f) => !taken.has(f.pageUrl))[pick[slug] ?? 0];
    if (!file) {
      console.warn(`  ${slug}: nothing usable for "${src}"`);
      continue;
    }
    const res = await fetch(file.thumbUrl, { headers: { "User-Agent": UA } });
    if (!res.ok) {
      console.warn(`  ${slug}: download failed (HTTP ${res.status})`);
      continue;
    }
    const out = path.join(OUT_DIR, `${slug}.jpg`);
    fs.writeFileSync(out, Buffer.from(await res.arrayBuffer()));
    // Resize only (no crop) and strip metadata to keep the repo small.
    execFileSync("magick", [out, "-resize", "900x1200>", "-strip", "-quality", "75", `jpg:${out}`]);
    manifest[slug] = {
      file: `dishes/${slug}.jpg`,
      author: requestedAuthor(file.author, file.pageUrl),
      license: file.license,
      licenseUrl: file.licenseUrl,
      pageUrl: file.pageUrl,
      version: createHash("sha1").update(fs.readFileSync(out)).digest("hex").slice(0, 10),
    };
    console.log(`  ${slug}: ${file.title} (${file.license})`);
    // Be gentle with the API.
    await new Promise((r) => setTimeout(r, 300));
  }

  const sorted = Object.fromEntries(Object.entries(manifest).sort(([a], [b]) => a.localeCompare(b)));
  fs.writeFileSync(MANIFEST, JSON.stringify(sorted, null, 2) + "\n");
  console.log(`Saved ${Object.keys(sorted).length} photos.`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
