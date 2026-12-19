import { QueryClientProvider } from "@tanstack/react-query";
import { useFonts } from "expo-font";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import { LogBox, StyleSheet, Text, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { KeyboardProvider } from "react-native-keyboard-controller";

import { onOffline } from "@/src/api";
import { ErrorBoundary } from "@/src/components/error-boundary";
import { loadThemePref } from "@/src/prefs";
import { queryClient } from "@/src/query-client";
import { F, useTheme } from "@/src/theme";
import { ToastProvider } from "@/src/toast";

LogBox.ignoreAllLogs(true);

function OfflineBanner() {
  const [off, setOff] = useState(false);
  const { colors } = useTheme();
  useEffect(() => onOffline(setOff), []);
  if (!off) return null;
  return (
    <View testID="offline-banner" style={[styles.banner, { backgroundColor: colors.warningTint }]}>
      <Text style={{ color: colors.onWarningTint, fontFamily: F.medium, fontSize: 12 }}>Offline · showing saved data</Text>
    </View>
  );
}

export default function RootLayout() {
  const { scheme, colors } = useTheme();
  const [loaded] = useFonts({
    "Outfit-200": require("../assets/fonts/Outfit-200.ttf"),
    "Outfit-300": require("../assets/fonts/Outfit-300.ttf"),
    "Outfit-400": require("../assets/fonts/Outfit-400.ttf"),
    "Outfit-500": require("../assets/fonts/Outfit-500.ttf"),
    "Outfit-600": require("../assets/fonts/Outfit-600.ttf"),
    Feather: require("@react-native-vector-icons/feather/fonts/Feather.ttf"),
  });
  useEffect(() => {
    loadThemePref();
  }, []);
  return (
    <GestureHandlerRootView style={[styles.root, { backgroundColor: colors.surface }]}>
      <ErrorBoundary>
        <QueryClientProvider client={queryClient}>
          <KeyboardProvider>
            <ToastProvider>
              <StatusBar style={scheme === "dark" ? "light" : "dark"} />
              {loaded && (
                <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.surface }, animation: "slide_from_right" }} />
              )}
              <OfflineBanner />
            </ToastProvider>
          </KeyboardProvider>
        </QueryClientProvider>
      </ErrorBoundary>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  banner: { position: "absolute", bottom: 0, left: 0, right: 0, alignItems: "center", paddingVertical: 6 },
});
