import React, { useEffect } from "react";
import { Platform } from "react-native";
import { Redirect, router, useLocalSearchParams } from "expo-router";
import { SwipeScreen } from "@/components/SwipeScreen";
import { setTabRoomCode } from "@/lib/tab-storage";
import { normalizeRoomCode } from "@/shared/room-code";

export default function RoomSwipe() {
  const { code } = useLocalSearchParams<{ code: string }>();
  const normalized = normalizeRoomCode(code);

  useEffect(() => {
    if (Platform.OS !== "web") return;
    if (!normalized) {
      router.replace("/");
      return;
    }
    if (setTabRoomCode(normalized)) {
      router.replace("/swipe");
    } else if (typeof window !== "undefined") {
      window.location.replace(`/swipe#${normalized}`);
    }
  }, [normalized]);

  if (Platform.OS === "web") return null;
  if (!normalized) return <Redirect href="/" />;
  return <SwipeScreen key={normalized} initialCode={normalized} />;
}
