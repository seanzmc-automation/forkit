import { extractRoomCodeFromUrlPath } from "@/shared/room-code";

// Every link that opens the app passes through here. Custom-scheme links
// (forkit://join/CODE), legacy Universal/App Links (https://<host>/join/CODE),
// and fragment links (https://<host>/join#CODE, once native link filters claim
// /join) open the shared swipe deck.
export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  const room = extractRoomCodeFromUrlPath(path);
  return room ? `/swipe/${room}` : "/";
}
