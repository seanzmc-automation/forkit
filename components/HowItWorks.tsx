import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AccessibilityInfo, Platform, Pressable, StyleSheet, View, useWindowDimensions } from "react-native";
import { Text } from "@/components/Reading";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "@expo/vector-icons/Ionicons";
import Colors from "@/constants/colors";

export type TourStep = "swipe" | "undo" | "mode" | "round" | "friends" | "invite";
type Bounds = { x: number; y: number; width: number; height: number; tabs?: { left: number; right: number } };

export function HowItWorks({ step, target, modeTabs, cook, shared, sideBar, onBack, onClose }: {
  step: TourStep;
  target: React.RefObject<React.ComponentRef<typeof View> | null>;
  modeTabs: React.RefObject<React.ComponentRef<typeof View> | null>;
  cook: boolean;
  shared: boolean;
  sideBar: boolean;
  onBack?: () => void;
  onClose: () => void;
}) {
  const root = useRef<React.ComponentRef<typeof View>>(null);
  const insets = useSafeAreaInsets();
  const { fontScale } = useWindowDimensions();
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [anchor, setAnchor] = useState<Bounds | null>(null);
  const [tipHeight, setTipHeight] = useState(116);
  useLayoutEffect(() => {
    let active = true;
    const frame = requestAnimationFrame(() => {
      const control = target.current;
      if (!control || !size.width) return;
      root.current?.measureInWindow((left, top) => {
        control.measureInWindow((x, y, width, height) => {
          if (!active || !width || !height) return;
          const bounds = { x: x - left, y: y - top, width, height };
          // Keep both choices lit. The ring and arrow still point to the one to tap.
          if (step === "mode" && modeTabs.current) {
            modeTabs.current.measureInWindow((start, _y, span) => {
              if (active) setAnchor({ ...bounds, tabs: { left: start - left, right: start - left + span } });
            });
          } else setAnchor(bounds);
        });
      });
    });
    return () => { active = false; cancelAnimationFrame(frame); };
  }, [step, target, modeTabs, size, fontScale]);

  const mode = step === "mode";
  const current = cook ? "Cook In shows recipes." : "Dine Out shows nearby restaurants.";
  const tap = cook ? "Tap Dine Out" : "Tap Cook In";
  const purpose = cook ? "for nearby restaurants." : "for recipes.";
  const rule = "To switch modes with friends, start a";
  const inviteAgain = "and invite them again.";
  const [number, title, message] = ({
    swipe: [1, "Swipe this card", "Drag right to like or left to pass. You can also tap Like or Pass. This swipe is just for practice."],
    undo: [2, "Bring the card back", sideBar
      ? "Tap the curved arrow to undo. After your first like, tap the side heart to see Your likes."
      : "Tap the curved arrow between Pass and Like to undo. After a like, Your likes appears below."],
    mode: [3, "Cook In or Dine Out?", `${current} ${tap} ${purpose} ${rule} new room ${inviteAgain}`],
    round: [3, "One mode per room", "Switching means inviting friends to a new room. Tap Keep swiping to stay here."],
    friends: [4, "Open Friends", !cook && !shared
      ? "The meal and distance set your search. Tap Friends to invite someone to the deck you’re using."
      : "You can invite someone after you start swiping. Tap Friends to find the invitation on this deck."],
    invite: [5, shared ? "Share this room" : "Invite one friend or a group", "A link or code brings friends into this deck with your earlier swipes. A match takes two people and a majority. Tap to finish practice."],
  } as const)[step];
  const announcement = `Quick tour, step ${number} of 5. ${title}${mode ? "" : "."} ${message}`;
  useEffect(() => {
    if (Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(announcement);
  }, [announcement]);

  const swipe = step === "swipe";
  const inSheet = step === "invite" || step === "round";
  const minY = inSheet ? insets.top + 8 : 8;
  const maxY = size.height - (inSheet ? insets.bottom : 0) - tipHeight - 8;
  // Leave the target tappable even at the largest accessibility sizes.
  const maxScale = Math.min(2.5, Math.max(1.25, Math.min(size.width / 360, size.height / 440)));
  const preferred = Math.min(size.width, size.height) >= 600 ? 480 * Math.max(1, fontScale) : mode ? 348 : 304;
  const width = Math.min(preferred, size.width - 24);
  const center = anchor ? anchor.x + anchor.width / 2 : size.width / 2;
  const left = Math.max(12, Math.min(center - width / 2, size.width - width - 12));
  const above = !!anchor && !swipe && anchor.y - tipHeight - 16 >= minY;
  const desiredTop = !anchor ? minY : swipe ? anchor.y + Math.min(70, anchor.height * 0.15)
    : above ? anchor.y - tipHeight - 13 : anchor.y + anchor.height + 13;
  const top = Math.max(minY, Math.min(maxY, desiredTop));
  const pointer = Math.min(width - 26, Math.max(14, center - left - 6));
  const shade = !!anchor && !swipe;
  const x = Math.max(0, (anchor?.x ?? 0) - 3);
  const y = Math.max(0, (anchor?.y ?? 0) - 3);
  const right = Math.min(size.width, (anchor?.x ?? 0) + (anchor?.width ?? 0) + 3);
  const bottom = Math.min(size.height, (anchor?.y ?? 0) + (anchor?.height ?? 0) + 3);

  return (
    <View ref={root} collapsable={false} pointerEvents="box-none" style={s.overlay}
      onLayout={({ nativeEvent: { layout } }) => setSize(old => old.width === layout.width && old.height === layout.height ? old : { width: layout.width, height: layout.height })}>
      {shade && (
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <View style={[s.shade, { left: 0, right: 0, top: 0, height: y }]} />
          <View style={[s.shade, { left: 0, right: 0, top: bottom, bottom: 0 }]} />
          <View style={[s.shade, { left: 0, top: y, width: anchor.tabs?.left ?? x, height: bottom - y }]} />
          <View style={[s.shade, { left: anchor.tabs?.right ?? right, right: 0, top: y, height: bottom - y }]} />
          <View style={[s.ring, { left: x, top: y, width: right - x, height: bottom - y, borderRadius: step === "undo" ? 30 : 16 }]} />
        </View>
      )}
      {size.width > 0 && (
        <View pointerEvents="box-none" style={[s.tip, { left, top, width }]}
          onLayout={({ nativeEvent: { layout } }) => setTipHeight(layout.height)}>
          {anchor && <View pointerEvents="none" style={[s.pointer, (above || swipe) ? s.pointerDown : s.pointerUp, { left: pointer }]} />}
          <View style={s.surface} pointerEvents="box-none">
            <View style={s.copy} pointerEvents="none" accessible accessibilityRole="text" accessibilityLiveRegion="polite"
              accessibilityLabel={announcement}>
              <Text maxFontSizeMultiplier={maxScale} style={s.count}>Quick tour · {number} of 5</Text>
              <Text maxFontSizeMultiplier={maxScale} style={[s.title, mode && s.modeTitle]}>{title}</Text>
              {mode ? (
                <>
                  <Text maxFontSizeMultiplier={maxScale} style={[s.body, s.modeBody]}>
                    {current}{"\n"}<Text style={s.tap}>{tap}</Text> {purpose}
                  </Text>
                  <View style={s.roomNote}>
                    <Ionicons name="people-outline" size={19} color={Colors.accent} />
                    <Text maxFontSizeMultiplier={maxScale} style={[s.body, s.rule]}>{rule} <Text style={s.bold}>new{"\u00a0"}room</Text> {inviteAgain}</Text>
                  </View>
                </>
              ) : <Text maxFontSizeMultiplier={maxScale} style={s.body}>{message}</Text>}
            </View>
            {onBack && <Pressable accessibilityRole="button" accessibilityLabel="Previous tutorial step" style={[s.close, s.back]} onPress={onBack}>
              <Ionicons name="chevron-back" size={20} color={Colors.textSecondary} />
            </Pressable>}
            <Pressable accessibilityRole="button" accessibilityLabel="Close tutorial" style={s.close} onPress={onClose}>
              <Ionicons name="close" size={21} color={Colors.text} />
            </Pressable>
          </View>
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  overlay: { ...StyleSheet.absoluteFill, zIndex: 20, elevation: 20 },
  shade: { position: "absolute", backgroundColor: "rgba(0,0,0,0.45)" },
  ring: { position: "absolute", borderWidth: 2, borderColor: Colors.accentGold },
  tip: { position: "absolute", shadowColor: "#000", shadowOpacity: 0.3, shadowOffset: { width: 0, height: 3 }, shadowRadius: 8 },
  surface: { borderWidth: 1, borderColor: "#655744", borderRadius: 16, backgroundColor: "#25221F", paddingVertical: 11, paddingLeft: 15, paddingRight: 13 },
  copy: { gap: 3 },
  count: { paddingRight: 74, color: Colors.accentGold, fontFamily: "Poppins_600SemiBold", fontSize: 12, lineHeight: 17 },
  title: { paddingRight: 60, color: Colors.text, fontFamily: "Poppins_700Bold", fontSize: 19, lineHeight: 25 },
  body: { color: "#E8E4DE", fontFamily: "Poppins_400Regular", fontSize: 14, lineHeight: 20 },
  modeTitle: { fontSize: 20, lineHeight: 27, paddingRight: 0, marginTop: 8 },
  modeBody: { fontSize: 15, lineHeight: 22 },
  tap: { color: Colors.accentGold, fontFamily: "Poppins_600SemiBold" },
  roomNote: { flexDirection: "row", gap: 9, borderTopWidth: 1, borderTopColor: "#51463B", marginTop: 8, paddingTop: 10, paddingBottom: 2 },
  rule: { flex: 1, color: "#F5EFEA" },
  bold: { fontFamily: "Poppins_600SemiBold" },
  close: { position: "absolute", right: 0, top: 0, width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  back: { right: 44 },
  pointer: { position: "absolute", width: 12, height: 12, backgroundColor: "#25221F", borderColor: "#655744", transform: [{ rotate: "45deg" }] },
  pointerDown: { bottom: -5, borderBottomWidth: 1, borderRightWidth: 1 },
  pointerUp: { top: -5, borderTopWidth: 1, borderLeftWidth: 1 },
});
