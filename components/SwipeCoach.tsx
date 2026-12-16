import React, { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Text } from "@/components/Reading";
import AsyncStorage from "@react-native-async-storage/async-storage";
import Ionicons from "@expo/vector-icons/Ionicons";
import Svg, { Path } from "react-native-svg";
import Animated, { FadeIn, FadeOut } from "react-native-reanimated";
import Colors from "@/constants/colors";
import { useLaunchSplashLifted } from "./LaunchSplash";

const cues = {
  cook: "Swipe on recipes",
  dine: "Find nearby restaurants",
  back: "Back to recipes",
  undo: "Tap the arrow to undo",
};
export type SwipeCue = keyof typeof cues;

// Brief hints live above the actual deck. None intercept gestures, open a
// room or send a vote. The question mark opens the separate practice deck.
export function SwipeCoach({ cue }: { cue: SwipeCue }) {
  const lifted = useLaunchSplashLifted();
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!lifted) return;
    let active = true;
    const key = "swipeTip:" + cue;
    let timer: ReturnType<typeof setTimeout>;
    AsyncStorage.getItem(key).then(seen => {
      if (!active || seen) return;
      setVisible(true);
      void AsyncStorage.setItem(key, "1").catch(() => {});
      timer = setTimeout(() => setVisible(false), 2400);
    }).catch(() => {});
    return () => { active = false; clearTimeout(timer); };
  }, [cue, lifted]);
  if (!visible) return null;
  return (
    <Animated.View pointerEvents="none" entering={FadeIn.duration(150)} exiting={FadeOut.duration(200)}
      style={[s.wrap, cue === "undo" && s.undo]}>
      <View style={s.pill}>
        {cue === "dine" || cue === "undo"
          ? <Ionicons name={cue === "dine" ? "location-outline" : "arrow-undo"} size={23} color={Colors.accent} />
          : <Svg width={24} height={24} viewBox="0 0 24 24" fill="none">
              <Path stroke={Colors.accent} strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8}
                d="M4 11h16v4a6 6 0 0 1-6 6h-4a6 6 0 0 1-6-6zM1 12h3m16 0h3M7 8c2-2-2-3 0-5m5 5c2-2-2-3 0-6m5 6c2-2-2-3 0-5" />
            </Svg>}
        <Text accessibilityLiveRegion="polite" style={s.text}>{cues[cue]}</Text>
      </View>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  wrap: { position: "absolute", top: "16%", alignSelf: "center", maxWidth: "96%", zIndex: 9, elevation: 10 },
  undo: { top: "auto", bottom: 10 },
  pill: { flexDirection: "row", alignItems: "center", paddingHorizontal: 15, paddingVertical: 10,
    gap: 7, borderRadius: 28, backgroundColor: "rgba(15,15,15,0.93)", borderWidth: 1, borderColor: Colors.border },
  text: { flexShrink: 1, color: Colors.text, fontFamily: "Poppins_600SemiBold", fontSize: 17, textAlign: "center" },
});
