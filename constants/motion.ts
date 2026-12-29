import { Easing } from "react-native-reanimated";

// The website's --ease-out curve: fast off the mark, long soft landing.
// Reanimated's Easing.bezier is a port of gre/bezier-easing.
export const EASE_OUT = Easing.bezier(0.2, 0.8, 0.2, 1);

// A press goes down firmly and springs back with one small overshoot.
export const PRESS_IN = { mass: 1, stiffness: 700, damping: 45 };
export const PRESS_OUT = { mass: 1, stiffness: 420, damping: 22 };

// A menu covers most of the screen, so it starts softer than EASE_OUT. This is
// close to the curve iOS uses for its own sheets.
export const SHEET_OPEN = { duration: 360, easing: Easing.bezier(0.32, 0.72, 0, 1) };
export const SHEET_CLOSE = { duration: 200, easing: Easing.bezier(0.4, 0, 1, 1) };

// Digits travel one short line. EASE_OUT covers half of that in 45 ms and
// reads as a jump, so ease in a little and let the tail settle.
export const ROLL = { duration: 420, easing: Easing.bezier(0.3, 0.2, 0.1, 1) };
