import { createHash, timingSafeEqual } from "node:crypto";
import type { Express, Request, Response } from "express";
import { countTap, daysBefore, growthDay, type Count, type Growth } from "./growth";
import { escapeHtml, linkTag, resolveWebsiteOrigin, type PublicOrigin } from "./origin";
import { REVIEW_HEADERS, type Owner } from "./recipe-review";

// Private page of anonymous daily totals. Shares the /review sign-in and, like
// it, runs no scripts.
const RANGES = [7, 30, 90];
const MODES: Record<string, string> = { all: "All rooms", "cook-in": "Cook In", "dine-out": "Dine Out" };
// Below this many rooms a percentage mostly shows luck. A rule of thumb.
export const ENOUGH_ROOMS = 20;

const STYLE = `
*{box-sizing:border-box}
body{margin:0;padding:24px 16px 56px;background:#0f0f0f;color:#fff;font:16px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
main{width:min(100%,720px);margin:0 auto}
header{display:flex;justify-content:space-between;align-items:baseline;gap:16px}
h1{font-size:28px;line-height:1.2;margin:0;letter-spacing:-.02em}
h2{font-size:20px;line-height:1.3;margin:0 0 4px}
p{margin:0 0 12px}
a{color:#ff895f;text-underline-offset:4px}
section{margin:16px 0 0;padding:18px 16px;border-radius:16px;background:#1a1a1a;border:1px solid #333}
.muted{color:#c9c4c0;font-size:14px}
nav{display:flex;flex-wrap:wrap;gap:8px;margin:14px 0 0}
nav a{min-height:44px;display:flex;align-items:center;padding:0 14px;border-radius:12px;background:#252525;color:#fff;text-decoration:none;font-size:15px;font-weight:600}
nav a[aria-current]{background:#ff6b35;color:#201008}
.next{background:#2a1a13;border-color:#7a3a20}
.next h2{font-size:22px;margin:2px 0 6px}
.next p:last-child{margin:0}
.tiles{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:16px 0 0}
.tile{padding:14px 16px;border-radius:16px;background:#1a1a1a;border:1px solid #333}
.tile b{display:block;font-size:34px;line-height:1.15;letter-spacing:-.02em}
.tile span{display:block;font-size:15px}
.tile small{color:#c9c4c0;font-size:13px}
@media(min-width:620px){.tiles{grid-template-columns:repeat(4,1fr)}}
.step{margin:14px 0 0}
.step div{display:flex;justify-content:space-between;gap:12px;font-size:15px}
.step svg{display:block;width:100%;height:14px;margin-top:4px}
.chart{display:block;width:100%;height:auto;margin-top:8px}
.key{display:flex;flex-wrap:wrap;gap:4px 16px;margin:8px 0 0;font-size:14px;color:#c9c4c0}
.key svg{width:12px;height:12px;margin-right:6px;vertical-align:-1px}
.scroll{overflow-x:auto}
table{width:100%;border-collapse:collapse;font-size:15px;font-variant-numeric:tabular-nums}
th,td{padding:9px 8px 9px 0;text-align:right;border-bottom:1px solid #333}
th:first-child,td:first-child{text-align:left;overflow-wrap:anywhere}
th{color:#c9c4c0;font-size:13px;font-weight:600}
summary{min-height:44px;display:flex;align-items:center;color:#ff895f;cursor:pointer;font-size:15px}
label{display:block;margin:4px 0 6px;font-weight:650}
input[type=text]{width:100%;min-height:48px;padding:0 14px;border-radius:12px;border:1px solid #666;background:#0f0f0f;color:#fff;font:inherit}
button{width:100%;min-height:48px;margin-top:10px;border:0;border-radius:12px;background:#ff6b35;color:#201008;font:inherit;font-weight:650;cursor:pointer}
.made{margin:14px 0 0;padding:12px 14px;border-radius:12px;background:#0f0f0f;overflow-wrap:anywhere;user-select:all;-webkit-user-select:all}
.made+p{margin:8px 0 0}
:focus-visible{outline:3px solid #ff895f;outline-offset:2px}
`;
const HEADERS = {
  ...REVIEW_HEADERS,
  "Content-Security-Policy":
    `default-src 'none'; style-src 'sha256-${createHash("sha256").update(STYLE).digest("base64")}'; ` +
    "form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
};
const MATCHES = "#e2571f";
const GROUPS = "#3987e5";

const s = (n: number, one: string, many = one + "s") => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
const percent = (part: number, whole: number) => (whole ? `${Math.round((part / whole) * 100)}%` : "–");
const shortDay = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

type Totals = { opened: number; invite: number; joined: number; voted: number; matched: number };

