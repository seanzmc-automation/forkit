import express from "express";
import type { Request, Response, NextFunction } from "express";
import { getAppName, registerWebsite } from "../website/site";
import { describeRequestError } from "./error-log";
import { TRUST_PROXY_HOPS } from "./limits";
import {
  appleAppSiteAssociationComponents,
  canonicalBrowserRedirect,
  escapeHtml,
  escapeJsString,
  isAllowedBrowserOrigin,
  resolveAllowedOrigins,
  resolvePublicOrigin,
  resolveWebsiteOrigin,
  websiteRedirect,
  type PublicOrigin,
} from "./origin";
import { countTap } from "./growth";
import { registerRoutes } from "./routes";
import { normalizeRoomCode } from "../shared/room-code";
import * as fs from "fs";
import * as path from "path";

const app = express();
// Railway sits behind TRUST_PROXY_HOPS reverse proxy hop(s) (default 2); keep
// Express req.ip aligned with WebSocket clientIpFromIncoming() for rate limits.
app.set("trust proxy", TRUST_PROXY_HOPS);
const log = console.log;

function setupCors(app: express.Application, allowedOrigins: ReadonlySet<string>) {
  app.use((req, res, next) => {
    const origin = req.header("origin");

    if (isAllowedBrowserOrigin(origin, allowedOrigins)) {
      res.header("Access-Control-Allow-Origin", origin!);
      res.vary("Origin");
      res.header(
        "Access-Control-Allow-Methods",
        "GET, POST, PUT, DELETE, OPTIONS",
      );
      res.header("Access-Control-Allow-Headers", "Content-Type");
    }

    if (req.method === "OPTIONS") {
      return res.sendStatus(200);
    }

    next();
  });
}

function setupBodyParsing(app: express.Application) {
  app.use(express.json());

  app.use(express.urlencoded({ extended: false }));
}

function setupRequestLogging(app: express.Application) {
  app.use((req, res, next) => {
    const start = Date.now();
    const requestPath = req.path;

    res.on("finish", () => {
      if (requestPath !== "/api" && !requestPath.startsWith("/api/")) return;

      const duration = Date.now() - start;
      // Log the matched route template rather than the literal path (which
      // carries room codes on /api/sessions/:code) and never log response
      // bodies (which carry newly created room codes).
      const routePath =
        typeof req.route?.path === "string"
          ? `${req.baseUrl}${req.route.path}`
          : "/api/*";

      const logLine = `${req.method} ${routePath} ${res.statusCode} in ${duration}ms`;
      if (res.statusCode >= 500) {
        console.error(logLine);
      } else if (res.statusCode >= 400) {
        console.warn(logLine);
      } else {
        log(logLine);
      }
    });

    next();
  });
}

function serveExpoManifest(platform: string, res: Response) {
  const manifestPath = path.resolve(
    process.cwd(),
    "static-build",
    platform,
    "manifest.json",
  );

  if (!fs.existsSync(manifestPath)) {
    return res
      .status(404)
      .json({ error: `Manifest not found for platform: ${platform}` });
  }

  res.setHeader("expo-protocol-version", "1");
  res.setHeader("expo-sfv-version", "0");
  res.setHeader("content-type", "application/json");

  const manifest = fs.readFileSync(manifestPath, "utf-8");
  res.send(manifest);
}

function serveLandingPage({
  res,
  landingPageTemplate,
  appName,
  publicOrigin,
}: {
  res: Response;
  landingPageTemplate: string;
  appName: string;
  publicOrigin: PublicOrigin;
}) {
  const html = landingPageTemplate
    .replace(/EXPS_DEEP_LINK_JS_PLACEHOLDER/g, () =>
      escapeJsString(`exps://${publicOrigin.host}`),
    )
    .replace(/BASE_URL_PLACEHOLDER/g, () => escapeHtml(publicOrigin.origin))
    .replace(/EXPS_URL_PLACEHOLDER/g, () => escapeHtml(publicOrigin.host))
    .replace(/APP_NAME_PLACEHOLDER/g, () => escapeHtml(appName));

  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.status(200).send(html);
}

