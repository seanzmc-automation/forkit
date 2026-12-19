#!/usr/bin/env node
// Reports whether every place ForkIt's code lives is on the latest main:
// the local main checkout and its node_modules, the live server and website, and the
// newest iOS/Android code (store build or over-the-air update).
//
//   npm run sync:status
//   npm run sync:status -- --rooms   (staging and production, no EAS calls)
//
// Needs git and network access; the server check uses the public health
// endpoint, the app checks use eas-cli (logged in as the project owner).

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HEALTH_URL = "https://forkit-server-production.up.railway.app/api/health";
const STAGING_HEALTH_URL = "https://forkit-server-staging.up.railway.app/api/health";
const WEBSITE_HEALTH_URL = "https://forkit-website-production.up.railway.app/api/health";

// Everything that goes into the app binary or its JS bundle. A change outside
// these (server/, store/, docs/) doesn't leave the apps behind.
// package-lock.json is checked separately via skipEasPaths so [skip eas]
// lockfile-only patches (e.g. server or dev-tooling updates) don't mark apps behind.
export const CLIENT_PATHS = [
  "app", "components", "constants", "lib", "assets", "shared",
  "app.json", "app.config.js", "eas.json", "fingerprint.config.js",
  "package.json",
  "babel.config.js", "metro.config.js", "tsconfig.json",
];
export const CLIENT_LOCKFILE_PATH = "package-lock.json";

// Everything that goes into the Railway server runtime. Keep in sync with
// SERVER_WATCH_PATTERNS in .railway/railway.ts and .github/workflows/verify-deploy.yml.
export const SERVER_PATHS = [
  "server", "lib/food-data.ts", "shared",
  "assets/dishes", "assets/images/icon.svg",
  "app.json", "package.json", "package-lock.json", "tsconfig.json",
];

// Everything that goes into the website. Keep in sync with
// WEBSITE_WATCH_PATTERNS in .railway/railway.ts and .github/workflows/verify-website-deploy.yml.
export const WEBSITE_PATHS = [
  "website", "server/origin.ts", "shared/room-code.ts", "lib/food-data.ts", "lib/recipes.ts",
  "assets/sounds", "assets/images/icon.svg",
  "assets/images/icon.png", "assets/images/favicon.png",
  "assets/images/splash-crossed-forks.webp", "assets/images/splash-fork-flight.webp",
  "app.json", "package.json", "package-lock.json", "tsconfig.json",
];

export const short = (sha) => (sha ? sha.slice(0, 7) : "?");

export function isValidCommitSha(value) {
  return typeof value === "string" && /^[0-9a-f]{7,40}$/i.test(value);
}

export function isValidUpdateGroupId(value) {
  return (
    typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
  );
}

export function formatChangedPaths(files, maxShown = 3) {
  if (!files.length) return "";
  if (files.length <= maxShown) return files.join(", ");
  return `${files.slice(0, maxShown).join(", ")}, +${files.length - maxShown} more`;
}

// How far a commit is from main, optionally counting only changes under `paths`
// (and `skipEasPaths`, which are ignored when every commit touching them since
// `sha` carries `[skip eas]`).
export function evaluateLag({ sha, main, paths = null, skipEasPaths = [], areaLabel = "", git }) {
  if (!sha) return { behind: Infinity, files: [], text: "unknown" };
  if (!isValidCommitSha(sha)) return { behind: Infinity, files: [], text: "invalid commit hash" };
  if (!isValidCommitSha(main)) return { behind: Infinity, files: [], text: "invalid target commit hash" };
  try {
    git(["cat-file", "-e", `${sha}^{commit}`]);
  } catch {
    return { behind: Infinity, files: [], text: `${short(sha)} (not in this clone)` };
  }
  const behind = Number(git(["rev-list", "--count", `${sha}..${main}`]));
  if (!behind) return null;
  if (!paths) return { behind, files: [], text: `${behind} commit(s) behind` };

  const changedFiles = git(["diff", "--name-only", sha, main, "--", ...paths])
    .split("\n")
    .filter(Boolean);

  for (const p of skipEasPaths) {
    if (!git(["diff", "--name-only", sha, main, "--", p]).trim()) continue;
    const subjects = git(["log", "--format=%s", `${sha}..${main}`, "--", p])
      .split("\n")
      .filter(Boolean);
    const allSkipEas = subjects.length > 0 && subjects.every((s) => /\[skip eas\]/i.test(s));
    if (!allSkipEas) changedFiles.push(p);
  }

  if (!changedFiles.length) return null;
  return {
    behind,
    files: changedFiles,
    text: `${behind} commit(s) behind, ${areaLabel} changed (${formatChangedPaths(changedFiles)})`,
  };
}

