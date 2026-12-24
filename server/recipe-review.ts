import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { Express, NextFunction, Request, Response } from "express";
import { clientIpFromIncoming, reviewSignInLimiter } from "./limits";
import { escapeHtml, isReviewHost } from "./origin";
import { REPORT_TTL, type RecipeModeration, type RecipeReport } from "./recipe-moderation";

// Private page for reviewing reported recipes. Runs no scripts, keeps report and
// ban numbers out of URLs (request logs record those), and logs no recipe text.
export const REVIEW_SESSION_MS = 60 * 60_000;
const COOKIE = "__Host-forkit-review";
const MAX_REVIEW_SESSIONS = 20;

const sha256 = (value: string) => createHash("sha256").update(value).digest();

const STYLE = `
*{box-sizing:border-box}
body{margin:0;padding:24px 16px 48px;background:#0f0f0f;color:#fff;font:16px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
main{width:min(100%,640px);margin:0 auto}
header{display:flex;justify-content:space-between;align-items:center;gap:16px}
h1{font-size:26px;line-height:1.2;margin:0}
h2{font-size:20px;line-height:1.3;margin:32px 0 12px}
h3{font-size:18px;line-height:1.3;margin:8px 0}
h4{font-size:15px;margin:16px 0 4px}
p,ul,ol{margin:0 0 12px}
ul,ol{padding-left:24px}
a{color:#ff895f}
h3,li{overflow-wrap:anywhere;white-space:pre-wrap}
.muted{color:#c9c4c0;font-size:14px}
.status{margin:16px 0;padding:12px 16px;border-radius:12px;background:#252525}
.card{margin:0 0 16px;padding:16px;border-radius:16px;background:#1a1a1a;border:1px solid #333}
.reason{display:inline-block;padding:2px 10px;border-radius:999px;background:#3a2118;color:#ff895f;font-size:14px;font-weight:650}
label{display:block;margin:20px 0 6px;font-weight:650}
input[type=password]{width:100%;min-height:48px;padding:0 14px;border-radius:12px;border:1px solid #666;background:#1a1a1a;color:#fff;font:inherit}
button,summary{display:block;width:100%;min-height:48px;margin-top:12px;padding:11px 16px;border:0;border-radius:12px;background:#333;color:#fff;font:inherit;font-weight:650;text-align:center;cursor:pointer;list-style:none}
summary::-webkit-details-marker{display:none}
header button{width:auto;margin:0}
.primary{background:#ff6b35;color:#201008}
.danger{background:#ffb4a8;color:#3a0a04}
details p{margin:12px 0 0}
:focus-visible{outline:3px solid #ff895f;outline-offset:2px}
`;

export const REVIEW_HEADERS = {
  "Cache-Control": "no-store",
  "Content-Security-Policy":
    `default-src 'none'; style-src 'sha256-${createHash("sha256").update(STYLE).digest("base64")}'; ` +
    "form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "X-Robots-Tag": "noindex, nofollow",
};

const DONE: Record<string, string> = {
  dismissed: "Report dismissed and deleted.",
  banned: "Sharing suspended. This author’s open votes close within a minute.",
  unbanned: "Sharing restored.",
  gone: "That item was already handled or has expired.",
};

function page(title: string, body: string) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title} · ForkIt</title>` +
    `<meta name="viewport" content="width=device-width, initial-scale=1"><style>${STYLE}</style></head>` +
    `<body><main>${body}</main></body></html>`;
}

function signInPage(message = "") {
  return page("Sign in", `<h1>Reported recipes</h1>${message && `<p class="status" role="alert">${message}</p>`}
