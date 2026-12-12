import { safeHttpsUrl } from "../shared/safe-url";

export type RecipeDraft = { name: string; servings: string; ingredients: string; steps: string };
export const emptyDraft: RecipeDraft = { name: "", servings: "", ingredients: "", steps: "" };
const MAX_BYTES = 2 * 1024 * 1024;
const entities: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–",
  rdquo: "”", ldquo: "“", rsquo: "’", frac12: "½", frac14: "¼", frac34: "¾", deg: "°",
};

function plain(value: unknown) {
  if (typeof value !== "string") return "";
  return value.replace(/<[^<>]{1,500}>/g, " ")
    .replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (match, key: string) => {
      if (key[0] !== "#") return Object.hasOwn(entities, key) ? entities[key] : match;
      const n = Number(key.slice(1).replace(/^x/i, "0x"));
      return n >= 32 && n <= 0x10ffff ? String.fromCodePoint(n) : match;
    }).replace(/\s+/g, " ").trim();
}

function many(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [value];
}

function* recipeNodes(value: unknown, depth = 0): Generator<Record<string, unknown>> {
  if (depth > 8) return;
  for (const entry of many(value)) {
    if (!entry || typeof entry !== "object") continue;
    const obj = entry as Record<string, unknown>;
    if (many(obj["@type"]).some(t => typeof t === "string" && /^(?:https?:\/\/schema.org\/)?Recipe$/i.test(t)))
      yield obj;
    if (obj["@graph"]) yield* recipeNodes(obj["@graph"], depth + 1);
    if (obj.mainEntity) yield* recipeNodes(obj.mainEntity, depth + 1);
  }
}

function instructions(value: unknown, depth = 0): string[] {
  if (depth > 8) return [];
  return many(value).flatMap(item => {
    if (typeof item === "string") return item.split(/\r?\n|<br\s*\/?>/i).map(plain);
    if (!item || typeof item !== "object") return [];
    const { text, itemListElement } = item as Record<string, unknown>;
    return itemListElement ? instructions(itemListElement, depth + 1) : [plain(text)];
  }).filter(Boolean);
}

// Read data, never render publisher markup or follow images, links or @id.
export function recipePreview(page: string): RecipeDraft | undefined {
  const scripts = page.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi);
  const blocks = /^[\s\uFEFF]*[\[{]/.test(page) ? [page] :
    Array.from(scripts, ([, attrs, data]) => /\btype\s*=\s*["']?application\/ld\+json\b/i.test(attrs) ? data : "");
  for (const block of blocks) {
    if (!block) continue;
    let value: unknown;
    try { value = JSON.parse(block.trim()); } catch { continue; }
    for (const node of recipeNodes(value)) {
      const name = plain(node.name);
      const ingredients = many(node.recipeIngredient).map(plain).filter(Boolean).join("\n");
      const steps = instructions(node.recipeInstructions).join("\n");
      if (!name || !(ingredients || steps)) continue;
      const yields = many(node.recipeYield).map(y => typeof y === "number" ? String(y) : plain(y)).filter(Boolean);
      // Leave ranges and non-serving yields visible for explicit correction.
      const numbers = yields.map(y => y.match(/^(?:serves?\s+)?([1-9]\d?)(?:\s+servings?)?$/i)?.[1]);
      const servings = numbers[0] && new Set(numbers).size === 1 ? numbers[0] : yields.join(" / ");
      return { name, ingredients, steps, servings };
    }
  }
}

export function recipeLink(raw: string) {
  const href = safeHttpsUrl(raw);
  if (!href) return;
  const url = new URL(href);
  if (url.port || !/^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}$/i.test(url.hostname)
    || /\.(?:local|localhost|internal|home|lan|arpa)$/i.test(url.hostname)) return;
  url.hash = "";
  return url.href;
}

// Only the device visits the site. A block, redirect, timeout, unsupported
// page or browser cross-origin restriction always leaves manual entry open.
export async function importRecipe(link: string, request: typeof fetch, controller: AbortController) {
  const url = recipeLink(link);
  if (!url) return;
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await request(url, {
      signal: controller.signal, credentials: "omit", redirect: "error", referrerPolicy: "no-referrer",
    });
    if (!response.ok || response.redirected || !response.body ||
        Number(response.headers.get("content-length")) > MAX_BYTES ||
        !/^(text\/html|application\/(?:ld\+)?json)\b/i.test(response.headers.get("content-type") ?? "")) return;
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let length = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > MAX_BYTES) return;
      chunks.push(value);
    }
    const page = new Uint8Array(length);
    let start = 0;
    for (const chunk of chunks) {
      page.set(chunk, start);
      start += chunk.length;
    }
    return recipePreview(new TextDecoder().decode(page));
  } catch {
    return;
  } finally {
    clearTimeout(timeout);
    controller.abort();
  }
}
