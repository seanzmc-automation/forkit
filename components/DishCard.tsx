import React, { useEffect, useImperativeHandle, useRef, useState } from "react";
import { View, StyleSheet, Pressable, useWindowDimensions, type GestureResponderEvent } from "react-native";
import { SwipeTextLimit, Text, useTabletLayout } from "@/components/Reading";
import { GestureDetector } from "react-native-gesture-handler";
import { Image } from "expo-image";
import * as Haptics from "expo-haptics";
import Animated, {
  useAnimatedStyle, useSharedValue, withRepeat, withSequence, withTiming, type SharedValue,
} from "react-native-reanimated";
import Ionicons from "@expo/vector-icons/Ionicons";
import { LinearGradient } from "expo-linear-gradient";
import Colors from "@/constants/colors";
import type { Dish } from "@/lib/food-data";
import type { SwipeVote } from "@/lib/swipe-review";
import { PlacesAttribution } from "@/components/PlacesAttribution";
import { SuggestedDishLabel } from "@/components/SuggestedDishLabel";
import { GroundedSource } from "@/components/GroundedSource";
import { useDishImage } from "@/components/DishImage";
import { dishPhoto } from "@/lib/dish-images";
import { resolveImageUrl } from "@/lib/query-client";

import { useDishCardMotion } from "./useDishCardMotion";

export type DishCardHandle = { swipe: (direction: SwipeVote) => void; nudge: () => void };