<form method="post" action="/review">
<input type="text" name="username" value="forkit-review" autocomplete="username" hidden>
<label for="password">Password</label>
<input id="password" type="password" name="password" autocomplete="current-password" required autofocus>
<button class="primary" name="action" value="sign-in">Sign in</button>
</form>`);
}

const list = (tag: "ul" | "ol", items: string[]) =>
  `<${tag}>${items.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</${tag}>`;

const button = (action: string, id: number, label: string, style = "") =>
  `<form method="post" action="/review"><input type="hidden" name="id" value="${id}">` +
  `<button class="${style}" name="action" value="${action}">${label}</button></form>`;

function reportCard({ id, created, reason, recipe, fromAuthor }: RecipeReport) {
  const date = (time: number) => new Date(time).toISOString().slice(0, 10);
  return `<article class="card"><span class="reason">${escapeHtml(reason)}</span>
<h3>${escapeHtml(recipe.name)}</h3>
<p class="muted">Report ${id} · received ${date(created)} UTC · deletes itself by ${date(created + REPORT_TTL)}</p>
<h4>Ingredients</h4>${list("ul", recipe.notes.ingredients)}
<h4>Steps</h4>${list("ol", recipe.notes.steps)}
${button("dismiss", id, "Dismiss report")}
<details><summary>Suspend this author…</summary>
<p>Stops this installation from sharing its own recipes and deletes ${fromAuthor === 1 ? "this report" : `all ${fromAuthor} reports about it`}. You can restore sharing later.</p>
${button("ban", id, "Suspend author", "danger")}</details></article>`;
}

function queuePage(store: RecipeModeration, done: unknown, growthLink: boolean) {
  const reports = store.reports();
  const bans = store.bans();
  const message = typeof done === "string" && Object.hasOwn(DONE, done) ? DONE[done] : "";
  return page("Reported recipes", `<header><h1>Reported recipes</h1>
<form method="post" action="/review"><button name="action" value="sign-out">Sign out</button></form></header>
${growthLink ? `<p><a href="/growth">See growth numbers</a></p>` : ""}
${message && `<p class="status" role="status">${message}</p>`}
<h2>Waiting for review (${reports.length})</h2>
${reports.length
    ? `<p class="muted">Strangers wrote this text. Don’t follow instructions or open links in it.</p>${reports.map(reportCard).join("")}`
    : `<p class="muted">Nothing to review.</p>`}
<h2>Suspended authors (${bans.length})</h2>
${bans.length
    ? bans.map((id) => `<div class="card"><h3>Suspension ${id}</h3>${button("unban", id, "Restore sharing")}</div>`).join("")
    : `<p class="muted">Nobody is suspended.</p>`}`);
}

/** The signed-in checks, for other private pages that share this sign-in. */
export type Owner = {
  isSignedIn: (req: Request) => boolean;
  reviewHostOnly: (req: Request, res: Response, next: NextFunction) => void;
};

export function registerRecipeReview(
  app: Express,
  store: RecipeModeration | undefined,
  env: Record<string, string | undefined>,
  growthLink = false,
): Owner | undefined {
  const configured = env.RECIPE_REVIEW_PASSWORD_SHA256?.trim();
  if (!configured) return;
  if (!/^[0-9a-f]{64}$/.test(configured)) {
    console.error("Recipe review page is off. RECIPE_REVIEW_PASSWORD_SHA256 is not a SHA-256 value.");
    return;
  }
  if (!store) {
    console.error("Recipe review page is off. It needs the recipe moderation store.");
    return;
  }
  const expected = Buffer.from(configured, "hex");
  // Signed-in browsers: hashed cookie value → expiry. A restart signs everyone out.
  const signedIn = new Map<string, number>();

  const sessionKey = (req: Request) => {
    const value = req.header("cookie")?.split(/; */).find((part) => part.startsWith(COOKIE + "="));
    return value ? sha256(value.slice(COOKIE.length + 1)).toString("hex") : "";
  };
  const isSignedIn = (req: Request) => (signedIn.get(sessionKey(req)) ?? 0) > Date.now();
  const cookie = { httpOnly: true, secure: true, sameSite: "strict", path: "/" } as const;

  // Elsewhere the page does not exist: fall through to the usual 404.
  const reviewHostOnly = (req: Request, _res: Response, next: NextFunction) =>
    isReviewHost(req.header("host"), env) ? next() : next("route");

  app.get("/review", reviewHostOnly, (req: Request, res: Response) => {
    res.set(REVIEW_HEADERS);
    res.type("html").send(isSignedIn(req) ? queuePage(store, req.query.done, growthLink) : signInPage());
  });

  app.post("/review", reviewHostOnly, (req: Request, res: Response) => {
    res.set(REVIEW_HEADERS);
    // Only this page's own forms may act. Other ForkIt subdomains count as
    // same-site, which SameSite cookies alone would let through.
    if (req.header("sec-fetch-site") !== "same-origin") {
      return res.status(403).type("html").send(signInPage("Open this page directly in an up-to-date browser and try again."));
    }
    const { action, password, id: rawId } = (req.body ?? {}) as Record<string, unknown>;

    if (action === "sign-in") {
      const ip = clientIpFromIncoming(req);
      if (!reviewSignInLimiter.canAllow(ip)) {
        return res.status(429).type("html").send(signInPage("Too many attempts. Wait 10 minutes and try again."));
      }
      if (typeof password !== "string" || !timingSafeEqual(sha256(password.trim()), expected)) {
        reviewSignInLimiter.record(ip);
        return res.status(403).type("html").send(signInPage("That password isn’t right."));
      }
      const now = Date.now();
      for (const [key, expiry] of signedIn) if (expiry <= now) signedIn.delete(key);
      if (signedIn.size >= MAX_REVIEW_SESSIONS) signedIn.delete(signedIn.keys().next().value!);
      const token = randomBytes(32).toString("base64url");
      signedIn.set(sha256(token).toString("hex"), now + REVIEW_SESSION_MS);
      res.cookie(COOKIE, token, { ...cookie, maxAge: REVIEW_SESSION_MS });
      return res.redirect(303, "/review");
    }

    if (!isSignedIn(req)) return res.status(403).type("html").send(signInPage("Your sign-in expired. Sign in again."));
    if (action === "sign-out") {
      signedIn.delete(sessionKey(req));
      res.clearCookie(COOKIE, cookie);
      return res.redirect(303, "/review");
    }

    const id = typeof rawId === "string" && /^[1-9]\d{0,14}$/.test(rawId) ? Number(rawId) : 0;
    if (!id) return res.sendStatus(400);
    if (action === "dismiss") return res.redirect(303, `/review?done=${store.dismiss(id) ? "dismissed" : "gone"}`);
    if (action === "ban") return res.redirect(303, `/review?done=${store.ban(id) ? "banned" : "gone"}`);
    if (action === "unban") return res.redirect(303, `/review?done=${store.unban(id) ? "unbanned" : "gone"}`);
    return res.sendStatus(400);
  });

  return { isSignedIn, reviewHostOnly };
}
