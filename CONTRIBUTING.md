# Contributing

`main` is protected: every change lands through a pull request. Do not push to `main` directly.

## Outside contributions

ForkIt is not open source. The code is public for reference only, and
[LICENSE](LICENSE) reserves all rights to Seanzmc LLC. The flow below is how
the owner and the coding agents working for the owner ship changes; it is not
an invitation to contribute code.

If you are not the owner and want to suggest something, open an issue. A pull
request from outside is read as a suggestion only. It is not merged unless the
owner first agrees in writing that the contributor grants Seanzmc LLC the
rights to use the change, and the owner may instead re-implement the idea.

## Flow

1. Keep `~/Projects/Fork-it` on clean `main`. Use an isolated task worktree from `origin/main` and a new branch that belongs to the task. Reuse an existing task worktree when available. Follow [the checkout and cleanup rules](CLAUDE.md#rules-for-every-coding-agent).
   ```bash
   cd ~/Projects/Fork-it && git fetch origin
   git worktree add ../forkit-<short-name> -b <type>/<short-name> origin/main   # e.g. fix/join-validation
   ```
2. Commit in small, focused steps.
3. For a fresh worktree, run `npm ci && npx expo customize tsconfig.json` once to install dependencies and generate `expo-env.d.ts`. Run these local checks before the PR.
   ```bash
   npm run typecheck
   npm run lint
   npm run test:unit
   ```
4. Agents follow the [robot publishing rule](CLAUDE.md#rules-for-every-coding-agent) from a linked task worktree. Push only your task branch, open a PR to `main` and fill in every section of the [PR template](.github/pull_request_template.md). `robot gh pr create` does not load it for you.
5. Wait for [CI](.github/workflows/ci.yml) to pass on the current head. Follow the [review workflow](docs/workflow.md#before-merge) and record [verification evidence](docs/verification.md) for each finding before recommending a merge.
6. Squash-merge when authorized. Railway deploys the services whose watched inputs changed. Production mobile builds and OTA updates have [separate triggers](docs/release.md#keeping-every-part-current).

## Expo config guard

CI fails if `app.json` drifts from release requirements: bundle ID must be
`com.seandm.forkit` and `ITSAppUsesNonExemptEncryption` must be `false`. Keep
phones in portrait. With `ios.supportsTablet` enabled and `ios.requireFullScreen`
off, Expo generates all four iPad orientations in `UISupportedInterfaceOrientations~ipad`.
CI checks the generated settings with `npx expo config --type introspect`.

## Repo settings (maintainer, one time)

In GitHub → Settings → Branches, keep the rule for `main` enforced for administrators. Require a pull request, an up-to-date branch, resolution of all review conversations and passing `CI / check`, `CI / expo-config` and `CI / native-version` checks.
The `native-version` job requires matching, nondecreasing `version` and `ios.version` in `app.json`. An iOS fingerprint change requires a bump unless `same-version-build` applies to a version still awaiting Apple approval.
