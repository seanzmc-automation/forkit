# ForkIt launch content rights

Original source pages were reviewed November 18, 2026. The December 12 candidate uses the existing catalog, sounds and typefaces. The Apple screenshots were retaken December 25, 2026 from a standalone build, and the Apple previews, Play images and feature graphic on December 26. All use local sample rooms, a test participant and fictional contact information.

| Content | Source and conditions |
| --- | --- |
| Nearby restaurant data | Google Places supplies restaurant details for active rooms. Swipe and Match credit Google Maps and link any third-party data provider. Directions uses Google Maps. Match notifications retain the place ID and retrieve details from the live room. [Places policies](https://developers.google.com/maps/documentation/places/web-service/policies) and [Maps service terms](https://cloud.google.com/maps-platform/terms/maps-service-terms) |
| Dine Out artwork (December 11, 2026) | [23 AI-generated illustrations](../shared/menu-art.ts) created for ForkIt from text descriptions of Burger King, McDonald’s and Arby’s menu items. The cards identify the illustrations. Four original table settings use ForkIt’s crossed forks. No official brand photos or user-uploaded venue photos are included. They now appear only for an item with no licensed photo. |
| Chain menu photos (December 23, 2026) | 94 photographs of the exact item at 45 US chains, taken by members of the public and published on Wikimedia Commons under CC0, public domain, CC BY or CC BY-SA terms. Each was viewed and its file record checked for the chain, item and license. [The manifest](../server/chain-photos.json) records the creator, license, source and byte version, and the card and match screen display them. 18 are cropped and say so. These licenses cover the photograph only. The chains gave no permission, and some photos show their packaging. ForkIt uses the names and photos to identify the food and claims no affiliation. Remove a photo if a chain objects. |
| Suggested dishes | ForkIt marks suggestions and displays the creator, license and source alongside the resized photo. All 270 JPEGs match the byte versions in [the manifest](../server/dish-photos.json). 157 were added December 23, 2026, so that a room with many similar restaurants shows a different photo on every card. The six December 14 replacements were checked against their Commons license records on December 16. [Commons reuse guide](https://commons.wikimedia.org/wiki/Commons:Reusing_content_outside_Wikimedia) |
| Ceviche Tostada sample card | John Comeau photographed the tostadas in Puerto Vallarta. ForkIt crops and resizes the photograph and distributes the derivative under CC BY-SA 3.0. The card carries its credit, license, and source. [Original photo](https://commons.wikimedia.org/wiki/File:Tostadas_de_ceviche.jpg) and [license](https://creativecommons.org/licenses/by-sa/3.0/) |
| Invite link preview (December 22, 2026) | ForkIt’s app icon and Poppins over the Homemade Margherita Pizza photograph recorded below. |
| Homemade Ramen recipe card | Douglas Perkins released the photograph under CC0. The card carries its credit and source. Changed December 22, 2026, because the previous photo showed shrimp in a pork recipe. [Original photo](https://commons.wikimedia.org/wiki/File:Bowl_of_miso_ramen.jpg) |
| Personal recipes (candidate) | The organizer supplies text for a room that anyone with its code can join while voting is open. They must have permission to share it. Imported media and publisher images are excluded. Demonstrations use original fixture text. Keep moderation and rights review open before enabling this release. |
| Cook In recipes and menus | The 40 recipe methods and quantities (`r1`–`r40`) were written for ForkIt. Cards `r21`–`r40` reuse verified Wikimedia Commons JPEGs already listed in [the photo manifest](../server/dish-photos.json) and display their creator, license and source on each card. Sample restaurants are fictional. The US chain list identifies signature dishes using menu-item names. ForkIt does not claim an affiliation with those chains. Spoonacular lookup is disabled by default. Optional Gemini Maps-grounded results require returned source links. |
| Swipe and match sounds | The Pass and Yum sounds were synthesized from scratch for ForkIt, with no recordings or samples. The developer supplied the match chime, which was rebalanced for phone speakers. All three are 16-bit PCM WAV files. The match notification uses the same chime as the live room. |
| Brand and UI | The developer confirmed commercial rights to the supplied app icon and splash artwork. Poppins uses SIL OFL 1.1, Ionicons and Feather use MIT, and the Material Design icon font uses Apache 2.0. Copies of the relevant licenses are in [artwork notices](../assets/artwork-notices.json) and the app. |
| Store screenshots and demo | The captures use ForkIt’s own interface, preset aliases, local test rooms and existing menu photos. The screenshots show Homemade Margherita Pizza, Beef Bulgogi Bowl, Chicken Parmesan, and the Wagyu Burger and Prawn Laksa sample cards (Unsplash records below), plus a Margherita Pizza photo by Bex Walton (CC BY 2.0, credited on screen and listed in [the photo manifest](../server/dish-photos.json)). The Apple previews also show Chicken Tikka Masala, and the Play likes view lists it by name. Bella Napoli, The Grill House and Singapore Kitchen are fictional. |

## Requested Commons credits

The photographer requests **Sarah Stierch** with [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) on the source pages for [Steak Frites](https://commons.wikimedia.org/wiki/File:Reel_and_Brand_-_September_2021_-_Sarah_Stierch_05.jpg) and [Impossible Burger](https://commons.wikimedia.org/wiki/File:Impossible_Burger_-_Gott%27s_Roadside-_2018_-_Stierch.jpg). The same request covers the Seared Scallops, Sicilian Pizza, second Tacos al Pastor and Subway Turkey Breast photos. These pages list the account name Missvain in the author field. The [photo generator](../scripts/fetch-dish-photos.ts) applies the requested credit to every photo with her name in its title. Check the source page for any new photo before using it.

## Unsplash photographs

The 32 retained photographs and two replacements below each had an individual page offering the free Unsplash License. ForkIt displays the photographs as food illustrations. The two retired CDN images were removed because an original license page could not be verified. [Unsplash License](https://unsplash.com/license)

| ForkIt card | CDN asset | Original license record |
| --- | --- | --- |
| Avocado Toast Deluxe | `photo-1525351484163-7529414344d8` | [Original photo](https://unsplash.com/photos/bread-with-sunny-side-up-egg-served-on-white-ceramic-plate-FFqNATH27EM) |
| BBQ Brisket Tacos, Chicken Fajitas | `photo-1565299585323-38d6b0865b47` | [Original photo](https://unsplash.com/photos/cooked-tacos-lP5MCM6nZ5A) |
| Beef Bulgogi Bowl | `photo-1590301157890-4810ed352733` | [Original photo](https://unsplash.com/photos/cooked-food-on-white-ceramic-bowls-diDja86YL_M) |
| Beef Stir-Fry | `photo-1512058564366-18510be2db19` | [Original photo](https://unsplash.com/photos/bowl-of-fried-rice-oT7_v-I0hHg) |
| Brioche French Toast | `photo-1484723091739-30a097e8f929` | [Original photo](https://unsplash.com/photos/toast-bread-with-blueberry-on-black-plate-zcUgjyqEwe8) |
| Butter Chicken, Chicken Tikka Masala | `photo-1565557623262-b51c2513a641` | [Original photo](https://unsplash.com/photos/roti-and-meat-slices-with-sauce-on-plate-ZSukCSw5VV4) |
| Butter Croissant Basket | `photo-1555507036-ab1f4038808a` | [Original photo](https://unsplash.com/photos/two-brown-croissants-m9pzwmxm2rk) |
| Buttermilk Pancake Stack | `photo-1528207776546-365bb710ee93` | [Original photo](https://unsplash.com/photos/baked-pancake-with-blueberry-and-slice-of-banan-qp7WA8AV2x0) |
| Chicken Alfredo | `photo-1645112411341-6c4fd023714a` | [Original photo](https://unsplash.com/photos/a-plate-of-food-on-a-wooden-table-Jrvcg9My0B4) |
| Chicken Parmesan | `photo-1632778149955-e80f8ceca2e8` | [Original photo](https://unsplash.com/photos/a-plate-of-food-with-meat-and-broccoli-HhEfe0DeMiA) |
| Chorizo Breakfast Burrito | `photo-1626700051175-6818013e1d4f` | [Original photo](https://unsplash.com/photos/white-and-brown-food-on-white-ceramic-plate-Spp1G283dow) |
| Classic Carbonara | `photo-1764586119076-61711e8ed25a` | [Original photo](https://unsplash.com/photos/spaghetti-carbonara-served-in-a-metal-pan-with-cheese-8sdRfiPf4Qo) |
| Classic Eggs Benedict | `photo-1608039829572-78524f79c4c7` | [Original photo](https://unsplash.com/photos/egg-omelet-on-white-ceramic-plate-yNlMPbRLBTI) |
| Creamy Garlic Tuscan Chicken | `photo-1532550907401-a500c9a57435` | [Original photo](https://unsplash.com/photos/cooked-dish-mjcJ0FFgdWI) |
| Duck Confit | `photo-1504674900247-0877df9cc836` | [Original photo](https://unsplash.com/photos/three-plates-of-asian-food-on-wood-table--YHSwy6uqvk) |
| Fish Tacos | `photo-1551504734-5ee1c4a1479b` | [Original photo](https://unsplash.com/photos/taco-pizza-ZQf4jzkpz1k) |
| Korean Bibimbap | `photo-1553163147-622ab57be1c7` | [Original photo](https://unsplash.com/photos/food-photography-of-sandwich-and-cooked-meat-fU5_WBTXa_Y) |
| Lamb Shawarma Bowl | `photo-1541014741259-de529411b96a` | [Original photo](https://unsplash.com/photos/vegetable-salad-served-on-white-bowl-6UxD0NzDywI) |
| Lobster Bisque | `photo-1547592180-85f173990554` | [Original photo](https://unsplash.com/photos/vegetable-salad-KPDbRyFOTnE) |
| Shrimp Ramen | `photo-1569718212165-3a8278d5f624` | [Original photo](https://unsplash.com/photos/round-white-bowl-with-ramen-and-egg-rAyCBQTH7ws) |
| Mushroom Risotto | `photo-1476124369491-e7addf5db371` | [Original photo](https://unsplash.com/photos/risotto-on-white-ceramic-plate-qIPRTMulc-g) |
| One-Pan Lemon Herb Salmon | `photo-1467003909585-2f8a72700288` | [Original photo](https://unsplash.com/photos/salmon-fillet-with-salsa-and-red-wine-awj7sRviVXo) |
| Pepperoni Deep Dish | `photo-1513104890138-7c749659a591` | [Original photo](https://unsplash.com/photos/cheese-pizza-with-tomatoes-and-rosemary-MQUqbmszGGM) |
| Pho Bo | `photo-1582878826629-29b7ad1cdc43` | [Original photo](https://unsplash.com/photos/white-noodle-soup-with-green-leaf-vegetable-in-white-ceramic-bowl-08aic3qPcag) |
| Prawn Laksa | `photo-1617093727343-374698b1b08d` | [Original photo](https://unsplash.com/photos/pasta-dish-on-black-ceramic-plate-YpfRCe5lda0) |
| Salmon Sashimi Platter | `photo-1580822184713-fc5400e7fe10` | [Original photo](https://unsplash.com/photos/sushi-on-black-ceramic-plate-FBgCgJhPO2I) |
| Shakshuka | `photo-1590412200988-a436970781fa` | [Original photo](https://unsplash.com/photos/stainless-steel-fork-on-brown-ceramic-plate-422N7Nwq5XY) |
| Shrimp Scampi Linguine | `photo-1563379926898-05f4575a45d8` | [Original photo](https://unsplash.com/photos/cooked-noodles-with-shrimps-r01ZopTiEV8) |
| Spicy Pad Thai | `photo-1559314809-0d155014e29e` | [Original photo](https://unsplash.com/photos/cooked-shrimp-food-byTYXNHeVoU) |
| Steak Frites | `photo-1544025162-d76694265947` | [Original photo](https://unsplash.com/photos/roasted-ribs-with-sliced-tomatoes-and-potatoes-UeYkqQh4PoI) |
| Teriyaki Salmon Bowl | `photo-1633862472152-e3873eb1b3ff` | [Original photo](https://unsplash.com/photos/a-close-up-of-a-bowl-of-food-on-a-table-liRzVVBbxnM), checked December 7, 2026; replaced the photo it shared with One-Pan Lemon Herb Salmon |
| Thai Green Curry | `photo-1455619452474-d2be8b1e70cd` | [Original photo](https://unsplash.com/photos/flat-lay-photography-of-vegetable-soup-on-white-ceramic-cup-XoByiBymX20) |
| Truffle Margherita, Homemade Margherita Pizza | `photo-1574071318508-1cdbab80d002` | [Original photo](https://unsplash.com/photos/round-cooked-pizza-x00CzBt4Dfk) |
| Wagyu Burger, Smash Burgers | `photo-1568901346375-23c9450c58cd` | [Original photo](https://unsplash.com/photos/burger-with-lettuce-and-tomatoes-sc5sTPMrVfk) |
