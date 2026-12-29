import React, { useState } from "react";
import { Linking, Pressable, StyleSheet, TextInput, View } from "react-native";
import { Text, useTabletLayout } from "@/components/Reading";
import { router } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import Colors from "@/constants/colors";
import { PressScale } from "./PressScale";
import { RollingNumber } from "./RollingNumber";
import { SheetButton, sheetStyles as s } from "./SwipeSheet";
import { VersionLabel } from "./VersionLabel";
import { likesNeeded } from "@/shared/voting";
import { getApiUrl } from "@/lib/query-client";
import type { SessionState } from "@/lib/websocket";

export function SessionPanel({
  session,
  expected,
  canInvite,
  shared,
  connected,
  offline,
  lost,
  onRetry,
  userId,
  total,
  count,
  busy,
  onRerollAlias,
  onInvite,
  personalNames,
  onGathering,
  onJoin,
  onLeave,
  onHistory,
  onClose,
  tourTarget,
}: {
  session: SessionState | null;
  expected: number | null | undefined;
  canInvite: boolean;
  shared: boolean;
  connected: boolean;
  offline: boolean;
  lost: boolean;
  onRetry: () => void;
  userId: string;
  total: number;
  count: number;
  busy: boolean;
  onRerollAlias: () => void;
  onInvite: (who: "friend" | "group", consent: boolean) => void;
  personalNames: string[];
  onGathering: (gathering: boolean) => void;
  onJoin: (code: string) => void;
  onLeave: () => void;
  onHistory: () => void;
  onClose: () => void;
  tourTarget?: React.Ref<React.ComponentRef<typeof View>>;
}) {
  const tablet = useTabletLayout();
  const [confirm, setConfirm] = useState<"friend" | "group" | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [joining, setJoining] = useState(false);
  const [code, setCode] = useState("");
  const members = session?.members.length ?? 0;
  // A 1.0.9 test build can still ask for an exact size.
  const short = !!expected && members < expected;
  const valid = /^[A-Z0-9]{4,8}$/.test(code.trim().toUpperCase());
  const alone = shared && connected && session?.status === "swiping" && members === 1;
  const me = session?.members.find((m) => m.id === userId);
  function choose(who: "friend" | "group") {
    if (personalNames.length) setConfirm(who);
    else onInvite(who, false);
  }
  if (confirm && !shared && personalNames.length) return <>
    <Text style={s.label}>Share these personal recipes?</Text>
    {personalNames.map((name, index) => <Text key={index} style={s.secondary}>• {name}</Text>)}
    <Text style={s.secondary}>Anyone with the code can join the vote and see the names, servings, ingredients and steps. ForkIt keeps a copy until the room expires. Edits on your device won’t change it.</Text>
    <Text style={s.secondary}>Share only recipes you have permission to share. No abuse, threats, explicit content, spam or private details. ForkIt filters shared text and uses a random ID for this installation. Reports can include the recipe for up to 30 days.</Text>
    <Pressable accessibilityRole="link" style={styles.link} onPress={() => void Linking.openURL(new URL("/terms#recipes", getApiUrl()).href)}>
      <Text style={s.link}>Read the recipe sharing terms</Text>
    </Pressable>
    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: agreed }} onPress={() => setAgreed(!agreed)}
      disabled={busy} style={styles.stepper}>
      <Ionicons name={agreed ? "checkbox" : "square-outline"} size={23} color={Colors.accent} />
      <Text style={[s.secondary, { flex: 1 }]}>I agree to the recipe sharing terms</Text>
    </Pressable>
    <SheetButton label="Share recipes and invite" primary disabled={busy || !agreed} onPress={() => onInvite(confirm, true)} />
    <SheetButton label="Keep private" disabled={busy} onPress={() => { setConfirm(null); setAgreed(false); }} />
  </>;
  return (
    <>
      {shared && session?.members.some((m) => m.id === userId) && (
        <>
          <Text style={s.label}>Room code</Text>
          <Text selectable style={styles.code} maxFontSizeMultiplier={1.6}>
            {session.code}
          </Text>
        </>
      )}
      {shared && !connected && <>
        <Text accessibilityLiveRegion="polite" style={lost || offline ? s.error : s.secondary}>
          {lost ? "You can’t rejoin this room. Leave the group to keep swiping." : offline ? "Can’t reach your room. Your swipes are safe here." : "Connecting to your room…"}
        </Text>
        {offline && !lost && <SheetButton label="Try again" primary onPress={onRetry} />}
      </>}
      {!shared && canInvite && <Text style={s.label}>Who are you swiping with?</Text>}
      {canInvite ? <SheetButton
        ref={tourTarget}
        cue
        primary
        label={shared ? "Share invite" : "Invite one friend"}
        detail={shared ? undefined : "Just the two of you. You match as soon as you agree."}
        onPress={() => choose("friend")}
        disabled={busy || (shared && !connected)}
      /> : <Text style={s.secondary}>Find places first to share a restaurant deck.</Text>}
      <View pointerEvents={tourTarget ? "none" : "auto"} aria-hidden={!!tourTarget}
        importantForAccessibility={tourTarget ? "no-hide-descendants" : "auto"} style={styles.fields}>
        {!shared && canInvite && !joining && (
          <SheetButton label="Invite a group" detail="Three or more. The match waits until someone taps Everyone’s here."
            onPress={() => choose("group")} disabled={busy} />
        )}
        {!shared &&
          (joining ? (
            <>
              <TextInput
                accessibilityLabel="Room code"
                placeholder="Room code"
                placeholderTextColor={Colors.textSecondary}
                autoCapitalize="characters"
                autoCorrect={false}
                maxLength={8}
                value={code}
                onChangeText={setCode}
                onSubmitEditing={() => {
                  if (valid && !busy) onJoin(code);
                }}
                returnKeyType="go"
                style={[s.input, tablet && { fontSize: 20 }]}
              />
              <SheetButton label="Join and swipe" disabled={busy || !valid} onPress={() => onJoin(code)} />
            </>
          ) : (
            <SheetButton label="Join with a code" onPress={() => setJoining(true)} disabled={busy} />
          ))}
        {alone && !session.gathering && !short && (
          <View style={styles.plan}>
            <Text style={s.label}>No one has joined yet</Text>
            <Text style={s.secondary}>Keep swiping. Your votes count when a friend joins.</Text>
          </View>
        )}
        {shared && connected && session?.status === "swiping" && (session.gathering || short ? (
          <View style={styles.plan}>
            <Text style={s.label}>{session.matchReady ? "You have a match!" : "Waiting for friends to join"}</Text>
            <Text style={s.secondary}>
              {short ? `${members} of ${expected} joined. ` : ""}
              {session.matchReady ? "See it once everyone has joined." : "A match stays hidden until someone taps Everyone’s here."}
            </Text>
            {members > 1 && <SheetButton label="Everyone’s here" primary={session.matchReady}
              onPress={() => onGathering(false)} disabled={busy} />}
          </View>
        ) : session.gathering === false && (
          <View style={styles.plan}>
            <SheetButton label="Wait for more friends" onPress={() => onGathering(true)} disabled={busy} />
            <Text style={s.secondary}>Someone else coming? This holds the match until they join.</Text>
          </View>
        ))}
        {shared && me ? (
          <>
            <Text style={s.label}>Your alias</Text>
            <View style={styles.aliasRow}>
              <Text numberOfLines={2} style={styles.aliasName}>
                {me.name}
              </Text>
              <PressScale
                accessibilityRole="button"
                accessibilityLabel="Pick a new alias"
                disabled={busy || !connected}
                onPress={onRerollAlias}
                style={[styles.rerollButton, (busy || !connected) && styles.rerollDim]}
              >
                <Ionicons name="shuffle-outline" size={18} color={Colors.accent} />
                <Text style={styles.rerollText}>New alias</Text>
              </PressScale>
            </View>
          </>
        ) : null}
        {shared && session && (
          <>
            <Text style={s.label}>Members ({session.members.length})</Text>
            {session.members.map((m) => {
              const name = m.name + (m.id === userId ? " (you)" : "") +
                (m.id === session.hostId ? " · Host" : "") + (m.away ? " · Away" : "");
              const swiped = m.id === userId ? count : (m.swiped ?? 0);
              return (
                <View key={m.id} accessible accessibilityLabel={`${name}, ${swiped} of ${total}`} style={styles.member}>
                  <Text numberOfLines={2} style={[s.secondary, styles.memberName]}>{name}</Text>
                  <View style={styles.swiped}>
                    <RollingNumber value={swiped} style={s.secondary} />
                    <Text style={s.secondary}>/{total}</Text>
                  </View>
                </View>
              );
            })}
            <Text style={s.secondary}>
              Your votes are private. {expected || session.gathering ? "Match on the same" : `${likesNeeded(members)} people must like the same`} {session.mode === "cook-in" ? "recipe" : "restaurant, even with different dishes"}.
            </Text>
          </>
        )}
        {shared && <SheetButton label="Leave group" onPress={onLeave} disabled={busy} />}
        {count > 0 && <SheetButton label="Review your swipes" onPress={onHistory} />}
        <View style={styles.links}>
          <Pressable
            accessibilityRole="link"
            onPress={() => Linking.openURL(new URL("/terms", getApiUrl()).href)}
            style={styles.link}
          >
            <Text style={s.link}>Terms and privacy</Text>
          </Pressable>
          <Pressable
            accessibilityRole="link"
            onPress={() => {
              onClose();
              router.push("/notices");
            }}
            style={styles.link}
          >
            <Text style={s.link}>Notices</Text>
          </Pressable>
        </View>
        <VersionLabel />
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  fields: { gap: 12 },
  plan: { gap: 5 },
  stepper: { minHeight: 44, flexWrap: "wrap", gap: 8, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  code: { fontSize: 30, color: Colors.accent, letterSpacing: 5, fontFamily: "Poppins_700Bold" },
  aliasRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    backgroundColor: Colors.surfaceElevated,
    borderRadius: 12,
    paddingLeft: 14,
    paddingRight: 8,
    paddingVertical: 6,
    minHeight: 48,
  },
  aliasName: { flex: 1, minWidth: "40%", color: Colors.text, fontFamily: "Poppins_600SemiBold", fontSize: 16 },
  rerollButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: 10,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  rerollText: { color: Colors.accent, fontFamily: "Poppins_600SemiBold", fontSize: 13 },
  rerollDim: { opacity: 0.5 },
  member: { flexDirection: "row", justifyContent: "space-between", gap: 8 },
  memberName: { flex: 1 },
  swiped: { flexDirection: "row" },
  links: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-around", gap: 8 },
  link: { minHeight: 44, justifyContent: "center" },
});
