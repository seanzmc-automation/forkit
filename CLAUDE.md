# CLAUDE.md

ForkIt is a group food-decision app. Members join a room by six-character code and swipe on dishes. A match needs more than half the room and at least two distinct voters. Cook In matches a recipe. Dine Out matches a restaurant and selects its most-liked dish.

## Rules for every coding agent

- Keep `~/Projects/Fork-it` on clean `main` for local sync, Metro and the server. Use a task worktree linked to that checkout; `robot` refuses separate clones. Push only to a branch you created for this task. All changes go through a [PR to main](CONTRIBUTING.md).
- **Publish through `~/.local/bin/robot`.** It uses a separate GitHub account with read-only access to this repo. Commit with `robot git commit -m "<message>"`, push with `robot git push agent-fork HEAD` and open the PR with `robot gh pr create --base main --head seanzmc-automation:<branch> --title "<title>" --body "<body>"`. If `robot` is missing, fails or refuses, keep the work, stop and tell the user. Never publish through another login, connector or browser instead.
- `robot` accepts only a fixed set of commands and refuses extra flags. After opening a PR, use `robot git fetch origin` then `robot git merge origin/main` to update the branch, `robot gh pr edit <number> --body "<body>"` to update the description and `robot gh pr checks <number> --watch` to follow checks. It cannot comment, add labels, merge PRs or delete branches.
- `--body` replaces GitHub's PR template. Build the body from [the template](.github/pull_request_template.md): keep every heading, tick only what applies and record each review finding's outcome there.
- PRs already open from branches in `seanzmc/forkit` keep their current route until they merge or close. All new work uses `robot`.
- Merges, labels, tags, workflow runs, review-thread resolution and repo settings stay with the owner. Use the owner's login for one of these only when the user asks for that exact action in the current chat.
- After opening or updating a PR, wait for all required checks on the current head commit and report the results before finishing. If a run needs approval, stop and tell the user. After 20 minutes, report the status and stop.
- Follow the user's current instructions over skill recommendations. Keep merges, deployments, uploads, publishing and spending within the user's authorization. Keep secrets out of the public repo and client bundles.
- A worktree costs about 1 GB (`node_modules`), plus up to 5 GB after a local native build. Delete your own generated `ios/` and `android/` folders once that build is done. After your PR merges or closes, remove your worktree with `git worktree remove <path>`, run from the main checkout, once it is idle and has no unsaved work, including untracked and ignored files. Never remove a worktree you didn't create. Manual `scripts/cleanup-branches.mjs --apply` requires a user request. See [daily cleanup and branch backups](docs/release.md#keeping-every-part-current).
- Railway deploys each service when its watched paths change on `main`. Website-only edits under `website/` leave app-server rooms running. Start authorized native builds manually in [GitHub Actions](docs/release.md#manual-github-native-builds) on `main`. Keep Expo as a manual fallback. Verify the commit, platforms and submission authorization first. Never push a tag to build. Production OTA updates are manual and limited to eligible fixes or small tweaks. Ship feature changes through store review.
- Keep `version` and `ios.version` in `app.json` equal and never decrease them (`ios.version` wins on iOS). Bump both when a PR changes the native fingerprint: a native dependency, the SDK, `app.json`/`app.config.js` config, plugins, or even `package.json` scripts. CI's `native-version` job fails an iOS fingerprint change without a bump. Use `same-version-build` only while Apple has yet to approve that version.
- Add `[skip eas]` to non-app commit or squash subjects. App code includes `app/`, `components/`, `lib/`, `constants/`, `assets/`, `shared/`, `app.json`, `app.config.js` and `package.json`. The marker filters release notes and affects only [lockfile checks](docs/release.md#keeping-every-part-current) in app sync.
- Use `npx eas-cli@latest`. For production OTA prefer the manual `.eas/workflows/production-updates.yml` workflow. Every direct `eas update` requires `--environment production`.
- When data collection or destinations change, update `website/templates/privacy-policy.html` and `store/review-and-privacy.md` in the same PR. When renaming labels quoted in the [tester guides](docs/release.md#tester-guides), update both guides in that PR.

### Review findings and merge readiness

- Follow the [review checklist](AGENTS.md#review-guidelines) and [workflow](docs/workflow.md). Reviews and audits are read-only. The implementation owner carries each finding and accepted requirement through to its outcome in the PR or task report.
- Require [evidence for the current revision](docs/verification.md) before closing a finding. Codex does not review later pushes automatically, so [account for commits added after its review](docs/workflow.md#before-merge). Leave a thread open if evidence or authority to resolve it is missing. An open P0 or P1, any unresolved review thread or a required check that has not passed blocks a merge recommendation and the merge itself.
- Bring meaningful architecture, behavior, security or release tradeoffs to the project owner before editing. Consult [standing decisions](docs/decisions.md) before reopening a settled question. Merge and release still require explicit authorization.

## Commands

- Start the app with `npm run server:dev` (Express and WebSocket on port 5000) and `npm start` (Expo). The local server also serves the website. For the website alone, use `npx tsx website/index.ts` on port 5001.
- A fresh worktree needs `npm ci && npx expo customize tsconfig.json` before local checks. Reuse a completed setup. The second command generates `expo-env.d.ts` for type checking.
- During development, check the affected path. Before a PR, run `npm run typecheck`, `npm run lint` (zero warnings) and `npm run test:unit`. There is no `npm test`. [CI](.github/workflows/ci.yml) adds build, smoke, store and mobile checks.
- Start store releases with [Cutting a release](docs/release.md#cutting-a-release).

## Invariants that break things if ignored

- Use one replica per app server. Sessions live in a process-local Map in `server/sessions.ts`. A second replica splits rooms and a server deploy drops live sessions.
- Keep server-shared modules such as `lib/food-data.ts` free of React Native imports.
- For WebSocket changes update both `lib/websocket.ts` and `server/ws.ts`. Keep the client message types and server's per-message checks in sync.
- Keep Gemini menu grounding off until the [enablement requirements](docs/environment.md) are met. Send restaurant details and meal context only, never user location. Display Google Maps source links immediately after grounded dishes and never persist that output.
- Use only the native `expo-store-review` card. Avoid custom questions, stars or buttons before it.
- To change the Android match sound, use a new channel ID. Existing channels retain their sound. Send a `channelId` the device has.
- Railway settings live in `.railway/railway.ts`. Keep `railway.json` and `railway.toml` out of this repo. Review `railway config plan` before an authorized `railway config apply`.
- Preserve the `metro.config.js` exclusion for `.local/skills/.tmp-*`. Temporary skill folders have crashed Metro.
- React Compiler is enabled in `app.json`. The `@/*` alias resolves from the repo root and `@shared/*` from `shared/`. Keep the dark theme (`#0F0F0F`, accent `#FF6B35`) in `constants/colors.ts`. In `app/_layout.tsx`, mount `LaunchSplash` after Poppins loads or errors so the native splash can release.

## Keeping every part current

`npm run sync:status` fetches `origin/main` and compares local main, installed dependencies, the production server, the website and iOS/Android delivery records. Check guide content, staging, tester access and store availability separately when relevant. See [release and sync](docs/release.md#keeping-every-part-current).

## Social content

Before planning, creating or reviewing ForkIt social posts, read the **Accounts** table in `~/Projects/ForkIt Media/3 Social Posts/Social Accounts.md`. Cover every active account, including active Pages, unless the user names a narrower set; if that file is unavailable, ask for a current list or flag that coverage is unverified. For a calendar, assign a post and format to each account in scope; for a batch, prepare the copy and any media each platform needs. Before marking a batch done, match each account in scope to its draft or files and flag any that are missing.

## Reference docs

Read only the relevant sections.

- [Architecture](docs/architecture.md) for sessions, UX, protocol, sound and brand.
- [Release](docs/release.md) for sync, Railway, EAS, guides and signups.
- [Environment](docs/environment.md) for variables, fallbacks and staging isolation.
- [Store](store/README.md) for listing copy, screenshots and previews.
- [Media](MEDIA.md) for assets and library paths.
