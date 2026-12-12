import React, { useState, type ReactNode } from "react";
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from "react-native";
import { Text, useTabletLayout } from "@/components/Reading";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "@expo/vector-icons/Ionicons";
import { CuePressable } from "./ModeSwitch";
import Colors from "@/constants/colors";

const SheetOverlay = Platform.OS === "android" ? KeyboardAvoidingView : View;

export function SwipeSheet({
  title,
  onClose,
  children,
  overlay,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  overlay?: ReactNode;
}) {
  const tablet = useTabletLayout();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const [heading, setHeading] = useState(64);
  // Some Android dialogs resize for the keyboard, while edge-to-edge
  // dialogs can stay full height. Avoid only the remaining overlap.
  const [dialogHeight, setDialogHeight] = useState(height);
  const resizedBy = Platform.OS === "android" ? Math.max(0, height - dialogHeight) : 0;
  const bottom = Math.max(0, insets.bottom - resizedBy);
  const availableHeight = Math.max(0, height - insets.top - insets.bottom - heading - 8);
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <SheetOverlay
        behavior={Platform.OS === "android" ? "padding" : undefined}
        style={[s.overlay, Platform.OS === "android" && { paddingTop: insets.top }]}
        onLayout={Platform.OS === "android" ? event => setDialogHeight(event.nativeEvent.layout.height) : undefined}
      >
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessible={false} />
        <View
          style={[
            s.sheet,
            tablet && s.tabletSheet,
            { paddingBottom: bottom, paddingLeft: 18 + insets.left, paddingRight: 18 + insets.right },
          ]}
          accessibilityViewIsModal
        >
          <View style={s.header} onLayout={event => setHeading(event.nativeEvent.layout.height)}>
            <Text style={s.title} accessibilityRole="header" maxFontSizeMultiplier={2} numberOfLines={3}>
              {title}
            </Text>
            <CuePressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={s.close}>
              <Ionicons name="close" size={tablet ? 30 : 24} color={Colors.text} />
            </CuePressable>
          </View>
          <ScrollView
            style={{ maxHeight: availableHeight, flexGrow: 0 }}
            keyboardShouldPersistTaps="handled"
            automaticallyAdjustKeyboardInsets
            contentContainerStyle={s.body}
          >
            {children}
          </ScrollView>
        </View>
        {overlay}
      </SheetOverlay>
    </Modal>
  );
}

export function SheetButton({
  ref,
  label,
  onPress,
  primary,
  disabled,
  cue,
}: {
  ref?: React.Ref<React.ComponentRef<typeof View>>;
  label: string;
  onPress: () => void;
  primary?: boolean;
  disabled?: boolean;
  cue?: boolean;
}) {
  const tablet = useTabletLayout();
  const Button = cue ? CuePressable : Pressable;
  return (
    <Button
      ref={ref}
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [s.button, tablet && s.tabletButton, primary && s.primary, (pressed || disabled) && s.dim]}
    >
      <Text style={[s.buttonText, primary && s.primaryText]}>{label}</Text>
    </Button>
  );
}

export const sheetStyles = StyleSheet.create({
  label: { color: Colors.text, fontFamily: "Poppins_600SemiBold", fontSize: 15 },
  secondary: { color: Colors.textSecondary, fontFamily: "Poppins_400Regular", fontSize: 14 },
  input: {
    color: Colors.text,
    backgroundColor: Colors.surfaceElevated,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    minHeight: 44,
    fontSize: 16,
  },
  error: { color: "#ffb297", fontSize: 14 },
  link: { color: Colors.accent, fontSize: 14, fontFamily: "Poppins_500Medium" },
});
const s = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.48)", justifyContent: "flex-end" },
  tabletSheet: { width: "100%", maxWidth: 760, alignSelf: "center" },
  tabletButton: { minHeight: 56 },
  sheet: { backgroundColor: Colors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, flexShrink: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingTop: 8,
    gap: 8,
  },
  close: { minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center" },
  title: { flex: 1, color: Colors.text, fontFamily: "Poppins_700Bold", fontSize: 21 },
  body: { gap: 12, paddingTop: 6, paddingBottom: 22 },
  button: {
    minHeight: 46,
    justifyContent: "center",
    alignItems: "center",
    borderRadius: 14,
    backgroundColor: Colors.surfaceElevated,
    padding: 10,
  },
  primary: { backgroundColor: Colors.accent },
  buttonText: { color: Colors.text, fontFamily: "Poppins_600SemiBold", fontSize: 15, textAlign: "center" },
  primaryText: { color: Colors.onAccent },
  dim: { opacity: 0.55 },
});
