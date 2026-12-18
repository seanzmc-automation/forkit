import { matchRoute } from "@/lib/match-route";
import { Stack, router } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import React, { useEffect, useState } from "react";
import { AppState, Platform } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { LaunchSplash } from "@/components/LaunchSplash";
import { useFonts } from "@expo-google-fonts/poppins/useFonts";
import { Poppins_400Regular } from "@expo-google-fonts/poppins/400Regular";
import { Poppins_500Medium } from "@expo-google-fonts/poppins/500Medium";
import { Poppins_600SemiBold } from "@expo-google-fonts/poppins/600SemiBold";
import { Poppins_700Bold } from "@expo-google-fonts/poppins/700Bold";
import { StatusBar } from "expo-status-bar";
import {
  flushPendingLeaves,
  hydratePendingLeaves,
  pausePendingLeaveRetries,
  resumePendingLeaveRetries,
} from "@/lib/pending-leaves";
import { onMatchTapped } from "@/lib/push";
import { warmSounds } from "@/lib/sounds";
import Colors from "@/constants/colors";

SplashScreen.preventAutoHideAsync().catch(() => {});

// Expo Router supplies zero insets and a zero frame on web. Measure Safari's
// viewport so controls stay clear of the Duo's camera and system buttons.
const WebSafeArea = Platform.OS === "web" ? SafeAreaProvider : React.Fragment;

function RootLayoutNav() {
  useEffect(warmSounds, []);
  useEffect(() => {
    void hydratePendingLeaves();
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") resumePendingLeaveRetries();
      else pausePendingLeaveRetries();
    });
    const webWindow = Platform.OS === "web" && typeof window !== "undefined" ? window : null;
    const onOnline = () => {
      void flushPendingLeaves({ resetBackoff: true });
    };
    webWindow?.addEventListener("online", onOnline);
    return () => {
      sub.remove();
      webWindow?.removeEventListener("online", onOnline);
      pausePendingLeaveRetries();
    };
  }, []);
  // A match notification tapped while the app is open or backgrounded. The
  // one that cold-starts the app is picked up by the start screen instead.
  useEffect(
    () =>
      onMatchTapped(match => router.push(matchRoute(match))),
    []
  );

  return (
    <Stack screenOptions={{ headerShown: false, animation: "slide_from_right", contentStyle: { backgroundColor: Colors.background } }}>
      <Stack.Screen name="index" options={{ gestureEnabled: false }} />
      <Stack.Screen name="home" />
      <Stack.Screen name="session/[code]" />
      {/* Card swipes are horizontal pans; the stack's back gesture (full-screen
          on iOS 26+) would otherwise steal a right swipe and leave the game. */}
      <Stack.Screen name="swipe/index" options={{ gestureEnabled: false }} />
      <Stack.Screen name="swipe/[code]" options={{ gestureEnabled: false }} />
      <Stack.Screen name="match" />
    </Stack>
  );
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    Poppins_400Regular,
    Poppins_500Medium,
    Poppins_600SemiBold,
    Poppins_700Bold,
  });

  // LaunchSplash takes over the native background while the first route mounts.
  const [splashDone, setSplashDone] = useState(false);

  // Render on fontError with fallback typography so ErrorBoundary and
  // LaunchSplash still mount and release the native splash screen.
  if (!fontsLoaded && !fontError) return null;

  return (
    <ErrorBoundary onError={SplashScreen.hide}>
      <GestureHandlerRootView style={{ flex: 1, backgroundColor: Colors.background }}>
        <WebSafeArea>
          <StatusBar style="light" />
          <RootLayoutNav />
          {!splashDone && <LaunchSplash onDone={() => setSplashDone(true)} />}
        </WebSafeArea>
      </GestureHandlerRootView>
    </ErrorBoundary>
  );
}
