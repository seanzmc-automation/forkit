# Review notes, privacy answers, age ratings

**1.0.9 DRAFT.** Review against the final binary before changing shared disclosures.

These answers have to match what the app does and what `/privacy` says
(`website/templates/privacy-policy.html`). If a change touches data
collection (a new API, a new permission, keeping anything longer), update the
policy and these answers in the same PR.

## What the app actually handles

Facts the answers below rest on. Verify them again before submitting.

| Data | Where it goes | How long |
| --- | --- | --- |
| Room alias (server-assigned random food alias from 32 presets, unique per room, rerollable in Friends; server ignores typed names from older clients) | Server memory; shown to others in the room | Until you leave the group or the room closes |
| Random member ID & private reconnect token (app-generated per room, never reused across rooms) | Protected device-only storage (`expo-secure-store`: iOS Keychain `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY` / Android Keystore, legacy AsyncStorage migrated and cleared); Android `allowBackup: false` + 12+ backup/transfer exclusion; server memory while in a room (token never broadcast) | On mobile, replaced on the next room or cleared on Leave group. Deleting the app clears it on Android. An iPhone Keychain item can survive deletion, as can a queued leave and the recipe publisher ID (offline Leave group queues `{ code, memberId, reconnectToken }` in `expo-secure-store` for up to 65 min and retries on launch/foreground/reconnect); on the server session only |
| Browser room recovery | Tab session storage on the room origin holds each room’s active code, member ID, private token, round and private swipe IDs and choices. Browser page addresses then carry no code. If storage is blocked, the code stays in the address fragment (`#CODE`), which browsers do not send. Lookup, leave and recipe safety requests send the code in the JSON body, and the vote sends it over the WebSocket. Legacy `/join/CODE`, `/swipe/CODE` and `/api/sessions/:code` paths carry it in the URL. The server never logs it. | Cleared on explicit leave or reported expiry. A leave request can retain credentials for up to 65 min until the server confirms it. Tab storage normally ends with the tab. |
| Location (lat/lng, `Accuracy.Balanced`), dine-out only, from whoever creates the room | Server, then Google Places, at creation and on each new round. Never sent to Gemini (which is off by default and would receive only restaurants' names, addresses and coordinates) | Server memory while the room is open (`session.search`, for the next round's search); never logged or written to disk |
| Local weekday and time of day, dine-out only | Server, to check opening hours | Same as location |
| My Recipes and collections | App or browser storage on the organizer’s device. No ForkIt account or sync. A link preview requests the HTTPS page directly from the publisher, which can see the request and IP address. No ForkIt server import, image request or AI processing. | Remove in My Recipes or clear app or site data. A preview is temporary until saved. Device backups may apply. |
| Host-selected personal recipes | Only after explicit sharing, the server holds the selected names, IDs, servings, ingredients and steps in memory for room members. Anyone with the code can join an open vote. No recipe text in public summaries, links or alerts. | Same room expiry as swipes. The host’s own saved copy remains local. |
| Recipe moderation | The server checks selected text and hashes a random publisher credential. Only a reported recipe, category, time and author hash enter the private review database. Device blocks send room-specific hashes. | Reports expire within 30 days. A suspended author’s hash and ban number stay until reversal. Device block keys stay in local storage. |
| Swipes | Personal Cook In votes stay on the device until an invite. Dine Out and shared Cook In votes go to server memory. Other members see only how many cards you have swiped. A final round shows them which cards someone liked, without names, so in a room of two they could work out the other person’s likes. Native also keeps the last room’s votes on the device for reconnects (excluded from Android backup and device transfer). | On the server for the session. The local record is replaced by the next room or removed when the app is deleted. |
| Push token, if allowed | Server memory, then Expo push → APNs / FCM | Session only: deleted when your Leave group request reaches the server (`POST /api/sessions/leave` with the code in the request body, retried for up to 65 min until confirmed; legacy builds still retry `POST /api/sessions/:code/leave`); kept after a disconnect (away) until the session ends or is swept |
| Room lifetime | Server memory | Closes when the last member leaves, on a server restart or after 1 h idle. A member who is away for 15 min is removed if someone else is in the room. Otherwise they keep their seat until the room closes, so an invitation still opens. |
| Label in a tagged Get ForkIt link (`/get?from=instagram-bio`, `website/site.ts`): names where the link was posted, not the visitor | The website passes it to the App Store or Google Play, which report installs per label. The app never sends it, so the store privacy answers don't change | Not stored by ForkIt |
| Client IP address (rate limits only: room creation, failed room lookups, failed recipe review sign-ins, Places searches, open WebSocket connections; `server/limits.ts`) | Server memory, never logged or written to disk; not used for location | While connected, and up to 11 min after the last room, search, or failed-lookup request (10-min window + 1-min sweep, `IP_RETENTION_MAX_MS`); gone on restart. No new store row assumed: re-check Play's Device or other IDs / security purpose wording when next editing Data safety |
| Dine Out artwork and examples | The app bundles the illustrations and table settings. ForkIt’s server serves example photos and artwork for older builds. The app makes no Google Places photo or contributor image requests. | Bundled files stay on the device. The app can cache downloaded artwork and examples. |
| Stock food photos (Cook In & sample Dine Out cards) | Device loads image URLs directly from Unsplash's CDN (`images.unsplash.com`), which receives the request and device IP | Governed by Unsplash's privacy policy; never logged by our server |
| Room codes of up to two matched rooms, and whether the rating card was requested (`reviewMatchedRooms`, `reviewAsked`; iPhone and Android builds with the store review module) | AsyncStorage on the device, to ask for a store rating once after a second match. Never sent. | Until the app is deleted |
| Last solo mode, search radius, card style (By place / By dish), walkthrough seen (legacy `userName` cleared on launch) | AsyncStorage on the device | Until the app is deleted |
| Update check & launch diagnostics: app version, platform, random install ID, failed update IDs & short launch-error message (`expo-updates`) | Expo's update service (EAS Update), automatically on launch | Held by Expo (raw logs with launch-error messages deleted after 3 days); never reaches our server |

