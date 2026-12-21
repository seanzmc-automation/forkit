import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { describe, it } from "node:test";
import { load as parseYaml } from "js-yaml";
import {
  evaluateSubmissionRetry,
  fetchAllSubmissions,
  isValidBuildId,
  validateBuildForSubmission,
} from "./check-submission-status.mjs";
import { formatReleaseChecklist, prepareReleaseEdits } from "./release-prep.mjs";
import version from "./version.cjs";

const { compareSemver, isGreaterSemver, parseSemver, validateNativeVersionChange } = version;

describe("version helpers", () => {
  it("parses and compares semantic versions numerically", () => {
    assert.deepEqual(parseSemver("1.0.7"), [1, 0, 7]);
    assert.equal(parseSemver("1.0"), null);
    assert.equal(parseSemver("v1.0.7"), null);
    assert.equal(isGreaterSemver("1.0.10", "1.0.9"), true);
    assert.equal(isGreaterSemver("1.1.0", "1.0.99"), true);
    assert.equal(isGreaterSemver("1.0.7", "1.0.7"), false);
    assert.equal(compareSemver("1.0.6", "1.0.7"), -1);
  });
});

describe("validateNativeVersionChange", () => {
  const sameHash = { ios: "aaa", android: "bbb" };
  const changedHash = { ios: "ccc", android: "bbb" };
  const app = (versionStr, iosVersionStr = versionStr) => ({
    expo: { version: versionStr, ios: { version: iosVersionStr } },
  });

  it("allows no iOS native change when version is unchanged or bumped", () => {
    assert.equal(
      validateNativeVersionChange({
        baseHashes: sameHash,
        headHashes: sameHash,
        baseAppJson: app("1.0.7"),
        headAppJson: app("1.0.7"),
      }).ok,
      true,
    );
  });

  it("allows iOS native change when version is bumped numerically", () => {
    assert.equal(
      validateNativeVersionChange({
        baseHashes: sameHash,
        headHashes: changedHash,
        baseAppJson: app("1.0.9"),
        headAppJson: app("1.0.10"),
      }).ok,
      true,
    );
  });

  it("rejects iOS native change when version is unchanged without label", () => {
    const res = validateNativeVersionChange({
      baseHashes: sameHash,
      headHashes: changedHash,
      baseAppJson: app("1.0.7"),
      headAppJson: app("1.0.7"),
      sameVersionBuild: false,
    });
    assert.equal(res.ok, false);
    assert.match(res.message, /same-version-build/);
  });

  it("allows equal version with same-version-build label", () => {
    const res = validateNativeVersionChange({
      baseHashes: sameHash,
      headHashes: changedHash,
      baseAppJson: app("1.0.7"),
      headAppJson: app("1.0.7"),
      sameVersionBuild: true,
    });
    assert.equal(res.ok, true);
  });

  it("rejects downgrades even with same-version-build or unchanged fingerprint", () => {
    for (const headHashes of [sameHash, changedHash]) {
      for (const sameVersionBuild of [false, true]) {
        const res = validateNativeVersionChange({
          baseHashes: sameHash,
          headHashes,
          baseAppJson: app("1.0.10"),
          headAppJson: app("1.0.9"),
          sameVersionBuild,
        });
        assert.equal(res.ok, false);
        assert.match(res.message, /downgraded/);
      }
    }
  });

  it("rejects mismatched version and ios.version", () => {
    const res = validateNativeVersionChange({
      baseHashes: sameHash,
      headHashes: changedHash,
      baseAppJson: app("1.0.7"),
      headAppJson: app("1.0.8", "1.0.7"),
    });
    assert.equal(res.ok, false);
    assert.match(res.message, /must match/);
  });
});

