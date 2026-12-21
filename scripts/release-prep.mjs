#!/usr/bin/env node
// Starts a store release with node scripts/release-prep.mjs <next-version>
//
// Does the mechanical part and lists what a person (or agent) still has to
// write, all in the working tree for one PR:
// 1. Validates app.json, store/app-store.md, and CHANGELOG.md before writing.
// 2. Archives the outgoing version's What's New notes into CHANGELOG.md.
// 3. Sets "version" and "ios.version" in app.json. The version is part of
//    the native fingerprint. Building and submitting are separate manual steps.
// 4. Renames "## Version <old>" in store/app-store.md, which store.config.js
//    reads for `npx eas-cli@latest metadata:push --non-interactive`.
// 5. Prints the commits merged since the last version bump, to write the
//    release text from.
//
// See "Cutting a release" in docs/release.md.

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import version from "./version.cjs";

const { parseSemver, isGreaterSemver } = version;

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const appJsonPath = path.join(root, "app.json");
const storePath = path.join(root, "store/app-store.md");
const changelogPath = path.join(root, "CHANGELOG.md");

function extractWhatsNew(storeText, versionStr) {
  const lines = storeText.split("\n");
  const heading = `## Version ${versionStr}`;
  const startIdx = lines.indexOf(heading);
  if (startIdx < 0) {
    throw new Error(`store/app-store.md has no "${heading}" section.`);
  }
  let endIdx = lines.length;
  for (let i = startIdx + 1; i < lines.length; i++) {
    if (/^## /.test(lines[i])) {
      endIdx = i;
      break;
    }
  }
  const sectionLines = lines.slice(startIdx + 1, endIdx);
  const labelIdx = sectionLines.findIndex((l) => l.startsWith("**What's New**"));
  if (labelIdx < 0) {
    throw new Error(`store/app-store.md "${heading}" section has no "**What's New**" field.`);
  }
  const fenceStart = sectionLines.indexOf("```", labelIdx + 1);
  const fenceEnd = fenceStart >= 0 ? sectionLines.indexOf("```", fenceStart + 1) : -1;
  if (fenceStart < 0 || fenceEnd < 0) {
    throw new Error(`store/app-store.md "${heading}" "**What's New**" has no fenced block.`);
  }
  const body = sectionLines.slice(fenceStart + 1, fenceEnd).join("\n").trim();
  if (!body) {
    throw new Error(`store/app-store.md "${heading}" "**What's New**" block is empty.`);
  }
  return body;
}