No accounts, no analytics or crash SDKs, no ads, no advertising ID, no
background location. Only moderation uses a server database. All traffic is HTTPS / WSS.

## App Review notes (App Store Connect → App Review Information)

**Sign-in required:** No.

**Contact:** fill in the developer's first/last name, phone and email.

**Notes**

```
New in this version: iPad support, browser voting, and user-generated content. An organizer can share recipes they wrote with people who have the room code. The server filters shared text, and Report or block is in Friends and on the result. Reports go to a private review queue. There is no chat, public feed or account.

The first swipe counts. Short tips appear on the live deck. To practice, tap the question mark (How it works) near the top of the swipe screen or in the iPhone Duo side toolbar. Drag a card to see its edge turn green or red. The X closes the tour at any step. Practice does not send votes or invites. New users start on a Cook In recipe. The device remembers the last solo mode. Returning to Dine Out still requires an explicit tap to search. Swipe right to like it, left to pass, or tap View recipe for the ingredients and method. There is no sign-in. Each member gets a random preset food alias in Friends (with a New alias reroll button).

To test a match, use two devices.
1. On the first device, like the first Cook In recipe. Open Friends and tap Invite one friend.
2. On the second device, open the invite, or open Friends, tap Join with a code, and enter the displayed code. You can start swiping immediately.
3. Like the same recipe on the second device. Both devices show the match and its recipe. A match needs at least two different people and a strict majority of the room.

To test a group, tap Invite a group instead. Have two people like the same recipe. Both see that a match is waiting, but not which recipe. More people can still join. Anyone can tap Everyone’s here to show the match if more than half the room still agrees. People who disconnect stay counted until they leave or their seat expires. Open an invitation in a browser without the app and choose Swipe in browser. Refresh in the same tab to recover the vote.

To try a custom shortlist, tap My Recipes above the card on the solo Cook In deck. Tap Add a recipe and enter a name. A link preview is optional. Save your test recipe and select it. Tap Add 1 to the ForkIt deck to shuffle it in with the built-in recipes, then Friends and Invite one friend. Keep private cancels sharing. Repeat, review the recipe terms, check the agreement box, and confirm Share recipes and invite. Anyone with the code can join the open vote and read the selected recipes. No account or location is needed. Leave the group to stop participating. Other saved recipes stay on the organizer’s device.

On the second device, open Friends or the result and tap Report or block. Select a shared recipe and reason, then Send report to flag the recipe and original author. Block author and leave also hides future personal votes from that installation on this device. Contact support opens our published address.

For Dine Out, tap Dine Out and allow location to see nearby restaurants. Tap the meal and distance to change the meal, radius or card style. By place lets you tap the sides of a card to flip through dishes from that restaurant. The middle button undoes the last swipe. The same Friends flow shares the current restaurant deck. When the group likes a place, the match offers directions and the contact options available for that restaurant.

If everyone who is still in the app finishes with no match, any member can tap Final round to vote again on just the choices someone liked, or deal a new round. After voting in a shared room, you can allow notifications to hear about the match while the app is in the background. Rooms are private, ephemeral, and invite-code-only (no public discovery, chat or profiles); members are identified only by server-assigned preset food aliases (rerollable via New alias; any typed name sent by older clients is ignored by the server).
```