describe("prepareReleaseEdits", () => {
  const sampleAppJson = JSON.stringify(
    { expo: { name: "ForkIt", version: "1.0.7", ios: { version: "1.0.7" } } },
    null,
    2,
  );
  const sampleStore = [
    "# App Store listing",
    "",
    "## Version 1.0.7",
    "",
    "**What's New** [12 / 4000]",
    "",
    "```",
    "Bug fixes.",
    "```",
    "",
  ].join("\n");

  it("fails before producing writes when store heading or What's New is missing", () => {
    assert.throws(
      () =>
        prepareReleaseEdits({
          next: "1.0.8",
          appJsonText: sampleAppJson,
          storeText: "# Missing section\n",
          changelogText: "",
        }),
      /no "## Version 1\.0\.7" section/,
    );
    assert.throws(
      () =>
        prepareReleaseEdits({
          next: "1.0.8",
          appJsonText: sampleAppJson,
          storeText: "## Version 1.0.7\n\nNo notes\n",
          changelogText: "",
        }),
      /What's New/,
    );
  });

  it("rejects non-increasing versions and mismatched root/ios versions", () => {
    assert.throws(
      () =>
        prepareReleaseEdits({
          next: "1.0.7",
          appJsonText: sampleAppJson,
          storeText: sampleStore,
        }),
      /not higher/,
    );
    const mismatched = JSON.stringify({ expo: { version: "1.0.7", ios: { version: "1.0.6" } } });
    assert.throws(
      () =>
        prepareReleaseEdits({
          next: "1.0.8",
          appJsonText: mismatched,
          storeText: sampleStore,
        }),
      /make them equal/,
    );
  });

  it("updates app.json, renames store heading, and archives What's New into CHANGELOG.md", () => {
    const res = prepareReleaseEdits({
      next: "1.0.8",
      appJsonText: sampleAppJson,
      storeText: sampleStore,
      changelogText: "# Changelog\n\n## 1.0.6\n\nOlder notes.\n",
      date: "2026-12-06",
    });
    assert.equal(res.current, "1.0.7");
    assert.equal(JSON.parse(res.nextAppJsonText).expo.version, "1.0.8");
    assert.equal(JSON.parse(res.nextAppJsonText).expo.ios.version, "1.0.8");
    assert.match(res.nextStoreText, /^## Version 1\.0\.8$/m);
    assert.equal(res.changelogUpdated, true);
    assert.match(res.nextChangelogText, /## 1\.0\.7 — 2026-12-06\n\nBug fixes\.\n\n## 1\.0\.6/);
  });

  it("directs releases to manual GitHub builds with Expo as a fallback", () => {
    const checklist = formatReleaseChecklist("1.0.8");
    assert.match(checklist, /GitHub Actions .*Native production builds/);
    assert.match(checklist, /submission off unless separately authorized/);
    assert.match(checklist, /Expo is a manual fallback/);
    assert.doesNotMatch(checklist, /\bgit\s+(?:tag|push)\b|refs\/tags\/|\bpush\b.*\btag\b/i);
  });

  it("does not duplicate an already-archived version in CHANGELOG.md", () => {
    const existing = "# Changelog\n\n## 1.0.7\n\nBug fixes.\n";
    const res = prepareReleaseEdits({
      next: "1.0.8",
      appJsonText: sampleAppJson,
      storeText: sampleStore,
      changelogText: existing,
    });
    assert.equal(res.changelogUpdated, false);
    assert.equal(res.nextChangelogText, existing);
  });
});

describe("EAS submission retry guard", () => {
  const BUILD_ID = "11111111-2222-4333-8444-555555555555";
  const OTHER_BUILD_ID = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";

  it("validates EAS build UUIDs strictly", () => {
    assert.equal(isValidBuildId(BUILD_ID), true);
    assert.equal(isValidBuildId(BUILD_ID.toUpperCase()), true);
    assert.equal(isValidBuildId("not-a-uuid"), false);
    assert.equal(isValidBuildId(`${BUILD_ID};rm -rf /`), false);
    assert.equal(isValidBuildId(""), false);
    assert.equal(isValidBuildId(null), false);
  });

  it("validates finished build payload matching platform and build ID", () => {
    assert.doesNotThrow(() =>
      validateBuildForSubmission(
        { id: BUILD_ID, platform: "IOS", status: "FINISHED" },
        { platform: "ios", buildId: BUILD_ID }
      )
    );
    assert.throws(
      () =>
        validateBuildForSubmission(
          { id: BUILD_ID, platform: "ANDROID", status: "FINISHED" },
          { platform: "ios", buildId: BUILD_ID }
        ),
      /Platform mismatch/
    );
    assert.throws(
      () =>
        validateBuildForSubmission(
          { id: BUILD_ID, platform: "IOS", status: "IN_PROGRESS" },
          { platform: "ios", buildId: BUILD_ID }
        ),
      /not ready for submission/
    );
    assert.throws(
      () =>
        validateBuildForSubmission(
          { id: OTHER_BUILD_ID, platform: "IOS", status: "FINISHED" },
          { platform: "ios", buildId: BUILD_ID }
        ),
      /Build ID mismatch/
    );
  });

  it("allows submission when build has no matching submission", () => {
    const res = evaluateSubmissionRetry(
      [{ id: "sub-other", status: "FINISHED", submittedBuild: { id: OTHER_BUILD_ID } }],
      BUILD_ID
    );
    assert.equal(res.shouldSubmit, true);
  });

  it("allows retry when prior submissions only ended in ERRORED or CANCELED", () => {
    const res = evaluateSubmissionRetry(
      [
        { id: "sub-1", status: "ERRORED", submittedBuild: { id: BUILD_ID } },
        { id: "sub-2", status: "CANCELED", submittedBuild: { id: BUILD_ID } },
      ],
      BUILD_ID
    );
    assert.equal(res.shouldSubmit, true);
  });

  it("blocks duplicate submission when build already has FINISHED or active submission", () => {
    for (const status of ["FINISHED", "IN_PROGRESS", "IN_QUEUE", "NEW"]) {
      const res = evaluateSubmissionRetry(
        [
          { id: "sub-failed", status: "ERRORED", submittedBuild: { id: BUILD_ID } },
          { id: "sub-active", status, submittedBuild: { id: BUILD_ID } },
        ],
        BUILD_ID
      );
      assert.equal(res.shouldSubmit, false, `expected shouldSubmit=false for status ${status}`);
    }
  });

  it("fails closed on malformed input or unknown submission status", () => {
    assert.throws(() => evaluateSubmissionRetry(null, BUILD_ID), /JSON array/);
    assert.throws(() => evaluateSubmissionRetry([], "bad-id"), /Invalid EAS build ID/);
    assert.throws(
      () =>
        evaluateSubmissionRetry(
          [{ id: "sub-unknown", status: "MYSTERY_STATUS", submittedBuild: { id: BUILD_ID } }],
          BUILD_ID
        ),
      /Unexpected submission status/
    );
  });

  it("pages through full submission history so an older FINISHED submission still blocks retry", () => {
    const history = [
      ...Array.from({ length: 120 }, (_, i) => ({
        id: `sub-${i}`,
        status: "FINISHED",
        submittedBuild: { id: OTHER_BUILD_ID },
      })),
      { id: "sub-old", status: "FINISHED", submittedBuild: { id: BUILD_ID } },
    ];
    const calls = [];
    const all = fetchAllSubmissions((offset, limit) => {
      calls.push([offset, limit]);
      return history.slice(offset, offset + limit);
    });
    assert.deepEqual(calls, [
      [0, 50],
      [50, 50],
      [100, 50],
    ]);
    assert.equal(all.length, history.length);
    assert.equal(evaluateSubmissionRetry(all, BUILD_ID).shouldSubmit, false);
  });

  it("fails closed when a submission page is malformed or history exceeds the page cap", () => {
    assert.throws(() => fetchAllSubmissions(() => null), /JSON array/);
    assert.throws(
      () => fetchAllSubmissions((_, limit) => Array(limit).fill({}), { maxPages: 2 }),
      /refusing to decide/
    );
  });

  it("keeps the Expo production build fallback manual-only", () => {
    const file = path.resolve(import.meta.dirname, "../.eas/workflows/production-builds.yml");
    const workflow = parseYaml(fs.readFileSync(file, "utf8"));
    assert.deepEqual(workflow.on, { workflow_dispatch: {} });
  });

  it("wires EAS build and submit workflows cleanly without invalid keys", () => {
    const repoRoot = path.resolve(import.meta.dirname, "..");
    const buildsYml = fs.readFileSync(
      path.join(repoRoot, ".eas/workflows/production-builds.yml"),
      "utf8"
    );
    const submitYml = fs.readFileSync(
      path.join(repoRoot, ".eas/workflows/production-submit.yml"),
      "utf8"
    );

    assert.doesNotMatch(buildsYml, /\bruns[-_]on\b/);
    assert.doesNotMatch(submitYml, /\bruns[-_]on\b/);

    for (const job of [
      "check_android_submission:",
      "retry_submit_android:",
      "check_ios_submission:",
      "retry_submit_ios:",
    ]) {
      assert.ok(buildsYml.includes(job), `production-builds.yml missing ${job}`);
    }
    assert.match(buildsYml, /needs: \[get_android_build, check_android_submission\]/);
    assert.match(buildsYml, /needs: \[get_ios_build, check_ios_submission\]/);
    assert.match(
      buildsYml,
      /after: \[.*check_android_submission, retry_submit_android, check_ios_submission, retry_submit_ios\]/
    );

    assert.match(submitYml, /workflow_dispatch:/);
    assert.match(submitYml, /--verify-build/);
    assert.match(submitYml, /needs:\s*\[check_submission\]/);
    assert.match(submitYml, /after:\s*\[check_submission, submit\]/);
  });
});

describe("store draft isolation", () => {
  it("refuses to pair new media with 1.0.8 or mismatched platform versions", () => {
    const require = createRequire(import.meta.url);
    const app = require("../app.json");
    const config = require.resolve("../store.config.js");
    const original = app.expo;
    const copyright = process.env.STORE_COPYRIGHT;
    try {
      process.env.STORE_COPYRIGHT = "Offline test";
      for (const version of ["1.0.8", "1.0.9"]) {
        app.expo = { version, ios: { version: "1.0.8" } };
        assert.throws(() => require(config), /Store media.*requires matching/);
      }
      app.expo = original;
      const { apple } = require(config);
      assert.equal(apple.version, original.version);
      const { previews, screenshots } = apple.info["en-US"];
      for (const [key, preview] of Object.entries(previews)) {
        assert.ok(screenshots["APP_" + key]?.length);
        assert.doesNotMatch(preview.path, /1\.0\.[58]-/);
      }
    } finally {
      app.expo = original;
      delete require.cache[config];
      if (copyright === undefined) delete process.env.STORE_COPYRIGHT;
      else process.env.STORE_COPYRIGHT = copyright;
    }
  });
});

describe("staging backend and preview config isolation", () => {
  const require = createRequire(import.meta.url);
  const repoRoot = path.resolve(import.meta.dirname, "..");

  it("isolates development and preview EXPO_PUBLIC_DOMAIN in eas.json", () => {
    const easJson = JSON.parse(fs.readFileSync(path.join(repoRoot, "eas.json"), "utf8"));
    assert.equal(easJson.build?.development?.env?.EXPO_PUBLIC_DOMAIN, undefined);
    assert.equal(
      easJson.build?.preview?.env?.EXPO_PUBLIC_DOMAIN,
      "forkit-server-staging.up.railway.app"
    );
    assert.equal(
      easJson.build?.production?.env?.EXPO_PUBLIC_DOMAIN,
      "forkit-server-production.up.railway.app"
    );
  });

  it("adds staging universal/app links in app.config.js only for preview builds", () => {
    const appJson = JSON.parse(fs.readFileSync(path.join(repoRoot, "app.json"), "utf8"));
    const resolveConfig = require(path.join(repoRoot, "app.config.js"));
    const previousProfile = process.env.EAS_BUILD_PROFILE;

    try {
      delete process.env.EAS_BUILD_PROFILE;
      const defaultResolved = resolveConfig({ config: appJson.expo });
      assert.deepEqual(
        defaultResolved.ios?.associatedDomains,
        appJson.expo.ios.associatedDomains
      );
      assert.deepEqual(defaultResolved.android?.intentFilters, appJson.expo.android.intentFilters);

      process.env.EAS_BUILD_PROFILE = "production";
      const prodResolved = resolveConfig({ config: appJson.expo });
      assert.deepEqual(prodResolved.ios?.associatedDomains, appJson.expo.ios.associatedDomains);
      assert.deepEqual(prodResolved.android?.intentFilters, appJson.expo.android.intentFilters);

      process.env.EAS_BUILD_PROFILE = "preview";
      const previewResolved = resolveConfig({ config: appJson.expo });
      // Preview claims staging invite links only, never either production host:
      // it joins rooms on staging, so a production room code would not be found.
      assert.deepEqual(previewResolved.ios?.associatedDomains, [
        "applinks:forkit-server-staging.up.railway.app",
      ]);
      const collectInviteFilters = (filters) =>
        (filters || [])
          .filter((filter) => filter?.autoVerify && Array.isArray(filter.data))
          .flatMap((filter) =>
            filter.data
              .filter((d) => d?.scheme === "https" && (d?.pathPrefix === "/join/" || d?.path === "/join"))
              .map((d) => ({ host: d.host, pathPrefix: d.pathPrefix, path: d.path }))
          );
      assert.deepEqual(collectInviteFilters(previewResolved.android?.intentFilters), [
        { host: "forkit-server-staging.up.railway.app", pathPrefix: "/join/", path: undefined },
        { host: "forkit-server-staging.up.railway.app", pathPrefix: undefined, path: "/join" },
      ]);
      assert.deepEqual(collectInviteFilters(appJson.expo.android?.intentFilters), [
        { host: "forkit-server-production.up.railway.app", pathPrefix: "/join/", path: undefined },
        { host: "play.forkit.seanzmc.com", pathPrefix: undefined, path: "/join" },
      ]);
      // Base config is not mutated.
      assert.deepEqual(appJson.expo.ios.associatedDomains, [
        "applinks:forkit-server-production.up.railway.app",
        "applinks:play.forkit.seanzmc.com",
      ]);
    } finally {
      if (previousProfile === undefined) delete process.env.EAS_BUILD_PROFILE;
      else process.env.EAS_BUILD_PROFILE = previousProfile;
    }
  });

  const ENV_KEYS = ["EAS_BUILD", "EAS_BUILD_PROFILE", "EAS_BUILD_PLATFORM", "GOOGLE_SERVICES_JSON"];
  function withEnv(env, fn) {
    const saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
    try {
      for (const k of ENV_KEYS) {
        if (env[k] === undefined) delete process.env[k];
        else process.env[k] = env[k];
      }
      return fn();
    } finally {
      for (const k of ENV_KEYS) {
        if (saved[k] === undefined) delete process.env[k];
        else process.env[k] = saved[k];
      }
    }
  }
  const PRODUCTION_ORIGIN = "https://forkit-server-production.up.railway.app";
  const STAGING_ORIGIN = "https://forkit-server-staging.up.railway.app";
  const routerOrigins = (resolved) => [
    resolved.extra?.router?.origin,
    resolved.plugins?.find((p) => Array.isArray(p) && p[0] === "expo-router")?.[1]?.origin,
  ];

  it("moves Router origins to staging only for preview; other profiles match the unset config", () => {
    const appJson = JSON.parse(fs.readFileSync(path.join(repoRoot, "app.json"), "utf8"));
    const resolveConfig = require(path.join(repoRoot, "app.config.js"));
    const resolve = (profile) =>
      withEnv({ EAS_BUILD_PROFILE: profile }, () => resolveConfig({ config: appJson.expo }));

    const unset = resolve(undefined);
    assert.deepEqual(routerOrigins(unset), [PRODUCTION_ORIGIN, PRODUCTION_ORIGIN]);
    // Development clients run against local/LAN servers: no staging links.
    for (const profile of ["production", "development", "development-simulator"]) {
      assert.deepEqual(resolve(profile), unset, `${profile} differs from the unset config`);
    }
    assert.deepEqual(routerOrigins(resolve("preview")), [STAGING_ORIGIN, STAGING_ORIGIN]);
    // Base config is not mutated.
    assert.deepEqual(routerOrigins(appJson.expo), [PRODUCTION_ORIGIN, PRODUCTION_ORIGIN]);
  });

  it("fails only an EAS production Android build that has no Firebase file", (t) => {
    if (fs.existsSync(path.join(repoRoot, "google-services.json"))) {
      t.skip("a local google-services.json is present");
      return;
    }
    const appJson = JSON.parse(fs.readFileSync(path.join(repoRoot, "app.json"), "utf8"));
    const resolveConfig = require(path.join(repoRoot, "app.config.js"));
    const resolve = (env) => withEnv(env, () => resolveConfig({ config: appJson.expo }));
    const easProdAndroid = {
      EAS_BUILD: "true",
      EAS_BUILD_PROFILE: "production",
      EAS_BUILD_PLATFORM: "android",
    };

    assert.throws(() => resolve(easProdAndroid), /google-services\.json/);
    // With the EAS file env var the build resolves and uses it.
    assert.equal(
      resolve({ ...easProdAndroid, GOOGLE_SERVICES_JSON: "/tmp/google-services.json" }).android
        ?.googleServicesFile,
      "/tmp/google-services.json"
    );
    // Local/CI `expo config`, iOS production and Android preview never throw.
    assert.doesNotThrow(() => resolve({}));
    assert.doesNotThrow(() => resolve({ EAS_BUILD_PROFILE: "production" }));
    assert.doesNotThrow(() => resolve({ ...easProdAndroid, EAS_BUILD_PLATFORM: "ios" }));
    assert.doesNotThrow(() => resolve({ ...easProdAndroid, EAS_BUILD_PROFILE: "preview" }));
  });
});

describe(".easignore", () => {
  const repoRoot = path.resolve(import.meta.dirname, "..");
  const rules = (file) =>
    fs
      .readFileSync(path.join(repoRoot, file), "utf8")
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith("#"));

  it("keeps every .gitignore rule, because EAS uses it instead of .gitignore", () => {
    const easignore = new Set(rules(".easignore"));
    const missing = rules(".gitignore").filter((rule) => !easignore.has(rule));
    assert.deepEqual(missing, [], "add these .gitignore rules to .easignore");
  });

  it("leaves agent worktrees out of the EAS upload", () => {
    assert.ok(rules(".easignore").includes(".claude/"));
  });
});
