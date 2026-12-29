import React, { useEffect, useRef, useState } from "react";
import {
  View,
  Linking,
  StyleSheet,
  Platform,
  Pressable,
  ScrollView,
  useWindowDimensions,
} from "react-native";
import { Text, useTabletLayout } from "@/components/Reading";
import { releaseResult, resolveMatchRecoveryCode, resultFor } from "@/lib/match-route";
import { Redirect, router, useLocalSearchParams } from "expo-router";
import { useSafeAreaFrame, useSafeAreaInsets } from "react-native-safe-area-context";
import * as Haptics from "expo-haptics";
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  withDelay,
  withTiming,
  withSequence,
  withRepeat,
  FadeIn,
  FadeInDown,
} from "react-native-reanimated";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useDishImage } from "@/components/DishImage";
import Colors from "@/constants/colors";
import { EASE_OUT } from "@/constants/motion";
import { LinearGradient } from "expo-linear-gradient";
import type { Dish, Meal } from "@/lib/food-data";
import { PlacesAttribution } from "@/components/PlacesAttribution";
import { SuggestedDishLabel } from "@/components/SuggestedDishLabel";
import { GroundedSource } from "@/components/GroundedSource";
import { MatchActions } from "@/components/MatchActions";
import { PressScale } from "@/components/PressScale";
import { RecipeDetails } from "@/components/RecipeDetails";
import { RecipeSafety } from "@/components/RecipeSafety";
import { clearRoomIdentity } from "@/lib/member-id";
import { queuePendingLeave } from "@/lib/pending-leaves";
import { forgetSwipes } from "@/lib/swipe-review";
import { recipeFor } from "@/lib/recipes";
import { SampleRoomNotice } from "@/components/SampleRoomNotice";
import { SwipeReview } from "@/components/SwipeReview";
import { ConfettiCannons } from "@/components/ConfettiCannons";
import { markMatchShown } from "@/lib/push";
import { useReviewPrompt } from "@/lib/store-review";
import { getApiUrl } from "@/lib/query-client";
import { forgetTabRoom, setTabRoomCode } from "@/lib/tab-storage";
import { normalizeRoomCode } from "@/shared/room-code";

// Each block rises into place just after the one above it.
const rise = (delay: number) => FadeInDown.delay(delay).duration(480).easing(EASE_OUT);

const MEAL_DECIDED: Record<Meal, string> = {
  breakfast: "Breakfast is decided!",
  lunch: "Lunch is decided!",
  dinner: "Dinner is decided!",
};

export default function MatchScreen() {
  const { code } = useLocalSearchParams<{ code?: string }>();
  const paramCode = normalizeRoomCode(code);
  return <RoomResult key={paramCode ?? "match"} paramCode={paramCode} />;
}

function RoomResult({ paramCode }: { paramCode?: string }) {
  const [result] = useState(() => resultFor(paramCode));
  const [recoveryCode] = useState(() =>
    resolveMatchRecoveryCode(paramCode, Platform.OS === "web")
  );
  useEffect(() => releaseResult(result), [result]);
  useEffect(() => {
    if (Platform.OS !== "web" || result || !recoveryCode) return;
    if (setTabRoomCode(recoveryCode)) {
      router.replace("/swipe");
    } else if (typeof window !== "undefined") {
      window.location.replace(`/swipe#${recoveryCode}`);
    }
  }, [recoveryCode, result]);
  if (!result && recoveryCode) {
    if (Platform.OS === "web") return null;
    return <Redirect href={{ pathname: "/swipe/[code]", params: { code: recoveryCode } }} />;
  }
  return <ResultScreen result={result} />;
}

