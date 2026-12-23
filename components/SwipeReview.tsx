import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Text } from "@/components/Reading";
import Ionicons from "@expo/vector-icons/Ionicons";
import { GroundedSource } from "./GroundedSource";
import { ListAttribution, PlaceDetailsAttribution } from "./PlacesAttribution";
import Colors from "@/constants/colors";
import type { Dish } from "@/lib/food-data";
import { shortAddress, type ReviewedSwipe } from "@/lib/swipe-review";
import { groupCards } from "@/shared/voting";

// What this device liked and passed on, in swipe order. Text only: photos
// would each need their author credit shown alongside.
export function SwipeReview({ swipes, heading, onOpen }: {
  swipes: ReviewedSwipe[];
  // The match page needs a title and a frame. The menu already has both.
  heading?: string;
  onOpen?: (dish: Dish) => void;
}) {
  if (swipes.length === 0) return null;
  const voted = (vote: ReviewedSwipe["vote"]) => swipes.filter((s) => s.vote === vote).map((s) => s.dish);
  const liked = voted("like");
  const passed = voted("pass");
  return (
    <View style={[styles.wrap, !!heading && styles.framed]}>
      {!!heading && <Text accessibilityRole="header" style={styles.heading}>{heading}</Text>}
      <Section title="Liked" icon="heart" color={Colors.green} count={liked.length}>
        <ReviewList dishes={liked} onOpen={onOpen} />
      </Section>
      <Section title="Passed" icon="close" color={Colors.red} count={passed.length}>
        <ReviewList dishes={passed} onOpen={onOpen} />
      </Section>
      <ListAttribution dishes={[...liked, ...passed]} />
    </View>
  );
}

export function LikedList({ dishes, onOpen }: { dishes: Dish[]; onOpen: (dish: Dish) => void }) {
  return (
    <View style={styles.section}>
      <ReviewList dishes={dishes} onOpen={onOpen} />
      <ListAttribution dishes={dishes} />
    </View>
  );
}

function Section({ title, icon, color, count, children }: {
  title: string;
  icon: "heart" | "close";
  color: string;
  count: number;
  children: React.ReactNode;
}) {
  if (!count) return null;
  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <Ionicons name={icon} size={16} color={color} />
        <Text accessibilityRole="header" style={[styles.sectionTitle, { color }]}>{title} ({count})</Text>
      </View>
      {children}
    </View>
  );
}

// One block per restaurant, since that is what a group matches on, with its
// dishes under it. A recipe stands alone.
function ReviewList({ dishes, onOpen }: { dishes: Dish[]; onOpen?: (dish: Dish) => void }) {
  return groupCards(dishes, false).map((group) => {
    const [first] = group;
    const recipe = first.mode === "cook-in";
    const address = recipe ? "" : shortAddress(first.address);
    return (
      <View key={first.id} style={styles.place}>
        {!recipe && (
          <View style={styles.placeHeader}>
            <Text style={styles.restaurant}>{first.restaurant}</Text>
            {!!address && <Text style={styles.sub}>{address}</Text>}
            {!!first.placeAttributions?.length && <PlaceDetailsAttribution dish={first} />}
          </View>
        )}
        {group.map((dish, index) => (
          <View key={dish.id} style={!recipe && [styles.dishBlock, index > 0 && styles.divided]}>
            <DishRow dish={dish} recipe={recipe} onOpen={onOpen} />
            <GroundedSource dish={dish} />
          </View>
        ))}
      </View>
    );
  });
}

function DishRow({ dish, recipe, onOpen }: { dish: Dish; recipe: boolean; onOpen?: (dish: Dish) => void }) {
  const details = recipe ? [dish.cuisine, dish.cookTime].filter(Boolean).join(" · ") : "";
  const content = (
    <View style={styles.dishText}>
      <Text style={recipe ? styles.restaurant : styles.dish}>{dish.name}</Text>
      {!!details && <Text style={styles.sub}>{details}</Text>}
    </View>
  );
  if (!onOpen) return <View style={[styles.row, styles.still]}>{content}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={recipe ? dish.name : `${dish.name} at ${dish.restaurant}`}
      onPress={() => onOpen(dish)}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      {content}
      <Ionicons name="chevron-forward" size={18} color={Colors.textSecondary} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 18 },
  framed: {
    backgroundColor: Colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 16,
  },
  heading: { fontSize: 18, fontFamily: "Poppins_600SemiBold", color: Colors.text },
  section: { gap: 10 },
  sectionHeader: { flexDirection: "row", alignItems: "center", gap: 6 },
  sectionTitle: { fontSize: 15, fontFamily: "Poppins_600SemiBold" },
  place: {
    backgroundColor: Colors.surfaceElevated,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 4,
  },
  placeHeader: { paddingTop: 8, paddingBottom: 6, gap: 1 },
  restaurant: { fontSize: 16, lineHeight: 22, fontFamily: "Poppins_600SemiBold", color: Colors.text },
  sub: { fontSize: 13, lineHeight: 18, fontFamily: "Poppins_400Regular", color: Colors.textSecondary },
  dishBlock: { paddingBottom: 2 },
  divided: { borderTopWidth: 1, borderTopColor: Colors.border },
  row: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44 },
  still: { minHeight: 34 },
  pressed: { opacity: 0.6 },
  dishText: { flex: 1, paddingVertical: 5 },
  dish: { fontSize: 15, lineHeight: 21, fontFamily: "Poppins_500Medium", color: Colors.accent },
});
