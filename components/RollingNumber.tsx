import React, { useEffect, useRef, useState } from "react";
import { StyleSheet, View, type TextProps } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { Text } from "@/components/Reading";
import { ROLL } from "@/constants/motion";
import { placedDigits, turnTo } from "@/lib/digit-wheel";

// The extra 0 at the end lets 9 roll on to 0 without a jump.
const WHEEL = "0\n1\n2\n3\n4\n5\n6\n7\n8\n9\n0";
const ROWS = 11;

type Props = Pick<TextProps, "style" | "maxFontSizeMultiplier"> & { value: number };

// A counter whose digits roll up or down to the new value, after NumberFlow.
// Screen readers skip the wheels, so label the row or button around it.
export function RollingNumber({ value, ...text }: Props) {
  const [shown, setShown] = useState({ value, up: true });
  if (shown.value !== value) setShown({ value, up: value > shown.value });
  return (
    <View style={s.row} aria-hidden importantForAccessibility="no-hide-descendants">
      {placedDigits(value).map(({ place, digit }) => (
        <Digit key={place} digit={digit} up={shown.up} {...text} />
      ))}
    </View>
  );
}

function Digit({ digit, up, style, maxFontSizeMultiplier }: Omit<Props, "value"> & { digit: number; up: boolean }) {
  const target = useRef(digit);
  const position = useSharedValue(digit);
  useEffect(() => {
    const next = turnTo(target.current, digit, up);
    if (next === target.current) return;
    target.current = next;
    // Retargets from wherever the wheel is, so quick votes stay smooth.
    position.set(withTiming(next, ROLL));
  }, [digit, up, position]);
  // A share of the wheel's own height, so any text size works unmeasured.
  const wheel = useAnimatedStyle(() => ({
    transform: [{ translateY: `${-(((position.get() % 10) + 10) % 10) / ROWS * 100}%` }],
  }));
  const text = { style: [style, s.digit], maxFontSizeMultiplier };
  return (
    <View style={s.slot}>
      {/* Holds the digit's own size for the wheel behind it. */}
      <Text {...text} style={[text.style, s.hidden]}>{digit}</Text>
      <Animated.View style={[s.wheel, wheel]}>
        <Text {...text}>{WHEEL}</Text>
      </Animated.View>
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: "row" },
  // Clips above and below only: a wide digit can roll out of a narrow 1.
  slot: { overflow: "hidden", paddingHorizontal: 6, marginHorizontal: -6 },
  wheel: { position: "absolute", top: 0, left: 0, right: 0 },
  hidden: { opacity: 0 },
  // Android's extra font padding would make the first and last rows taller.
  digit: { textAlign: "center", includeFontPadding: false },
});