export function selectMatchingUpdateGroup(groups, platform, runtimeVersion) {
  const forPlatform = (g) => (g.platforms ?? "").split(", ").includes(platform);
  if (runtimeVersion) {
    return groups.find((g) => forPlatform(g) && g.runtimeVersion === runtimeVersion) ?? null;
  }
  return groups.find(forPlatform) ?? null;
}

export function buildDeliveryState(platform, build, submissions) {
  if (!build) return { submitted: false, text: "no build" };
  const sub = submissions?.find((s) => s.submittedBuild?.id === build.id);
  const label = `build ${build.appBuildVersion} (v${build.appVersion}) @ ${short(build.gitCommitHash)}`;
  if (!sub) return { submitted: false, text: `${label} [built, not submitted]` };
  if (sub.status !== "FINISHED") {
    return { submitted: false, text: `${label} [submission ${String(sub.status).toLowerCase()}]` };
  }
  if (platform === "ios") {
    return { submitted: true, text: `${label} [submitted to ASC; TestFlight/public release in ASC]` };
  }
  const track = sub.androidConfig?.track ?? "unknown";
  const status = String(sub.androidConfig?.releaseStatus ?? "unknown").toLowerCase();
  const note = track === "production"
    ? "public rollout in Play Console"
    : "tester rollout & public release in Play Console";
  return { submitted: true, text: `${label} [submitted to Play ${track} (${status}); ${note}]` };
}

export function evaluatePlatformApp({ platform, build, submissions, updateState, evaluateCommitLag }) {
  const delivery = buildDeliveryState(platform, build, submissions);
  if (updateState?.invalidGroup) {
    return { ok: false, detail: `${delivery.text}; invalid EAS update group id` };
  }
  const update = updateState?.update ?? null;
  const rolledBack = Boolean(updateState?.rolledBack);
  const candidates = delivery.submitted
    ? [build?.gitCommitHash, update?.gitCommitHash].filter(Boolean)
    : [];
  // Whichever shipped artifact (submitted build or matching published OTA) is closer to main.
  const best = candidates
    .map((sha) => ({ sha, lag: evaluateCommitLag(sha) }))
    .sort((a, b) => {
      if (a.lag === null && b.lag === null) return 0;
      if (a.lag === null) return -1;
      if (b.lag === null) return 1;
      return a.lag.behind - b.lag.behind;
    })[0];

  const otaText = update
    ? `OTA @ ${short(update.gitCommitHash)} [published to production channel]`
    : rolledBack
      ? "OTA rolled back to embedded"
      : build?.appVersion
        ? `no OTA for v${build.appVersion}`
        : "no OTA update";
  const what = [delivery.text, otaText].join("; ");
  const ok = Boolean(best && best.lag === null);
  const suffix = best?.lag
    ? `: ${best.lag.text}`
    : !best && build
      ? ": latest build not yet submitted"
      : "";
  return { ok, detail: `${what}${suffix}` };
}

