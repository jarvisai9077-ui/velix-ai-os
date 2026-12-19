// VELIX design tokens. Keys match the "color" block of /app/design_guidelines.json.
// Plain key = background, `on` partner = text/icon on top of it.

import { useMemo, useSyncExternalStore } from "react";
import { Appearance, StyleSheet, useColorScheme } from "react-native";

export type ColorScheme = "light" | "dark";

const light = {
  surface: "#EEF0EC",
  onSurface: "#111111",
  surfaceSecondary: "#FFFFFF",
  onSurfaceSecondary: "#111111",
  surfaceTertiary: "#E2E5E0",
  onSurfaceTertiary: "#111111",
  surfaceInverse: "#111111",
  onSurfaceInverse: "#FFFFFF",
  muted: "#737573",

  brand: "#111111",
  onBrand: "#FFFFFF",
  brandPrimary: "#111111",
  onBrandPrimary: "#FFFFFF",
  brandSecondary: "#333333",
  onBrandSecondary: "#FFFFFF",
  brandTertiary: "#E5E7E5",
  onBrandTertiary: "#111111",

  success: "#22C55E",
  onSuccess: "#FFFFFF",
  warning: "#EAB308",
  onWarning: "#FFFFFF",
  error: "#EF4444",
  onError: "#FFFFFF",
  info: "#8B5CF6",
  onInfo: "#FFFFFF",
  premium: "#3B82F6",
  onPremium: "#FFFFFF",
  lime: "#BEF264",
  onLime: "#1A2E05",

  // tinted pills (reference: "8 runs today", "Connected", "Connect", "Paused 2h ago")
  successTint: "#DCF3E2",
  onSuccessTint: "#15803D",
  errorTint: "#FBE3E3",
  onErrorTint: "#C02626",
  infoTint: "#E8E4FB",
  onInfoTint: "#5B3FD6",
  warningTint: "#FBF0CF",
  onWarningTint: "#8A5A00",
  premiumTint: "#E0EBFD",
  onPremiumTint: "#1D4ED8",

  navBar: "#F8F9F6",
  border: "#DCDEDC",
  borderStrong: "#B8BAB8",
  divider: "#E8EAE8",
};

export type ThemeColors = typeof light;

const dark: ThemeColors = {
  surface: "#121312",
  onSurface: "#EEEEEE",
  surfaceSecondary: "#1C1E1C",
  onSurfaceSecondary: "#EEEEEE",
  surfaceTertiary: "#262826",
  onSurfaceTertiary: "#EEEEEE",
  surfaceInverse: "#EEEEEE",
  onSurfaceInverse: "#111111",
  muted: "#8A8D8A",

  brand: "#EEEEEE",
  onBrand: "#111111",
  brandPrimary: "#EEEEEE",
  onBrandPrimary: "#111111",
  brandSecondary: "#CCCCCC",
  onBrandSecondary: "#111111",
  brandTertiary: "#2E302E",
  onBrandTertiary: "#EEEEEE",

  success: "#22C55E",
  onSuccess: "#FFFFFF",
  warning: "#F59E0B",
  onWarning: "#111111",
  error: "#EF4444",
  onError: "#FFFFFF",
  info: "#A78BFA",
  onInfo: "#111111",
  premium: "#60A5FA",
  onPremium: "#111111",
  lime: "#A3E635",
  onLime: "#1A2E05",

  successTint: "#16301F",
  onSuccessTint: "#4ADE80",
  errorTint: "#3A1C1C",
  onErrorTint: "#F87171",
  infoTint: "#29243F",
  onInfoTint: "#C4B5FD",
  warningTint: "#3A2F12",
  onWarningTint: "#FCD34D",
  premiumTint: "#1A2840",
  onPremiumTint: "#93C5FD",

  navBar: "#1C1E1C",
  border: "#333533",
  borderStrong: "#4A4D4A",
  divider: "#2A2C2A",
};

export const defaultScheme = "light" satisfies ColorScheme;

export const themes: { light: ThemeColors; dark?: ThemeColors } = { light, dark };

// In-app override (works on web too, where Appearance.setColorScheme is a no-op).
let override: ColorScheme | null = null;
let listeners: (() => void)[] = [];
const subscribe = (l: () => void) => {
  listeners.push(l);
  return () => { listeners = listeners.filter((x) => x !== l); };
};

export function setColorScheme(scheme: ColorScheme | null) {
  override = scheme;
  listeners.forEach((l) => l());
  try {
    Appearance.setColorScheme?.(scheme ?? "unspecified");
  } catch {}
}

export function useTheme(): { scheme: ColorScheme; colors: ThemeColors } {
  const device = useColorScheme();
  const ov = useSyncExternalStore(subscribe, () => override, () => override);
  const system = ov ?? device;
  const scheme: ColorScheme = (system === "light" || system === "dark") && themes[system] ? system : defaultScheme;
  return { scheme, colors: themes[scheme] ?? themes.light };
}

export function makeStyles<T extends StyleSheet.NamedStyles<T> | StyleSheet.NamedStyles<any>>(
  factory: (colors: ThemeColors) => T & StyleSheet.NamedStyles<any>,
): () => T {
  return function useStyles(): T {
    const { colors } = useTheme();
    return useMemo(() => StyleSheet.create(factory(colors)), [colors]);
  };
}

export const F = {
  thin: "Outfit-200",
  light: "Outfit-300",
  regular: "Outfit-400",
  medium: "Outfit-500",
  semibold: "Outfit-600",
};

export const S = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 };
export const R = { sm: 6, md: 12, lg: 16, pill: 999 };