function appendChangelogEntry(changelogText, versionStr, whatsNew, date) {
  const base = changelogText && changelogText.trim()
    ? changelogText
    : "# Changelog\n\nStore release notes are archived here by `scripts/release-prep.mjs` before `store/app-store.md` is updated for the next version.\n";
  const escaped = versionStr.replaceAll(".", "\\.");
  const alreadyArchived = new RegExp(`^## ${escaped}(?:\\s|$)`, "m").test(base);
  if (alreadyArchived) {
    return { nextChangelogText: base, changelogUpdated: false };
  }
  const heading = date ? `## ${versionStr} — ${date}` : `## ${versionStr}`;
  const entry = `${heading}\n\n${whatsNew}\n\n`;
  const firstReleaseIdx = base.search(/^## /m);
  if (firstReleaseIdx >= 0) {
    const before = base.slice(0, firstReleaseIdx).replace(/\n*$/, "\n\n");
    const after = base.slice(firstReleaseIdx);
    return { nextChangelogText: `${before}${entry}${after}`, changelogUpdated: true };
  }
  const trimmed = base.replace(/\n*$/, "\n\n");
  return { nextChangelogText: `${trimmed}${entry}`.replace(/\n\n$/, "\n"), changelogUpdated: true };
}

export function prepareReleaseEdits({ next, appJsonText, storeText, changelogText = "", date }) {
  if (!parseSemver(next)) {
    throw new Error("Usage: node scripts/release-prep.mjs <major.minor.patch> (higher than the current version)");
  }
  const { expo } = JSON.parse(appJsonText);
  const current = expo?.ios?.version ?? expo?.version;
  if (!parseSemver(expo?.version) || !parseSemver(expo?.ios?.version)) {
    throw new Error(`app.json has invalid version fields (version="${expo?.version ?? ""}", ios.version="${expo?.ios?.version ?? ""}").`);
  }
  if (expo.version !== expo.ios.version) {
    throw new Error(`app.json has version ${expo.version} but ios.version ${expo.ios.version}; make them equal first.`);
  }
  if (!isGreaterSemver(next, current)) {
    throw new Error(`${next} is not higher than the current ${current}.`);
  }

  // Text replace keeps app.json's formatting; exactly the two version keys match.
  const versionKey = `"version": "${current}"`;
  const count = appJsonText.split(versionKey).length - 1;
  if (count !== 2) {
    throw new Error(`Expected 2 × ${versionKey} in app.json (version, ios.version), found ${count}.`);
  }

  const whatsNew = extractWhatsNew(storeText, current);
  const { nextChangelogText, changelogUpdated } = appendChangelogEntry(
    changelogText,
    current,
    whatsNew,
    date,
  );
  const nextAppJsonText = appJsonText.replaceAll(versionKey, `"version": "${next}"`);
  const nextStoreText = storeText.replace(`## Version ${current}\n`, `## Version ${next}\n`);

  return {
    current,
    next,
    nextAppJsonText,
    nextStoreText,
    nextChangelogText,
    changelogUpdated,
  };
}

function main() {
  const next = process.argv[2];
  const appJsonText = fs.readFileSync(appJsonPath, "utf8");
  const storeText = fs.readFileSync(storePath, "utf8");
  const changelogText = fs.existsSync(changelogPath) ? fs.readFileSync(changelogPath, "utf8") : "";
  const date = new Date().toISOString().slice(0, 10);

  let edits;
  try {
    edits = prepareReleaseEdits({ next, appJsonText, storeText, changelogText, date });
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }

  fs.writeFileSync(appJsonPath, edits.nextAppJsonText);
  fs.writeFileSync(storePath, edits.nextStoreText);
  if (edits.changelogUpdated) {
    fs.writeFileSync(changelogPath, edits.nextChangelogText);
  }

  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  const lastBump = git("log", "-1", "--format=%H", `-G"version": "${edits.current}"`, "--", "app.json");
  const commits = lastBump
    ? git("log", "--format=%h %ad %s", "--date=short", `${lastBump}..HEAD`)
        .split("\n")
        .filter((l) => l && !l.includes("[skip eas]"))
    : [];

  console.log(`app.json and store/app-store.md now say ${next} (was ${edits.current}).`);
  if (edits.changelogUpdated) {
    console.log(`Archived ${edits.current} What's New into CHANGELOG.md.`);
  }
  console.log(`\nChanges since ${edits.current} (${lastBump ? lastBump.slice(0, 7) : "unknown"}), app commits only:`);
  console.log(commits.length ? commits.map((c) => `  ${c}`).join("\n") : "  (none found)");
  console.log(formatReleaseChecklist(next));
}

export function formatReleaseChecklist(next) {
  return `
Still to write in this PR (describe what users see, in on-screen words):
  store/app-store.md   Version ${next}: What's New; Promotional text and Keywords if they should change
  store/app-store.md   TestFlight: Beta App Description, What to Test
  store/google-play.md Testing track notes: Release notes (500 chars)
  store/screenshots/   retake if a pictured screen changed (see store/README.md)
Then: node store/check-lengths.js --fix
After merge, verify the approved release commit and version on origin/main.
For authorized builds, manually run GitHub Actions → Native production builds on main.
Select only the approved platforms. Leave submission off unless separately authorized.
Confirm the run commit, platforms and submission setting before production approval.
Expo is a manual fallback. Check each platform before retrying (docs/release.md).
After processing, follow "Cutting a release" in docs/release.md for metadata, screenshots,
previews, TestFlight Friends, Play notes and App Review. Verify the editable version, all media and STORE_COPYRIGHT before uploading.`;
}

const isDirectRun =
  Boolean(process.argv[1]) &&
  fs.realpathSync(path.resolve(process.argv[1])) === fs.realpathSync(fileURLToPath(import.meta.url));
if (isDirectRun) {
  main();
}