// A Railway health check alone cannot tell us whether a deployment included
// the web export. Read the static invite and entry without joining a room.
export async function checkRoomRelease({ url, main, git, request = fetch }) {
  const signal = AbortSignal.timeout(15000);
  const problems = [];
  const read = async (route, method = "GET") => {
    const response = await request(new URL(route, url), { method, signal, redirect: "error" });
    if (!response.ok) throw new Error("HTTP " + response.status);
    return response;
  };
  let browserOrigin = new URL(url).origin;
  let sha;
  try {
    const health = await (await read("/api/health")).json();
    if (health.status !== "ok") problems.push("unhealthy");
    if (health.recipeModeration !== true) problems.push("recipe moderation unavailable");
    if (typeof health.origin === "string") {
      try {
        const parsed = new URL(health.origin);
        if ((parsed.protocol === "http:" || parsed.protocol === "https:") && parsed.origin === health.origin) {
          browserOrigin = parsed.origin;
        }
      } catch {}
    }
    if (!isValidCommitSha(health.commit)) throw new Error("missing commit");
    sha = health.commit;
    git(["merge-base", "--is-ancestor", sha, main]);
    for (const [areaLabel, paths] of [
      ["server", [...SERVER_PATHS, "scripts/moderate-recipes.mjs"]],
      ["browser app", [...CLIENT_PATHS, "public", "scripts/build-guest.mjs"]],
    ]) {
      const lag = evaluateLag({ sha, main, paths, areaLabel, git });
      if (lag) problems.push(lag.text);
    }
  } catch {
    problems.push("could not verify health and deployed revision against main");
  }
  const readBrowser = async (route, method = "GET") => {
    const response = await request(new URL(route, browserOrigin), { method, signal, redirect: "error" });
    if (!response.ok) throw new Error("HTTP " + response.status);
    return response;
  };
  try {
    if (browserOrigin !== new URL(url).origin) {
      const redirectRes = await request(new URL("/join", url), { method: "GET", signal, redirect: "manual" });
      if (redirectRes.status !== 302 || redirectRes.headers.get("location") !== `${browserOrigin}/join`) {
        problems.push("canonical browser redirect unavailable");
      }
    }
    const invite = await (await readBrowser("/join")).text();
    if (!invite.includes('id="browser"') || !invite.includes('href="/swipe"')) problems.push("browser invite unavailable");
    const page = await (await readBrowser("/swipe")).text();
    const scripts = [...page.matchAll(/<script\b[^>]*\bsrc="(\/_expo\/static\/js\/web\/[\w.-]+\.js)"/g)];
    if (!scripts.length || !scripts.some(([, src]) => src.includes("/entry-")))
      throw new Error("missing web entry");
    for (const [, src] of scripts) {
      const asset = await readBrowser(src, "HEAD");
      if (!asset.headers.get("content-type")?.includes("javascript"))
        throw new Error("expected JavaScript");
    }
  } catch {
    problems.push("could not load browser entry or scripts");
  }
  return { ok: !problems.length, detail: [short(sha), ...problems].join(" · ") };
}

