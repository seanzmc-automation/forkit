import React, { useEffect, useState } from "react";
import { Pressable, StyleSheet, TextInput, View, type TextInputProps } from "react-native";
import { fetch as request } from "expo/fetch";
import Ionicons from "@expo/vector-icons/Ionicons";
import { Text, useTabletLayout } from "./Reading";
import { SheetButton, sheetStyles as s } from "./SwipeSheet";
import Colors from "@/constants/colors";
import { randomUuid } from "@/lib/member-id";
import { choicesFor, editedRecipe, MIN_OWN_DECK, mixedDeckSize, recipeDeck, recipeId, removeChoice, saveChoice, saveCollection, type Collection } from "@/lib/recipe-library";
import { emptyDraft, importRecipe, recipeLink, type RecipeDraft } from "@/lib/recipe-import";
import { useRecipes } from "@/lib/use-recipes";
import { MAX_CHOICES, recipeCard, selectedRecipes, type PersonalRecipe, type RecipeChoice } from "@/shared/recipe-selection";
import type { Dish } from "@/lib/food-data";

function Field({ label, ...props }: TextInputProps & { label: string }) {
  const tablet = useTabletLayout();
  return <View style={{ gap: 4 }}>
    <Text style={s.label}>{label}</Text>
    <TextInput accessibilityLabel={label} placeholderTextColor={Colors.textSecondary}
      style={[s.input, tablet && { fontSize: 20 }, props.multiline && styles.multiline]} {...props} />
  </View>;
}

function Editor({ original, onSave, onBack }: {
  original?: PersonalRecipe;
  onSave: (recipe: PersonalRecipe) => void;
  onBack: () => void;
}) {
  const [link, setLink] = useState("");
  const [loading, setLoading] = useState<AbortController>();
  const [message, setMessage] = useState("");
  const [draft, setDraft] = useState<RecipeDraft>(original ? {
    name: original.name, servings: original.servings ?? "",
    ingredients: original.notes.ingredients.join("\n"), steps: original.notes.steps.join("\n"),
  } : emptyDraft);
  const [review, setReview] = useState(false);
  useEffect(() => () => loading?.abort(), [loading]);
  async function preview() {
    if (!recipeLink(link)) return setMessage("Use a public https link or paste the recipe below.");
    const controller = new AbortController();
    setLoading(controller);
    setMessage("");
    const data = await importRecipe(link, request, controller);
    setLoading(undefined);
    if (!data) return setMessage("Can’t read this page. Check your connection or paste the recipe below.");
    setReview(true);
    setDraft(data);
  }
  function accept() {
    const value = editedRecipe(original?.id ?? "my_" + randomUuid().replace(/-/g, ""), draft);
    if (typeof value === "string") setMessage(value);
    else onSave(value);
  }
  function field(key: keyof RecipeDraft, label: string, props: TextInputProps = {}) {
    return <Field label={label} editable={!loading} value={draft[key]} {...props}
      onChangeText={text => { setMessage(""); setDraft({ ...draft, [key]: text }); }} />;
  }
  return <>
    {!original && !review && !Object.values(draft).some(Boolean) && <>
      <Field label="Recipe link" placeholder="https://…" autoCapitalize="none" autoCorrect={false}
        keyboardType="url" value={link} onChangeText={setLink} editable={!loading} />
      <Text style={s.secondary}>Preview visits the recipe site from your device. Some sites block imports.</Text>
      <SheetButton label={loading ? "Reading…" : "Preview link"} onPress={preview} disabled={!link.trim() || !!loading} />
    </>}
    <Text style={s.secondary}>{review
      ? "Review the imported text and portions. Save only recipes you have permission to use."
      : "A name is enough. Type or paste the rest if you have it."}</Text>
    {field("name", "Recipe name", { placeholder: "Station chili" })}
    {field("servings", "Servings (optional)", { keyboardType: "number-pad", placeholder: "How many people?" })}
    {field("ingredients", "Ingredients (optional)", { multiline: true, placeholder: "One ingredient per line" })}
    {field("steps", "Steps (optional)", { multiline: true, placeholder: "One step per line" })}
    {!!message && <Text style={s.error} accessibilityRole="alert">{message}</Text>}
    <SheetButton primary label={original ? "Save changes" : "Save recipe"} disabled={!!loading} onPress={accept} />
    <SheetButton label="Cancel" onPress={onBack} />
  </>;
}