function configureExpoAndLanding(
  app: express.Application,
  publicOrigin: PublicOrigin,
  websiteOrigin: string | null,
) {
  const appName = getAppName();

  // The Expo Go QR page is a development tool that loads a script from a CDN.
  // Production and staging share their host with the recipe review page.
  if (process.env.NODE_ENV !== "production") {
    const templatePath = path.resolve(process.cwd(), "server", "templates", "landing-page.html");
    const landingPageTemplate = fs.readFileSync(templatePath, "utf-8");
    app.get("/preview", (_req: Request, res: Response) => {
      serveLandingPage({ res, landingPageTemplate, appName, publicOrigin });
    });
  }

  // Once PUBLIC_BASE_URL moves to the branded browser origin, redirect
  // browser voting/invite hits on the legacy Railway host to that single
  // origin so browser storage and author blocks never split across hosts.
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    const target = canonicalBrowserRedirect(req.header("host"), publicOrigin, req.url);
    if (!target) return next();
    res.set({ "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
    return res.redirect(302, target);
  });

  // Only offer browser participation with a complete, same-origin guest
  // export. The public website, native manifests and API keep their routes.
  const guestRoot = path.resolve(process.cwd(), "dist", "guest");
  const guestEntry = path.join(guestRoot, "index.html");
  const browserReady = fs.existsSync(guestEntry);
  if (browserReady) {
    const sendGuest = (_req: Request, res: Response) => {
      res.set({ "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex" });
      res.sendFile("index.html", { root: guestRoot });
    };
    app.use("/_expo", express.static(path.join(guestRoot, "_expo"), { immutable: true, maxAge: "1y" }));
    app.use("/assets", express.static(path.join(guestRoot, "assets"), { immutable: true, maxAge: "1y" }));
    app.get("/favicon.ico", (_req, res) => res.sendFile("favicon.ico", { root: guestRoot }));
    app.get(["/swipe", "/swipe/:code", "/session/:code", "/match", "/notices", "/home"], sendGuest);
    app.get("/", (req, res, next) => {
      if (req.query.room === "1" || (typeof req.query.room === "string" && normalizeRoomCode(req.query.room))) sendGuest(req, res);
      else next();
    });
  }

  // On 1.0.9+ builds, play.forkit.seanzmc.com/join#CODE (and staging /join#CODE
  // on preview builds) open the app directly; builds before 1.0.9 land here for
  // Swipe in browser or Open in ForkIt (forkit://join/CODE), and legacy /join/CODE
  // links continue opening installed apps. Opening the web invitation only checks
  // a public summary and never takes a seat.
  const joinTemplate = fs.readFileSync(path.resolve(process.cwd(), "server", "templates", "join.html"), "utf-8");
  app.get(["/join", "/join/:code"], (req, res) => {
    const hasPathCode = req.params.code !== undefined;
    const code = hasPathCode ? normalizeRoomCode(req.params.code) ?? "" : "";
    const valid = !hasPathCode || Boolean(code);
    const appHref = code ? `forkit://join/${code}` : "forkit://join";
    const html = joinTemplate
      .replace(/APP_NAME_PLACEHOLDER/g, () => escapeHtml(appName))
      .replace(/BASE_URL_PLACEHOLDER/g, () => escapeHtml(publicOrigin.origin))
      .replace(/CODE_PLACEHOLDER/g, code)
      .replace(/APP_LINK_HREF_PLACEHOLDER/g, appHref)
      .replace("BROWSER_LINK_PLACEHOLDER", browserReady && valid
        ? `<a class="button primary" id="browser" href="/swipe">Swipe in browser</a>` : "");
    res.set({ "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex" });
    res.status(valid ? 200 : 400).type("html").send(html);
  });

  // Team ID N526K73K96 + bundle ID: serve /join + /join/* on play.forkit.seanzmc.com
  // and staging (for 1.0.9+ / preview builds), while keeping legacy Railway
  // production strictly on /join/* so installed builds before 1.0.9 are unaffected.
  app.get("/.well-known/apple-app-site-association", (req: Request, res: Response) => {
    res.set("Vary", "Host");
    res.json({
      applinks: {
        details: [
          {
            appIDs: ["N526K73K96.com.seandm.forkit"],
            components: appleAppSiteAssociationComponents(publicOrigin, req.header("host")),
          },
        ],
      },
    });
  });

  // Android App Links: lets the app's autoVerify intent filter claim /join
  // links. ANDROID_CERT_SHA256 is the Play app-signing key's SHA-256
  // (Play Console → Test and release → App integrity), comma-separated to
  // also allow an upload or EAS dev key. Unset ⇒ 404, links open the browser.
  const androidCertFingerprints = (process.env.ANDROID_CERT_SHA256 || "")
    .split(",")
    .map((f) => f.trim().toUpperCase())
    .filter(Boolean);
  app.get("/.well-known/assetlinks.json", (_req: Request, res: Response) => {
    if (androidCertFingerprints.length === 0) {
      return res.status(404).json([]);
    }
    res.json([
      {
        relation: ["delegate_permission/common.handle_all_urls"],
        target: {
          namespace: "android_app",
          package_name: "com.seandm.forkit",
          sha256_cert_fingerprints: androidCertFingerprints,
        },
      },
    ]);
  });

  log("Serving static Expo files with dynamic manifest routing");

  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.path.startsWith("/api")) {
      return next();
    }

    if (req.path !== "/" && req.path !== "/manifest") {
      return next();
    }

    const platform = req.header("expo-platform");
    if (platform && (platform === "ios" || platform === "android")) {
      return serveExpoManifest(platform, res);
    }

    next();
  });

  // Once WEBSITE_ORIGIN is set, the separate website service (website/) has
  // the public pages, and links to them on this host forward there. Until
  // then, and in local development, this server shows them itself.
  if (websiteOrigin) {
    app.use((req: Request, res: Response, next: NextFunction) => {
      // The browser result page's Get ForkIt button is the only same-origin /get
      // without a label. Name it, so the website can count it.
      const fromMatch = req.url === "/get" && req.header("sec-fetch-site") === "same-origin";
      const target = websiteRedirect(websiteOrigin, fromMatch ? "/get?from=match" : req.url);
      if (target && (req.method === "GET" || req.method === "HEAD")) {
        return res.redirect(302, target);
      }
      next();
    });
  } else {
    registerWebsite(app, publicOrigin, "", countTap);
  }

  // Includes the example dish photos (assets/dishes). The app requests them
  // with a ?v=<content hash>, so a replaced photo gets a new URL and a week
  // of caching never pairs an old image with a new credit.
  app.use("/assets", express.static(path.resolve(process.cwd(), "assets"), { maxAge: "7d" }));
  app.use(express.static(path.resolve(process.cwd(), "static-build")));

  log("Expo routing: Checking expo-platform header on / and /manifest");
}

