/* global __dirname */
// App Store listing for `eas metadata:push` (npx eas-cli@latest metadata:push --non-interactive), built from
// store/app-store.md so the listing text has one source: the markdown that PRs
// review. eas.json points submit.production.ios.metadataPath here.
//
// What this sends to App Store Connect:
// - App Information: name, subtitle, categories.
// - The "## Version x.y.z" section of store/app-store.md, which must match the
//   iOS version in app.json: promotional text, keywords, description, What's
//   New, support / marketing / privacy URLs. Pushing creates that version in
//   App Store Connect if it doesn't exist yet.
// - Screenshots from store/screenshots/ (uploaded when a file's name or size
//   differs from what App Store Connect has, deleted when dropped from here).
// - One staged preview per supported display type listed in PREVIEWS.
//
// Review details, age rating, release settings and TestFlight stay manual.
// Check the complete live inventory before any push. EAS can delete omitted
// preview types and replace all clips in a set when a new file is supplied.
//
// Copyright comes from the STORE_COPYRIGHT environment variable (e.g.
// "2026 <account holder's legal name>") to keep the name out of this public
// repo. eas-cli would clear the copyright if the version were sent without
// one, so this file refuses to load without it.

const fs = require("fs");
const { compareSemver } = require("./scripts/version.cjs");
const path = require("path");

const MARKDOWN = path.join(__dirname, "store/app-store.md");

// These screens first appear in the 1.0.9 draft. A rollback of app.json
// or reuse of this file in the live 1.0.8 branch must never retarget them.
const MEDIA_VERSION = "1.0.9";

// App Store Connect display type -> folder in store/screenshots/.
const SCREENSHOTS = {
  APP_IPHONE_67: "store/screenshots/iphone-1320x2868",
  APP_IPHONE_61: "store/screenshots/iphone-1206x2622",
  APP_IPHONE_DUO: "store/screenshots/iphone-duo",
  APP_IPAD_PRO_3GEN_129: "store/screenshots/ipad-2064x2752",
};

// Staging is gitignored. EAS skips missing local files and unrecognized
// preview types. Keep the Duo entry even when using the browser uploader.
// EAS CLI 28.2.0 still skips IPHONE_DUO. See store/README.md for the
// display-specific recordings and the release checks before replacement.
function preview(device) {
  return {
    path: `store/previews/${MEDIA_VERSION}-swipe-${device}.mp4`,
    previewFrameTimeCode: "00:00:04:00",
  };
}

const PREVIEWS = {
  IPHONE_67: preview("iphone-max"),
  IPHONE_61: preview("iphone"),
  IPHONE_DUO: preview("duo"),
  IPAD_PRO_3GEN_129: preview("ipad"),
};

const CATEGORIES = {
  "food & drink": "FOOD_AND_DRINK",
  lifestyle: "LIFESTYLE",
  travel: "TRAVEL",
  social: "SOCIAL_NETWORKING",
  utilities: "UTILITIES",
};

/** Splits the markdown into `## ` sections: { heading: lines }. */
function sections(markdown) {
  const out = {};
  let current = null;
  for (const line of markdown.split("\n")) {
    const m = line.match(/^## (.+)$/);
    if (m) {
      current = m[1].trim();
      out[current] = [];
    } else if (current) {
      out[current].push(line);
    }
  }
  return out;
}

/** The fenced block after the `**Label**` line in a section. */
function field(lines, label) {
  const i = lines.findIndex((l) => l.startsWith(`**${label}**`));
  if (i < 0) throw new Error(`store/app-store.md: no "${label}" field`);
  const start = lines.indexOf("```", i + 1);
  const end = lines.indexOf("```", start + 1);
  if (start < 0 || end < 0) {
    throw new Error(`store/app-store.md: "${label}" has no fenced block`);
  }
  return lines.slice(start + 1, end).join("\n").trim();
}

/** A `**Label:** value` line in a section, mapped to a category id. */
function category(lines, label) {
  const line = lines.find((l) => l.startsWith(`**${label}:**`));
  const name = line?.slice(`**${label}:**`.length).trim().toLowerCase();
  const id = name && CATEGORIES[name];
  if (!id) throw new Error(`store/app-store.md: unknown ${label} "${name}"`);
  return id;
}

function screenshots() {
  const out = {};
  for (const [type, dir] of Object.entries(SCREENSHOTS)) {
    const files = fs
      .readdirSync(path.join(__dirname, dir))
      .filter((f) => f.endsWith(".png"))
      .sort();
    if (files.length) out[type] = files.map((f) => `${dir}/${f}`);
  }
  return out;
}

function buildConfig() {
  const { expo } = require("./app.json");
  const version = expo.ios?.version;
  if (version !== expo.version || compareSemver(version, MEDIA_VERSION) < 0) {
    throw new Error(
      `Store media for ${MEDIA_VERSION} requires matching iOS and Android versions at least ${MEDIA_VERSION}. Check the draft before staging a release.`,
    );
  }
  const all = sections(fs.readFileSync(MARKDOWN, "utf8"));

  const appInfo = all["App Information (app-level)"];
  const versionSection = all[`Version ${version}`];
  if (!appInfo) throw new Error("store/app-store.md: no App Information section");
  if (!versionSection) {
    const found = Object.keys(all).filter((h) => h.startsWith("Version "));
    throw new Error(
      `store/app-store.md has ${found.join(", ") || "no version section"}, but app.json's iOS version is ${version}. Rename the section (node scripts/release-prep.mjs does this) before pushing.`,
    );
  }

  const copyright = process.env.STORE_COPYRIGHT?.trim();
  if (!copyright) {
    throw new Error(
      "Set STORE_COPYRIGHT (e.g. \"2026 <legal name>\"): without it eas-cli would clear the App Store copyright.",
    );
  }

  return {
    configVersion: 0,
    apple: {
      version,
      copyright,
      categories: [category(appInfo, "Primary category"), category(appInfo, "Secondary category")],
      info: {
        "en-US": {
          title: field(appInfo, "Name"),
          subtitle: field(appInfo, "Subtitle"),
          promoText: field(versionSection, "Promotional text"),
          keywords: field(versionSection, "Keywords").split(",").map((k) => k.trim()).filter(Boolean),
          description: field(versionSection, "Description"),
          releaseNotes: field(versionSection, "What's New"),
          supportUrl: field(versionSection, "Support URL"),
          marketingUrl: field(versionSection, "Marketing URL"),
          privacyPolicyUrl: field(versionSection, "Privacy Policy URL"),
          screenshots: screenshots(),
          previews: PREVIEWS,
        },
      },
    },
  };
}

module.exports = buildConfig();
