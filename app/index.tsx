import { matchRoute } from "@/lib/match-route";
import React, { useEffect, useState } from "react";
import { Platform } from "react-native";
import { Redirect, router, useLocalSearchParams } from "expo-router";
import { SwipeScreen } from "@/components/SwipeScreen";
import { takeLaunchMatch } from "@/lib/push";

export default function Home() {
  const { join, room } = useLocalSearchParams<{ join?: string; room?: string }>();
  // On the host's first invite the live screen stays mounted. A refresh
  // recovers the shared room via the same route a guest uses.
  const [rejoin] = useState(() => Platform.OS === "web" && room && /^[A-Z0-9]{4,8}$/i.test(room) ? room : undefined);
  const code = join || rejoin;
  useEffect(() => {
    if (code) return;
    takeLaunchMatch().then(match => {
      if (match) router.replace(matchRoute(match));
    });
  }, [code]);
  return code ? <Redirect href={{ pathname: "/swipe/[code]", params: { code: code.toUpperCase() } }} /> : <SwipeScreen />;
}