function ResultScreen({ result }: { result: ReturnType<typeof resultFor> }) {
  const { code, meal, sample, dish: initialDish, swipes = [] } = result ?? {};
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useReviewPrompt(code);
  useEffect(() => { if (code) markMatchShown(code); }, [code]);
  const insets = useSafeAreaInsets();
  const { width, height } = useSafeAreaFrame();
  const { fontScale } = useWindowDimensions();
  const tablet = useTabletLayout();
  const columns = tablet && Math.min(width, 960) / fontScale >= 680;
  const heroMaxHeight = Math.min(280, (height - insets.top - insets.bottom) * 0.4);

  const placeId = initialDish?.placeReference ? initialDish.placeId : undefined;
  const [roomMatch, setRoomMatch] = useState<{ code: string; dish: Dish } | null>(null);
  useEffect(() => {
    if (!placeId || !code || !normalizeRoomCode(code)) return;
    const controller = new AbortController();
    fetch(new URL("api/sessions/lookup", getApiUrl()).href, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code }),
      cache: "no-store",
      signal: controller.signal,
    })
      .then((response) => response.ok ? response.json() : null)
      .then((room) => {
        if (!controller.signal.aborted && room?.matchedDish?.placeId === placeId) {
          setRoomMatch({ code, dish: room.matchedDish });
        }
      })
      .catch(() => {}); // The saved place ID still opens the right restaurant.
    return () => controller.abort();
  }, [code, placeId]);
  const dish = roomMatch && roomMatch.code === code && roomMatch.dish.placeId === placeId
    ? roomMatch.dish : initialDish ?? null;
  const { image, photoShown, description } = useDishImage(dish, true);
  const hasRecipe = !!dish && !!recipeFor(dish);
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const recipeY = useRef(0);

  const heroScale = useSharedValue(0.72);
  const heroOpacity = useSharedValue(0);
  const pulseScale = useSharedValue(1);

  const heroStyle = useAnimatedStyle(() => ({
    transform: [{ scale: heroScale.value }],
    opacity: heroOpacity.value,
  }));

  const pulseStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pulseScale.value }],
  }));

  useEffect(() => {
    if (Platform.OS !== "web") void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    heroScale.set(withDelay(160, withSpring(1, { mass: 1, stiffness: 190, damping: 17 })));
    heroOpacity.set(withDelay(160, withTiming(1, { duration: 220, easing: EASE_OUT })));
    // Once the photo has landed, four beats (about 7 s), then the photo settles at rest.
    pulseScale.set(withDelay(900, withRepeat(
      withSequence(
        withTiming(1.03, { duration: 800 }),
        withTiming(1, { duration: 800 })
      ),
      4
    )));
  }, [heroOpacity, heroScale, pulseScale]);

  return (
    <LinearGradient colors={["#0F0F0F", "#1A0800", "#0F0F0F"]} style={styles.container}>
      <ScrollView
        ref={scrollRef}
        style={{ marginTop: insets.top, marginLeft: insets.left, marginRight: insets.right }}
        contentContainerStyle={[
          styles.content,
          tablet && styles.tabletContent,
          {
            paddingTop: Platform.OS === "web" ? 67 : 24,
            paddingBottom: insets.bottom + (Platform.OS === "web" ? 34 : 32),
          },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {dish && <Animated.View entering={rise(60)} style={styles.matchHeader}>
          <View style={styles.matchBadge}>
            <Ionicons name="flame" size={16} color={Colors.accent} />
            <Text maxFontSizeMultiplier={1.8} style={styles.matchBadgeText}>{"IT'S A MATCH"}</Text>
            <Ionicons name="flame" size={16} color={Colors.accent} />
          </View>
          <Text maxFontSizeMultiplier={2} style={styles.matchTitle}>
            {dish.mode === "cook-in" ? "Tonight's recipe!" : MEAL_DECIDED[meal ?? "dinner"] ?? MEAL_DECIDED.dinner}
          </Text>
          <Text style={styles.matchSubtitle}>
            {/* Dine-out matches on the restaurant; the dish shown is its most-liked one. */}
            {dish.mode === "cook-in" ? "Your group swiped right on this one" : "Your group swiped right on this restaurant"}
          </Text>
        </Animated.View>}

        {dish && (
          <View style={columns ? styles.columns : styles.stack}>
            <Animated.View style={[styles.dishHero, columns && styles.tabletImage, heroStyle]}>
              {/* Full width: the hero centers its child, so without this the
                  image's width: "100%" resolves against a zero-width wrapper. */}
              <Animated.View style={[styles.pulseWrap, pulseStyle]}>
                <View style={[styles.imageContainer, { maxHeight: heroMaxHeight }, tablet && !columns && styles.wideImage]}>
                  {image}
                  <LinearGradient
                    colors={["transparent", "rgba(0,0,0,0.6)"]}
                    style={styles.imageGradient}
                  />
                  <View style={styles.heartBadge}>
                    <Ionicons name="heart" size={20} color={Colors.onAccent} />
                  </View>
                  {/* On the photo so it shows on every screen size: the recipe
                      itself starts below the fold. */}
                  {hasRecipe && (
                    <Pressable
                      onPress={() => {
                        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                        scrollRef.current?.scrollTo({ y: recipeY.current - 16, animated: true });
                      }}
                      accessibilityRole="button"
                      style={({ pressed }) => [styles.recipeBtn, { opacity: pressed ? 0.85 : 1 }]}
                    >
                      <Text maxFontSizeMultiplier={2} style={styles.recipeBtnText}>See the recipe</Text>
                      <Ionicons name="arrow-down" size={18} color={Colors.onAccent} />
                    </Pressable>
                  )}
                </View>
              </Animated.View>
            </Animated.View>
            <Animated.View entering={rise(260)} style={[styles.dishInfo, columns && styles.tabletInfo]}>
              {dish.mode === "cook-in" ? (
                <>
                  <Text maxFontSizeMultiplier={2.25} style={styles.dishName}>{dish.name}</Text>
                  <Text style={styles.cuisineText}>{dish.cuisine}</Text>
                  <View style={styles.recipeMetaRow}>
                    {!!dish.cookTime && (
                      <View style={styles.recipeMetaTag}>
                        <Ionicons name="time-outline" size={14} color={Colors.accentGold} />
                        <Text style={styles.recipeMetaTagText}>{dish.cookTime}</Text>
                      </View>
                    )}
                    {!!dish.servings && (
                      <View style={styles.recipeMetaTag}>
                        <Ionicons name="people-outline" size={14} color={Colors.accentGold} />
                        <Text style={styles.recipeMetaTagText}>{dish.servings} servings</Text>
                      </View>
                    )}
                    {!!dish.difficulty && (
                      <View style={styles.recipeMetaTag}>
                        <Ionicons name="speedometer-outline" size={14} color={Colors.accentGold} />
                        <Text style={styles.recipeMetaTagText}>{dish.difficulty}</Text>
                      </View>
                    )}
                  </View>
                  {!!description && <Text style={styles.dishDesc}>{description}</Text>}
                  {!!dish.price && <View style={styles.priceCard}>
                    <Ionicons name="pricetag" size={16} color={Colors.accentGold} />
                    <Text style={styles.priceText}>~{dish.price}/serving</Text>
                  </View>}
                </>
              ) : dish.placeReference ? (
                <Text style={styles.dishDesc}>{description}</Text>
              ) : (
                <>
                  {/* The place wins even if people liked different dishes. */}
                  <View style={styles.restaurantRow}>
                    <View style={styles.restaurantIcon}>
                      <Ionicons name="restaurant" size={16} color={Colors.accent} />
                    </View>
                    <Text maxFontSizeMultiplier={1.6} style={styles.restaurantName}>{dish.restaurant}</Text>
                  </View>
                  <Text style={styles.likedDish}>{dish.name}</Text>
                  <SuggestedDishLabel dish={dish} photoShown={photoShown} />
                  {!!description && <Text style={styles.dishDesc}>{description}</Text>}
                  <GroundedSource dish={dish} />
                  {!!dish.address && (
                    <View style={styles.addressRow}>
                      <Ionicons name="location-outline" size={14} color={Colors.textSecondary} />
                      <Text style={styles.addressText}>{dish.address}</Text>
                    </View>
                  )}
                  <View style={styles.metaRow}>
                    <Text style={styles.cuisineText}>{dish.cuisine}</Text>
                    <Text style={styles.metaDot}>·</Text>
                    <Text style={styles.metaPrice}>{dish.price}</Text>
                    {!!dish.rating && dish.rating > 0 && (
                      <>
                        <Text style={styles.metaDot}>·</Text>
                        <Ionicons name="star" size={14} color={Colors.accentGold} />
                        <Text style={styles.cuisineText}>
                          {dish.rating.toFixed(1)}
                          {!!dish.ratingCount && ` (${dish.ratingCount.toLocaleString()})`}
                        </Text>
                      </>
                    )}
                  </View>
                </>
              )}
              <PlacesAttribution dish={dish} photoShown={photoShown} />
            </Animated.View>
          </View>
        )}

        {dish && (
          <Animated.View
            entering={rise(340)}
            onLayout={(e) => {
              recipeY.current = e.nativeEvent.layout.y;
            }}
          >
            {dish.mode === "cook-in" ? (
              <RecipeDetails dish={dish} />
            ) : dish.mode === "dine-out" && !dish.placeId ? (
              <SampleRoomNotice reason={sample} />
            ) : (
              <MatchActions dish={dish} />
            )}
          </Animated.View>
        )}

        {code && dish && <RecipeSafety code={code} dishes={[dish, ...swipes.map(s => s.dish)]}
          onBlock={identity => {
            void queuePendingLeave({ code, ...identity });
            if (!mounted.current) return;
            clearRoomIdentity(code);
            forgetTabRoom(code);
            forgetSwipes(code);
            router.dismissTo("/");
          }} />}

        {swipes.length > 0 && (
          <Animated.View entering={rise(400)}>
            <SwipeReview swipes={swipes} heading="Your swipes" />
          </Animated.View>
        )}

        {!dish && (
          <Animated.View entering={FadeIn.delay(300)} style={styles.noDish}>
            <Ionicons name="restaurant" size={56} color={Colors.accent} />
            <Text accessibilityRole="header" style={styles.noDishText}>This page can’t show your match</Text>
            <Text style={styles.matchSubtitle}>
              Open your invite link again to see what your group picked. Rooms close after a while.
            </Text>
          </Animated.View>
        )}

        <Animated.View entering={rise(460)} style={styles.actions}>
          <PressScale
            accessibilityRole="button"
            accessibilityLabel="Back to Home"
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
              router.dismissTo("/");
            }}
            pressedScale={0.97}
            style={styles.primaryBtn}
          >
            <LinearGradient
              colors={[Colors.accent, Colors.accentDeep]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={styles.primaryBtnGradient}
            >
              <Ionicons name="home" size={20} color={Colors.onAccent} />
              <Text style={styles.primaryBtnText}>Back to Home</Text>
            </LinearGradient>
          </PressScale>

          {Platform.OS === "web" && (
            <Pressable accessibilityRole="link" accessibilityLabel="Get ForkIt"
              onPress={() => void Linking.openURL(new URL("/get", getApiUrl()).href)}
              style={({ pressed }) => [styles.secondaryBtn, pressed && { opacity: 0.7 }]}>
              <Ionicons name="download-outline" size={20} color={Colors.textSecondary} />
              <Text style={styles.secondaryBtnText}>Get ForkIt</Text>
            </Pressable>
          )}
        </Animated.View>
      </ScrollView>
      {dish && <ConfettiCannons />}
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: {
    flexGrow: 1,
    paddingHorizontal: 24,
    gap: 24,
  },
  tabletContent: { width: "100%", maxWidth: 960, alignSelf: "center" },
  columns: { flexDirection: "row", alignItems: "center", gap: 28 },
  stack: { gap: 24 },
  tabletImage: { width: "43%" },
  wideImage: { aspectRatio: 2.2 },
  tabletInfo: { flex: 1 },
  matchHeader: {
    alignItems: "center",
    gap: 8,
  },
  matchBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "rgba(255,107,53,0.12)",
    borderWidth: 1,
    borderColor: "rgba(255,107,53,0.3)",
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  matchBadgeText: {
    fontSize: 12,
    fontFamily: "Poppins_700Bold",
    color: Colors.accent,
    letterSpacing: 2,
  },
  matchTitle: {
    fontSize: 34,
    fontFamily: "Poppins_700Bold",
    color: Colors.text,
    textAlign: "center",
  },
  matchSubtitle: {
    fontSize: 15,
    fontFamily: "Poppins_400Regular",
    color: Colors.textSecondary,
    textAlign: "center",
  },
  dishHero: {
    alignItems: "center",
  },
  pulseWrap: {
    width: "100%",
    alignItems: "center",
  },
  imageContainer: {
    width: "100%",
    aspectRatio: 4 / 3,
    borderRadius: 24,
    overflow: "hidden",
    position: "relative",
  },
  imageGradient: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: "40%",
  },
  heartBadge: {
    position: "absolute",
    top: 16,
    right: 16,
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: Colors.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  dishInfo: {
    gap: 10,
  },
  cuisineText: {
    fontSize: 14,
    fontFamily: "Poppins_500Medium",
    color: Colors.textSecondary,
  },
  dishName: {
    fontSize: 30,
    fontFamily: "Poppins_700Bold",
    color: Colors.text,
    lineHeight: 36,
  },
  restaurantRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  restaurantIcon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: "rgba(255,107,53,0.12)",
    alignItems: "center",
    justifyContent: "center",
  },
  restaurantName: {
    flex: 1,
    fontSize: 26,
    fontFamily: "Poppins_700Bold",
    color: Colors.text,
  },
  likedDish: {
    fontSize: 20,
    fontFamily: "Poppins_600SemiBold",
    color: Colors.text,
  },
  addressRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  addressText: {
    fontSize: 13,
    fontFamily: "Poppins_400Regular",
    color: Colors.textSecondary,
    flex: 1,
  },
  dishDesc: {
    fontSize: 14,
    fontFamily: "Poppins_400Regular",
    color: Colors.textSecondary,
    lineHeight: 22,
  },
  recipeMetaRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  recipeMetaTag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "rgba(255,179,71,0.12)",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  recipeMetaTagText: {
    fontSize: 14,
    fontFamily: "Poppins_500Medium",
    color: Colors.accentGold,
  },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 6,
  },
  metaDot: {
    fontSize: 14,
    color: Colors.disabled,
  },
  metaPrice: {
    fontSize: 14,
    fontFamily: "Poppins_600SemiBold",
    color: Colors.accentGold,
  },
  priceCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: Colors.surface,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 10,
    alignSelf: "flex-start",
    borderWidth: 1,
    borderColor: Colors.border,
  },
  recipeBtn: {
    position: "absolute",
    left: 16,
    bottom: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: Colors.accent,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  recipeBtnText: {
    fontSize: 16,
    fontFamily: "Poppins_600SemiBold",
    color: Colors.onAccent,
  },
  priceText: {
    fontSize: 20,
    fontFamily: "Poppins_700Bold",
    color: Colors.accentGold,
  },
  noDish: {
    alignItems: "center",
    gap: 16,
    paddingVertical: 40,
  },
  noDishText: {
    fontSize: 20,
    fontFamily: "Poppins_600SemiBold",
    color: Colors.text,
    textAlign: "center",
  },
  actions: {
    gap: 12,
  },
  primaryBtn: {
    borderRadius: 16,
    overflow: "hidden",
  },
  primaryBtnGradient: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    paddingVertical: 18,
  },
  primaryBtnText: {
    fontSize: 17,
    fontFamily: "Poppins_600SemiBold",
    color: Colors.onAccent,
  },
  secondaryBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 14,
  },
  secondaryBtnText: {
    fontSize: 15,
    fontFamily: "Poppins_500Medium",
    color: Colors.textSecondary,
  },
});
