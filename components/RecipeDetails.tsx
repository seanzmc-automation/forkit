import React, { useState } from "react";
import { Platform, Pressable, Share, StyleSheet, View } from "react-native";
import { Text, useTabletLayout } from "@/components/Reading";
import Ionicons from "@expo/vector-icons/Ionicons";
import * as Haptics from "expo-haptics";
import Colors from "@/constants/colors";
import type { Dish } from "@/lib/food-data";
import { recipeFor, recipeLine, shoppingListText } from "@/lib/recipes";
import { openAppUpdate } from "@/lib/use-app-update";
import { saveChoice } from "@/lib/recipe-library";
import { useRecipes } from "@/lib/use-recipes";
import { SheetButton, sheetStyles } from "./SwipeSheet";

const MIN_SERVINGS = 1;
function Bookmark({ id }: { id: string }) {
  const { library, save, failure } = useRecipes();
  const saved = library?.recipes.includes(id);
  return <>
    <SheetButton label={saved ? "Saved in My Recipes" : "Save to My Recipes"} disabled={!library || saved}
      onPress={() => { if (library) void save(saveChoice(library, id)); }} />
    {!!failure && <Text style={sheetStyles.error} accessibilityRole="alert">{failure}</Text>}
  </>;
}

// The matched recipe: ingredients (tap to tick off while shopping or cooking)
// and the method. The serving stepper rescales the ingredients; ticks and the
// chosen servings live only on this screen.
export function RecipeDetails({ dish }: { dish: Dish }) {
  const tablet = useTabletLayout();
  const [checked, setChecked] = useState<Set<string>>(() => new Set());
  const baseServings = Number.parseInt(dish.servings ?? "", 10) || undefined;
  const [servings, setServings] = useState(baseServings);
  const [copy, setCopy] = useState("");
  const recipe = recipeFor(dish);
  const max = Math.max(baseServings ?? 0, dish.notes ? 99 : 12);
  if (!recipe) {
    if (dish.mode === "cook-in" && !dish.notes) {
      return (
        <View style={styles.card}>
          <Text style={styles.heading}>This recipe is newer than your app</Text>
          <Text style={styles.stepsNote}>
            Update ForkIt to change servings, tick off ingredients and share a shopping list.
          </Text>
          <SheetButton primary label="Update ForkIt" onPress={openAppUpdate} />
        </View>
      );
    }
    return null;
  }
  const factor = baseServings && servings ? servings / baseServings : 1;

  const changeServings = (by: number) => {
    if (!servings) return;
    const next = Math.min(max, Math.max(MIN_SERVINGS, servings + by));
    if (next === servings) return;
    Haptics.selectionAsync();
    setCopy("");
    setServings(next);
  };

  const toggle = (key: string) => {
    Haptics.selectionAsync();
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const share = async () => {
    const message = shoppingListText(dish.name, recipe, servings, factor);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    try {
      if (Platform.OS !== "web") await Share.share({ message, title: `Shopping list: ${dish.name}` });
      else if (navigator.share) await navigator.share({ text: message });
      else {
        await navigator.clipboard.writeText(message);
        setCopy("Shopping list copied.");
      }
    } catch (error) {
      if (!(error instanceof Error && error.name === "AbortError")) setCopy(message);
    }
  };
  if (!recipe.ingredients.length && !recipe.steps.length)
    return <Text style={styles.ingredientTextBase}>This meal was added by name. No ingredients or steps were added.</Text>;

  return (
    <View style={styles.wrap}>
      {!dish.notes && <Bookmark id={dish.id} />}
      {!recipe.ingredients.length ? <Text style={styles.stepsNote}>No ingredients were added.</Text> :
      <View style={styles.card}>
        <View style={styles.headingRow}>
          <Text style={styles.heading} numberOfLines={1} adjustsFontSizeToFit>Ingredients</Text>
          {!!servings && (
            <View style={styles.stepper}>
              <StepperButton
                icon="remove"
                label="Fewer servings"
                disabled={servings <= MIN_SERVINGS}
                onPress={() => changeServings(-1)}
              />
              <Text style={styles.headingNote} accessibilityLiveRegion="polite">
                Serves {servings}
              </Text>
              <StepperButton
                icon="add"
                label="More servings"
                disabled={servings >= max}
                onPress={() => changeServings(1)}
              />
            </View>
          )}
        </View>
        {recipe.personal && factor !== 1 &&
          <Text style={styles.stepsNote}>Only simple measures change. Check lines marked with the original amount.</Text>}
        {recipe.ingredients.map((group, g) => (
          <View key={g} style={styles.group}>
            {!!group.title && <Text style={styles.groupTitle}>{group.title}</Text>}
            {group.items.map((item, i) => {
              const key = `${g}-${i}`;
              const done = checked.has(key);
              return (
                <Pressable
                  key={key}
                  onPress={() => toggle(key)}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: done }}
                  style={[styles.ingredientRow, tablet && styles.tabletRow]}
                >
                  <Ionicons
                    name={done ? "checkmark-circle" : "ellipse-outline"}
                    size={tablet ? 25 : 20}
                    color={done ? Colors.green : Colors.textSecondary}
                  />
                  <Text style={[styles.ingredientText, done && styles.ingredientDone]}>{recipeLine(recipe, item, factor)}</Text>
                </Pressable>
              );
            })}
          </View>
        ))}
        <Pressable
          onPress={share}
          accessibilityLabel="Share shopping list"
          accessibilityRole="button"
          style={({ pressed }) => [styles.shareBtn, { opacity: pressed ? 0.8 : 1 }]}
        >
          <Ionicons name="share-outline" size={18} color={Colors.accent} />
          <Text style={styles.shareText}>Share shopping list</Text>
        </Pressable>
        {!!copy && <Text selectable accessibilityLiveRegion="polite" style={styles.stepsNote}>{copy}</Text>}
      </View>}

      {!recipe.steps.length ? <Text style={styles.stepsNote}>No steps were added.</Text> :
      <View style={styles.card}>
        <Text style={styles.heading}>Steps</Text>
        {factor !== 1 && (
          <Text style={styles.stepsNote}>
            Amounts and times in the steps are for {baseServings} servings. With more food,
            cook in batches so the pan isn’t crowded.
          </Text>
        )}
        {recipe.steps.map((step, i) => (
          <View key={i} style={styles.stepRow}>
            <View style={styles.stepNumber}>
              <Text style={styles.stepNumberText}>{i + 1}</Text>
            </View>
            <Text style={styles.stepText}>{step}</Text>
          </View>
        ))}
        {!!recipe.tip && (
          <View style={styles.tip}>
            <Ionicons name="bulb-outline" size={16} color={Colors.accentGold} />
            <Text style={styles.tipText}>{recipe.tip}</Text>
          </View>
        )}
      </View>}
    </View>
  );
}

