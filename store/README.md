# Store listings · 1.0.9 DRAFT

**Local review only.** Keep the public 1.0.8 listing and all live metadata intact. No upload, submission or release. The new controls, images and wording require the 1.0.9 candidate. The config rejects mismatched platform versions and older targets.

- **Apple** — In a future authorized handoff, use the [new iOS version](https://developer.apple.com/help/app-store-connect/update-your-app/create-a-new-version/) for 1.0.9 in Prepare for Submission. Verify the exact version and inherited media before editing. EAS can repurpose a different editable version. Never target the live page, use a live edit option or change app-level fields as part of draft review.
- **Google Play** — Keep the draft files offline. [Listings span tracks](https://support.google.com/googleplay/android-developer/answer/9859152?hl=en), even if the build is only in testing. Coordinate the listing with 1.0.9 availability.

Keep the release hold in place. [store.config.js](../store.config.js) reads the Apple listing, four screenshot sets and four preview paths. Copyright comes from `STORE_COPYRIGHT`. The iOS and Android descriptions assume a deployed browser guest bundle, compatible room server and the full recipe-sharing candidate. Shorten the promises if any of those features are deferred. Verify [moderation and disclosures](review-and-privacy.md#age-rating) and the [review queue](../docs/recipe-moderation.md) before enabling personal sharing.

Inspect without contacting a store by running `node store/check-lengths.js` and `STORE_COPYRIGHT="Local review" node -e 'console.dir(require("./store.config.js").apple.info["en-US"].previews)'`. TestFlight, reviewer instructions, app privacy, Play metadata, Data safety, custom pages and split tests are separate console tasks. Never use a metadata push as a dry run. The command can create a store version and delete live media before uploading replacements.

Review listing changes with the app in one PR. Preserve every `PREVIEWS` entry, including the manual Duo slot. Check the name, subtitle, categories, version text and device media together. A missing file and an omitted display type can have different effects on live media.

| File | What's in it |
| --- | --- |
| [app-store.md](app-store.md) | iOS name, subtitle, keywords, description, URLs, TestFlight text |
| [google-play.md](google-play.md) | Play title, short/full description, contact details, App content declarations |
| [review-and-privacy.md](review-and-privacy.md) | App Review notes, Apple privacy labels, Play Data safety, age ratings |
| [check-lengths.js](check-lengths.js) | `node store/check-lengths.js --fix` updates the character counts and fails if a field is over its limit |

## Play icon and feature graphic

[graphics/](graphics/) holds what the Play listing uses besides screenshots:

- `play-icon-512.png`: 512 × 512 Play icon, from `assets/images/icon.png`.
- `feature-graphic.png`: 1024 × 500 feature graphic, rendered from
  `feature-graphic.html` with headless Chrome (the command is in its header
  comment). It shows the swipe and match screenshots, so re-render it when
  those are retaken.

## Screenshots

The four Apple sets were taken December 25, 2026 from a local Release simulator build of `258cf2e`, the commit behind iOS build 37. Each set was captured on its own simulator, with a local room server and sample restaurants. The Google Play set was taken December 26, 2026 from a local Release build of `716368b` on a 1080 × 1920 Android emulator. Its app code matches `258cf2e`, the commit behind Android version code 31. Temporary capture edits set the card order and opened the fictional restaurant match; none are in the app. Use opaque PNGs in filename order.

Leave the launch splash out of the store galleries. Apple guideline 2.3.3 says screenshots must show the app in use, not merely the splash screen, and Google Play asks for screenshots of the actual in-app experience. Mention a new splash in the release notes instead.

| Gallery | Native image size | Views |
| --- | --- | --- |
| [iPhone large](screenshots/iphone-1320x2868/) | 1320 × 2868 | Recipes, Dine Out, Friends, group match, restaurant match actions, tutorial |
| [iPhone medium](screenshots/iphone-1206x2622/) | 1206 × 2622 | Same six views |
| [iPhone Duo](screenshots/iphone-duo/) | 1398 × 2034 (cover display) | Same six views |
| [iPad Pro 13-inch](screenshots/ipad-2064x2752/) | 2064 × 2752 | Same six views, using the tablet layout |
| [Google Play phone](screenshots/play/) | 1080 × 1920 | Recipes, ingredients, Your likes, Dine Out, Friends, group match, restaurant match actions, tutorial |

For retakes, use sample places in Dine Out. Sample matches show a notice. To reproduce the restaurant actions view (`05-head-out-or-order-in.png` on Apple devices, `07-head-out-or-order-in.png` on Play), use an isolated capture build to pass the fictional Bella Napoli dish with a placeholder `placeId`, `phone` and `website` through [`matchRoute({ dish })`](../lib/match-route.ts). Opening `/match` directly cannot supply a dish. Keep fixtures out of the shipping app. For Friends and the match, use a local Cook In room with two members who like the same recipe. Dismiss system permission prompts before capture. Render the Play feature graphic again when the swipe or match image changes.

## Preview handoff

Stage the files below from the matching 1.0.9 draft in the private library under `6 App & Store/Store Listing Previews` into the ignored `store/previews/` folder when ready. Each cut is 26 seconds at 30 fps. The poster is frame 120 at four seconds. The App Store cuts retain native control size. The larger switch is an editorial cue in the marketing film only.

Run [`node store/check-media.js`](check-media.js) locally with `ffprobe` available. It checks the five screenshot sets, both Play graphics and the four configured Apple previews against this draft. A fresh clone will report missing private files until you stage them. Loading the metadata config alone only lists their paths. The check reads local files and never calls a store.

The four Apple previews, Play images and feature graphic were redone December 26, 2026 from local Release builds of `716368b`. Any December 12 posters and Android recordings still predate the question mark on the swipe screen. Compare each with the signed candidate, especially Friends, the tutorial and the Duo toolbar, and retake outdated views. A passing file check cannot verify the UI or the live store inventory.

| Screenshot set | Preview type | File | Video |
| --- | --- | --- | --- |
| APP_IPHONE_67 | IPHONE_67 | `1.0.9-swipe-iphone-max.mp4` | 886 × 1920 |
| APP_IPHONE_61 | IPHONE_61 | `1.0.9-swipe-iphone.mp4` | 886 × 1920 |
| APP_IPHONE_DUO | IPHONE_DUO | `1.0.9-swipe-duo.mp4` | 886 × 1920, full cover with margins |
| APP_IPAD_PRO_3GEN_129 | IPAD_PRO_3GEN_129 | `1.0.9-swipe-ipad.mp4` | 1200 × 1600 |

- Verify the actual [screenshot slots](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/) and [preview sizes](https://developer.apple.com/help/app-store-connect/reference/app-information/app-preview-specifications/) in [Media Manager](https://developer.apple.com/help/app-store-connect/manage-app-information/manage-your-app-store-assets/). The public U.S. phone gallery on December 12 showed Friends last. The candidate puts it third, before the match. Public pages do not expose all console variants.
- EAS CLI 28.2.0 handles screenshots by set but skips unknown preview types, including Duo. Retain the Duo key to protect any live preview. A separate smaller `1.0.9-swipe-duo-web.mp4` is a browser review fallback. Prefer the full-bitrate export for submission and check manual acceptance first.
- A missing preview file skips that replacement. An omitted preview type can cause deletion. A different filename or file size can replace every clip in that set. Screenshots absent from a configured set can be removed. Export and compare every locale, poster, alternate preview and custom page before any future write. Keep the previous files and order for rollback.
- The [Play preview](https://support.google.com/googleplay/android-developer/answer/9866151?hl=en) uses a YouTube link. The phone and tablet-density recordings are separate review drafts. Check listing variants, the actual tablet track and the selected video before publication.

Outside the stores, the website's Replay launch section plays the app's own splash files (`assets/images/splash-*.webp`), so there is no separate launch capture to retake.
