const fs = require("fs");
const path = require("path");

const STAGING_HOST = "forkit-server-staging.up.railway.app";

// app.json holds the config; this only adds the Firebase file Android needs
// for push tokens (plus staging invite links on EAS preview builds). The repo
// is public, so google-services.json is gitignored: EAS builds get it from the
// GOOGLE_SERVICES_JSON file env var, local builds from a copy at the repo root.
module.exports = ({ config }) => {
  const local = path.join(__dirname, "google-services.json");
  const googleServicesFile =
    process.env.GOOGLE_SERVICES_JSON ||
    (fs.existsSync(local) ? "./google-services.json" : undefined);

  // A production Android build without the Firebase file still succeeds, but
  // the app can't get FCM push tokens, so match pushes silently stop. Fail the
  // EAS build instead. Local `expo config` (CI included), iOS and preview builds
  // are unaffected.
  if (
    !googleServicesFile &&
    process.env.EAS_BUILD === "true" &&
    process.env.EAS_BUILD_PROFILE === "production" &&
    process.env.EAS_BUILD_PLATFORM === "android"
  ) {
    throw new Error(
      "Production Android build has no google-services.json: set the GOOGLE_SERVICES_JSON file env var for the production environment in EAS."
    );
  }

  if (process.env.EAS_BUILD_PROFILE !== "preview") {
    return {
      ...config,
      android: {
        ...config.android,
        ...(googleServicesFile ? { googleServicesFile } : {}),
      },
    };
  }

  // Preview builds talk only to staging, and +native-intent.tsx keeps just the
  // room code from an invite URL. So a preview build must not claim production
  // invite links: a production room code would be looked up on staging and fail.
  // Replace every other host's app links with the staging host's.
  const associatedDomains = (config.ios?.associatedDomains ?? []).filter(
    (domain) => !domain.startsWith("applinks:") || domain === `applinks:${STAGING_HOST}`
  );
  if (!associatedDomains.includes(`applinks:${STAGING_HOST}`)) {
    associatedDomains.push(`applinks:${STAGING_HOST}`);
  }

  const isLegacyInviteData = (d) => d?.scheme === "https" && d?.pathPrefix === "/join/";
  const isFragmentInviteData = (d) => d?.scheme === "https" && d?.path === "/join";
  const isInviteLinkFilter = (filter) =>
    filter?.autoVerify &&
    Array.isArray(filter.data) &&
    filter.data.some((d) => isLegacyInviteData(d) || isFragmentInviteData(d));
  const intentFilters = (config.android?.intentFilters ?? []).filter(
    (filter) =>
      !isInviteLinkFilter(filter) ||
      filter.data.every((d) => d?.scheme !== "https" || d?.host === STAGING_HOST)
  );
  const hasStagingPrefixFilter = intentFilters.some(
    (filter) =>
      filter?.autoVerify &&
      Array.isArray(filter.data) &&
      filter.data.some((d) => isLegacyInviteData(d) && d?.host === STAGING_HOST)
  );
  if (!hasStagingPrefixFilter) {
    intentFilters.push({
      action: "VIEW",
      autoVerify: true,
      data: [{ scheme: "https", host: STAGING_HOST, pathPrefix: "/join/" }],
      category: ["BROWSABLE", "DEFAULT"],
    });
  }
  const hasStagingFragmentFilter = intentFilters.some(
    (filter) =>
      filter?.autoVerify &&
      Array.isArray(filter.data) &&
      filter.data.some((d) => isFragmentInviteData(d) && d?.host === STAGING_HOST)
  );
  if (!hasStagingFragmentFilter) {
    intentFilters.push({
      action: "VIEW",
      autoVerify: true,
      data: [{ scheme: "https", host: STAGING_HOST, path: "/join" }],
      category: ["BROWSABLE", "DEFAULT"],
    });
  }

  // Expo Router's origin is the base URL for links the app builds; on preview
  // it must be staging too, or those links would point at production.
  const stagingOrigin = `https://${STAGING_HOST}`;
  const plugins = (config.plugins ?? []).map((plugin) =>
    Array.isArray(plugin) && plugin[0] === "expo-router"
      ? [plugin[0], { ...plugin[1], origin: stagingOrigin }]
      : plugin
  );

  return {
    ...config,
    plugins,
    extra: {
      ...config.extra,
      router: { ...config.extra?.router, origin: stagingOrigin },
    },
    ios: {
      ...config.ios,
      associatedDomains,
    },
    android: {
      ...config.android,
      ...(googleServicesFile ? { googleServicesFile } : {}),
      intentFilters,
    },
  };
};
