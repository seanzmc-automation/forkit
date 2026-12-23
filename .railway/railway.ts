// Railway Infrastructure as Code for the ForkIt server and website. Railway does not read
// this file on deploy: changes take effect only through `railway config plan`
// and `railway config apply`.
import { defineRailway, github, project, service, volume } from "railway/iac";

// Runtime inputs that require a Railway redeploy. Docs, store listings, and
// client-only changes are excluded so merging them does not restart the server
// and drop live in-memory rooms. The website is its own service below, so its
// files are excluded too. Keep in sync with
// .github/workflows/verify-deploy.yml and SERVER_PATHS in scripts/sync-status.mjs.
const SERVER_WATCH_PATTERNS = [
  "server/**",
  "lib/food-data.ts",
  "shared/**",
  "assets/dishes/**",
  "assets/images/icon.svg",
  "app.json",
  "package.json",
  "package-lock.json",
  "tsconfig.json",
];

// What the website serves or is built from. Keep in sync with
// .github/workflows/verify-website-deploy.yml and WEBSITE_PATHS in
// scripts/sync-status.mjs.
const WEBSITE_WATCH_PATTERNS = [
  "website/**",
  "server/origin.ts",
  "shared/room-code.ts",
  "lib/food-data.ts",
  "lib/recipes.ts",
  "assets/sounds/**",
  "assets/images/icon.svg",
  "assets/images/icon.png",
  "assets/images/favicon.png",
  "assets/images/splash-crossed-forks.webp",
  "assets/images/splash-fork-flight.webp",
  "app.json",
  "package.json",
  "package-lock.json",
  "tsconfig.json",
];

export default defineRailway(() => {
  const baseServiceConfig = {
    // "Wait for CI" (checkSuites) must stay off: on, Railway waits for
    // verify-deploy while verify-deploy waits for Railway, and every deploy is skipped.
    source: github("seanzmc/forkit", { branch: "main", checkSuites: false }),
    build: {
      builder: "NIXPACKS" as const,
      // The room API serves the same-origin guest. Stop the build if either
      // step fails so an incomplete image cannot silently drop browser voting.
      buildCommand: "npm run server:build && node scripts/build-guest.mjs",
      watchPatterns: SERVER_WATCH_PATTERNS,
    },
    start: "npm run server:prod",
    healthcheck: "/api/health",
    healthcheckTimeout: 30,
    // Session state is an in-memory Map per service; a second replica would split sessions.
    replicas: 1,
    deploy: { restartPolicyType: "ON_FAILURE" as const, restartPolicyMaxRetries: 10 },
  };

  // Recipe reports and suspensions. These are the existing volumes, matched by
  // name. Leaving one out makes an apply detach it, and leaving out its region or
  // size makes the plan reset them. Any planned change to a volume is a stop sign.
  const productionModeration = volume("forkit-production-recipe-moderation", { region: "sfo", sizeMB: 5000 });
  const stagingModeration = volume("forkit-staging-recipe-moderation", { region: "sfo", sizeMB: 512 });

  const forkitServer = service("forkit-server", {
    ...baseServiceConfig,
    volumeMounts: { "/data": productionModeration },
  });

  const forkitServerStaging = service("forkit-server-staging", {
    ...baseServiceConfig,
    volumeMounts: { "/data": stagingModeration },
    networking: {
      serviceDomains: {
        "forkit-server-staging.up.railway.app": {},
      },
    },
  });

  // The public website (website/). It shares nothing with the app server, so
  // it can deploy without touching live rooms. The build command is spelled
  // out because a package.json script would change the native fingerprint.
  const forkitWebsite = service("forkit-website", {
    ...baseServiceConfig,
    build: {
      builder: "NIXPACKS" as const,
      buildCommand:
        "npx esbuild website/index.ts --platform=node --packages=external --bundle --format=esm --outfile=server_dist/website.mjs",
      watchPatterns: WEBSITE_WATCH_PATTERNS,
    },
    start: "NODE_ENV=production node server_dist/website.mjs",
    networking: {
      serviceDomains: {
        "forkit-website-production.up.railway.app": {},
      },
    },
  });

  return project("forkit", {
    // Variables (API keys) stay in the Railway dashboard; this file never reads
    // or writes them. The repo is public, so they must never land here.
    // (The CLI reads this key; railway 3.16's types don't declare it yet.)
    variables: { managed: false },
    resources: [productionModeration, stagingModeration, forkitServer, forkitServerStaging, forkitWebsite],
  });
});
