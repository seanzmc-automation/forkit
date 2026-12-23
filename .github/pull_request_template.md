<!-- Not the owner? ForkIt is all-rights-reserved. Read "Outside contributions" in CONTRIBUTING.md first: an outside PR is a suggestion and is not merged without a written rights grant. -->

## What & why

<!-- One or two sentences: what changed and why. -->

## How it was tested

- [ ] `npm run typecheck`
- [ ] `npm run lint`
- [ ] `npm run test:unit`
- [ ] Ran the app (server + client) for anything user-facing

<!-- Findings and verification (docs/workflow.md). For each finding, link the thread or item, outcome, evidence on the reviewed revision and any open follow-up. Update for the final head. Include only public-safe details. If there are no findings, a short test summary is enough. -->

## Release impact

- [ ] Touches `app.json`, `app.config.js`, `eas.json`, plugins, native dependencies or `package.json` scripts: checked the version rule in `CLAUDE.md`
- [ ] Touches the WebSocket protocol (`lib/websocket.ts` and `server/ws.ts` both updated)
- [ ] Changes files the app server watches (`SERVER_WATCH_PATTERNS` in `.railway/railway.ts`): its deploy drops live sessions
- [ ] No app code changed under the rule in `CLAUDE.md`. Include `[skip eas]` in the squash subject to exclude this PR from app release notes
- [ ] Eligible for a manual OTA update (`production-updates.yml`): bug fix or small tweak only. A new or changed feature must ship in a reviewed store build (Apple guideline 2.5.2). Use manual GitHub Actions builds first, with Expo as the manual fallback.

## Privacy and outside services

- [ ] Changes what data the app collects or where it goes: `website/templates/privacy-policy.html` and `store/review-and-privacy.md` updated in this PR
- [ ] Adds or changes an outside service, SDK, API, image or data source: its terms allow this use, and `store/content-rights.md` is updated for new media
