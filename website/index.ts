// The website service (https://forkit.seanzmc.com). It holds no state, so it
// can restart at any time. The app server is server/index.ts.
import express from "express";
import * as path from "path";
import { DEFAULT_PRODUCTION_ORIGIN, resolvePublicOrigin } from "../server/origin";
import { normalizeRoomCode } from "../shared/room-code";
import { registerWebsite } from "./site";

const port = parseInt(process.env.PORT || "5001", 10);
const publicOrigin = resolvePublicOrigin(
  {
    ...process.env,
    PUBLIC_BASE_URL:
      process.env.PUBLIC_BASE_URL ||
      (process.env.NODE_ENV === "production" ? "https://forkit.seanzmc.com" : ""),
  },
  port,
);

const app = express();

app.get("/api/health", (_req, res) => {
  res.json({
    status: "ok",
    service: "website",
    // Set by Railway for deploys from GitHub; verify-website-deploy.yml reads it.
    commit: process.env.RAILWAY_GIT_COMMIT_SHA || null,
  });
});

// Invites belong to the app server, but old links may use the website's address.
// Fragment invites preserve #CODE on 302; legacy /join/:code moves to a fragment
// so the room server's HTTP logs never record the code either.
app.get("/join", (_req, res) => {
  res.redirect(302, `${DEFAULT_PRODUCTION_ORIGIN}/join`);
});
app.get("/join/:code", (req, res) => {
  const code = normalizeRoomCode(req.params.code);
  res.redirect(302, code ? `${DEFAULT_PRODUCTION_ORIGIN}/join#${code}` : `${DEFAULT_PRODUCTION_ORIGIN}/join`);
});

registerWebsite(app, publicOrigin);

// The pages use a few of the app's own icons and sounds.
app.use("/assets", express.static(path.resolve(process.cwd(), "assets"), { maxAge: "7d" }));

app.listen({ port, host: "0.0.0.0" }, () => {
  console.log(`website serving on port ${port}`);
});