## Apple App Privacy (App Store Connect → App Privacy)

**Do you or your third-party partners collect data from this app?** Yes.

**Tracking:** No data is used to track you. No App Tracking Transparency
prompt is needed.

| Apple data type | Collected | Linked to you | Tracking | Purpose | Source |
| --- | --- | --- | --- | --- | --- |
| Location → Precise Location | Yes | Yes | No | App Functionality | App |
| Contact Info → Name | Yes *(transitional)* | Yes | No | App Functionality | Older clients only (`≤ 1.0.7`) |
| User Content → Other User Content (shared recipes and reports) | Yes | Yes | No | App Functionality | App |
| Usage Data → Product Interaction (swipes) | Yes | Yes | No | App Functionality | App |
| Identifiers → User ID (room-scoped random member ID) | Yes | Yes | No | App Functionality | App |
| Identifiers → Device ID (publisher ID, push token, `expo-updates` install ID) | Yes | Yes | No | App Functionality, Analytics | App (publisher ID and push token) + SDK (`expo-updates`) |
| Diagnostics → Crash Data (`expo-updates` failed-launch errors) | Yes | No | No | App Functionality | SDK (`expo-updates`) |

**Source** says where each row comes from: **App** is ForkIt's own code
(declared in `ios.privacyManifests` in `app.json`), **SDK** is data a bundled
SDK sends itself (declared in that SDK's own privacy manifest, which Xcode
aggregates), and **older clients only** covers builds still in use that send
data the current version no longer does.

Notes on the choices:

- **Live `1.0.5` label baseline vs. `1.0.7`/`1.0.8` reconciliation:** The live U.S. App Store label for `1.0.5` declared linked `User ID` and `Product Interaction` (alongside `Precise Location`, `Name`, `Device ID`, and `Crash Data`). The `1.0.7` worksheet accidentally dropped `User ID` and classified swipes under `Other User Content` instead of `Usage Data → Product Interaction`. `1.0.8` reconciles both the App Store Connect worksheet and `ios.privacyManifests` (`PrivacyInfo.xcprivacy`) back to `Identifiers → User ID` (room-scoped random member ID, linked to session state) and `Product Interaction` (like/pass swipe actions, linked to the member ID while the room is open). Check the Xcode Archive Privacy Report (app manifest + CocoaPods/SDK manifests) before submitting `1.0.9`.
- **Precise, not coarse.** `Accuracy.Balanced` returns full coordinates, and
  Apple counts lat/lng with three or more decimals as precise. To claim
  Coarse Location instead, the app would have to round coordinates before
  sending them.
- **Location is disclosed even though it never reaches a disk**: it is core
  to dine out, so it doesn't meet Apple's optional-disclosure criteria, and
  it goes on to Google.
- **Name (transitional until `1.0.8` is minimum supported):** `1.0.8` no longer
  asks for, stores, or transmits a user name (users get server-assigned preset
  food aliases, so `Name` is omitted from `1.0.8`'s app-level
  `PrivacyInfo.xcprivacy`). However, `1.0.7` and earlier builds still transmit a
  typed name even though the server now ignores and discards it, so keep
  `Contact Info → Name` declared in App Store Connect until `1.0.8` is the
  minimum supported version, then remove it.
