// Shared semantic version helpers for scripts/check-native-version.cjs and
// scripts/release-prep.mjs.

function parseSemver(value) {
  if (typeof value !== "string") return null;
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(value.trim());
  return match ? match.slice(1).map(Number) : null;
}

function compareSemver(a, b) {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) {
    throw new Error(`Invalid semantic version comparison: "${a}" vs "${b}".`);
  }
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] > pb[i] ? 1 : -1;
  }
  return 0;
}

function isGreaterSemver(a, b) {
  return compareSemver(a, b) > 0;
}

function validateNativeVersionChange({
  baseHashes,
  headHashes,
  baseAppJson,
  headAppJson,
  sameVersionBuild = false,
}) {
  const baseRoot = baseAppJson?.expo?.version;
  const baseIos = baseAppJson?.expo?.ios?.version ?? baseRoot;
  const headRoot = headAppJson?.expo?.version;
  const headIos = headAppJson?.expo?.ios?.version;

  if (!parseSemver(headRoot) || !parseSemver(headIos)) {
    return {
      ok: false,
      message: `Invalid app.json version fields (version="${headRoot ?? ""}", ios.version="${headIos ?? ""}"). Expected major.minor.patch.`,
    };
  }
  if (headRoot !== headIos) {
    return {
      ok: false,
      message: `app.json version (${headRoot}) and ios.version (${headIos}) must match.`,
    };
  }
  if (!parseSemver(baseIos)) {
    return {
      ok: false,
      message: `Invalid base iOS version "${baseIos ?? ""}".`,
    };
  }

  const cmp = compareSemver(headIos, baseIos);
  if (cmp < 0) {
    return {
      ok: false,
      message: `iOS version downgraded from ${baseIos} to ${headIos}; version must not decrease.`,
    };
  }
  if (baseHashes.ios === headHashes.ios) {
    return {
      ok: true,
      message: "No iOS native change: no new iOS build to be rejected.",
    };
  }
  if (cmp > 0) {
    return {
      ok: true,
      message: "iOS native change with an iOS version bump: OK.",
    };
  }
  if (sameVersionBuild) {
    return {
      ok: true,
      message: 'iOS native change without an iOS version bump, allowed by the "same-version-build" label.',
    };
  }
  return {
    ok: false,
    message: [
      `iOS native change without an iOS version bump (still ${headIos}).`,
      "Before a manual iOS build, check the store version. App Store Connect rejects new builds of an approved version.",
      'Bump "version" and "ios.version" in app.json, or, if this version is not approved yet,',
      'add the PR label "same-version-build".',
    ].join("\n"),
  };
}

module.exports = {
  parseSemver,
  compareSemver,
  isGreaterSemver,
  validateNativeVersionChange,
};
