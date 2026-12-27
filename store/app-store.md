# App Store listing (iOS)

**Local 1.0.9 DRAFT.** App Store Connect app 6819387031. Hold all uploads.
Use the 1.0.9 version page only after review. Keep the live 1.0.8 listing,
promotional text and shared App Information unchanged.
Character counts are in brackets; run `node store/check-lengths.js --fix` after edits.

## App Information (app-level)

**Name** [23 / 30]

```
ForkIt: Swipe to Decide
```

**Subtitle** [21 / 30]

```
Swipe right on dinner
```

**Primary category:** Food & Drink
**Secondary category:** Lifestyle

**Content rights:** "Does your app contain, show, or access third-party
content?" → **Yes**, and "I have the necessary rights". The app shows
restaurant data from Google Places with attribution in the app. Dine Out uses
ForkIt artwork, including labeled AI illustrations of selected menu items.
Photos of chain menu items and example dishes come from Wikimedia Commons and
carry their CC credits on each card.
The host accepts the sharing terms before inviting others to vote on personal recipes. Link imports exclude publisher images.
Cook In and sample restaurant stock photos use the Unsplash License (see
[content-rights.md](content-rights.md)). Gemini Maps grounding and spoonacular
are off in production; if either is turned on, update this answer first.

**Age rating:** see [review-and-privacy.md](review-and-privacy.md#age-rating).

## Version 1.0.9

Written for iOS build 37 (commit `258cf2e`, uploaded December 25, 2026) or later. Earlier 1.0.9 builds lack some of the features named here.

**Promotional text** [135 / 170] — editable any time without a new build.

```
Bring your own recipes or pick a nearby restaurant. Send one friend or a whole group a link and let everyone vote, even from a browser.
```

**Keywords** [98 / 100] — comma-separated, no spaces. Words already in the name
and subtitle (forkit, swipe, decide, right, dinner) are indexed already, so
they are left out here.

```
food,restaurant,group,friends,where to eat,what to eat,menu,dish,date night,lunch,recipe,vote,meal
```

**Description** [2267 / 4000]

```
Can't agree on dinner? Swipe right on recipes or nearby restaurants you'd try. Swipe left to pass. Tap Undo if you change your mind. Start on your own and invite someone when you're ready. No sign-in required.

COOK IN
Tap View recipe to check ingredients and steps before you vote. Change the servings, check off what you have and share the shopping list. Save a favorite to My Recipes without voting for it.

YOUR REGULARS
Choose the three meals your crew likes to cook or make a collection for next week. Add a recipe by name, type or paste the details, or preview a supported recipe link. Review the text before saving. Your library stays on this device.

To invite friends to vote on personal recipes, accept the sharing terms first. Anyone with the room code can join an open vote and read the recipes you picked. In Friends, tap Report or block to flag a recipe or block its author on this device.

DINE OUT
Choose breakfast, lunch or dinner and set a distance. Browse by restaurant or dish. Tap the sides of a restaurant card to see other options. ForkIt checks opening hours when available and labels suggestions, illustrations and sample places. Stick with Cook In if you prefer to skip location.

INVITE YOUR GROUP
Open Friends to share a link or six-character code. Your earlier votes count. A friend can open the app or choose Swipe in browser from the invitation page. Everyone gets the same choices and a food alias. You can see who has voted without seeing their picks.

HOW A MATCH WORKS
At least two people and more than half the group must agree. More than two of you? Invite a group. The match stays hidden until someone taps Everyone’s here, so friends can join late and still count.

For Cook In, agree on one recipe. For Dine Out, like the same restaurant, even if one person picks pad thai and another picks curry. Listen for the chime and watch for confetti. No match? Vote once more on just the ones someone liked, or deal another round.

TIME TO EAT
A recipe match opens your pick and any instructions it includes. For a real restaurant, get directions, search for delivery or open its Google Maps listing. Call or visit its website when available.

Want a practice round? Tap the question mark on the swipe screen. Your votes stay the same.
```

**Support URL**

```
https://forkit.seanzmc.com/
```

**Marketing URL** (optional)

```
https://forkit.seanzmc.com/
```

**Privacy Policy URL** (App Information)

```
https://forkit.seanzmc.com/privacy
```

**Copyright**

```
2026 <legal name of the Apple developer account holder>
```

**What's New** [759 / 4000]

```
Cook In has 20 new recipes. Save favorites on this device, add your own and build a collection for the week.

Friends can vote in a browser without installing the app. Invite a group and the match waits until someone taps Everyone’s here. No match? Settle it with a final round on the dishes someone liked.

ForkIt now runs on iPad. Cards, buttons and menus also stay readable when you use larger text on your iPhone. On iPhone Duo, the side toolbar keeps the tutorial, sound and likes together.

You can invite friends to vote on your own recipes after you accept the sharing terms. In Friends, tap Report or block to flag a recipe or block its author on this device.

Want to practice? Tap the question mark on the swipe screen. Practice swipes don’t count.
```

## TestFlight (external testing)

**Beta App Description**

```
Pick dinner with friends on iPhone or iPad. Try a collection of your own recipes, invite a browser guest or agree on a restaurant even when you like different dishes.
```

**What to Test**

```
• On iPad, launch ForkIt in portrait, then close it and launch again in landscape. In each orientation, open Dine Out, swipe a restaurant card and open Friends. Check that text and controls stay upright.
• Rotate your iPad with Friends open, then close it and swipe again. Check that your place in the deck and your votes are preserved. On iPhone, check that ForkIt stays in portrait.
• On iPhone Duo, check the top corners and side toolbar. Save a recipe, like a card and open the device. Check that Your likes still has it. Try a larger system text size on both displays.
• Set your phone to a large text size (Settings → Accessibility → Display & Text Size). Swipe in both modes, open Details and Friends, and reach a match. Check that no words overlap or get cut off.
• Tap Invite a group. Join from a browser, refresh the tab and confirm the member count stays the same. Like the same dish on two devices, check that the match stays hidden, then tap Everyone’s here on either one.
• Send an invite, leave ForkIt closed for 20 minutes, then open the link on another device. Check that the room still opens.
• Finish a round where each person likes something different, then tap Final round. Check that only those dishes come back.
• Finish a round with one person away from the app. Check that everyone else can start another.
• Add a fictional recipe of your own, select it, tap Add 1 to the ForkIt deck and invite a friend. Try Keep private first. Check that sharing requires agreement to the terms and that the second device sees your picked recipe with the ForkIt ones and none of your other saved recipes.
• Open Report or block in Friends or on a personal recipe match. Check that you can cancel without sending a report. In a test group, choose Block author and leave. Try another invitation with a personal recipe from that device and confirm the recipe stays hidden.
• Join a shared room across two devices and confirm each member receives a distinct preset food alias in Friends (never "Guest"), and tap New alias to reroll it without collisions.
• Go offline (airplane mode), open Friends, tap Leave group in a shared room and confirm. Check that the pending-leave notice appears, then go back online and confirm it clears automatically and no match notification arrives when the rest of the group matches.
• Start a room, swipe a few cards immediately after opening, background or force-close ForkIt, then reopen it and confirm your swipes and place in the room are restored.
• Browse Cook In alone (including Teriyaki Salmon Bowl), open a recipe, adjust servings, and share the shopping list.
• Try a Dine Out deck by place and by dish at 1, 3, and 5 miles. Check directions, delivery, maps, call, and website actions where offered.
• Finish a deck with no agreement, start a new round, and return to a room from an invite link or match notification.
```

**Feedback email:** the same address as the contact on `/privacy`.
