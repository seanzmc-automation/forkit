import React from "react";
import { Linking, StyleSheet, View } from "react-native";
import { Text } from "@/components/Reading";
import Ionicons from "@expo/vector-icons/Ionicons";
import Colors from "@/constants/colors";
import type { Dish } from "@/lib/food-data";
import { safeGoogleMapsUrl } from "@/shared/safe-url";

// Dishes from Gemini Maps grounding must be followed immediately by their
// Google Maps sources, each reachable in one tap, with "Google Maps" shown
// unmodified. Render this directly after the dish description.
export function GroundedSource({ dish }: { dish: Dish }) {
  const sources = (dish.groundedSources ?? []).flatMap((s) => {
    const uri = safeGoogleMapsUrl(s.uri);
    return uri ? [{ title: s.title, uri }] : [];
  });
  if (!sources.length) return null;
  return (
    <View style={styles.wrap}>
      <View style={styles.row}>
        <Ionicons name="sparkles-outline" size={12} color={Colors.accentGold} />
        <Text style={styles.label}>Popular here, summarized from reviews</Text>
      </View>
      {/* No line limit: every source must stay visible and tappable, and
          "Google Maps" goes first so it can never be cut off. */}
      <Text style={styles.sources}>
        <Text style={styles.provider}>Google Maps</Text>
        {sources.map((s, index) => (
          <Text key={`${s.uri}-${index}`}>
            {" · "}
            <Text
              accessibilityRole="link"
              style={styles.link}
              onPress={() => {
                void Linking.openURL(s.uri).catch(() => {});
              }}
            >
              {s.title}
            </Text>
          </Text>
        ))}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: 2,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  label: {
    fontSize: 12,
    fontFamily: "Poppins_500Medium",
    color: Colors.accentGold,
  },
  sources: {
    fontSize: 11,
    fontFamily: "Poppins_400Regular",
    color: Colors.textSecondary,
  },
  link: {
    textDecorationLine: "underline",
  },
  provider: {
    fontFamily: "Poppins_500Medium",
  },
});