async function main() {
  const git = (args) =>
    execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  const easJson = (args) => {
    try {
      const out = execFileSync("npx", ["--yes", "eas-cli@latest", ...args], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
        timeout: 120000,
      }).trim();
      return JSON.parse(out);
    } catch {
      return null;
    }
  };

  let behindAny = false;
  const line = (ok, label, detail) => {
    if (!ok) behindAny = true;
    console.log(`${ok ? "✓" : "✗"} ${label.padEnd(17)} ${detail}`);
  };

  git(["fetch", "--quiet", "origin", "main"]);
  const mainSha = git(["rev-parse", "origin/main"]);
  console.log(`origin/main is ${short(mainSha)} ${git(["log", "-1", "--format=%s", "origin/main"])}\n`);

  if (process.argv.includes("--rooms")) {
    for (const [label, url] of [["staging", STAGING_HEALTH_URL], ["production", HEALTH_URL]]) {
      const result = await checkRoomRelease({ url, main: mainSha, git });
      line(result.ok, label, result.detail);
    }
    process.exitCode = behindAny ? 1 : 0;
    return;
  }

  // Local main checkout (the first worktree), even when run from a linked one.
  const repo = git(["worktree", "list", "--porcelain"]).match(/^worktree (.+)$/m)[1];
  const local = git(["-C", repo, "rev-parse", "HEAD"]);
  const branch = (() => {
    try {
      return git(["-C", repo, "symbolic-ref", "--short", "-q", "HEAD"]);
    } catch {
      return "";
    }
  })();
  const localLag = branch === "main"
    ? evaluateLag({ sha: local, main: mainSha, git })?.text ?? null
    : `on '${branch}', not main`;
  line(!localLag, "local main", localLag ? `${short(local)}: ${localLag}` : short(local));

  const lockSha = createHash("sha1")
    .update(readFileSync(path.join(repo, "package-lock.json")))
    .digest("hex");
  const stampPath = path.join(repo, "node_modules/.forkit-lock-sha");
  const stamp = existsSync(stampPath) ? readFileSync(stampPath, "utf8").trim() : null;
  line(
    stamp === lockSha,
    "local deps",
    stamp === lockSha
      ? "node_modules matches package-lock.json"
      : stamp
        ? "package-lock.json changed since sync-local.sh last installed"
        : "unknown (no stamp; scripts/sync-local.sh writes one when it installs)",
  );

  for (const [label, url, paths, areaLabel] of [
    ["server (Railway)", HEALTH_URL, SERVER_PATHS, "server code"],
    ["website (Railway)", WEBSITE_HEALTH_URL, WEBSITE_PATHS, "website code"],
  ]) {
    let health = null;
    try {
      health = await (await fetch(url, { signal: AbortSignal.timeout(15000) })).json();
    } catch {}
    if (health?.commit) {
      const lag = evaluateLag({ sha: health.commit, main: mainSha, paths, areaLabel, git })?.text ?? null;
      line(!lag, label, lag ? `${short(health.commit)}: ${lag}` : short(health.commit));
    } else {
      line(false, label, health ? "unknown (no commit in /api/health)" : "unreachable");
    }
  }

  // Apps: distinguish built, submitted, and OTA-published states. Store review,
  // external tester availability (TestFlight / Play review), and public store
  // release are not exposed by EAS CLI and must be verified in ASC / Play Console.
  // update:list gives group summaries with runtimeVersion (without commits);
  // update:view gives each platform's update in a group, with its gitCommitHash.
  const groups =
    easJson(["update:list", "--branch", "production", "--limit", "20", "--json", "--non-interactive"])
      ?.currentPage ?? [];
  function latestUpdate(platform, runtimeVersion) {
    const group = selectMatchingUpdateGroup(groups, platform, runtimeVersion);
    if (!group) return { update: null, rolledBack: false };
    if (group.isRollBackToEmbedded) return { update: null, rolledBack: true };
    if (!isValidUpdateGroupId(group.group)) {
      return { update: null, rolledBack: false, invalidGroup: true };
    }
    const updates = easJson(["update:view", group.group, "--json"]) ?? [];
    return {
      update: updates.find((u) => u.platform === platform) ?? null,
      rolledBack: false,
    };
  }

  for (const platform of ["ios", "android"]) {
    const builds = easJson([
      "build:list",
      "--platform",
      platform,
      "--build-profile",
      "production",
      "--status",
      "finished",
      "--limit",
      "1",
      "--json",
      "--non-interactive",
    ]);
    const submissions = easJson([
      "submit:list",
      "--platform",
      platform,
      "--limit",
      "5",
      "--json",
      "--non-interactive",
    ]);
    const build = builds?.[0];
    const buildRuntime = build?.runtime?.version ?? build?.fingerprint?.hash ?? null;
    const updateState = build
      ? latestUpdate(platform, buildRuntime)
      : { update: null, rolledBack: false };
    const { ok, detail } = evaluatePlatformApp({
      platform,
      build,
      submissions,
      updateState,
      evaluateCommitLag: (sha) =>
        evaluateLag({
          sha,
          main: mainSha,
          paths: CLIENT_PATHS,
          skipEasPaths: [CLIENT_LOCKFILE_PATH],
          areaLabel: "app code",
          git,
        }),
    });
    line(ok, `${platform} app`, detail);
  }

  console.log(
    behindAny
      ? "\nSomething is behind. See \"Keeping every part current\" in CLAUDE.md."
      : "\nEverything is on main.",
  );
  process.exitCode = behindAny ? 1 : 0;
}

const isDirectRun =
  Boolean(process.argv[1]) &&
  realpathSync(path.resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url));
if (isDirectRun) {
  await main();
}
