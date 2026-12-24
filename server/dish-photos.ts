// Example photos for suggested dishes: freely licensed Wikimedia Commons
// photos downloaded once by scripts/fetch-dish-photos.ts into assets/dishes
// and served by this server under /assets. Their licenses (CC BY / BY-SA)
// require the author, license and source, which the app shows wherever one
// of these photos appears.

import chainPhotos from "./chain-photos.json";
import photos from "./dish-photos.json";

export interface DishPhoto {
  file: string;
  author: string;
  license: string;
  licenseUrl?: string;
  // The file's page on Wikimedia Commons.
  pageUrl: string;
  // Hash of the file's bytes, appended to its URL so a replaced photo is
  // never served from a stale cache next to the new photo's credit.
  version: string;
  // Set when we cut the frame down to the food, which its credit must say.
  cropped?: boolean;
}

const PHOTOS: Record<string, DishPhoto> = photos;

export const slugify = (name: string) =>
  name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

export function examplePhotoFor(dishName: string): DishPhoto | undefined {
  return PHOTOS[slugify(dishName)];
}

// Some dishes have another photo, for when a second restaurant must show them.
export function secondPhotoFor(dishName: string): DishPhoto | undefined {
  return PHOTOS[`${slugify(dishName)}-2`];
}

// Photos of a chain's own menu item, never a look-alike. The version is part
// of the filename: apps already released accept these paths without a query.
const CHAIN_PHOTOS: Record<string, DishPhoto> = chainPhotos;

export const chainPhotoKey = (chain: string, dishName: string) => `${slugify(chain)}-${slugify(dishName)}`;

export function chainPhotoFor(chain: string, dishName: string): DishPhoto | undefined {
  return CHAIN_PHOTOS[chainPhotoKey(chain, dishName)];
}
