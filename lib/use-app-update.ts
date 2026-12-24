import { useEffect, useState } from "react";
import { Linking, Platform } from "react-native";
import Constants from "expo-constants";
import { parseUpdateNotice, type UpdateNotice } from "@/shared/app-version";
import { apiRequest, getApiUrl } from "./query-client";

const FALLBACK_GET_URL = "https://forkit.seanzmc.com/get";

export function openAppUpdate(): void {
  let target = FALLBACK_GET_URL;
  try {
    target = new URL("/get", getApiUrl()).href;
  } catch {
    // Keep the public store-redirect URL if EXPO_PUBLIC_DOMAIN is unavailable.
  }
  Linking.openURL(target).catch(() => {});
}

// Soft, read-only check against our existing /api/health endpoint. Sends zero
// device or user data, stays silent offline, and never blocks swiping.
export function useAppUpdate(enabled = true) {
  const [notice, setNotice] = useState<UpdateNotice | null>(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    // Browser guests always run the latest bundle served by the API.
    if (!enabled || Platform.OS === "web") return;
    const installed = Constants.expoConfig?.version;
    if (!installed) return;
    let active = true;
    void apiRequest<unknown>("GET", "/api/health", undefined, 5_000)
      .then((health) => {
        if (!active) return;
        const next = parseUpdateNotice(health, installed);
        if (next) setNotice(next);
      })
      .catch(() => {
        // Offline or unreachable server: never surface update check errors.
      });
    return () => {
      active = false;
    };
  }, [enabled]);

  return {
    update: dismissed ? null : notice,
    dismiss: () => setDismissed(true),
    openUpdate: openAppUpdate,
  };
}
