import type { SampleReason } from "./food-data";

const EXAMPLE_NOTICE =
  "These are example places to try the app. They have no address, phone or directions.";

/**
 * Explains why a new search left the restaurants already on screen in place.
 * Returns nothing when the search worked, sample places were requested, or
 * there were no real restaurants to keep.
 */
export function keptPlacesNotice(
  previous: { mode: string; dishes: unknown[]; session?: { sample?: SampleReason } },
  found: SampleReason | undefined,
  wantedSamples: boolean
): string | undefined {
  if (!found || wantedSamples || previous.mode !== "dine-out" || !previous.dishes.length ||
      !previous.session || previous.session.sample) return;
  const why: Partial<Record<SampleReason, string>> = {
    busy: "Restaurant search is busy. Try again in a few minutes.",
    closed: "The places we found are closed at that meal time.",
    "no-menu": "We found places, but no dishes for that meal.",
    "no-restaurants": "No restaurants were found within that distance.",
    "no-location": "Your location was unavailable.",
  };
  return `${why[found] ?? "We couldn’t look up restaurants just now."} Your current places are still here.`;
}

/**
 * Formats the explanation shown when a Dine Out room uses sample restaurants.
 * Unknown or omitted reasons never ask for location permissions.
 */
export function sampleRoomNoticeText(reason?: SampleReason, isHost?: boolean): string {
  if (reason === "examples") return EXAMPLE_NOTICE;
  if (reason === "closed") {
    return `The nearby places we found are closed at this meal time. ${EXAMPLE_NOTICE} Try another meal or increase the distance.`;
  }
  if (reason === "no-menu") {
    return `We found places nearby, but no dishes for this meal. ${EXAMPLE_NOTICE} Try a different meal or distance.`;
  }
  if (reason === "busy") {
    return `Restaurant search is busy. Try again in a few minutes. ${EXAMPLE_NOTICE}`;
  }
  if (reason === "lookup-failed") {
    return `We couldn't look up restaurants just now. ${EXAMPLE_NOTICE} Try Dine Out again in a little while.`;
  }
  if (reason === "no-restaurants") {
    const why = isHost
      ? "No restaurants were found near you"
      : "No restaurants were found near the host";
    return `${why}. ${EXAMPLE_NOTICE} Try a larger distance in Dine Out for more places.`;
  }
  if (reason === "no-location") {
    const why = isHost
      ? "Your location was unavailable"
      : "The host’s location was unavailable";
    const action = isHost ? "Allow location in Dine Out to see places nearby." : "Ask the host to search again.";
    return `${why}. ${EXAMPLE_NOTICE} ${action}`;
  }
  return `This room couldn't find real restaurants nearby. ${EXAMPLE_NOTICE} Try Dine Out again in a little while.`;
}
