import { Platform, Share } from "react-native";
import { buildJoinLink } from "../shared/invite-url";
import { getApiUrl } from "./query-client";

export function joinLink(code: string, inviteOrigin?: string): string {
  return buildJoinLink(code, getApiUrl(), inviteOrigin ?? process.env.EXPO_PUBLIC_INVITE_ORIGIN);
}

export async function shareSessionCode(code: string, inviteOrigin?: string): Promise<string> {
  const url = joinLink(code, inviteOrigin);
  try {
    if (Platform.OS === "web") {
      if (navigator.share) {
        await navigator.share({ title: "Swipe with me on ForkIt", url });
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(url);
        return "Invite link copied.";
      } else return "Share the room code with your friend.";
    } else {
      await Share.share({
        title: "Swipe with me on ForkIt",
        // Keep the link last. Messages shows its picture only when no text follows it.
        message: `Swipe with me on ForkIt! In the app, tap Friends, then Join with a code: ${code.toUpperCase()}\n${url}`,
      });
    }
    return "";
  } catch (e) {
    return e instanceof Error && e.name === "AbortError" ? "" : "You can share the room code above.";
  }
}
