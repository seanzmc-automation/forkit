import React from "react";
import { Linking, StyleSheet, View } from "react-native";
import { Text } from "@/components/Reading";
import Colors from "@/constants/colors";
import type { Dish } from "@/lib/food-data";
import { safeWebUrl } from "@/shared/safe-url";

function open(url: string) {
  return () => { Linking.openURL(url).catch(() => {}); };
}

export function PlaceDetailsAttribution({ dish }: { dish: Dish }) {
  if (!dish.placeId || dish.placeReference) return null;
  return (
    <View style={styles.row}>
      <Text style={styles.provider}>Google Maps</Text>
      {dish.placeAttributions?.map(({ provider, providerUri }) => {
        const href = safeWebUrl(providerUri);
        return (
          <Text
            key={href ?? provider}
            style={[styles.text, href ? styles.link : null]}
            accessibilityRole={href ? "link" : undefined}
            onPress={href ? open(href) : undefined}
          >
            {provider}
          </Text>
        );
      })}
    </View>
  );
}

// One credit for a whole list, inside the same frame. Google asks for its name
// at the top or bottom of the content, not on every row. A place that names
// another provider still shows that one beside the place.
export function ListAttribution({ dishes }: { dishes: Dish[] }) {
  const places = dishes.some((dish) => dish.placeId && !dish.placeReference);
  const chains = dishes.some((dish) => dish.menuSource === "spoonacular");
  if (!places && !chains) return null;
  return (
    <View style={styles.row}>
      {places && <>
        <Text style={styles.quiet}>Names and addresses from</Text>
        <Text style={styles.provider} numberOfLines={1}>Google Maps</Text>
      </>}
      {chains && (
        <Text style={styles.quiet}>
          {places ? "· " : ""}Some menus from{" "}
          <Text style={styles.link} onPress={open("https://spoonacular.com/food-api")}>spoonacular</Text>
        </Text>
      )}
    </View>
  );
}

// Restaurant details still credit Google Maps when local artwork is shown.
// Example dish photos come from Wikimedia Commons instead; their CC licenses
// require author, license (linked), source (linked) and a note that we
// modified the photo (every one is resized and recompressed).
// Chain menu items and their photos come from spoonacular, whose free plan
// requires a backlink to its food API page wherever the data is shown.
// The links work on the swipe card too: a tap on them is claimed by the
// text before the card's pan handler, while a drag still moves the card.
export function PlacesAttribution({ dish, photoShown }: { dish: Dish; photoShown: boolean }) {
  if (!dish.placeId && !dish.photoCredit && !dish.menuSource) return null;
  const example = photoShown ? dish.photoCredit : undefined;
  const licenseUrl = safeWebUrl(example?.licenseUrl);
  const pageUrl = safeWebUrl(example?.pageUrl);
  const sourceLabel = example?.source?.trim() || "Wikimedia Commons";
  return (
    <View style={styles.row}>
      <PlaceDetailsAttribution dish={dish} />
      {dish.menuSource === "spoonacular" ? (
        <Text style={[styles.text, styles.credit]} numberOfLines={1}>
          {dish.placeId ? "· " : ""}
          {photoShown ? "Menu & photo:" : "Menu:"}{" "}
          <Text style={styles.link} onPress={open("https://spoonacular.com/food-api")}>
            spoonacular
          </Text>
        </Text>
      ) : example ? (
        <Text style={[styles.text, styles.credit]}>
          {dish.placeId ? "· " : ""}Photo ({example.cropped ? "cropped and resized" : "resized"}): {example.author} ·{" "}
          <Text
            accessibilityRole={licenseUrl ? "link" : undefined}
            style={licenseUrl ? styles.link : undefined}
            onPress={licenseUrl ? open(licenseUrl) : undefined}
          >
            {example.license}
          </Text>{" "}
          ·{" "}
          <Text
            accessibilityRole={pageUrl ? "link" : undefined}
            style={pageUrl ? styles.link : undefined}
            onPress={pageUrl ? open(pageUrl) : undefined}
          >
            {sourceLabel}
          </Text>
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 4,
  },
  credit: {
    flexShrink: 1,
  },
  provider: {
    fontFamily: "Poppins_500Medium",
    fontSize: 12,
    color: "white",
  },
  text: {
    fontSize: 12,
    fontFamily: "Poppins_400Regular",
    color: Colors.text,
    flexShrink: 1,
  },
  quiet: {
    fontSize: 12,
    fontFamily: "Poppins_400Regular",
    color: Colors.textSecondary,
    flexShrink: 1,
  },
  link: {
    textDecorationLine: "underline",
  },
});
