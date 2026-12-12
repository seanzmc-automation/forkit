import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useRef, useState } from "react";
import { readLibrary, type Library } from "./recipe-library";

const KEY = "forkit:recipes";

export async function loadRecipes() {
  return readLibrary(await AsyncStorage.getItem(KEY));
}

// Re-read before a write so an outdated sheet never silently replaces a
// newer library. Preserve the draft and the stored copy on any I/O error.
export function useRecipes() {
  const [library, setLibrary] = useState<Library>();
  const [failure, setFailure] = useState("");
  const writing = useRef(false);
  useEffect(() => {
    let live = true;
    loadRecipes().then(value => { if (live) setLibrary(value); })
      .catch(() => { if (live) setFailure("Can’t open My Recipes. Your saved data was left alone."); });
    return () => { live = false; };
  }, []);
  async function save(next: Library) {
    if (writing.current || !library) return false;
    writing.current = true;
    try {
      const raw = await AsyncStorage.getItem(KEY);
      if (JSON.stringify(readLibrary(raw)) !== JSON.stringify(library)) {
        setFailure("My Recipes changed. Reopen it to see the latest copy before saving.");
        return false;
      }
      // Keep a whole library comfortably below Android AsyncStorage 2’s
      // per-entry read limit, even for three-byte UTF-8 characters.
      const encoded = JSON.stringify(next);
      if (encoded.length > 500000 && encoded.length >= (raw?.length ?? 0)) {
        setFailure("My Recipes is full. Shorten or remove an entry before saving.");
        return false;
      }
      await AsyncStorage.setItem(KEY, encoded);
      setLibrary(next);
      setFailure("");
      return true;
    } catch {
      setFailure("Couldn’t save on this device. Check available storage and try again.");
      return false;
    } finally {
      writing.current = false;
    }
  }
  return { library, save, failure };
}