- **Changes from the live 1.0.8 label (checked December 25, 2026).** The public label has no User Content row and lists Device ID for App Functionality only. For 1.0.9, add User Content → Other User Content (linked, App Functionality) and add Analytics to Device ID.
- **Shared recipes.** The candidate includes [Other User Content](https://developer.apple.com/app-store/app-privacy-details/) in its [native manifest](https://developer.apple.com/documentation/technotes/tn3184-adding-data-collection-details-to-your-privacy-manifest). The host initiates delivery to invited members and room memory outlives one request. Confirm the corresponding [Play Data safety](https://support.google.com/googleplay/android-developer/answer/10787469?hl=en) and Apple console answers before a build. Local-only saves do not trigger collection.
- **Room alias, member ID, swipes and push token are "linked".** There is no account, but
  the server keys the push token, room alias, and swipes by the same room-scoped
  member ID for the session, so they are tied to a session identity while it
  lasts. Apple counts that as linked unless de-identified before collection.
- **Location is "linked" too, the cautious reading.** It arrives in the
  create-session request, which carries no member ID or token, but the room
  keeps it for the next round's search, next to its members' room aliases and
  tokens, until the room closes.
- **Device ID** covers the optional push token linked to a member, the random
  publisher ID linked to shared recipes and reports, and the separate
  `expo-updates` install ID for staged rollouts and install counts. The first
  two support app functionality. Expo also uses its ID for analytics.
  Declare the combined category as linked with tracking off.
- **Crash Data (`expo-updates`)** covers failed update launch IDs and short
  launch-error messages sent to Expo so broken updates can be rolled back
  (App Functionality, not linked, not tracking). Compare against the shipped
  SDK's Xcode privacy report on each release.

## Google Play Data safety

**Does your app collect or share any of the required user data types?** Yes.
**Is all of the user data collected by your app encrypted in transit?** Yes.
**Do you provide a way for users to request that their data is deleted?** No.
Rooms expire independently of reports. Reports are kept up to 30 days. Only a ban ID and publisher hash persist until a suspension is reversed.

| Play data type | Collected | Shared | Processed ephemerally | Required / optional | Purpose |
| --- | --- | --- | --- | --- | --- |
| Location → Approximate location | Yes | Yes | No | Optional | App functionality |
| Personal info → Name | Yes | No | No | Optional | App functionality |
| App activity → Other user-generated content (shared recipes and reports) | Yes | No | No | Optional | App functionality, Fraud prevention, security, and compliance |
| App activity → Other actions (swipes) | Yes | No | No | Required | App functionality |
| App info and performance → Crash logs (`expo-updates`) | Yes | No | No | Required | Analytics |
| Device or other IDs (`expo-updates` install ID, push token, publisher ID) | Yes | No | No | Required | App functionality, Analytics, Fraud prevention, security, and compliance |

Notes (closed testing is in scope — keep Play Console in sync during alpha):

- **Approximate location only on Android (1.0.7+):** `app.json` requests only
  `ACCESS_COARSE_LOCATION` and blocks `ACCESS_FINE_LOCATION` via
  `android.blockedPermissions` (`tools:node="remove"` in the merged manifest),
  so Android 1.0.7+ never requests precise GPS location (satisfying Google Play's
  January 27, 2027 fine-location policy without a fine-location declaration).
  Precise location stays declared until no 1.0.6 version code is active on any
  track; check internal, closed and production before removing. Verified
  2026-12-06: Internal testing (`1.0.0`, code `8`) is paused (track inactive),
  Closed testing - Alpha is on `1.0.7` (code `19`, with `1.0.6` code `18`
  inactive), and Open testing / Production have no releases, so no `≤ 1.0.6`
  build is active on any track and `Precise location` is omitted in Play Console.
- **Google Places sharing (`Location → Shared: Yes`):** Play exempts transfers
  to service providers acting solely on our behalf (Expo, FCM, Railway), and
  showing your room alias to friends in a room you joined. Google Maps
  Platform's standard terms (§4.4) allow Google to retain Places coordinates
  and use them to improve Google services, so Places is **not** a pure
  processor. Because the server also re-sends the room's stored coordinates to
  Google Places on each new round (not only on the tap that starts the room),
  we declare `Location → Approximate location` as **Shared: Yes** (Purpose:
  App functionality) rather than relying on Play's user-initiated exception.
- **Unsplash CDN** serves Cook In and sample dish stock photos directly to the
  device (disclosed in `/privacy`); ForkIt does not collect or forward IP
  addresses to Unsplash.
- **Name is Optional (transitional until pre-`1.0.8` builds are retired):**
  `1.0.8+` assigns preset food aliases server-side and never asks for, stores,
  or transmits a user name. Because `1.0.7` and earlier builds still transmit
  an optional typed name (now discarded by the server), keep
  `Personal info → Name` declared conservatively as `Collected: Yes, Shared: No, Processed ephemerally: No`
  until pre-`1.0.8` builds are inactive, rather than claiming ephemeral processing.
- **Location is Optional**: cook in works without it, and dine out falls back
  to built-in sample restaurants.
- **Location is not "processed ephemerally".** Play means used only to serve
  the request at hand; the room keeps it in memory for the next round's
  search until it closes.
- **Device or other IDs is Required** because release builds automatically send
  the `expo-updates` random installation ID on launch (App functionality +
  Analytics per Expo's EAS Update declaration table). The optional push token
  and recipe publisher ID fall in the same row. The publisher ID supports
  filtering, blocking and enforcing suspensions.
- **Crash logs (`expo-updates`)** covers failed update launch IDs and short
  launch-error messages sent to Expo (Required, non-ephemeral, Analytics per
  Expo's EAS Update declaration table).
- **Store reviews add no row.** The rating card after a second match is
  Google's own (Play In-App Review): the rating goes from the person to Google
  Play, and neither the app nor our server sees it.

## Age rating

### Apple (App Store Connect → Age Ratings)

Answer **None / No** to violence, sexual content, profanity, horror, drugs, gambling, contests, and medical questions. For **Alcohol, Tobacco, or Drug Use or References**, answer **Infrequent/Mild** because built-in Cook In recipes (`lib/recipes.ts`, e.g., beer-battered cod, white wine risotto, shrimp scampi, and mirin glazes) and sample Dine Out descriptions (`lib/food-data.ts`) mention beer, wine, sherry, and mirin as cooking ingredients. Let Apple calculate the age rating from the answers (do not predict `4+`; the live `1.0.5` U.S. App Store rating under that answer was `13+`). Then:

- Unrestricted web access: **No**. Website, directions and delivery
  (DoorDash / Uber Eats search) links open the system browser, Maps or the
  delivery app; there is no in-app browser.
- **User-generated content: Yes**, new in 1.0.9. An organizer can share written recipes through a code. The live 1.0.8 answer is **No**, so change it before submitting 1.0.9 and let Apple recalculate the rating.
- Messaging and chat: **No**. There is no chat or public feed.
- **Shared text.** Verify the [private review queue, filtering, in-app reports, author blocks and support coverage](../docs/recipe-moderation.md) on the signed candidate against [Apple §1.2](https://developer.apple.com/app-store/review/guidelines/#user-generated-content) and [Google’s policy](https://support.google.com/googleplay/android-developer/answer/9876937?hl=en). Check both consoles for user-generated content and update the disclosures even during closed testing.
- Advertising: **No**. In-app purchases: **No**.

### Google Play (IARC questionnaire)

- Category: **All other app types** (or Reference/News/Educational if Play
  insists; not a game).
- Violence, fear, sexuality, gambling, language, crude humour: **No**. Verify
  Play's **Controlled substances / alcohol** prompt when publishing `1.0.9`
  given the culinary beer/wine/sherry/mirin references in recipes and sample
  dishes (`Infrequent/Mild` or equivalent if cooking ingredients are in scope).
- Do users interact or exchange content? **Yes for the personal sharing candidate.** An invited group can see text written by the organizer. Re-run the questionnaire for the chosen release scope.
- Does the app share the user's current location with other users? **No**.
- Digital purchases: **No**.

Use the rating the console returns for that scope.

## Export compliance

`ITSAppUsesNonExemptEncryption` is `false` in `app.json` (HTTPS only), so App
Store Connect doesn't ask per build.