function totals(rows: Count[], mode: string): Totals {
  const sum = (event: string) =>
    rows.reduce((n, row) => n + (row.event === event && (mode === "all" || row.detail === mode) ? row.n : 0), 0);
  return { opened: sum("opened"), invite: sum("invite"), joined: sum("joined"), voted: sum("voted"), matched: sum("matched") };
}

/** The step that loses the largest share of rooms, once there are enough to say so. */
export function biggestLeak(rows: Count[]): { title: string; detail: string } {
  const all = totals(rows, "all");
  // A Cook In room only exists once someone invites. A Dine Out room can be one
  // person browsing, so it can't show whether invitations work.
  const cook = totals(rows, "cook-in");
  const steps = [
    { from: cook.opened, to: cook.joined, title: "Invites aren’t bringing friends in",
      lost: (n: number) => `${s(n, "Cook In invite")} ended with nobody joining`,
      tip: "Open an invite on a phone that has never had ForkIt and time how long it takes to reach the first card." },
    { from: all.joined, to: all.voted, title: "Friends join, then don’t vote",
      lost: (n: number) => `${s(n, "group")} never got votes from two people`,
      tip: "Look at the first card a new guest sees. It has to be obvious that they should swipe." },
    { from: all.voted, to: all.matched, title: "Groups vote but don’t agree",
      lost: (n: number) => `${s(n, "group")} voted without reaching a match`,
      tip: "Check deck size and how easy the next round is to find. Fewer, better cards may match sooner." },
  ].filter((step) => step.from >= ENOUGH_ROOMS);
  if (!steps.length) {
    return {
      title: "Too early to call",
      detail: `Wait for about ${ENOUGH_ROOMS} rooms at a step before trusting its percentage. Until then, get more people to try it.`,
    };
  }
  const worst = steps.reduce((a, b) => (b.to / b.from < a.to / a.from ? b : a));
  return {
    title: worst.title,
    detail: `${worst.lost(worst.from - worst.to)}, so ${percent(worst.to, worst.from)} got through. ${worst.tip}`,
  };
}

function funnel({ opened, joined, voted, matched }: Totals) {
  const steps: [string, number][] = [
    ["Room opened", opened], ["A friend joined", joined], ["Two people voted", voted], ["Dinner decided", matched],
  ];
  return steps.map(([label, n], i) =>
    `<div class="step"><div><span>${label}</span><span><b>${n.toLocaleString("en-US")}</b>` +
    `${i && steps[i - 1][1] ? ` <span class="muted">${percent(n, steps[i - 1][1])} of the step above</span>` : ""}</span></div>` +
    `<svg aria-hidden="true"><rect width="100%" height="14" rx="4" fill="#2b2b2b"/>` +
    `<rect width="${opened ? ((n / opened) * 100).toFixed(1) : 0}%" height="14" rx="4" fill="${MATCHES}"/></svg></div>`).join("");
}

type Bucket = { label: string; joined: number; matched: number };

function buckets(rows: Count[], start: string, days: number): Bucket[] {
  // Weekly bars past a month, so each one stays wide enough to read.
  const size = days > 31 ? 7 : 1;
  const found = Array.from({ length: Math.ceil(days / size) }, (_, i) =>
    ({ label: shortDay(daysBefore(start, -i * size)), joined: 0, matched: 0 }));
  const first = Date.parse(`${start}T00:00:00Z`);
  for (const { day, event, n } of rows) {
    if (event !== "joined" && event !== "matched") continue;
    found[Math.floor((Date.parse(`${day}T00:00:00Z`) - first) / 86_400_000 / size)][event] += n;
  }
  return found;
}

function chart(bars: Bucket[]) {
  const [width, top, bottom, left] = [360, 8, 150, 26];
  const most = Math.max(...bars.map((bar) => bar.joined), 1);
  const step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2500, 5000].find((n) => most / n <= 4) ?? Math.ceil(most / 4);
  const max = Math.ceil(most / step) * step;
  const y = (n: number) => bottom - (n / max) * (bottom - top);
  const slot = (width - left) / bars.length;
  const bar = Math.min((slot - 3) / 2, 14);
  const every = Math.ceil(bars.length / 5);
  const column = (x: number, n: number, color: string) => {
    if (!n) return "";
    const r = Math.min(2, bar / 2, bottom - y(n));
    return `<path fill="${color}" d="M${x.toFixed(1)} ${bottom}V${(y(n) + r).toFixed(1)}q0-${r} ${r}-${r}h${(bar - 2 * r).toFixed(1)}q${r} 0 ${r} ${r}V${bottom}z"/>`;
  };
  let svg = "";
  for (let n = 0; n <= max; n += step) {
    svg += `<path d="M${left} ${y(n)}H${width}" stroke="${n ? "#2b2b2b" : "#555"}"/>` +
      `<text x="${left - 6}" y="${y(n) + 4}" text-anchor="end" font-size="12" fill="#c9c4c0">${n}</text>`;
  }
  bars.forEach(({ label, joined, matched }, i) => {
    const x = left + i * slot + slot / 2;
    svg += `<g><title>${label}: ${s(joined, "group")}, ${s(matched, "dinner")} decided</title>` +
      `<rect x="${left + i * slot}" y="${top}" width="${slot}" height="${bottom - top}" fill="transparent"/>` +
      `${column(x - bar - 1, joined, GROUPS)}${column(x + 1, matched, MATCHES)}</g>`;
    if (i % every === 0) svg += `<text x="${x}" y="${bottom + 18}" text-anchor="${i ? "middle" : "start"}" font-size="12" fill="#c9c4c0">${label}</text>`;
  });
  return `<svg class="chart" viewBox="0 0 ${width} ${bottom + 24}" role="img" aria-label="Groups and dinners decided over time. The table below has every number.">${svg}</svg>`;
}

