import React, { useState } from "react";
import { Linking, Pressable, StyleSheet, TextInput, View } from "react-native";
import { Text, useTabletLayout } from "@/components/Reading";
import { router } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import Colors from "@/constants/colors";
import { SheetButton, sheetStyles as s } from "./SwipeSheet";
import { VersionLabel } from "./VersionLabel";
import { likesNeeded, MAX_MEMBERS_PER_SESSION } from "@/shared/voting";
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
  onSetSize,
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
  onInvite: (consent: boolean) => void;
  personalNames: string[];
  onSetSize: (expectedCount: number | null) => boolean;
  onJoin: (code: string) => void;
  onLeave: () => void;
  onHistory: () => void;
  onClose: () => void;
  tourTarget?: React.Ref<React.ComponentRef<typeof View>>;
}) {
  const tablet = useTabletLayout();
  const [confirm, setConfirm] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [joining, setJoining] = useState(false);
  const [code, setCode] = useState("");
  const [draft, setDraft] = useState<number | null>();
  const members = session?.members.length ?? 0;
  const size = Math.max(members, (draft === undefined ? expected : draft) ?? 0);
  const editable = !session || (session.hostId === userId && session.status === "swiping" && expected !== undefined);
  const canSetSize = !busy && (!session || connected);
  const valid = /^[A-Z0-9]{4,8}$/.test(code.trim().toUpperCase());
  const me = session?.members.find((m) => m.id === userId);
  function saveSize() {
    if (draft !== undefined && onSetSize(draft)) setDraft(undefined);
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
    <SheetButton label="Share recipes and invite" primary disabled={busy || !agreed} onPress={() => onInvite(true)} />
    <SheetButton label="Keep private" disabled={busy} onPress={() => { setConfirm(false); setAgreed(false); }} />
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
      {canInvite ? <SheetButton
        ref={tourTarget}
        cue
        primary
        label={shared ? "Share invite" : "Invite a friend"}
        onPress={() => personalNames.length ? setConfirm(true) : onInvite(false)}
        disabled={busy || (shared && !connected) || (editable && draft !== undefined)}
      /> : <Text style={s.secondary}>Find places first to share a restaurant deck.</Text>}
      <View pointerEvents={tourTarget ? "none" : "auto"} aria-hidden={!!tourTarget}
        importantForAccessibility={tourTarget ? "no-hide-descendants" : "auto"} style={styles.fields}>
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
            <SheetButton label="Join with a code" onPress={() => { setDraft(undefined); setJoining(true); }} disabled={busy} />
          ))}
        {canInvite && !joining && !tourTarget && (editable || !!expected) && (
          <View style={styles.plan}>
            {editable && draft !== undefined ? (
              <>
                <Text style={s.label}>How many, including you?</Text>
                <View style={styles.stepper}>
                  <Pressable accessibilityRole="button" accessibilityLabel="One fewer person"
                    style={styles.step} disabled={!draft || draft <= 2} onPress={() => setDraft(Math.max(2, (draft ?? 2) - 1))}>
                    <Ionicons name="remove" size={21} color={!draft || draft <= 2 ? Colors.textSecondary : Colors.accent} />
                  </Pressable>
                  <Text accessibilityLiveRegion="polite" style={s.label}>{draft ? draft + " people" : "Automatic"}</Text>
                  <Pressable accessibilityRole="button" accessibilityLabel="One more person"
                    style={styles.step} disabled={draft === MAX_MEMBERS_PER_SESSION}
                    onPress={() => setDraft(Math.min(MAX_MEMBERS_PER_SESSION, (draft ?? Math.max(1, members)) + 1))}>
                    <Ionicons name="add" size={21} color={draft === MAX_MEMBERS_PER_SESSION ? Colors.textSecondary : Colors.accent} />
                  </Pressable>
                </View>
                <Text style={s.secondary}>
                  {likesNeeded(size)} likes needed{draft ? " for a group of " + size : " based on who joins"}.
                  {members > (draft ?? members) ? " Everyone who joined still counts." : ""}
                  {likesNeeded(size) < likesNeeded(members, expected) ? " Saving may decide the match now." : ""}
                </Text>
                <SheetButton label="Save group size" onPress={saveSize} disabled={!canSetSize} />
                <View style={styles.links}>
                  <Pressable accessibilityRole="button" onPress={() => setDraft(null)} style={styles.link}>
                    <Text style={s.link}>Use automatic</Text>
                  </Pressable>
                  <Pressable accessibilityRole="button" onPress={() => setDraft(undefined)} style={styles.link}>
                    <Text style={s.link}>Cancel</Text>
                  </Pressable>
                </View>
              </>
            ) : (
              <>
                {editable && <Pressable accessibilityRole="button" disabled={!canSetSize}
                  style={styles.stepper} onPress={() => setDraft(expected ?? Math.max(4, members))}>
                  <Text style={s.label}>Group size</Text>
                  <Text style={s.link}>{expected ?? "Automatic"}  ›</Text>
                </Pressable>}
                {expected ? <Text style={s.secondary}>{likesNeeded(size)} likes needed for a group of {size}.{shared ? ` ${members} joined.` : ""}</Text>
                  : !shared && <Text style={s.secondary}>Expecting more friends? Set a size before inviting.</Text>}
              </>
            )}
          </View>
        )}
        {shared && me ? (
          <>
            <Text style={s.label}>Your alias</Text>
            <View style={styles.aliasRow}>
              <Text numberOfLines={2} style={styles.aliasName}>
                {me.name}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Pick a new alias"
                disabled={busy || !connected}
                onPress={onRerollAlias}
                style={({ pressed }) => [
                  styles.rerollButton,
                  (pressed || busy || !connected) && styles.rerollDim,
                ]}
              >
                <Ionicons name="shuffle-outline" size={18} color={Colors.accent} />
                <Text style={styles.rerollText}>New alias</Text>
              </Pressable>
            </View>
          </>
        ) : null}
        {shared && session && (
          <>
            <Text style={s.label}>Members ({session.members.length})</Text>
            {session.members.map((m) => (
              <View key={m.id} style={styles.member}>
                <Text numberOfLines={2} style={[s.secondary, styles.memberName]}>
                  {m.name}
                  {m.id === userId ? " (you)" : ""}
                  {m.id === session.hostId ? " · Host" : ""}
                  {m.away ? " · Away" : ""}
                </Text>
                <Text style={s.secondary}>
                  {m.id === userId ? count : (m.swiped ?? 0)}/{total}
                </Text>
              </View>
            ))}
            <Text style={s.secondary}>
              Your votes are private. {expected ? "Match on the same" : `${likesNeeded(members)} people must like the same`} {session.mode === "cook-in" ? "recipe" : "restaurant, even with different dishes"}.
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
  step: { minWidth: 48, minHeight: 44, borderRadius: 12, backgroundColor: Colors.surfaceElevated, justifyContent: "center", alignItems: "center" },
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
  links: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-around", gap: 8 },
  link: { minHeight: 44, justifyContent: "center" },
});
