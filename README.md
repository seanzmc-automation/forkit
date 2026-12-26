# ForkIt

Swipe on dinner ideas alone or invite friends by link or six-character code. Cook In matches a recipe from the built-in deck or your chosen shortlist. Dine Out matches one restaurant location, even when people like different dishes. Both need at least two voters and a strict majority of everyone who joined. A group’s match stays hidden until someone says everyone is here.

The Expo Router app runs on iOS, Android and web with an Express and WebSocket server. My Recipes saves choices on the device. A host can share selected personal recipes after accepting the sharing terms. This requires a [private moderation store](docs/recipe-moderation.md). To try it locally with fictional recipes, run `export RECIPE_MODERATION_DB="$(mktemp -d)/moderation.sqlite"` in the server terminal before starting the server.

<a href="https://buymeacoffee.com/seanzmc"><img src=".github/buy-me-a-coffee.svg" alt="Buy me a coffee" height="48"></a>

## Run it locally

Use a Node version in [package.json](package.json) under `engines.node`. CI uses Node 22 (22.13 or later in that series).

```bash
npm ci
npx expo customize tsconfig.json   # once per fresh checkout; generates expo-env.d.ts
cp .env.example .env               # edit .env as needed (optional keys may stay blank)
```

Both processes must run in separate terminals. Load `.env` before starting each one:

```bash
# Terminal 1 — server on :5000
set -a && source .env && set +a && npm run server:dev

# Terminal 2 — Expo on :8081 (web / simulator using EXPO_PUBLIC_DOMAIN from .env)
set -a && source .env && set +a && npm start
```

On a physical phone, set `EXPO_PUBLIC_DOMAIN` to your computer's LAN address and port 5000 ([docs/environment.md](docs/environment.md)):

```bash
EXPO_PUBLIC_DOMAIN=192.168.1.42:5000 npm start
```

### Try a browser invitation

Run `node scripts/build-guest.mjs` before starting the local server. Open Friends, invite a friend, then open the link in a separate browser tab and choose **Swipe in browser**. A page refresh keeps that tab’s seat, unless the browser blocks session storage. Rebuild the export after app changes. With no guest export the link still offers the installed app, manual code and download options. See [guest hosting and rollback](docs/release.md#browser-guests-and-invite-pages).

## Checks

```bash
npm run typecheck
npm run lint
npm run test:unit
```

[CI](.github/workflows/ci.yml) also checks the store listing and Expo config, builds and smoke-tests the server and website, and checks native versions on PRs. Mobile bundles are exported on pushes to `main` and on PRs that change the listed bundle inputs.

## Where things are explained

- [CLAUDE.md](CLAUDE.md): rules for every change, for people and coding agents alike ([AGENTS.md](AGENTS.md) points to it)
- [CONTRIBUTING.md](CONTRIBUTING.md): branch, PR and merge flow
- [docs/architecture.md](docs/architecture.md): how the app and server work
- [docs/environment.md](docs/environment.md): environment variables
- [docs/release.md](docs/release.md): deploys, store builds and keeping everything in sync
- [docs/workflow.md](docs/workflow.md): tracking review findings, handoffs, remediation and merge readiness
- [docs/verification.md](docs/verification.md): evidence needed to verify findings, changes and releases
- [docs/decisions.md](docs/decisions.md): standing decisions and accepted risks that guide later tasks
- [CHANGELOG.md](CHANGELOG.md): archived store release notes by version
- [Store listings](store/README.md) and [media sources](MEDIA.md) for the 1.0.9 draft
- [SECURITY.md](SECURITY.md): how to report security or privacy issues privately
- [LICENSE](LICENSE): ForkIt code copyright notice (All Rights Reserved, Seanzmc LLC); third-party media notices live in [store/content-rights.md](store/content-rights.md)

Railway deploys the services whose watched files change on `main`. Start production mobile builds manually in GitHub Actions. Expo is the manual fallback. Production OTA updates are manual. See [release triggers](docs/release.md#keeping-every-part-current).
