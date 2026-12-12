// The guest site is the Expo app, built for the same origin as its room.
// Keep this separate from native and the public marketing website builds.
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const require = createRequire(import.meta.url);
const expo = resolve(require.resolve("expo/package.json"), "../bin/cli");
execFileSync(process.execPath, [expo, "export", "--platform", "web", "--output-dir", "dist/guest", "--max-workers", "2"], {
  env: { ...process.env, EXPO_PUBLIC_DOMAIN: "same-origin" },
  stdio: "inherit",
});
