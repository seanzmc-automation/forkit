#!/usr/bin/env node
// Fails a PR that changes iOS native code (the Expo fingerprint) without
// bumping the iOS app version in app.json.
//
// Manual production builds on GitHub Actions and Expo both need a valid
// store version. Once a version is approved, App Store Connect
// refuses new builds for it ("The train version '1.0.4' is closed", build 19,
// 2026-12-02), so the build is wasted and testers never get it. The iOS
// version is ios.version when set (it overrides the root version), else
// version. Android is not checked: Play only needs a new versionCode, which
// EAS increments for every build.
//
// While a version is still in TestFlight and not yet approved, more native
// builds of it are fine: add the PR label "same-version-build" to skip this
// check (CI passes the label in via SAME_VERSION_BUILD=1).
//
// Usage: node scripts/check-native-version.cjs <base checkout> <head checkout>
// Each checkout needs its own node_modules (npm ci), so each fingerprint is
// computed the way EAS would compute it for that commit.

const path = require("path");
const { validateNativeVersionChange } = require("./version.cjs");

async function inspect(dir) {
  const root = path.resolve(dir);
  const { createFingerprintAsync } = require(
    path.join(root, "node_modules/@expo/fingerprint"),
  );
  const appJson = require(path.join(root, "app.json"));
  const { expo } = appJson;
  const hashes = {};
  for (const platform of ["ios", "android"]) {
    const fp = await createFingerprintAsync(root, {
      platforms: [platform],
      silent: true,
    });
    hashes[platform] = fp.hash;
  }
  return { hashes, appJson, iosVersion: expo.ios?.version ?? expo.version };
}

async function main() {
  const [baseDir, headDir] = process.argv.slice(2);
  if (!baseDir || !headDir) {
    console.error("Usage: check-native-version.cjs <base dir> <head dir>");
    process.exit(2);
  }
  const base = await inspect(baseDir);
  const head = await inspect(headDir);

  console.log(`iOS version: ${base.iosVersion} -> ${head.iosVersion}`);
  for (const p of ["ios", "android"]) {
    console.log(`${p} fingerprint: ${base.hashes[p]} -> ${head.hashes[p]}`);
  }

  const result = validateNativeVersionChange({
    baseHashes: base.hashes,
    headHashes: head.hashes,
    baseAppJson: base.appJson,
    headAppJson: head.appJson,
    sameVersionBuild: process.env.SAME_VERSION_BUILD === "1",
  });
  if (result.ok) {
    console.log(result.message);
    return;
  }
  console.error(result.message);
  process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
