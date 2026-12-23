import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { build } from "esbuild";
import {
  CLIENT_LOCKFILE_PATH,
  CLIENT_PATHS,
  SERVER_PATHS,
  WEBSITE_PATHS,
  checkRoomRelease,
  evaluateLag,
  evaluatePlatformApp,
  formatChangedPaths,
  isValidCommitSha,
  isValidUpdateGroupId,
  selectMatchingUpdateGroup,
} from "./sync-status.mjs";

function makeFakeGit({
  missingCommits = new Set(),
  behindCount = 0,
  diffByPathSet = new Map(),
  logSubjects = [],
} = {}) {
  return (args) => {
    const [cmd] = args;
    if (cmd === "cat-file") {
      const ref = args[2];
      const sha = ref.replace(/\^\{commit\}$/, "");
      if (missingCommits.has(sha)) throw new Error("missing commit");
      return "";
    }
    if (cmd === "rev-list") {
      return String(behindCount);
    }
    if (cmd === "diff") {
      const sepIdx = args.indexOf("--");
      const queryPaths = args.slice(sepIdx + 1);
      if (queryPaths.length === 1 && diffByPathSet.has(queryPaths[0])) {
        return diffByPathSet.get(queryPaths[0]).join("\n");
      }
      if (diffByPathSet.has("*")) {
        const allChanged = diffByPathSet.get("*");
        return allChanged
          .filter((file) =>
            queryPaths.some((p) => file === p || file.startsWith(`${p}/`)),
          )
          .join("\n");
      }
      return "";
    }
    if (cmd === "log") {
      return logSubjects.join("\n");
    }
    throw new Error(`Unexpected git args: ${args.join(" ")}`);
  };
}

describe("formatChangedPaths", () => {
  it("joins up to maxShown paths without truncating", () => {
    assert.equal(formatChangedPaths([]), "");
    assert.equal(formatChangedPaths(["app/match.tsx"]), "app/match.tsx");
    assert.equal(
      formatChangedPaths(["app/a.tsx", "lib/b.ts", "package.json"]),
      "app/a.tsx, lib/b.ts, package.json",
    );
  });

  it("truncates beyond maxShown with +N more", () => {
    assert.equal(
      formatChangedPaths(["app/a.tsx", "app/b.tsx", "lib/c.ts", "package.json", "app.json"]),
      "app/a.tsx, app/b.tsx, lib/c.ts, +2 more",
    );
  });
});