function StepperButton({
  icon,
  label,
  disabled,
  onPress,
}: {
  icon: "add" | "remove";
  label: string;
  disabled: boolean;
  onPress: () => void;
}) {
  const tablet = useTabletLayout();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      hitSlop={8}
      style={({ pressed }) => [styles.stepperBtn, tablet && styles.tabletStepper, { opacity: disabled ? 0.35 : pressed ? 0.7 : 1 }]}
    >
      <Ionicons name={icon} size={tablet ? 23 : 18} color={Colors.accentGold} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: 16,
  },
  card: {
    gap: 12,
    backgroundColor: Colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 16,
  },
  ingredientTextBase: { fontSize: 16, color: Colors.text, fontFamily: "Poppins_400Regular" },
  tabletRow: { minHeight: 44, alignItems: "center" },
  tabletStepper: { width: 44, height: 44, borderRadius: 22 },
  headingRow: {
    flexWrap: "wrap",
    gap: 8,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  heading: {
    fontSize: 16,
    fontFamily: "Poppins_600SemiBold",
    color: Colors.text,
  },
  stepper: {
    flexWrap: "wrap",
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  stepperBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: "rgba(255,179,71,0.12)",
    alignItems: "center",
    justifyContent: "center",
  },
  stepsNote: {
    fontSize: 13,
    fontFamily: "Poppins_400Regular",
    color: Colors.textSecondary,
    lineHeight: 20,
  },
  headingNote: {
    fontSize: 13,
    fontFamily: "Poppins_500Medium",
    color: Colors.accentGold,
  },
  group: {
    gap: 6,
  },
  groupTitle: {
    fontSize: 13,
    fontFamily: "Poppins_600SemiBold",
    color: Colors.accent,
  },
  ingredientRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    paddingVertical: 2,
  },
  ingredientText: {
    flex: 1,
    fontSize: 14,
    fontFamily: "Poppins_400Regular",
    color: Colors.text,
    lineHeight: 20,
  },
  ingredientDone: {
    color: Colors.textSecondary,
    textDecorationLine: "line-through",
  },
  shareBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surfaceElevated,
  },
  shareText: {
    flexShrink: 1,
    fontSize: 15,
    fontFamily: "Poppins_600SemiBold",
    color: Colors.text,
  },
  stepRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
  },
  stepNumber: {
    minWidth: 26,
    minHeight: 26,
    paddingHorizontal: 4,
    borderRadius: 18,
    backgroundColor: "rgba(255,107,53,0.12)",
    alignItems: "center",
    justifyContent: "center",
  },
  stepNumberText: {
    fontSize: 13,
    fontFamily: "Poppins_700Bold",
    color: Colors.accent,
  },
  stepText: {
    flex: 1,
    fontSize: 14,
    fontFamily: "Poppins_400Regular",
    color: Colors.text,
    lineHeight: 22,
  },
  tip: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    backgroundColor: "rgba(255,179,71,0.08)",
    borderRadius: 12,
    padding: 12,
  },
  tipText: {
    flex: 1,
    fontSize: 13,
    fontFamily: "Poppins_400Regular",
    color: Colors.textSecondary,
    lineHeight: 20,
  },
});
