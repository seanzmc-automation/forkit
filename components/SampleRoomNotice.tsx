import React from "react";
import { StyleSheet, View } from "react-native";
import { Text } from "@/components/Reading";
import Ionicons from "@expo/vector-icons/Ionicons";
import Colors from "@/constants/colors";
import type { SampleReason } from "@/lib/food-data";
import { sampleRoomNoticeText } from "@/lib/sample-notice";

// A dine-out room built from the made-up fallback restaurants looks just like
// a real one, so say so before anyone swipes, and on the match screen where
// people look for directions that aren't there.
export function SampleRoomNotice({
  reason,
  isHost,
}: {
  reason?: SampleReason;
  isHost?: boolean;
}) {
  const body = sampleRoomNoticeText(reason, isHost);

  return (
    <View style={styles.card}>
      <Ionicons name="information-circle" size={20} color={Colors.accentGold} />
      <View style={styles.textCol}>
        <Text style={styles.title}>Sample restaurants</Text>
        <Text style={styles.body}>{body}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: "row",
    gap: 10,
    padding: 14,
    borderRadius: 14,
    backgroundColor: "rgba(255,179,71,0.08)",
    borderWidth: 1,
    borderColor: "rgba(255,179,71,0.3)",
  },
  textCol: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontSize: 14,
    fontFamily: "Poppins_600SemiBold",
    color: Colors.accentGold,
  },
  body: {
    fontSize: 13,
    lineHeight: 19,
    fontFamily: "Poppins_400Regular",
    color: Colors.textSecondary,
  },
});
