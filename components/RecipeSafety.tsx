import React, { useState } from "react";
import { Linking, View } from "react-native";
import { Text } from "./Reading";
import { SheetButton, sheetStyles as s } from "./SwipeSheet";
import type { Dish } from "@/lib/food-data";
import type { RoomIdentity } from "@/lib/member-id";
import { recipeSafetyAction } from "@/lib/recipe-safety";
import { getApiUrl } from "@/lib/query-client";
import { REPORT_REASONS } from "@/shared/recipe-safety";

export function RecipeSafety({ code, dishes, onBlock }: {
  code: string; dishes: Dish[]; onBlock: (identity: RoomIdentity) => void;
}) {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<Dish>();
  const [reason, setReason] = useState<string>();
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const recipes = [...new Map(dishes.filter(d => d.notes).map(d => [d.id, d])).values()];
  const recipe = selected ?? (recipes.length === 1 ? recipes[0] : undefined);
  if (!recipes.length) return null;

  async function submit(action: "block" | "report") {
    if (busy) return;
    setBusy(true);
    setStatus("");
    try {
      const result = await recipeSafetyAction(code, action, recipe?.id, reason);
      if (typeof result === "string") setStatus(result);
      else if (result) onBlock(result);
      else {
        setStatus("Report sent to ForkIt for review.");
        setReason(undefined);
        setSelected(undefined);
      }
    } catch {
      setStatus("Couldn’t " + action + ". Check your connection. If the room has ended, contact support.");
    } finally {
      setBusy(false);
    }
  }

  if (!open) return <SheetButton label="Report or block" onPress={() => setOpen(true)} />;
  return <View style={{ gap: 10 }}>
    <Text style={s.label}>Report a recipe and its author</Text>
    {!recipe ? recipes.map(d => <SheetButton key={d.id} label={d.name} disabled={busy}
      onPress={() => { setSelected(d); setStatus(""); }} />) : <>
      <Text style={s.secondary}>{recipe.name}</Text>
      {reason ? <>
        <Text style={s.secondary}>ForkIt will keep this recipe, a hash of the author’s random ID and your reason for up to 30 days for review. Your votes stay private.</Text>
        <Text style={s.label}>{reason}</Text>
        <SheetButton label="Send report" primary disabled={busy} onPress={() => void submit("report")} />
      </> : REPORT_REASONS.map(item => <SheetButton key={item} label={item} disabled={busy}
        onPress={() => { setReason(item); setStatus(""); }} />)}
    </>}
    {!!status && <Text accessibilityLiveRegion="polite" style={s.secondary}>{status}</Text>}
    <Text style={s.secondary}>Blocking leaves this group and hides future votes shared by this author on this device. It doesn’t send a report.</Text>
    <SheetButton label="Block author and leave" disabled={busy} onPress={() => void submit("block")} />
    <SheetButton label="Contact support" onPress={() => void Linking.openURL(new URL("/privacy#contact", getApiUrl()).href)} />
    <SheetButton label="Cancel" disabled={busy} onPress={() => {
      setOpen(false); setSelected(undefined); setReason(undefined); setStatus("");
    }} />
  </View>;
}