describe("evaluateLag", () => {
  const main = "86c814381383a14b07d9ac0b2692a444272cec60";
  const buildSha = "9fa8d62996bb96de9bdfdc838b03f38f3571fd2c";

  it("returns null when behind === 0", () => {
    const git = makeFakeGit({ behindCount: 0 });
    assert.equal(
      evaluateLag({ sha: buildSha, main, paths: CLIENT_PATHS, skipEasPaths: [CLIENT_LOCKFILE_PATH], areaLabel: "app code", git }),
      null,
    );
  });

  it("handles missing sha and commit not in clone", () => {
    const git = makeFakeGit({ missingCommits: new Set(["deadbeef1234"]) });
    assert.deepEqual(evaluateLag({ sha: null, main, git }), {
      behind: Infinity,
      files: [],
      text: "unknown",
    });
    assert.deepEqual(evaluateLag({ sha: "deadbeef1234", main, git }), {
      behind: Infinity,
      files: [],
      text: "deadbee (not in this clone)",
    });
  });

  it("rejects malformed or option-like commit hashes before calling git", () => {
    const neverCalledGit = (args) => {
      throw new Error(`git should not be called: ${args.join(" ")}`);
    };
    for (const bad of ["--output=/tmp/pwn", "$(whoami)", "abc;rm -rf /", "short", "g".repeat(40), "a".repeat(41)]) {
      assert.deepEqual(evaluateLag({ sha: bad, main, git: neverCalledGit }), {
        behind: Infinity,
        files: [],
        text: "invalid commit hash",
      });
    }
    assert.deepEqual(evaluateLag({ sha: buildSha, main: "--bad", git: neverCalledGit }), {
      behind: Infinity,
      files: [],
      text: "invalid target commit hash",
    });
  });

  it("returns plain commit count when paths is null", () => {
    const git = makeFakeGit({ behindCount: 3 });
    assert.deepEqual(evaluateLag({ sha: buildSha, main, paths: null, git }), {
      behind: 3,
      files: [],
      text: "3 commit(s) behind",
    });
  });

  it("flags hard client path changes even when the commit says [skip eas]", () => {
    const git = makeFakeGit({
      behindCount: 1,
      diffByPathSet: new Map([["*", ["app/match.tsx"]]]),
      logSubjects: ["Tweak match screen [skip eas]"],
    });
    const res = evaluateLag({
      sha: buildSha,
      main,
      paths: CLIENT_PATHS,
      skipEasPaths: [CLIENT_LOCKFILE_PATH],
      areaLabel: "app code",
      git,
    });
    assert.deepEqual(res, {
      behind: 1,
      files: ["app/match.tsx"],
      text: "1 commit(s) behind, app code changed (app/match.tsx)",
    });
  });

  it("ignores package-lock.json when every commit touching it carries [skip eas]", () => {
    const git = makeFakeGit({
      behindCount: 2,
      diffByPathSet: new Map([["*", ["package-lock.json", "store/app-store.md"]]]),
      logSubjects: ["Patch ws [SKIP EAS] (#113)"],
    });
    const res = evaluateLag({
      sha: buildSha,
      main,
      paths: CLIENT_PATHS,
      skipEasPaths: [CLIENT_LOCKFILE_PATH],
      areaLabel: "app code",
      git,
    });
    assert.equal(res, null);
  });

  it("flags package-lock.json when any commit touching it lacks [skip eas]", () => {
    const git = makeFakeGit({
      behindCount: 2,
      diffByPathSet: new Map([["*", ["package-lock.json"]]]),
      logSubjects: ["Patch ws [skip eas]", "Update expo-image lockfile"],
    });
    const res = evaluateLag({
      sha: buildSha,
      main,
      paths: CLIENT_PATHS,
      skipEasPaths: [CLIENT_LOCKFILE_PATH],
      areaLabel: "app code",
      git,
    });
    assert.deepEqual(res, {
      behind: 2,
      files: ["package-lock.json"],
      text: "2 commit(s) behind, app code changed (package-lock.json)",
    });
  });

  it("flags package-lock.json when tree diff exists but log subjects are empty", () => {
    const git = makeFakeGit({
      behindCount: 1,
      diffByPathSet: new Map([["*", ["package-lock.json"]]]),
      logSubjects: [],
    });
    const res = evaluateLag({
      sha: buildSha,
      main,
      paths: CLIENT_PATHS,
      skipEasPaths: [CLIENT_LOCKFILE_PATH],
      areaLabel: "app code",
      git,
    });
    assert.deepEqual(res, {
      behind: 1,
      files: ["package-lock.json"],
      text: "1 commit(s) behind, app code changed (package-lock.json)",
    });
  });

  it("keeps flagging package-lock.json for server checks even with [skip eas]", () => {
    const git = makeFakeGit({
      behindCount: 1,
      diffByPathSet: new Map([["*", ["package-lock.json"]]]),
      logSubjects: ["Patch ws [skip eas] (#113)"],
    });
    const res = evaluateLag({
      sha: buildSha,
      main,
      paths: SERVER_PATHS,
      areaLabel: "server code",
      git,
    });
    assert.deepEqual(res, {
      behind: 1,
      files: ["package-lock.json"],
      text: "1 commit(s) behind, server code changed (package-lock.json)",
    });
  });
});

