// The public website: home page, privacy policy, terms and tester guides.
// Railway runs it as its own service (website/index.ts) so website changes
// never restart the app server, which would drop every live room.
import express from "express";
import type { Request, Response } from "express";
import * as fs from "fs";
import * as path from "path";
import { DISHES, RECIPES } from "../lib/food-data";
import { ingredientText, RECIPE_DETAILS } from "../lib/recipes";
import { escapeHtml, linkTag, type PublicOrigin } from "../server/origin";

// Bump this when the privacy policy text changes.
const PRIVACY_LAST_UPDATED = "23 December 2026";
const PRIVACY_CONTACT_EMAIL =
  process.env.PRIVACY_CONTACT_EMAIL || "support.forkit@seanzmc.com";
const APP_STORE_URL = process.env.APP_STORE_URL ||
  "https://apps.apple.com/us/app/forkit-swipe-to-decide/id6819387031";
const PLAY_STORE_URL = process.env.PLAY_STORE_URL;
// Until the Play listing is public, Android people request the closed test.
const ANDROID_SIGNUP_URL =
  "https://docs.google.com/forms/d/e/1FAIpQLSdT20TuugOF8F2Axs1h2ID_9IR5RMJs584phhH9FrKOma3EMA/viewform";

export function getAppName(): string {
  try {
    const appJsonPath = path.resolve(process.cwd(), "app.json");
    const appJsonContent = fs.readFileSync(appJsonPath, "utf-8");
    const appJson = JSON.parse(appJsonContent);
    return appJson.expo?.name || "App Landing Page";
  } catch {
    return "App Landing Page";
  }
}

// Apps that fetch a link to draw its preview. Nobody tapped it yet.
const LINK_PREVIEW = /facebookexternalhit|facebot|(?:twitter|slack|discord|telegram|linkedin|pinterest|google|bing|apple)bot|WhatsApp\/|SkypeUriPreview|\bcurl\/|\bwget\//i;

// Lets App Store Connect and Play Console report installs under the same label.
// Apple shows a campaign after five first-time downloads.
function withCampaign(store: string, tag: string): string {
  const url = new URL(store);
  if (url.hostname === "apps.apple.com") {
    const provider = process.env.APP_STORE_PROVIDER_TOKEN?.trim() ?? "";
    if (!/^\d+$/.test(provider)) return store;
    url.searchParams.set("pt", provider);
    url.searchParams.set("ct", tag);
    url.searchParams.set("mt", "8");
  } else if (url.hostname === "play.google.com") {
    url.searchParams.set("referrer", `utm_source=${tag}`);
  } else return store;
  return url.href;
}

function storeButtons(): string {
  const apple = `<a class="store-badge" href="${escapeHtml(APP_STORE_URL)}"><img src="/home-media/app-store-badge.svg" width="144" height="48" alt="Download on the App Store"></a>`;
  const android = PLAY_STORE_URL
    ? `<a class="play-link" href="${escapeHtml(PLAY_STORE_URL)}">Get it on Google Play</a>`
    : `<a class="play-link" href="${escapeHtml(ANDROID_SIGNUP_URL)}">Join the Android test</a>`;
  return apple + android;
}

