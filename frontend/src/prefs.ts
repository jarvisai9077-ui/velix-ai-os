import { storage } from "@/src/utils/storage";
import { setColorScheme } from "@/src/theme";

export type ThemePref = "system" | "light" | "dark";
const KEY = "velix_theme";

export async function loadThemePref(): Promise<ThemePref> {
  const p = ((await storage.getItem(KEY, "system")) as ThemePref) || "system";
  setColorScheme(p === "system" ? null : p);
  return p;
}

export async function saveThemePref(p: ThemePref) {
  setColorScheme(p === "system" ? null : p);
  await storage.setItem(KEY, p);
}
