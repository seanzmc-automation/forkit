import React, { useLayoutEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Text, useTabletLayout } from "@/components/Reading";
import Animated, {
  useAnimatedStyle, useReducedMotion, useSharedValue, withTiming, type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import Colors from "@/constants/colors";
import { PressScale, type PressScaleProps } from "./PressScale";
import type { SessionMode } from "@/lib/food-data";
import type { DeckState } from "@/lib/swipe-deck-reducer";

// The film moves the cards and the selected label together over 12 frames at 30 fps.
const slide = {
  duration: 400,
  easing(t: number) {
    "worklet";
    return t * t * (3 - 2 * t);
  },
};

export function useModeSlide(deck: DeckState) {
  const progress = useSharedValue(deck.mode === "cook-in" ? 0 : 1);
  const reduced = useReducedMotion();
  const [shown, setShown] = useState(deck);
  const [leaving, setLeaving] = useState<DeckState | null>(null);

  // Retain the outgoing keyed page in the very first render of a switch.
  // Waiting for an effect unmounts its native image for a frame, then
  // rebuilds the page from disk just as the slide starts.
  if (deck !== shown) {
    setShown(deck);
    if (deck.mode !== shown.mode) {
      setLeaving(!reduced && shown.dishes.length && deck.dishes.length ? shown : null);
    }
  }

  useLayoutEffect(() => {
    const target = deck.mode === "cook-in" ? 0 : 1;
    if (!leaving) {
      progress.set(target);
      return;
    }
    // A reversal interrupts this timing in place. Only retire the old view
    // here. Loading and switching rooms belongs entirely to the caller.
    const finish = () => setLeaving(last => last === leaving ? null : last);
    progress.set(withTiming(target, slide, done => {
      if (done) scheduleOnRN(finish);
    }));
  }, [deck.mode, leaving, progress]);

  return { progress, leaving };
}

export function ModePage({ mode, progress, width, active, compact, children }: {
  mode: SessionMode;
  progress: SharedValue<number>;
  width: number;
  active: boolean;
  compact: boolean;
  children: React.ReactNode;
}) {
  const offset = useAnimatedStyle(() => ({
    transform: [{ translateX: ((mode === "cook-in" ? 0 : 1) - progress.get()) * width }],
  }));
  return (
    <Animated.View testID={`page-${mode}`} style={[StyleSheet.absoluteFill, { gap: compact ? 3 : 9 }, offset]}
      pointerEvents={active ? "auto" : "none"} aria-hidden={!active}
      importantForAccessibility={active ? "auto" : "no-hide-descendants"}>
      {children}
    </Animated.View>
  );
}

const modes = ["cook-in", "dine-out"] as const;
function label(mode: SessionMode) {
  return mode === "cook-in" ? "Cook In" : "Dine Out";
}

type Control = React.ComponentRef<typeof View>;
export function ModeSwitch({ mode, progress, onSelect, disabled, compact, tabs, target }: {
  mode: SessionMode;
  progress: SharedValue<number>;
  onSelect: (mode: SessionMode) => void;
  disabled: boolean;
  compact: boolean;
  tabs: React.Ref<Control>;
  target?: React.Ref<Control>;
}) {
  const tablet = useTabletLayout();
  // A browser ResizeObserver does not report changes to padding alone.
  // Measure the glyph boxes, then include the current layout's padding.
  const paddingHorizontal = compact ? 6 : 12;
  const [cookText, setCookText] = useState(0);
  const [dineText, setDineText] = useState(0);
  const cook = cookText + paddingHorizontal * 2;
  const dine = dineText + paddingHorizontal * 2;
  const fill = useAnimatedStyle(() => ({
    width: cook + (dine - cook) * progress.get(),
    transform: [{ translateX: cook * progress.get() }],
  }));
  // Clip a second set of stationary labels to the moving fill. A glyph is
  // dark exactly where orange passes behind it, even with unequal widths.
  const ink = useAnimatedStyle(() => ({ transform: [{ translateX: -cook * progress.get() }] }));
  const measured = !!cookText && !!dineText;
  return (
    <View ref={tabs} collapsable={false} style={s.tabs}>
      {modes.map(choice => (
        <CuePressable key={choice} ref={choice !== mode ? target : undefined}
          accessibilityRole="button" accessibilityState={{ selected: choice === mode }}
          disabled={disabled || choice === mode}
          onPress={() => onSelect(choice)}
          style={[s.tab, { paddingHorizontal }, !measured && choice === mode && s.selected]}>
          <Text maxFontSizeMultiplier={tablet ? 1.6 : 1.25} numberOfLines={1}
            onLayout={e => (choice === "cook-in" ? setCookText : setDineText)(e.nativeEvent.layout.width)}
            style={[s.label, !measured && choice === mode && s.dark]}>{label(choice)}</Text>
        </CuePressable>
      ))}
      {measured && (
        <Animated.View testID="mode-fill" aria-hidden importantForAccessibility="no-hide-descendants"
          pointerEvents="none" style={[s.mask, s.selected, fill]}>
          <Animated.View style={[s.row, { width: cook + dine }, ink]}>
            {modes.map(choice => (
              <View key={choice} style={[s.tab, { width: choice === "cook-in" ? cook : dine }]}>
                <Text maxFontSizeMultiplier={tablet ? 1.6 : 1.25} numberOfLines={1} style={[s.label, s.dark]}>{label(choice)}</Text>
              </View>
            ))}
          </Animated.View>
        </Animated.View>
      )}
    </View>
  );
}

// Start the cue on touch-down so a quick tap still shows feedback before a
// sheet opens. The press itself always uses the native control's hit testing.
export function CuePressable({ children, pressedScale = 1, ...props }: PressScaleProps) {
  const point = useSharedValue({ x: 0, y: 0 });
  const time = useSharedValue(1);
  const reduced = useReducedMotion();
  const ring = useAnimatedStyle(() => ({
    left: point.get().x - 13, top: point.get().y - 13,
    opacity: 1 - time.get(), transform: [{ scale: 0.65 + time.get() * 1.8 }],
  }));
  return (
    <PressScale {...props} pressedScale={pressedScale} onPressIn={event => {
      props.onPressIn?.(event);
      if (reduced) return;
      const { locationX: x, locationY: y } = event.nativeEvent;
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      point.set({ x, y });
      time.set(0);
      time.set(withTiming(1, { duration: 390 }));
    }}>
      {state => (
        <>
          {typeof children === "function" ? children(state) : children}
          <Animated.View pointerEvents="none" aria-hidden style={[s.ring, ring]} />
        </>
      )}
    </PressScale>
  );
}

const s = StyleSheet.create({
  tabs: { flexDirection: "row", backgroundColor: Colors.surface, padding: 3, borderRadius: 15 },
  row: { flex: 1, flexDirection: "row" },
  tab: { minHeight: 44, alignItems: "center", justifyContent: "center", borderRadius: 12 },
  label: { color: Colors.text, fontFamily: "Poppins_600SemiBold", fontSize: 14 },
  dark: { color: Colors.onAccent },
  selected: { backgroundColor: Colors.accent },
  mask: { position: "absolute", top: 3, bottom: 3, left: 3, borderRadius: 12, overflow: "hidden" },
  ring: { position: "absolute", width: 26, height: 26, borderRadius: 13, borderWidth: 2,
    borderColor: Colors.accentGold, backgroundColor: "rgba(255,255,255,0.60)" },
});
