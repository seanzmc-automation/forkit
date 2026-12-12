import type { Dish } from "./food-data";
import { ILLUSTRATION_LABEL, menuArtwork } from "../shared/menu-art";

// Swipe, match and prefetch share this allowlist. Rooms from older servers
// can still contain a Places URL, sometimes with an empty author list.
export function dishPhoto(dish: Dish): string | undefined {
  const { image } = dish;
  if (!image || dish.placeReference || dish.photoAuthors || dish.placePhotoCredit) return;
  if (!dish.placeId && !dish.menuSource && !dish.groundedSources && image.startsWith("https://images.unsplash.com/")) {
    return image; // Recipes and sample restaurants only.
  }
  if (dish.photoCredit && (dish.suggested || !dish.placeId) && image.startsWith("/assets/dishes/")) return image;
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
