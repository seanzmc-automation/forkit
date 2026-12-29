import React from "react";
import { Pressable, type PressableProps, type StyleProp, type View, type ViewStyle } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";
import { PRESS_IN, PRESS_OUT } from "@/constants/motion";

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export type PressScaleProps = Omit<PressableProps, "style"> & {
  ref?: React.Ref<React.ComponentRef<typeof View>>;
  style?: StyleProp<ViewStyle>;
  // Wide buttons need less, since the same scale moves their edges further.
  pressedScale?: number;
};

// A button that gives under the finger and springs back. The press never
// waits for the animation. Reduce Motion jumps between the two sizes.
export function PressScale({ style, pressedScale = 0.94, onPressIn, onPressOut, ...props }: PressScaleProps) {
  const scale = useSharedValue(1);
  const press = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));
  return (
    <AnimatedPressable
      {...props}
      onPressIn={event => {
        scale.set(withSpring(pressedScale, PRESS_IN));
        onPressIn?.(event);
      }}
      onPressOut={event => {
        scale.set(withSpring(1, PRESS_OUT));
        onPressOut?.(event);
      }}
      style={[style, press]}
    />
  );
}