// Labels ForkIt adds to its own links, kept apart from the ones you post.
const OWN_LINKS: Record<string, string> = { invite: "invite page", match: "browser result page" };

function linkRows(rows: Count[]) {
  const found = new Map<string, { iphone: number; android: number; other: number; all: number }>();
  for (const { event, detail, n } of rows) {
    if (event !== "tap") continue;
    const [tag, device] = detail.split("|") as [string, "iphone" | "android" | "other"];
    const row = found.get(tag) ?? { iphone: 0, android: 0, other: 0, all: 0 };
    row[device] += n;
    row.all += n;
    found.set(tag, row);
  }
  return [...found].sort((a, b) => b[1].all - a[1].all || a[0].localeCompare(b[0]));
}

export function growthPage(options: {
  rows: Count[]; today: string; days: number; mode: string; firstDay: string | null; site: string; make: string;
}) {
  const { rows, today, days, mode, firstDay, site, make } = options;
  const start = daysBefore(today, days - 1);
  const now = rows.filter((row) => row.day >= start && row.day <= today);
  const before = rows.filter((row) => row.day < start && row.day >= daysBefore(start, days));
  const sum = (list: Count[], event: string, detail?: string) =>
    list.reduce((n, row) => n + (row.event === event && (!detail || row.detail === detail) ? row.n : 0), 0);
  const links = linkRows(now);
  const posted = links.filter(([tag]) => !OWN_LINKS[tag]);
  const taps = (list: Count[]) => linkRows(list).reduce((n, [tag, row]) => n + (OWN_LINKS[tag] ? 0 : row.all), 0);
  const comparable = firstDay !== null && firstDay <= daysBefore(start, days);
  const tile = (label: string, count: (list: Count[]) => number) =>
    `<div class="tile"><b>${count(now).toLocaleString("en-US")}</b><span>${label}</span>` +
    `<small>${comparable ? `${count(before).toLocaleString("en-US")} the period before` : "No earlier period yet"}</small></div>`;
  const leak = biggestLeak(now);
  const bars = buckets(now, start, days);
  const href = (d: number, m: string) => `/growth?days=${d}&amp;mode=${m}`;
  const swatch = (color: string) => `<svg viewBox="0 0 12 12" aria-hidden="true"><rect width="12" height="12" rx="3" fill="${color}"/></svg>`;
  const made = make ? linkTag(make) : "";
  const joined = sum(now, "joined");
  const friends = sum(now, "friend");
  const guests = sum(now, "friend", "browser");
  const ownTaps = links.reduce((n, [tag, row]) => n + (OWN_LINKS[tag] ? row.all : 0), 0);

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Growth · ForkIt</title>` +
    `<meta name="viewport" content="width=device-width, initial-scale=1"><style>${STYLE}</style></head><body><main>
<header><h1>ForkIt growth</h1><a href="/review">Reports</a></header>
<p class="muted">${firstDay ? `Counting since ${shortDay(firstDay)}. Days are Eastern time.` : "Counting is on. Nothing has happened yet."}</p>
<nav aria-label="Period">${RANGES.map((d) => `<a href="${href(d, mode)}"${d === days ? ' aria-current="page"' : ""}>${d} days</a>`).join("")}</nav>
<section class="next"><span class="muted">What to work on</span><h2>${leak.title}</h2><p>${leak.detail}</p></section>
<div class="tiles">
${tile("dinners decided", (list) => sum(list, "matched"))}
${tile("groups formed", (list) => sum(list, "joined"))}
${tile("friends joined", (list) => sum(list, "friend"))}
${tile("taps on your links", taps)}
</div>
<section><h2>Where rooms stop</h2>
<nav aria-label="Room type">${Object.entries(MODES).map(([key, label]) => `<a href="${href(days, key)}"${key === mode ? ' aria-current="page"' : ""}>${label}</a>`).join("")}</nav>
${funnel(totals(now, mode))}
${mode === "cook-in" ? "" : `<p class="muted step">Dine Out opens a room for one person browsing too, so its first drop looks worse than it is. Cook In opens one only when someone invites.</p>`}</section>
<section><h2>Groups and dinners</h2>
<p class="key"><span>${swatch(GROUPS)}Groups formed</span><span>${swatch(MATCHES)}Dinners decided</span></p>
${chart(bars)}
<details><summary>Show as a table</summary><div class="scroll"><table><tr><th>${days > 31 ? "Week of" : "Day"}</th><th>Groups</th><th>Dinners</th></tr>
${bars.map((bar) => `<tr><td>${bar.label}</td><td>${bar.joined}</td><td>${bar.matched}</td></tr>`).reverse().join("")}</table></div></details></section>
<section><h2>Is it spreading?</h2>
<p>${joined ? `Each group brings in <b>${(friends / joined).toFixed(1)} friends</b> on average.` : "No groups in this period."}
${friends ? `${s(guests, "friend")} joined in a browser without the app (${percent(guests, friends)}).` : ""}</p>
<p class="muted">Browser guests saw ${s(totals(now, "all").invite, "room invite")} and tapped Get ForkIt ${s(ownTaps, "time")}. If guests are common and taps are rare, ask them to install at the match.</p></section>
<section><h2>Which links work</h2>
${posted.length ? `<div class="scroll"><table><tr><th>Link</th><th>Taps</th><th>iPhone</th><th>Android</th><th>Other</th></tr>
${posted.map(([tag, row]) => `<tr><td>${escapeHtml(tag)}</td><td><b>${row.all}</b></td><td>${row.iphone}</td><td>${row.android}</td><td>${row.other}</td></tr>`).join("")}</table></div>
<p class="muted step">Taps aren’t installs. App Store Connect shows installs under the same labels once each has five.</p>`
    : `<p class="muted">No taps yet. Make a link for each place you post.</p>`}
</section>
<section><h2>Make a link</h2>
<form action="/growth"><input type="hidden" name="days" value="${days}"><input type="hidden" name="mode" value="${mode}">
<label for="make">Where will you post it?</label>
<input id="make" type="text" name="make" maxlength="60" placeholder="Instagram bio" value="${escapeHtml(make)}">
<button>Make link</button></form>
${!made ? "" : made === "untagged" || OWN_LINKS[made]
    ? `<p class="step" role="alert">${made === "untagged" ? "Use some letters or numbers." : `ForkIt uses “${made}” itself. Pick another name.`}</p>`
    : `<p class="made" role="status">${escapeHtml(site)}/get?from=${made}</p><p class="muted">Press and hold to copy. It sends iPhones to the App Store, Android phones to Google Play or the test signup, and computers to the website.</p>`}
</section></main></body></html>`;
}

export function registerGrowth(
  app: Express,
  growth: Growth | undefined,
  owner: Owner | undefined,
  env: Record<string, string | undefined>,
  publicOrigin: PublicOrigin,
) {
  if (!growth) return;

  const key = env.GROWTH_KEY?.trim() ?? "";
  if (key.length >= 32) {
    const digest = (value: string) => createHash("sha256").update(value).digest();
    const expected = digest(key);
    app.post("/api/growth/tap", (req: Request, res: Response) => {
      if (!timingSafeEqual(digest(req.header("x-growth-key") ?? ""), expected)) return res.sendStatus(403);
      countTap(linkTag(req.body?.tag), req.body?.device);
      return res.sendStatus(204);
    });
  } else if (key) {
    console.error("Link taps are not counted. GROWTH_KEY needs at least 32 characters.");
  }

  if (!owner) return;
  const site = resolveWebsiteOrigin(env) ?? publicOrigin.origin;
  app.get("/growth", owner.reviewHostOnly, (req: Request, res: Response) => {
    res.set(HEADERS);
    if (!owner.isSignedIn(req)) return res.redirect(303, "/review");
    const days = RANGES.find((d) => String(d) === req.query.days) ?? 30;
    const mode = typeof req.query.mode === "string" && Object.hasOwn(MODES, req.query.mode) ? req.query.mode : "all";
    const make = typeof req.query.make === "string" ? req.query.make.slice(0, 60) : "";
    const today = growthDay();
    return res.type("html").send(growthPage({
      rows: growth.since(daysBefore(today, days * 2)), today, days, mode, firstDay: growth.firstDay(), site, make,
    }));
  });
}