describe("selectMatchingUpdateGroup", () => {
  const groups = [
    { group: "g-v105-ios", platforms: "ios", runtimeVersion: "791b98b5b5", isRollBackToEmbedded: false },
    { group: "g-v104-both", platforms: "ios, android", runtimeVersion: "c37f4c7614", isRollBackToEmbedded: false },
    { group: "g-v107-rb", platforms: "ios, android", runtimeVersion: "e541e1a424", isRollBackToEmbedded: true },
    { group: "g-v107-old", platforms: "ios, android", runtimeVersion: "e541e1a424", isRollBackToEmbedded: false },
  ];

  it("ignores OTAs whose runtimeVersion does not match the build", () => {
    assert.equal(selectMatchingUpdateGroup(groups, "ios", "unmatched-runtime"), null);
    assert.equal(selectMatchingUpdateGroup(groups, "android", "791b98b5b5"), null);
  });

  it("matches platform inside comma-separated platforms and matching runtimeVersion", () => {
    assert.equal(selectMatchingUpdateGroup(groups, "android", "c37f4c7614")?.group, "g-v104-both");
  });

  it("returns the newest matching rollback group instead of falling through to an older OTA", () => {
    const picked = selectMatchingUpdateGroup(groups, "ios", "e541e1a424");
    assert.equal(picked?.group, "g-v107-rb");
    assert.equal(picked?.isRollBackToEmbedded, true);
  });
});

describe("evaluatePlatformApp", () => {
  const iosBuild = {
    id: "build-23",
    appBuildVersion: "23",
    appVersion: "1.0.7",
    gitCommitHash: "9fa8d62996bb96de9bdfdc838b03f38f3571fd2c",
  };
  const iosSubmission = [{ submittedBuild: { id: "build-23" }, status: "FINISHED" }];

  it("marks submitted build caught up with no matching OTA as ok and labels no OTA for version", () => {
    const res = evaluatePlatformApp({
      platform: "ios",
      build: iosBuild,
      submissions: iosSubmission,
      updateState: { update: null, rolledBack: false },
      evaluateCommitLag: () => null,
    });
    assert.equal(res.ok, true);
    assert.match(res.detail, /no OTA for v1\.0\.7$/);
  });

  it("marks submitted build behind + matching OTA caught up as ok", () => {
    const otaSha = "aaaaaaa1111111";
    const res = evaluatePlatformApp({
      platform: "ios",
      build: iosBuild,
      submissions: iosSubmission,
      updateState: { update: { gitCommitHash: otaSha }, rolledBack: false },
      evaluateCommitLag: (sha) =>
        sha === otaSha
          ? null
          : { behind: 4, files: ["app/match.tsx"], text: "4 commit(s) behind, app code changed (app/match.tsx)" },
    });
    assert.equal(res.ok, true);
    assert.match(res.detail, /OTA @ aaaaaaa \[published to production channel\]$/);
  });

  it("picks the candidate with fewer commits behind when both build and OTA lag main", () => {
    const otaSha = "bbbbbbb2222222";
    const res = evaluatePlatformApp({
      platform: "ios",
      build: iosBuild,
      submissions: iosSubmission,
      updateState: { update: { gitCommitHash: otaSha }, rolledBack: false },
      evaluateCommitLag: (sha) =>
        sha === otaSha
          ? { behind: 1, files: ["app/index.tsx"], text: "1 commit(s) behind, app code changed (app/index.tsx)" }
          : { behind: 6, files: ["app/match.tsx"], text: "6 commit(s) behind, app code changed (app/match.tsx)" },
    });
    assert.equal(res.ok, false);
    assert.match(res.detail, /: 1 commit\(s\) behind, app code changed \(app\/index\.tsx\)$/);
  });

  it("evaluates the build commit and reports rollback when matching OTA is rolled back to embedded", () => {
    const res = evaluatePlatformApp({
      platform: "ios",
      build: iosBuild,
      submissions: iosSubmission,
      updateState: { update: null, rolledBack: true },
      evaluateCommitLag: () => null,
    });
    assert.equal(res.ok, true);
    assert.match(res.detail, /OTA rolled back to embedded$/);
  });

  it("reports unsubmitted build as not ok", () => {
    const res = evaluatePlatformApp({
      platform: "android",
      build: { id: "build-20", appBuildVersion: "20", appVersion: "1.0.8", gitCommitHash: "ccccccc" },
      submissions: [],
      updateState: { update: null, rolledBack: false },
      evaluateCommitLag: () => null,
    });
    assert.equal(res.ok, false);
    assert.match(res.detail, /: latest build not yet submitted$/);
  });

  it("fails when EAS update group id is invalid", () => {
    const res = evaluatePlatformApp({
      platform: "ios",
      build: iosBuild,
      submissions: iosSubmission,
      updateState: { update: null, rolledBack: false, invalidGroup: true },
      evaluateCommitLag: () => null,
    });
    assert.equal(res.ok, false);
    assert.match(res.detail, /invalid EAS update group id$/);
  });
});

