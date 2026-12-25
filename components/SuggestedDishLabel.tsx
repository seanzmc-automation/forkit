import React from "react";
import { StyleSheet, View } from "react-native";
import { Text } from "@/components/Reading";
import Ionicons from "@expo/vector-icons/Ionicons";
import Colors from "@/constants/colors";
import type { Dish } from "@/lib/food-data";

// Keep the source of the menu information separate from the pictured food.
export function SuggestedDishLabel({ dish, photoShown }: { dish: Dish; photoShown: boolean }) {
  if (dish.mode === "dine-out" && !dish.placeId) {
    return (
      <View style={styles.row}>
        <Ionicons name="information-circle-outline" size={12} color={Colors.accentGold} />
        <Text style={styles.text}>Sample restaurant · not a real place</Text>
      </View>
    );
  }
  if (dish.menuSource) {
    return (
      <View style={styles.row}>
        <Ionicons name="checkmark-circle" size={12} color={Colors.green} />
        <Text style={[styles.text, styles.onMenu]}>
          {dish.menuSource === "curated" ? "Chain menu · availability varies" : "On the menu"}
        </Text>
      </View>
    );
  }
  if (!dish.suggested) return null;
  return (
    <View style={styles.row}>
      <Ionicons name="sparkles-outline" size={12} color={Colors.accentGold} />
      <Text style={styles.text}>
        {photoShown && dish.photoCredit ? "Suggested dish · example photo" : "Suggested dish · check the menu"}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  onMenu: {
    color: Colors.green,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  text: {
    flexShrink: 1,
    fontSize: 12,
    fontFamily: "Poppins_500Medium",
    color: Colors.accentGold,
  },
});
