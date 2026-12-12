import React, { useState } from "react";
import { StyleSheet } from "react-native";
import { Image } from "expo-image";
import { dishImagePlan } from "@/lib/dish-images";
import type { Dish } from "@/lib/food-data";
import { resolveImageUrl } from "@/lib/query-client";
import type { ArtworkKey } from "@/shared/menu-art";

// Metro needs literal paths. Type-check coverage against the server catalog.
const bundled: Record<ArtworkKey, number> = {
  "bk-whopper": require("@/assets/dishes/menu/bk-whopper.webp"),
  "bk-bacon-king": require("@/assets/dishes/menu/bk-bacon-king.webp"),
  "bk-original-chicken": require("@/assets/dishes/menu/bk-original-chicken.webp"),
  "bk-impossible-whopper": require("@/assets/dishes/menu/bk-impossible-whopper.webp"),
  "bk-big-fish": require("@/assets/dishes/menu/bk-big-fish.webp"),
  "bk-croissanwich": require("@/assets/dishes/menu/bk-croissanwich.webp"),
  "bk-french-toast": require("@/assets/dishes/menu/bk-french-toast.webp"),
  "mcd-big-mac": require("@/assets/dishes/menu/mcd-big-mac.webp"),
  "mcd-quarter-pounder": require("@/assets/dishes/menu/mcd-quarter-pounder.webp"),
  "mcd-nuggets": require("@/assets/dishes/menu/mcd-nuggets.webp"),
  "mcd-mcchicken": require("@/assets/dishes/menu/mcd-mcchicken.webp"),
  "mcd-filet-o-fish": require("@/assets/dishes/menu/mcd-filet-o-fish.webp"),
  "mcd-double-cheeseburger": require("@/assets/dishes/menu/mcd-double-cheeseburger.webp"),
  "mcd-egg-mcmuffin": require("@/assets/dishes/menu/mcd-egg-mcmuffin.webp"),
  "mcd-sausage-mcgriddles": require("@/assets/dishes/menu/mcd-sausage-mcgriddles.webp"),
  "mcd-hotcakes": require("@/assets/dishes/menu/mcd-hotcakes.webp"),
  "mcd-sausage-burrito": require("@/assets/dishes/menu/mcd-sausage-burrito.webp"),
  "arb-classic-roast-beef": require("@/assets/dishes/menu/arb-classic-roast-beef.webp"),
  "arb-beef-cheddar": require("@/assets/dishes/menu/arb-beef-cheddar.webp"),
  "arb-smokehouse-brisket": require("@/assets/dishes/menu/arb-smokehouse-brisket.webp"),
  "arb-reuben": require("@/assets/dishes/menu/arb-reuben.webp"),
  "arb-french-dip": require("@/assets/dishes/menu/arb-french-dip.webp"),
  "arb-greek-gyro": require("@/assets/dishes/menu/arb-greek-gyro.webp"),
  "table-paprika": require("@/assets/dishes/menu/table-paprika.webp"),
  "table-juniper": require("@/assets/dishes/menu/table-juniper.webp"),
  "table-saffron": require("@/assets/dishes/menu/table-saffron.webp"),
  "table-plum": require("@/assets/dishes/menu/table-plum.webp"),
};

// Keep the artwork mounted under the photo through loading and errors.
// Key each image by its source so a flip can't display the previous dish.
export function useDishImage(dish: Dish | null, wide = false) {
  const [failedPhoto, setFailedPhoto] = useState<string>();
  if (!dish) return { image: null, photoShown: false };
  const { table, illustration, photo, description } = dishImagePlan(dish, failedPhoto);
  const image = (
    <>
      <Image
        key={table}
        source={bundled[table]}
        style={StyleSheet.absoluteFill}
        contentFit="cover"
        contentPosition={wide ? { top: "30%", left: "50%" } : "center"}
      />
      {illustration && (
        <Image
          key={illustration.key}
          source={bundled[illustration.key]}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          contentPosition={wide ? { top: illustration.top, left: "50%" } : "center"}
        />
      )}
      {photo && (
        <Image
          key={photo}
          source={{ uri: resolveImageUrl(photo) }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          cachePolicy="disk"
          onError={() => setFailedPhoto(photo)}
        />
      )}
    </>
  );
  return { image, photoShown: !!photo, description };
}