// A website served by a room server (staging or local) keeps invitations on that host.
export function registerWebsite(app: express.Application, publicOrigin: PublicOrigin, roomOrigin = "",
  onTap?: (tag: string, device: "iphone" | "android" | "other") => void) {
  const appName = getAppName();

  app.use(
    "/home-media",
    express.static(path.resolve(process.cwd(), "website", "public", "home"), { maxAge: "1d" }),
  );

  const homeTemplate = fs.readFileSync(
    path.resolve(process.cwd(), "website", "templates", "home.html"),
    "utf-8",
  );
  // The homepage ships smaller local copies of these six app photos.
  const featuredIds = ["r7", "r2", "r3", "d2", "d3", "d8"];
  const featuredDishes = [...RECIPES, ...DISHES]
    .filter(({ id }) => featuredIds.includes(id))
    .map(({ id, name, description, cuisine, restaurant, cookTime, servings, mode }) => {
      const recipe = RECIPE_DETAILS[id];
      return {
        id, name, description, cuisine, restaurant, cookTime, servings, mode,
        recipe: recipe && {
          ingredients: recipe.ingredients.map(group => ({
            title: group.title,
            items: group.items.map(item => ingredientText(item)),
          })),
          steps: recipe.steps,
        },
      };
    })
    .sort((a, b) => featuredIds.indexOf(a.id) - featuredIds.indexOf(b.id));
  const homeDeck = JSON.stringify(featuredDishes).replace(/</g, "\\u003c");
  app.get("/", (_req: Request, res: Response) => {
    const html = homeTemplate
      .replace("HOME_DECK_PLACEHOLDER", () => homeDeck)
      .replace("ROOM_ORIGIN_PLACEHOLDER", () => escapeHtml(roomOrigin))
      .replace(/STORE_BUTTONS_PLACEHOLDER/g, () => storeButtons())
      .replace(/BASE_URL_PLACEHOLDER/g, () => escapeHtml(publicOrigin.origin))
      .replace(/CONTACT_EMAIL_PLACEHOLDER/g, () => escapeHtml(PRIVACY_CONTACT_EMAIL))
      .replace(/YEAR_PLACEHOLDER/g, String(new Date().getFullYear()))
      .replace(/APP_NAME_PLACEHOLDER/g, () => escapeHtml(appName));
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.status(200).send(html);
  });

  // One link for social bios and ads: iPhones and iPads go to the App Store,
  // Android phones to Google Play (or the closed-test signup until the Play
  // listing is public), and everything else to the home page with both. Add
  // ?from=label to tell links apart on the private /growth page.
  app.get(["/get", "/download"], (req: Request, res: Response) => {
    const ua = req.header("user-agent") || "";
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Vary", "User-Agent");
    const device = /iPhone|iPad|iPod/i.test(ua) ? "iphone" : /Android/i.test(ua) ? "android" : "other";
    const tag = linkTag(req.query.from);
    if (req.method === "GET" && !LINK_PREVIEW.test(ua)) onTap?.(tag, device);
    if (device === "iphone") return res.redirect(302, withCampaign(APP_STORE_URL, tag));
    if (device === "android") {
      return res.redirect(302, withCampaign(PLAY_STORE_URL || ANDROID_SIGNUP_URL, tag));
    }
    res.redirect(302, "/");
  });

  // The App Store and Play Console both require a publicly reachable privacy
  // policy URL, so it is one of the website's pages.
  const privacyPath = path.resolve(
    process.cwd(),
    "website",
    "templates",
    "privacy-policy.html",
  );
  const privacyTemplate = fs.readFileSync(privacyPath, "utf-8");
  const privacyHtml = privacyTemplate
    .replace(/APP_NAME_PLACEHOLDER/g, appName)
    .replace(/LAST_UPDATED_PLACEHOLDER/g, PRIVACY_LAST_UPDATED)
    .replace(/CONTACT_EMAIL_PLACEHOLDER/g, PRIVACY_CONTACT_EMAIL);

  app.get("/privacy", (_req: Request, res: Response) => {
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.status(200).send(privacyHtml);
  });

  app.get("/terms", (_req: Request, res: Response) => {
    res.sendFile(path.resolve(process.cwd(), "website", "templates", "terms.html"));
  });

  // Tester guides, which used to be Claude artifacts: /iphone installs from
  // the App Store, /android walks people through the Play closed test.
  const guidePages: [string[], string][] = [
    [["/iphone", "/testers"], "testers-guide.html"],
    [["/android", "/android-testers"], "android-testers-guide.html"],
  ];
  for (const [routes, file] of guidePages) {
    const html = fs
      .readFileSync(path.resolve(process.cwd(), "website", "templates", file), "utf-8")
      .replaceAll("__ICON__", "/assets/images/icon.svg");
    app.get(routes, (_req: Request, res: Response) => {
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.status(200).send(html);
    });
  }
}
