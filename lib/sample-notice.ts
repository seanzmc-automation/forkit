import type { SampleReason } from "./food-data";

const EXAMPLE_NOTICE =
  "These are example places to try the app. They have no address, phone or directions.";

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