describe("isValidCommitSha and isValidUpdateGroupId", () => {
  it("accepts 7-40 hex commit hashes and rejects shell or flag inputs", () => {
    assert.equal(isValidCommitSha("9fa8d62"), true);
    assert.equal(isValidCommitSha("9fa8d62996bb96de9bdfdc838b03f38f3571fd2c"), true);
    assert.equal(isValidCommitSha("123456"), false);
    assert.equal(isValidCommitSha("--upload-pack=evil"), false);
    assert.equal(isValidCommitSha("9fa8d62;id"), false);
    assert.equal(isValidCommitSha(null), false);
  });

  it("accepts UUID update group ids and rejects non-UUIDs", () => {
    assert.equal(isValidUpdateGroupId("39ca2d5c-53e8-4c29-b917-9a8f01488a59"), true);
    assert.equal(isValidUpdateGroupId("39CA2D5C-53E8-4C29-B917-9A8F01488A59"), true);
    assert.equal(isValidUpdateGroupId("39ca2d5c;id"), false);
    assert.equal(isValidUpdateGroupId("--json"), false);
    assert.equal(isValidUpdateGroupId(""), false);
  });
});

describe("room release check", () => {
  const main = "b".repeat(40);
  const url = "https://rooms.example/api/health";
  async function check({ files = [], moderation = true, invite = true, script = true, ref = "a".repeat(40) } = {}) {
    const history = makeFakeGit({ behindCount: 2, diffByPathSet: new Map([["*", files]]) });
    const seen = [];
    const result = await checkRoomRelease({
      main, url,
      git: args => args[0] === "merge-base" ? "" : history(args),
      request: async (target, { method, redirect }) => {
        seen.push([target.origin, method, target.pathname, redirect]);
        switch (target.pathname) {
          case "/api/health": return Response.json({ status: "ok", commit: ref, recipeModeration: moderation });
          case "/join": return new Response(invite ? '<a id="browser" href="/swipe">' : "Get the app");
          case "/swipe": return new Response('<script src="/_expo/static/js/web/entry-test.js" defer></script>');
          case "/_expo/static/js/web/entry-test.js":
            return new Response(null, { headers: { "Content-Type": script ? "text/javascript" : "text/html" } });
          default: throw new Error("Unexpected request");
        }
      },
    });
    assert.deepEqual(seen.map(([origin, method, route, redirect]) =>
      [origin === "https://rooms.example", method, route, redirect]), [
      [true, "GET", "/api/health", "error"],
      [true, "GET", "/join", "error"],
      [true, "GET", "/swipe", "error"],
      [true, "HEAD", "/_expo/static/js/web/entry-test.js", "error"],
    ]);
    return result;
  }

  it("allows unrelated commits and checks only public static paths and health", async () => {
    assert.equal((await check({ files: ["store/app-store.md"] })).ok, true);
  });

  it("flags a public template change as a stale browser export", async () => {
    const result = await check({ files: ["public/index.html"] });
    assert.equal(result.ok, false);
    assert.match(result.detail, /browser app changed \(public\/index\.html\)/);
    assert.doesNotMatch(result.detail, /server changed/);
  });

  it("finds stale server and guest code independently of the deploy triggers", async () => {
    const result = await check({ files: ["server/places.ts", "components/SwipeScreen.tsx"] });
    assert.equal(result.ok, false);
    assert.match(result.detail, /server changed .*server\/places/);
    assert.match(result.detail, /browser app changed .*SwipeScreen/);
  });

  it("flags unavailable features and rejects an HTML fallback for a JavaScript asset", async () => {
    const result = await check({ moderation: false, invite: false, script: false });
    assert.equal(result.ok, false);
    assert.match(result.detail, /moderation unavailable/);
    assert.match(result.detail, /invite unavailable/);
    assert.match(result.detail, /entry or scripts/);
    assert.equal((await check({ ref: "missing" })).ok, false);
  });

  it("checks branded browser origin and canonical redirect when health.origin differs from API host", async () => {
    const seen = [];
    const result = await checkRoomRelease({
      main,
      url,
      git: () => "",
      request: async (target, { method, redirect }) => {
        seen.push([target.origin, method, target.pathname, redirect]);
        if (target.origin === "https://rooms.example" && target.pathname === "/api/health") {
          return Response.json({
            status: "ok",
            commit: main,
            origin: "https://play.example",
            recipeModeration: true,
          });
        }
        if (target.origin === "https://rooms.example" && target.pathname === "/join") {
          return new Response(null, { status: 302, headers: { location: "https://play.example/join" } });
        }
        if (target.origin === "https://play.example" && target.pathname === "/join") {
          return new Response('<a id="browser" href="/swipe">');
        }
        if (target.origin === "https://play.example" && target.pathname === "/swipe") {
          return new Response('<script src="/_expo/static/js/web/entry-test.js" defer></script>');
        }
        if (target.origin === "https://play.example" && target.pathname === "/_expo/static/js/web/entry-test.js") {
          return new Response(null, { headers: { "Content-Type": "text/javascript" } });
        }
        throw new Error("Unexpected request: " + target.href);
      },
    });
    assert.equal(result.ok, true);
    assert.deepEqual(seen, [
      ["https://rooms.example", "GET", "/api/health", "error"],
      ["https://rooms.example", "GET", "/join", "manual"],
      ["https://play.example", "GET", "/join", "error"],
      ["https://play.example", "GET", "/swipe", "error"],
      ["https://play.example", "HEAD", "/_expo/static/js/web/entry-test.js", "error"],
    ]);
  });
});

