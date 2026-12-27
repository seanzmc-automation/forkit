# Google Play listing (Android)

**Local 1.0.9 DRAFT.** Package `com.seandm.forkit`. Hold offline until
the approved version is available to the intended audience. The main listing
is shared across tracks. Keep 1.0.8 media and copy intact.
Character counts are in brackets. Run
`node store/check-lengths.js --fix` after edits.

## Main store listing

**App name** [23 / 30]

```
ForkIt: Swipe to Decide
```

**Short description** [75 / 80]

```
Vote on your recipes or nearby restaurants with friends. No sign-in needed.
```

**Full description** [2267 / 4000]

Play's metadata policy frowns on all-caps text, so this is the App Store
text with sentence-case headings.

```
Can't agree on dinner? Swipe right on recipes or nearby restaurants you'd try. Swipe left to pass. Tap Undo if you change your mind. Start on your own and invite someone when you're ready. No sign-in required.

Cook in
Tap View recipe to check ingredients and steps before you vote. Change the servings, check off what you have and share the shopping list. Save a favorite to My Recipes without voting for it.

Your regulars
Choose the three meals your crew likes to cook or make a collection for next week. Add a recipe by name, type or paste the details, or preview a supported recipe link. Review the text before saving. Your library stays on this device.

To invite friends to vote on personal recipes, accept the sharing terms first. Anyone with the room code can join an open vote and read the recipes you picked. In Friends, tap Report or block to flag a recipe or block its author on this device.

Dine out
Choose breakfast, lunch or dinner and set a distance. Browse by restaurant or dish. Tap the sides of a restaurant card to see other options. ForkIt checks opening hours when available and labels suggestions, illustrations and sample places. Stick with Cook In if you prefer to skip location.

Invite your group
Open Friends to share a link or six-character code. Your earlier votes count. A friend can open the app or choose Swipe in browser from the invitation page. Everyone gets the same choices and a food alias. You can see who has voted without seeing their picks.

How a match works
At least two people and more than half the group must agree. More than two of you? Invite a group. The match stays hidden until someone taps Everyone’s here, so friends can join late and still count.

For Cook In, agree on one recipe. For Dine Out, like the same restaurant, even if one person picks pad thai and another picks curry. Listen for the chime and watch for confetti. No match? Vote once more on just the ones someone liked, or deal another round.

Time to eat
A recipe match opens your pick and any instructions it includes. For a real restaurant, get directions, search for delivery or open its Google Maps listing. Call or visit its website when available.

Want a practice round? Tap the question mark on the swipe screen. Your votes stay the same.
```

**App category:** Food & Drink
**Tags** (up to 5): Restaurants, Food & Drink, Social, Recipes, Group activities
(pick the closest ones Play offers; the list changes)

**Contact details**
- Email: `support.forkit@seanzmc.com`
- Website: `https://forkit.seanzmc.com/`
- Phone: leave blank

**Privacy policy:** `https://forkit.seanzmc.com/privacy`

## App content declarations

| Declaration | Answer |
| --- | --- |
| App access | All functionality is available without special access (no login). |
| Ads | No, the app does not contain ads. |
| Content rating | See [review-and-privacy.md](review-and-privacy.md#age-rating). |
| Target audience | 13–15, 16–17, 18 and over. Not 12 and under: the privacy policy says the app is not directed at children under 13, and picking a child age group pulls in the Families policy. |
| News app | No |
| COVID-19 contact tracing | No |
| Data safety | See [review-and-privacy.md](review-and-privacy.md#google-play-data-safety). |
| Government app | No |
| Financial features | None |
| Health | None |
| Location permissions | Foreground coarse location only (`ACCESS_COARSE_LOCATION`; `ACCESS_FINE_LOCATION` is blocked via `android.blockedPermissions` and no `ACCESS_BACKGROUND_LOCATION`), so neither a background-location nor a fine-location declaration is needed. |

## Testing track notes

- **Closed testing gate.** Personal developer accounts created after
  13 November 2023 must run a closed test with at least 12 opted-in testers
  for 14 days in a row before they can apply for production access. If this
  account is one of them, start the closed test as soon as the store
  listing, content rating and data safety form are done; those are required
  before a closed track can go out. This account is one: the closed track
  ("Closed testing - Alpha", testers = the `forkit-testers@googlegroups.com`
  Google Group) was sent for review on 29 October 2026 with build 8, and
  `eas submit` sends new builds there (`track: "alpha"` in eas.json).
  Testers join with the [Android tester guide](https://forkit.seanzmc.com/android) ([source](../website/templates/android-testers-guide.html)).

### Release notes for closed testing

Use the en-US text for the matching release only. These [Play release notes](https://support.google.com/googleplay/android-developer/answer/9859348?hl=en) are separate from the main listing. Confirm the version code in Play Console after submission.

**Alpha 25** [285 / 500]

```
Save your favorite recipes on this device, organize them into collections and swipe on just the meals you picked. Expecting four people? Set Group size to four before inviting so it takes three likes to decide. Your first swipe counts. Switch between Cook In and Dine Out with a slide.
```

**Next 1.0.9 build** [381 / 500]

Written for version code 31 (commit `258cf2e`, uploaded December 25, 2026) or later.

```
Cook In has 20 new recipes. Invite friends to vote in the app or a browser. With a group, the match waits until someone taps Everyone’s here. No match? Try a final round on the dishes someone liked. Add your own recipes, accept the sharing terms and let friends vote. In Friends, tap Report or block to flag a recipe or its author. Tap the question mark to practice without voting.
```