export function MyRecipes({ active, picks, onStart, hasVotes }: {
  active: Dish[];
  picks: string[];
  onStart: (dishes?: Dish[], picks?: string[]) => void;
  hasVotes: boolean;
}) {
  const { library, save, failure } = useRecipes();
  const [selected, setSelected] = useState(picks);
  const [editing, setEditing] = useState<PersonalRecipe | "new">();
  const [removing, setRemoving] = useState<RecipeChoice>();
  const [group, setGroup] = useState<Collection | "new">();
  const [title, setTitle] = useState("");
  const [replacing, setReplacing] = useState(false);
  const [error, setError] = useState("");
  if (!library) return <Text style={failure ? s.error : s.secondary}>{failure || "Opening…"}</Text>;
  const { recipes, collections } = library;
  const chosen = selectedRecipes(choicesFor(recipes, selected), true);
  const issue = failure || error;
  const control = (label: string, action: () => void, icon: keyof typeof Ionicons.glyphMap) =>
    <Pressable accessibilityLabel={label} accessibilityRole="button" onPress={action} style={styles.control}>
      <Ionicons name={icon} size={21} color={Colors.accent} />
    </Pressable>;
  const warning = !!issue && <Text accessibilityRole="alert" style={s.error}>{issue}</Text>;
  function toggle(id: string) {
    setError("");
    if (selected.includes(id)) setSelected(selected.filter(item => item !== id));
    else if (selected.length < MAX_CHOICES) setSelected([...selected, id]);
    else setError("Pick up to " + MAX_CHOICES + " recipes at a time.");
  }
  function refreshActive(id: string, next: RecipeChoice[]) {
    if (!picks.includes(id)) return;
    const ids = picks.filter(key => next.some(entry => recipeId(entry) === key));
    const cards = selectedRecipes(choicesFor(next, ids), true);
    const mixed = active.some(d => !picks.includes(d.id)) || ids.length < MIN_OWN_DECK;
    onStart(cards && recipeDeck(cards, mixed), ids);
  }
  function start(cards: Dish[], mix: boolean) {
    const deck = recipeDeck(cards, mix);
    if (deck) onStart(deck, cards.map(d => d.id));
    else setError("Choose fewer recipes or shorten their text to start.");
  }
  if (editing) return <>
    {warning}
    {editing !== "new" && picks.includes(editing.id) &&
      <Text style={s.secondary}>Saving restarts this deck and clears its votes.</Text>}
    <Editor original={editing === "new" ? undefined : editing} onBack={() => setEditing(undefined)}
      onSave={async entry => {
        const next = saveChoice(library, entry);
        if (!await save(next)) return;
        setEditing(undefined);
        if (editing === "new" && selected.length < MAX_CHOICES) toggle(entry.id);
        refreshActive(entry.id, next.recipes);
      }} />
  </>;
  if (removing) {
    const id = recipeId(removing);
    return <>
      <Text style={s.label}>Remove {recipeCard(removing)?.name}?</Text>
      <Text style={s.secondary}>This removes the saved recipe from this device and all its collections.
        {picks.includes(id) ? " This deck will restart." : ""}</Text>
      {warning}
      <SheetButton label="Remove recipe" onPress={async () => {
        const next = removeChoice(library, id);
        if (!await save(next)) return;
        setRemoving(undefined);
        setSelected(selected.filter(key => key !== id));
        refreshActive(id, next.recipes);
      }} />
      <SheetButton label="Cancel" onPress={() => setRemoving(undefined)} />
    </>;
  }
  if (group) {
    const others = collections.filter(c => c !== group);
    const name = title.trim();
    const usesPicks = group === "new" || replacing;
    const ids = usesPicks ? selected : group.ids;
    const names = choicesFor(recipes, ids).map(entry => entry && recipeCard(entry)?.name).filter(Boolean);
    const picksDiffer = group !== "new" && !!selected.length &&
      (selected.length !== group.ids.length || selected.some(id => !group.ids.includes(id)));
    return <>
      <Field label="Collection name" placeholder="Station favorites" value={title} maxLength={60}
        onChangeText={text => { setError(""); setTitle(text); }} />
      <Text style={s.secondary}>{usesPicks ? "Save" : "Keep"} {ids.length} {ids.length === 1 ? "recipe" : "recipes"} in this collection: {names.join(", ")}.</Text>
      {picksDiffer && <SheetButton
        label={replacing ? "Keep its current recipes" : `Replace with tonight’s picks (${selected.length})`}
        onPress={() => { setError(""); setReplacing(!replacing); }} />}
      <Text style={s.secondary}>Removing a collection keeps its recipes.</Text>
      {warning}
      <SheetButton primary label={group === "new" ? "Save collection" : "Update collection"} disabled={!name || !ids.length || (usesPicks && !chosen)}
        onPress={async () => {
          if (others.some(c => c.name.toLowerCase() === name.toLowerCase())) return setError("That name is taken.");
          if (await save(saveCollection(library, { name, ids }, group === "new" ? undefined : group))) setGroup(undefined);
        }} />
      {group !== "new" && <SheetButton label="Remove collection" onPress={async () => {
        if (await save({ recipes, collections: others })) setGroup(undefined);
      }} />}
      <SheetButton label="Cancel" onPress={() => { setGroup(undefined); setError(""); }} />
    </>;
  }
  return <>
    <Text style={s.secondary}>{recipes.length
      ? "Pick recipes to add to tonight’s deck. Your other saved recipes stay on this device."
      : "Add your own or tap View recipe on a card to save a favorite here. Saved on this device only."}</Text>
    <SheetButton label="Add a recipe" onPress={() => { setError(""); setEditing("new"); }} />
    {!!selected.length && <>
      {chosen?.some(d => d.notes) && <>
        <SheetButton primary label={"Add " + chosen.length + " to the ForkIt deck"} onPress={() => start(chosen, true)} />
        <Text style={s.secondary}>Your picks are shuffled in with ForkIt recipes, {mixedDeckSize(chosen)} cards in all.</Text>
      </>}
      {chosen && (chosen.length >= MIN_OWN_DECK
        ? <SheetButton primary={!chosen.some(d => d.notes)} label={"Swipe on only these " + chosen.length} onPress={() => start(chosen, false)} />
        : <Text style={s.secondary}>Pick {MIN_OWN_DECK} or more to swipe on only your picks.</Text>)}
      {!chosen && <Text style={s.error}>Choose fewer recipes or shorten their text to start.</Text>}
      <View style={styles.row}>
        <Pressable accessibilityRole="button" style={styles.action} onPress={() => { setGroup("new"); setTitle(""); }}>
          <Text style={s.link}>Make a collection</Text>
        </Pressable>
        <Pressable accessibilityRole="button" style={styles.action} onPress={() => { setError(""); setSelected([]); }}>
          <Text style={s.link}>Clear picks</Text>
        </Pressable>
      </View>
    </>}
    {active.length > 0 && <SheetButton label="All ForkIt recipes" onPress={() => onStart()} />}
    {hasVotes && (!!active.length || !!selected.length) &&
      <Text style={s.secondary}>Starting another deck clears tonight’s votes.</Text>}
    {warning}
    {!!collections.length && <Text style={s.label}>Collections</Text>}
    {collections.map(c => <View key={c.name} style={styles.row}>
      <Pressable style={styles.choice} accessibilityRole="button" accessibilityLabel={c.name + " (" + c.ids.length + ")"}
        onPress={() => { setError(""); setSelected(c.ids); }}>
        <Ionicons name="bookmarks-outline" size={22} color={Colors.accentGold} />
        <Text style={[s.label, styles.name]}>{c.name} ({c.ids.length})</Text>
      </Pressable>
      {control("Edit collection " + c.name, () => { setError(""); setGroup(c); setTitle(c.name); setReplacing(false); }, "create-outline")}
    </View>)}
    {!!recipes.length && <Text style={s.label}>Saved recipes</Text>}
    {recipes.map(entry => {
      const { name, id } = recipeCard(entry)!;
      const checked = selected.includes(id);
      return <View key={id} style={styles.row}>
        <Pressable accessibilityRole="checkbox" accessibilityLabel={name} accessibilityState={{ checked }}
          style={styles.choice} onPress={() => toggle(id)}>
          <Ionicons name={checked ? "checkmark-circle" : "ellipse-outline"} size={24}
            color={checked ? Colors.green : Colors.textSecondary} />
          <Text style={[s.label, styles.name]}>{name}</Text>
        </Pressable>
        {typeof entry !== "string" && control("Edit " + name, () => setEditing(entry), "create-outline")}
        {control("Remove " + name, () => setRemoving(entry), "trash-outline")}
      </View>;
    })}
  </>;
}

const styles = StyleSheet.create({
  multiline: { minHeight: 90, textAlignVertical: "top" },
  row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between" },
  action: { minHeight: 44, justifyContent: "center" },
  choice: { flexDirection: "row", alignItems: "center", flex: 1, gap: 8, minHeight: 48 },
  name: { flex: 1 },
  control: { width: 44, height: 48, alignItems: "center", justifyContent: "center" },
});