describe("deploy inputs", () => {
  const railway = readFileSync(".railway/railway.ts", "utf8");
  const quoted = (text) => [...text.matchAll(/"([^"]+)"/g)].map((m) => m[1].replace(/\/\*\*$/, "")).sort();
  const watched = (name) => quoted(railway.split(`const ${name} = [`)[1].split("];")[0]);
  const workflow = (file) =>
    quoted(readFileSync(`.github/workflows/${file}`, "utf8").split(/^    paths:$/m)[1].split("workflow_dispatch")[0]);

  for (const { name, entry, paths, patterns, file, exceptions } of [
    {
      name: "room server", entry: "server/index.ts", paths: SERVER_PATHS,
      patterns: "SERVER_WATCH_PATTERNS", file: "verify-deploy.yml",
      // In production these only feed website pages that redirect to the website
      // service. Watching them would restart live rooms for nothing.
      exceptions: ["website/site.ts", "lib/recipes.ts"],
    },
    {
      name: "website", entry: "website/index.ts", paths: WEBSITE_PATHS,
      patterns: "WEBSITE_WATCH_PATTERNS", file: "verify-website-deploy.yml", exceptions: [],
    },
  ]) {
    it(`lists every file bundled into the ${name}, the same way in all three places`, async () => {
      const list = [...paths].sort();
      assert.deepEqual(watched(patterns), list);
      assert.deepEqual(workflow(file), list);
      const { metafile } = await build({
        entryPoints: [entry], bundle: true, platform: "node", format: "esm",
        packages: "external", metafile: true, write: false, outdir: "unused",
      });
      const missing = Object.keys(metafile.inputs).filter((input) =>
        !list.some((path) => input === path || input.startsWith(`${path}/`)));
      assert.deepEqual(missing.sort(), [...exceptions].sort());
    });
  }

  it("keeps each room server's report storage attached with its live region and size", () => {
    for (const [name, sizeMB, service] of [
      ["forkit-production-recipe-moderation", 5000, "forkit-server"],
      ["forkit-staging-recipe-moderation", 512, "forkit-server-staging"],
    ]) {
      const [, variable] = railway.match(
        new RegExp(`const (\\w+) = volume\\("${name}", \\{ region: "sfo", sizeMB: ${sizeMB} \\}\\)`)) ?? [];
      assert.ok(variable, `${name} is not declared`);
      const config = railway.split(`service("${service}", {`)[1].split("\n  });")[0];
      assert.ok(config.includes(`volumeMounts: { "/data": ${variable} }`), `${service} does not mount ${name}`);
      assert.match(railway.split("resources: [")[1].split("]")[0], new RegExp(`\\b${variable}\\b`));
    }
  });
});