// A restaurant's dishes, one at a time: tap the right half for the next
// dish, the left half for the previous one. A swipe votes on the dish
// showing, so a match still lands on a dish someone actually liked.
export function DishCard({
  ref,
  dishes,
  index = 0,
  onIndexChange,
  onSwipe,
  onSwipeEnd,
  onGrab,
  onViewDetails,
  recipeDisabled = false,
  isTop,
  reveal,
  showHint = false,
}: {
  ref?: React.Ref<DishCardHandle>;
  dishes: Dish[];
  // Which dish shows. Kept by the screen so its like and pass buttons vote
  // on the same dish.
  index?: number;
  onIndexChange?: (index: number) => void;
  onSwipe?: (vote: SwipeVote, dish: Dish) => boolean;
  onSwipeEnd?: (dishes: Dish[]) => void;
  onGrab?: () => void;
  onViewDetails?: (dish: Dish) => void;
  recipeDisabled?: boolean;
  isTop: boolean;
  reveal: SharedValue<number>;
  // Show the "tap the sides" hint (until the first flip).
  showHint?: boolean;
}) {
  const tablet = useTabletLayout();
  const dish = dishes[index] ?? dishes[0];
  const { image, photoShown, description } = useDishImage(dish);
  const count = dishes.length;
  const surface = useRef<React.ComponentRef<typeof View>>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const { fontScale } = useWindowDimensions();
  // Keep the name and source visible on short cards. Full details are
  // always available in a scrolling sheet at the user's reading size.
  const short = size.height > 0 && size.height < (tablet ? 530 : 420);
  // Leave room for a full word in the wide Poppins headline. Allow a
  // third line for longer recipe titles when they're the card's focus.
  const titleScale = Math.min(short ? 1.45 : 1.95, Math.max(1.2, size.width / (tablet ? 276 : 214)));
  // Drop secondary lines when the text would reach the controls above it: first
  // the description and price, then the address or recipe facts. Keep the
  // level while flipping dishes so the card doesn't jump between layouts.
  const arrow = tablet ? 48 : 36;
  const arrowMin = tablet ? 76 : 68;
  const textMin = count > 1 ? arrowMin + arrow + 4 : tablet ? 74 : 60;
  const fitKey = `${size.width}x${size.height}@${fontScale}`;
  const [fit, setFit] = useState({ key: "", level: 0 });
  const [measured, setMeasured] = useState({ key: "", height: 0 });
  const level = Math.max(fontScale > 1.4 && (short || !tablet) ? 1 : 0, fit.key === fitKey ? fit.level : 0);
  const summary = level > 0;
  const textTop = size.height - measured.height + (tablet ? 28 : 20);
  const arrowTop = Math.max(arrowMin, Math.min(size.height * 0.32, textTop - arrow - 4));
  // The first text layout can run before the card's size is known. Remount the
  // text when its layout inputs change, so only a current measurement counts.
  const textKey = `${fitKey}:${level}`;
  if (size.height > 0 && measured.key === textKey && textTop < textMin && level < 2) {
    setFit({ key: fitKey, level: level + 1 });
  }
  const dining = dish.mode === "dine-out";
  // Real restaurant cards can omit mode. Only Cook In opens a recipe.
  const detailsLabel = dish.mode === "cook-in" ? "View recipe" : count > 1 || summary ? "Details" : "View details";
  const { pan, cardStyle, likeStyle, passStyle, outlineStyle, swipe, nudge } = useDishCardMotion(
    size.width, size.height, isTop, reveal,
    direction => onSwipe?.(direction, dish) ?? false,
    () => onSwipeEnd?.(dishes),
    onGrab,
  );
  useImperativeHandle(ref, () => ({ swipe, nudge }), [swipe, nudge]);

  // A slow pulse so the hint reads as something to act on.
  const hintPulse = useSharedValue(1);
  useEffect(() => {
    if (!showHint) return;
    hintPulse.set(withRepeat(
      withSequence(withTiming(1.06, { duration: 700 }), withTiming(1, { duration: 700 })),
      -1
    ));
  }, [showHint, hintPulse]);
  const hintStyle = useAnimatedStyle(() => ({ transform: [{ scale: hintPulse.get() }] }));

  // Load the other dishes' photos now so flipping to them is instant.
  useEffect(() => {
    if (!isTop) return;
    dishes.slice(1).forEach((d) => {
      const photo = dishPhoto(d);
      if (photo && d.menuSource !== "spoonacular") {
        Image.prefetch(resolveImageUrl(photo), "disk").catch(() => {});
      }
    });
  }, [isTop, dishes]);

  function stepDish(delta: number) {
    if (!onIndexChange) return;
    onIndexChange((index + delta + count) % count);
    void Haptics.selectionAsync();
  }

  function flipDish({ nativeEvent }: GestureResponderEvent) {
    if (!onIndexChange) return;
    const x = nativeEvent.pageX;
    surface.current?.measureInWindow((left, _top, cardWidth) => {
      if (!surface.current || !cardWidth) return;
      stepDish(x < left + cardWidth / 2 ? -1 : 1);
    });
  }

  const content = (
    <SwipeTextLimit value={short ? 1.35 : tablet ? 1.8 : 1.5}>
      {image}
      {count > 1 && (
        <View style={styles.dishPager} pointerEvents="none">
          <View style={styles.dishSegments}>
            {dishes.map((d, i) => (
              <View
                key={d.id}
                style={[styles.dishSegment, i === index && styles.dishSegmentActive]}
              />
            ))}
          </View>
          <View style={styles.dishCountChip}>
            <Ionicons name="restaurant-outline" size={tablet ? 16 : 12} color="#fff" />
            <Text style={styles.dishCountText} accessibilityLiveRegion="polite">
              {index + 1} of {count} dishes here
            </Text>
          </View>
        </View>
      )}
      {count > 1 && showHint && !summary && (
        <View style={[styles.dishHintWrap, tablet && styles.tabletHint, { top: arrowTop }]} pointerEvents="none">
          <Animated.View style={[styles.dishHint, hintStyle]}>
            <Ionicons name="hand-left-outline" size={16} color={Colors.onAccent} />
            <Text style={styles.dishHintText} maxFontSizeMultiplier={1.35} numberOfLines={1}>
              Tap for more dishes
            </Text>
          </Animated.View>
        </View>
      )}
      {photoShown && (
        <LinearGradient
          colors={["transparent", "rgba(0,0,0,0.6)", "rgba(0,0,0,0.92)"]}
          locations={[0, 0.35, 1]}
          style={styles.cardGradient}
        />
      )}

      {/* Drag feedback only. Invisible at rest, but screen readers would still read it. */}
      <Animated.View aria-hidden style={[styles.likeStamp, likeStyle]}>
        <Ionicons name="heart" size={28} color={Colors.green} />
        <Text style={[styles.stampText, { color: Colors.green }]}>YUMMY</Text>
      </Animated.View>

      <Animated.View aria-hidden style={[styles.passStamp, passStyle]}>
        <Ionicons name="close" size={28} color={Colors.red} />
        <Text style={[styles.stampText, { color: Colors.red }]}>NOPE</Text>
      </Animated.View>

      {/* Reading order: where (restaurant), what (dish), what it is, then
          the details. Cook-in recipes have no restaurant, so the dish leads. */}
      <View key={textKey} style={[styles.cardContent, tablet && styles.tabletContent]}
        onLayout={({ nativeEvent }) => setMeasured({ key: textKey, height: nativeEvent.layout.height })}>
        {/* Anchor the shading to the actual text height, including wrapped titles. */}
        {!photoShown && (
          <LinearGradient
            pointerEvents="none"
            colors={["transparent", "rgba(0,0,0,0.62)", "rgba(0,0,0,0.82)", "rgba(0,0,0,0.95)"]}
            locations={[0, 0.33, 0.62, 1]}
            style={styles.artGradient}
          />
        )}
        {dish.mode === "cook-in" ? (
          <Text style={styles.dishName} maxFontSizeMultiplier={titleScale} numberOfLines={summary ? 3 : 2} adjustsFontSizeToFit={summary} minimumFontScale={0.85}>{dish.name}</Text>
        ) : (
          <>
            <View style={styles.restaurantRow}>
              <Ionicons name="restaurant" size={15} color={Colors.accent} />
              <Text style={styles.restaurantName} numberOfLines={1}>{dish.restaurant}</Text>
            </View>
            <Text style={styles.dishName} maxFontSizeMultiplier={titleScale} numberOfLines={2} adjustsFontSizeToFit={summary} minimumFontScale={0.85}>{dish.name}</Text>
            <SuggestedDishLabel dish={dish} photoShown={photoShown} />
          </>
        )}
        {!!description && !summary && (
          <Text style={styles.dishDesc} numberOfLines={2}>{description}</Text>
        )}
        <GroundedSource dish={dish} />
        {dish.mode === "cook-in" ? (
          level < 2 && (!summary || (!short && size.height >= 460)) && <View style={styles.recipeMeta}>
            {!!dish.cookTime && (
              <View style={styles.recipeMetaChip}>
                <Ionicons name="time-outline" size={tablet ? 16 : 12} color={Colors.accentGold} />
                <Text style={styles.recipeMetaText}>{dish.cookTime}</Text>
              </View>
            )}
            {!!dish.servings && (
              <View style={styles.recipeMetaChip}>
                <Ionicons name="people-outline" size={tablet ? 16 : 12} color={Colors.accentGold} />
                <Text style={styles.recipeMetaText}>{dish.servings} servings</Text>
              </View>
            )}
            {!!dish.difficulty && (
              <View style={styles.recipeMetaChip}>
                <Ionicons name="speedometer-outline" size={tablet ? 16 : 12} color={Colors.accentGold} />
                <Text style={styles.recipeMetaText}>{dish.difficulty}</Text>
              </View>
            )}
          </View>
        ) : (
          level < 2 && !!dish.address && dish.address !== dish.restaurant && (
            <View style={styles.addressRow}>
              <Ionicons name="location-outline" size={13} color="rgba(255,255,255,0.6)" />
              <Text style={styles.addressLine} numberOfLines={1}>{dish.address}</Text>
            </View>
          )
        )}
        {!summary && <View style={styles.metaRow}>
          <Text style={styles.metaText}>{dish.cuisine}</Text>
          {!!dish.price && <>
            <Text style={styles.metaDot}>·</Text>
            <Text style={[styles.metaText, styles.metaPrice]}>
              {dish.mode === "cook-in" ? `~${dish.price}/serving` : dish.price}
            </Text>
          </>}
          {!!dish.rating && dish.rating > 0 && (
            <>
              <Text style={styles.metaDot}>·</Text>
              <Ionicons name="star" size={13} color={Colors.accentGold} />
              <Text style={styles.metaText}>
                {dish.rating.toFixed(1)}
                {!!dish.ratingCount && ` (${dish.ratingCount.toLocaleString()})`}
              </Text>
            </>
          )}
        </View>}
        <PlacesAttribution dish={dish} photoShown={photoShown} />
      </View>
      {onViewDetails && (!dining || summary) && (
        <Pressable style={[styles.recipe, tablet && styles.tabletRecipe, count > 1 && styles.dishDetails]} accessibilityRole="button" disabled={recipeDisabled} onPress={() => onViewDetails(dish)}>
          <Text style={styles.recipeText}>{detailsLabel}</Text>
        </Pressable>
      )}
    </SwipeTextLimit>
  );

  return (
    <GestureDetector gesture={pan} touchAction="none" userSelect="none">
      <Animated.View
        testID={isTop ? "swipe-card" : undefined}
        onLayout={({ nativeEvent: { layout } }) => {
          setSize(previous => previous.width === layout.width && previous.height === layout.height
            ? previous : { width: layout.width, height: layout.height });
        }}
        pointerEvents={isTop ? "auto" : "none"}
        aria-hidden={!isTop}
        importantForAccessibility={isTop ? "auto" : "no-hide-descendants"}
        style={[styles.card, cardStyle]}
      >
        {count > 1 ? (
          <Pressable ref={surface} accessible={false} style={styles.face} onPress={flipDish}>
            {content}
          </Pressable>
        ) : (
          <View style={styles.face}>{content}</View>
        )}
        {count > 1 && isTop && onIndexChange && ([-1, 1] as const).map(delta => (
          <Pressable key={delta} accessibilityRole="button" accessibilityLabel={delta < 0 ? "Previous dish" : "Next dish"}
            accessibilityHint={`${dish.name}, ${index + 1} of ${count} at ${dish.restaurant}`}
            hitSlop={6} onPress={() => stepDish(delta)}
            style={[styles.dishArrow, tablet && styles.tabletArrow, delta < 0 ? styles.dishArrowLeft : styles.dishArrowRight, { top: arrowTop }]}>
            <Ionicons name={delta < 0 ? "chevron-back" : "chevron-forward"} size={tablet ? 28 : 22} color="#fff" />
          </Pressable>
        ))}
        {isTop && <Animated.View testID="swipe-vote-outline" pointerEvents="none" aria-hidden style={[styles.voteOutline, outlineStyle]} />}
      </Animated.View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  card: {
    position: "absolute",
    width: "100%",
    height: "100%",
    borderRadius: 24,
    backgroundColor: Colors.surface,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.4,
    shadowRadius: 16,
    elevation: 8,
  },
  face: { flex: 1, borderRadius: 24, overflow: "hidden" },
  voteOutline: { ...StyleSheet.absoluteFill, borderRadius: 24, borderWidth: 4 },
  recipe: {
    position: "absolute", top: 10, right: 10, borderRadius: 20, minHeight: 44,
    paddingHorizontal: 14, backgroundColor: "rgba(0,0,0,0.74)", justifyContent: "center",
  },
  dishDetails: { top: 21 },
  tabletContent: { padding: 28, gap: 10 },
  tabletRecipe: { top: 16, right: 16, minHeight: 52, paddingHorizontal: 18, borderRadius: 26 },
  tabletArrow: { width: 48, height: 48, borderRadius: 24 },
  tabletHint: { height: 48, left: 64, right: 64 },
  recipeText: { color: Colors.text, fontFamily: "Poppins_600SemiBold", fontSize: 13 },
  dishPager: {
    position: "absolute",
    top: 10,
    left: 12,
    right: 12,
    gap: 8,
    alignItems: "flex-start",
  },
  dishSegments: {
    flexDirection: "row",
    gap: 4,
    alignSelf: "stretch",
  },
  dishSegment: {
    flex: 1,
    height: 3,
    borderRadius: 2,
    backgroundColor: "rgba(255,255,255,0.35)",
  },
  dishSegmentActive: {
    backgroundColor: "#fff",
  },
  dishCountChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    backgroundColor: "rgba(0,0,0,0.55)",
  },
  dishCountText: {
    fontSize: 12,
    fontFamily: "Poppins_500Medium",
    color: "#fff",
  },
  dishArrow: {
    position: "absolute",
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0,0,0,0.45)",
  },
  dishArrowLeft: {
    left: 10,
  },
  dishArrowRight: {
    right: 10,
  },
  dishHintWrap: {
    position: "absolute",
    left: 52,
    right: 52,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
  },
  dishHint: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 16,
    backgroundColor: Colors.accent,
  },
  dishHintText: {
    fontSize: 13,
    fontFamily: "Poppins_600SemiBold",
    color: Colors.onAccent,
  },
  artGradient: { ...StyleSheet.absoluteFill, top: -84 },
  cardGradient: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: "75%",
  },
  likeStamp: {
    position: "absolute",
    top: 32,
    left: 24,
    borderWidth: 3,
    borderColor: Colors.green,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "rgba(0,0,0,0.4)",
    transform: [{ rotate: "-15deg" }],
  },
  passStamp: {
    position: "absolute",
    top: 32,
    right: 24,
    borderWidth: 3,
    borderColor: Colors.red,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "rgba(0,0,0,0.4)",
    transform: [{ rotate: "15deg" }],
  },
  stampText: {
    fontSize: 18,
    fontFamily: "Poppins_700Bold",
    letterSpacing: 2,
  },
  cardContent: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    padding: 20,
    gap: 6,
  },
  dishName: {
    fontSize: 28,
    fontFamily: "Poppins_700Bold",
    color: "#fff",
    lineHeight: 34,
  },
  restaurantName: {
    flexShrink: 1,
    fontSize: 17,
    fontFamily: "Poppins_600SemiBold",
    color: "#fff",
  },
  addressLine: {
    flexShrink: 1,
    fontSize: 12,
    fontFamily: "Poppins_400Regular",
    color: "rgba(255,255,255,0.6)",
  },
  restaurantRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  addressRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flexWrap: "wrap",
  },
  metaText: {
    fontSize: 13,
    fontFamily: "Poppins_500Medium",
    color: "rgba(255,255,255,0.85)",
  },
  metaPrice: {
    color: Colors.accentGold,
    fontFamily: "Poppins_600SemiBold",
  },
  metaDot: {
    fontSize: 13,
    color: "rgba(255,255,255,0.4)",
  },
  recipeMeta: {
    flexDirection: "row",
    gap: 6,
    flexWrap: "wrap",
  },
  recipeMetaChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "rgba(255,179,71,0.15)",
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  recipeMetaText: {
    fontSize: 11,
    fontFamily: "Poppins_500Medium",
    color: Colors.accentGold,
  },
  dishDesc: {
    fontSize: 14,
    fontFamily: "Poppins_400Regular",
    color: "rgba(255,255,255,0.8)",
    lineHeight: 20,
  },
});
