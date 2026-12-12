# ForkIt media

Open the [review gallery](<../ForkIt Media/6 App & Store/ForkIt Review.html>) in the private library next to this checkout. The [asset map](<../ForkIt Media/6 App & Store/Asset Map.html>) connects each source to its consumers. Open `START HERE.md` or `index.html` for the full map. The [original inventory](<../ForkIt Media/Archive/Records/project-assets.csv>) records earlier locations and checksums.

**1.0.9 draft** — Use the [staged listing](<../ForkIt Media/6 App & Store/1.0.9 DRAFT/index.html>) with this app revision. Keep the 1.0.8 listing unchanged. The live switch and store previews stay at normal size. Only the marketing edit zooms in on the switch.

For isolated reviews use a separate library copy. Check the real destinations of its shortcuts before writing. The main library at `~/Projects/ForkIt Media/` normally links to the main checkout.

| Work | Source |
| --- | --- |
| App icons, native splash and audio | [Expo artwork](assets/images/) and [sound cues](assets/sounds/) ship in the app. `app.json` configures the native assets and `components/LaunchSplash.tsx` selects the animated or reduced-motion image. |
| Website and invite pages | The [website pages](website/templates/) load the [website images](website/public/home/) at `/home-media/`; the [invite page](server/templates/join.html) is on the app server. Both load the icons at `/assets/images/`. |
| Tester guides | The website serves the [iPhone](website/templates/testers-guide.html) and [Android](website/templates/android-testers-guide.html) templates with `icon.svg`. `npm run guide:build` writes separate standalone copies to `dist/`. |
| Apple and Google Play | [Listing sources and upload instructions](store/README.md), [device screenshots](store/screenshots/) and [Play feature graphic](store/graphics/feature-graphic.html) stay together for release review. |
| Social accounts | Open `3 Social Posts/Social Accounts.md` in the library. When an account is created or changes, update its row and append a dated entry there. |
| Editable brand, social and campaign media | In the adjacent library, use [VectorCraft](<../ForkIt Media/1 Brand/Logo/>), [AniCraft](<../ForkIt Media/1 Brand/Animation Source/>), [FigCraft end cards](<../ForkIt Media/1 Brand/End Cards/>), the [videos and their FilmCraft projects](<../ForkIt Media/2 Videos/>), the [TikTok kit](<../ForkIt Media/3 Social Posts/TikTok/README.md>) and the [December calendar](<../ForkIt Media/3 Social Posts/2026-12 December/calendar.md>). |

The app and server build from this repository alone. Store preview artwork and social exports have their own output folders. For new captures, use the current swipe UI, keep a real device image for each store size, and render the website and marketing versions from those captures.
