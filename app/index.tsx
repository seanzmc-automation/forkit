import { matchRoute } from "@/lib/match-route";
import React, { useEffect, useState } from "react";
import { Platform } from "react-native";
import { Redirect, router, useLocalSearchParams } from "expo-router";
import { SwipeScreen } from "@/components/SwipeScreen";
import { takeLaunchMatch } from "@/lib/push";
import { getTabHostedRoomCode, setTabRoomCode } from "@/lib/tab-storage";
import { normalizeRoomCode } from "@/shared/room-code";

export default function Home() {
  const { join, room } = useLocalSearchParams<{ join?: string; room?: string }>();
  const joinCode = normalizeRoomCode(join);
  const legacyWebRoom = Platform.OS === "web" && room !== "1" ? normalizeRoomCode(room) : undefined;
  // On the host's first invite the live screen stays mounted. A refresh of
  // /?room=1 recovers only the hosted room from its dedicated tab-storage key,
  // leaving /swipe's joined-room key untouched.
  const [hostedRecovery, setHostedRecovery] = useState(() =>
    Platform.OS === "web" && room === "1" ? getTabHostedRoomCode() : undefined
  );
  const [clearStaleParams] = useState(() =>
    Platform.OS === "web" &&
    ((room === "1" && !getTabHostedRoomCode()) ||
      (room !== undefined && room !== "1" && !normalizeRoomCode(room)) ||
      (join !== undefined && !normalizeRoomCode(join)))
  );
  const webJoinRedirect = Platform.OS === "web" ? (joinCode ?? legacyWebRoom) : undefined;

  useEffect(() => {
    if (Platform.OS === "web") {
      if (webJoinRedirect) {
        if (setTabRoomCode(webJoinRedirect)) {
          router.replace("/swipe");
        } else if (typeof window !== "undefined") {
          window.location.replace(`/swipe#${webJoinRedirect}`);
        }
      } else if (clearStaleParams) {
        router.setParams({ join: undefined, room: undefined });
      }
      return;
    }
    if (joinCode) return;
    takeLaunchMatch().then(match => {
      if (match) router.replace(matchRoute(match));
    });
  }, [clearStaleParams, joinCode, webJoinRedirect]);

  if (Platform.OS === "web") {
    if (webJoinRedirect) return null;
    if (hostedRecovery) {
      return (
        <SwipeScreen
          key={hostedRecovery}
          initialCode={hostedRecovery}
          hosted
          onLeaveHosted={() => {
            setHostedRecovery(undefined);
            router.replace("/");
          }}
        />
      );
    }
    return <SwipeScreen />;
  }
  return joinCode
    ? <Redirect href={{ pathname: "/swipe/[code]", params: { code: joinCode } }} />
    : <SwipeScreen />;
}
