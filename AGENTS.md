# AGENTS.md

Use [CLAUDE.md](CLAUDE.md) for ForkIt rules and open its linked references for the task at hand. Keep rules in `CLAUDE.md` and project details in its references. Current user instructions take precedence over skill recommendations.

Leave `~/Projects/Fork-it` on clean `main`: a launchd agent fast-forwards it only while it is clean, and the user runs Metro and the server from it. Work in a task worktree linked to that checkout, never a separate clone, for example `git worktree add ../forkit-<task> -b codex/<task> origin/main`. Push only to a branch you created for this task, never to `main` or another agent's branch (such as `claude/*`, `codex/*` or `gemini/*` branches from other tasks), and land changes by PR to `main`.

For new work, commit, push and open PRs only through `~/.local/bin/robot`, using the exact commands in [the shared rules](CLAUDE.md#rules-for-every-coding-agent). If it is missing, fails or refuses, keep the work, stop and tell the user. Never publish through plain `git push`, `gh`, a connector or a browser instead. Merges, labels and other owner actions need the user's request in the current chat.

Before a PR or release, check [the shared rules](CLAUDE.md#rules-for-every-coding-agent), including `[skip eas]` for non-app changes and `--environment production` for any `eas update`. For posts or calendars, follow [Social content](CLAUDE.md#social-content).

## Review guidelines

- Report P2 findings, not only P0/P1: likely bugs, unhandled edge cases, and side effects on code outside the diff ("this also changes X"). Cite relevant code and explain a concrete scenario and impact. Mark plausible but unverified findings as uncertain; do not invent findings without evidence.
- Read beyond the diff: callers, consumers, and the other end of any protocol or shared type.
- Skip style nits and anything lint or typecheck already catches.

ForkIt checks:

- WebSocket: `lib/websocket.ts` and `server/ws.ts` message types and per-message validation must stay in sync.
- Match rule: more than half the room and at least two distinct voters. Dine Out matches real dishes and picks the most-liked one; never restaurant-only cards.
- Server-shared modules (`lib/food-data.ts`, `shared/`) must not import React Native.
- Sessions live in a process-local Map: flag anything that assumes persistence or multiple replicas.
- Native fingerprint changes (native dep, SDK, `app.json`, `app.config.js`, plugins, `package.json` scripts) need equal `version` and `ios.version` bumps.
- `[skip eas]` belongs on non-app commit or squash subjects; flag it missing or misplaced.
- Data collection or destination changes must update `website/templates/privacy-policy.html` and `store/review-and-privacy.md` in the same PR.
- Renamed UI labels quoted in the tester guides need the guides updated.
- Gemini grounding: never send user location; show Maps source links right after grounded dishes; never persist grounded output.
- Secrets in client bundles or the public repo; removal of the `metro.config.js` `.local/skills/.tmp-*` exclusion; Android sound changes that reuse a channel ID; any custom UI before the native review card.
- Docs-only PRs: check commands, paths and links against the code.