function setupErrorHandler(app: express.Application) {
  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    // Never log the error object itself: a JSON parse failure carries the raw
    // request body (Dine Out coordinates). See server/error-log.ts.
    const routeTemplate =
      typeof req.route?.path === "string" ? `${req.baseUrl}${req.route.path}` : undefined;
    const { status, logLine, publicMessage } = describeRequestError(err, req.method, routeTemplate);

    if (status >= 500) console.error(logLine);
    else console.warn(logLine);

    if (res.headersSent) {
      return next(err);
    }

    return res.status(status).json({ message: publicMessage });
  });
}

(async () => {
  const port = parseInt(process.env.PORT || "5000", 10);
  const publicOrigin = resolvePublicOrigin(process.env, port);
  const allowedOrigins = resolveAllowedOrigins(process.env, publicOrigin);

  setupCors(app, allowedOrigins);
  setupBodyParsing(app);
  setupRequestLogging(app);

  configureExpoAndLanding(app, publicOrigin, resolveWebsiteOrigin(process.env));

  const server = await registerRoutes(app, { allowedOrigins, publicOrigin });

  setupErrorHandler(app);

  server.listen(
    {
      port,
      host: "0.0.0.0",
      // SO_REUSEPORT is Linux-only; macOS and Windows throw ENOTSUP
      reusePort: process.platform === "linux",
    },
    () => {
      log(`express server serving on port ${port} (trust proxy hops: ${TRUST_PROXY_HOPS})`);
    },
  );
})();
