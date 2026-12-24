import type { Dish, PhotoCredit } from "./food-data";
import { ILLUSTRATION_LABEL, menuArtwork } from "../shared/menu-art";
import { safeHttpsUrl, safeWebUrl } from "../shared/safe-url";

// Reject Google Places media hosts even on cards without placeId so legacy
// or proxied Places photos cannot bypass the attribution/terms restriction.
function isBlockedPlacesHost(raw: string): boolean {
  try {
    const host = new URL(raw).hostname.toLowerCase();
    return host === "places.googleapis.com" ||
      host === "googleusercontent.com" ||
      host.endsWith(".googleusercontent.com");
  } catch {
    return true;
  }
}

function isSafeAssetPath(image: string): boolean {
  return image.startsWith("/assets/dishes/") &&
    !image.includes("..") &&
    !image.includes("\\") &&
    !/[\u0000-\u001f\u007f]/.test(image);
}

/** Valid attribution required before serving non-Unsplash recipe or sample photos. */
export function hasValidPhotoCredit(credit?: PhotoCredit): credit is PhotoCredit {
  return !!credit &&
    typeof credit.author === "string" && !!credit.author.trim() &&
    typeof credit.license === "string" && !!credit.license.trim() &&
    (credit.source === undefined || (typeof credit.source === "string" && !!credit.source.trim())) &&
    (credit.pageUrl === undefined || !!safeWebUrl(credit.pageUrl)) &&
    (credit.licenseUrl === undefined || !!safeWebUrl(credit.licenseUrl));
}

// Swipe, match and prefetch share this allowlist. Rooms from older servers
// can still contain a Places URL, sometimes with an empty author list.
export function dishPhoto(dish: Dish): string | undefined {
  const { image } = dish;
  if (!image || dish.placeReference || dish.photoAuthors || dish.placePhotoCredit) return;
  if (!dish.placeId && !dish.menuSource && !dish.groundedSources) {
    if (image.startsWith("https://images.unsplash.com/")) {
      return image; // Existing Unsplash recipe and sample restaurant cards.
    }
    if (hasValidPhotoCredit(dish.photoCredit)) {
      if (isSafeAssetPath(image)) return image;
      const https = safeHttpsUrl(image);
      if (https && !isBlockedPlacesHost(https)) return image;
    }
  }
  if (dish.suggested && hasValidPhotoCredit(dish.photoCredit) && isSafeAssetPath(image)) return image;
  if (dish.menuSource === "curated" && /^\/assets\/dishes\/approved\/[a-z0-9-]+\.(?:webp|jpg)$/.test(image)) {
    return image;
  }
  if (dish.menuSource === "spoonacular" && image.startsWith("https://img.spoonacular.com/menu-items/")) {
    return image;
  }
}

export function dishImagePlan(dish: Dish, failedPhoto?: string) {
  const { table, illustration } = menuArtwork(dish);
  const source = dishPhoto(dish);
  const photo = source === failedPhoto ? undefined : source;
  // The server includes this caption for older clients. A legacy room or
  // failed item photo may also put an illustration on screen.
  const description = dish.notes ? dish.notes.ingredients.slice(0, 3).join(" · ") : !photo && illustration && !dish.description?.startsWith(ILLUSTRATION_LABEL)
    ? [ILLUSTRATION_LABEL, dish.description].filter(Boolean).join(" · ")
    : dish.description;
  return { table, illustration, photo, description };
}
