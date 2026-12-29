import React from "react";
import {
  ActionSheetIOS,
  Alert,
  Linking,
  Platform,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";
import { Text } from "@/components/Reading";
import Ionicons from "@expo/vector-icons/Ionicons";
import * as Haptics from "expo-haptics";
import Colors from "@/constants/colors";
import { PressScale } from "./PressScale";
import type { Dish } from "@/lib/food-data";
import { safeGoogleMapsUrl, safeTelUrl, safeWebUrl } from "@/shared/safe-url";

type IconName = React.ComponentProps<typeof Ionicons>["name"];

// What to do once the group has picked a restaurant. Delivery apps publish no
// links to a specific store, so Order delivery opens a search for the
// restaurant's name in DoorDash or Uber Eats (their apps open these https links
// when installed). Uber Eats asks for an address first if it has none, then
// runs the search. Reservations go through the restaurant's Google Maps page,
// which shows its own Order and Reserve buttons where the restaurant offers them.
export function MatchActions({ dish }: { dish: Dish }) {
  if (dish.mode === "cook-in" || !dish.placeId) return null;

  const destination = [dish.restaurant, dish.address].filter(Boolean).join(", ");
  const googleDirections =
    "https://www.google.com/maps/dir/?api=1&destination=" +
    encodeURIComponent(destination) +
    "&destination_place_id=" +
    encodeURIComponent(dish.placeId);
  const mapsPage =
    safeGoogleMapsUrl(dish.mapsUrl) ??
    "https://www.google.com/maps/search/?api=1&query=" +
      encodeURIComponent(destination) +
      "&query_place_id=" +
      encodeURIComponent(dish.placeId);
  const telUrl = safeTelUrl(dish.phone);
  const websiteUrl = safeWebUrl(dish.website);
  const doorDash =
    "https://www.doordash.com/search/store/" + encodeURIComponent(dish.restaurant) + "/";
  const uberEats = "https://www.ubereats.com/search?q=" + encodeURIComponent(dish.restaurant);

  const open = (url: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    Linking.openURL(url).catch(() => {});
  };

  const delivery = () => {
    if (Platform.OS === "ios") {
      ActionSheetIOS.showActionSheetWithOptions(
        { options: ["DoorDash", "Uber Eats", "Cancel"], cancelButtonIndex: 2 },
        (i) => {
          if (i === 0) open(doorDash);
          else if (i === 1) open(uberEats);
        }
      );
    } else if (Platform.OS === "android") {
      Alert.alert(`Order from ${dish.restaurant}`, undefined, [
        { text: "Cancel", style: "cancel" },
        { text: "Uber Eats", onPress: () => open(uberEats) },
        { text: "DoorDash", onPress: () => open(doorDash) },
      ]);
    } else {
      // react-native-web's Alert shows nothing.
      open(doorDash);
    }
  };

  return (
    <View style={styles.wrap}>
      <Text style={styles.heading}>{"Let's go"}</Text>
      <View style={styles.grid}>
        <Action icon="navigate" label="Directions" onPress={() => open(googleDirections)} primary />
        {!dish.placeReference && <Action icon="bicycle-outline" label="Order delivery" onPress={delivery} />}
        <Action icon="map-outline" label="Google Maps" onPress={() => open(mapsPage)} />
        {!!telUrl && (
          <Action
            icon="call-outline"
            label="Call"
            onPress={() => open(telUrl)}
          />
        )}
        {!!websiteUrl && (
          <Action icon="globe-outline" label="Website" onPress={() => open(websiteUrl)} />
        )}
      </View>
      {!dish.placeReference && (
        <Text style={styles.hint}>
          Order delivery searches DoorDash or Uber Eats for this restaurant.
          Menu and reservations are on the Google Maps page when the restaurant offers them.
        </Text>
      )}
    </View>
  );
}

function Action({
  icon,
  label,
  onPress,
  primary,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  primary?: boolean;
}) {
  // Two columns would split words like "Directions" at large text sizes.
  const { fontScale } = useWindowDimensions();
  return (
    <PressScale
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      pressedScale={0.96}
      style={[
        styles.action,
        fontScale > 1.4 && styles.actionWide,
        primary && styles.actionPrimary,
      ]}
    >
      <Ionicons name={icon} size={18} color={primary ? Colors.onAccent : Colors.accent} />
      <Text style={[styles.actionText, primary && styles.actionTextPrimary]}>{label}</Text>
    </PressScale>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: 10,
  },
  heading: {
    fontSize: 16,
    fontFamily: "Poppins_600SemiBold",
    color: Colors.text,
  },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
  },
  action: {
    flexGrow: 1,
    flexBasis: "45%",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 14,
    paddingHorizontal: 8,
    borderRadius: 14,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  actionWide: {
    flexBasis: "100%",
  },
  actionPrimary: {
    backgroundColor: Colors.accent,
    borderColor: Colors.accent,
  },
  actionText: {
    flexShrink: 1,
    textAlign: "center",
    fontSize: 15,
    fontFamily: "Poppins_600SemiBold",
    color: Colors.text,
  },
  actionTextPrimary: {
    color: Colors.onAccent,
  },
  hint: {
    fontSize: 12,
    fontFamily: "Poppins_400Regular",
    color: Colors.textSecondary,
  },
});
