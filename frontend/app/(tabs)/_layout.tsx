import Feather from "@react-native-vector-icons/feather";
import type { BottomTabBarProps } from "@react-navigation/bottom-tabs";
import { Tabs, useRouter } from "expo-router";
import { NativeTabs } from "expo-router/unstable-native-tabs";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import Animated, { LinearTransition } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { usesNativeTabs } from "@/src/navigation";
import { F, useTheme } from "@/src/theme";
import type { IconName } from "@/src/ui";

const TABS: { name: string; label: string; icon: IconName; sf: string }[] = [
  { name: "home", label: "Home", icon: "home", sf: "house.fill" },
  { name: "agents", label: "Agent", icon: "cpu", sf: "cpu" },
  { name: "tasks", label: "Tasks", icon: "check-square", sf: "checklist" },
  { name: "apps", label: "Apis", icon: "share-2", sf: "point.3.connected.trianglepath.dotted" },
  { name: "more", label: "More", icon: "grid", sf: "square.grid.2x2" },
];

function PillBar({ state }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { colors } = useTheme();
  return (
    <View pointerEvents="box-none" style={[styles.wrap, { bottom: insets.bottom + 12 }]}>
      <View style={[styles.bar, { backgroundColor: colors.navBar, borderColor: colors.border }]}>
        {state.routes.map((route, i) => {
          const t = TABS.find((x) => x.name === route.name);
          if (!t) return null;
          const focused = state.index === i;
          return (
            <Animated.View key={route.key} layout={LinearTransition.duration(220)}>
              <Pressable
                testID={`tab-${t.name}`}
                accessibilityRole="tab"
                accessibilityState={{ selected: focused }}
                onPress={() => {
                  if (!focused) router.navigate(`/${route.name}` as any);
                }}
                style={[styles.item, focused && { backgroundColor: colors.brandPrimary, paddingHorizontal: 18 }]}
              >
                <Feather name={t.icon} size={18} color={focused ? colors.onBrandPrimary : colors.onSurface} />
                {focused && <Text style={[styles.label, { color: colors.onBrandPrimary }]}>{t.label.toUpperCase()}</Text>}
              </Pressable>
            </Animated.View>
          );
        })}
      </View>
    </View>
  );
}

export default function TabsLayout() {
  if (usesNativeTabs) {
    return (
      <NativeTabs>
        {TABS.map((t) => (
          <NativeTabs.Trigger key={t.name} name={t.name}>
            <NativeTabs.Trigger.Icon sf={t.sf as any} />
            <NativeTabs.Trigger.Label>{t.label}</NativeTabs.Trigger.Label>
          </NativeTabs.Trigger>
        ))}
      </NativeTabs>
    );
  }
  return (
    <Tabs
      tabBar={(p) => <PillBar {...p} />}
      screenOptions={{ headerShown: false, tabBarStyle: { position: "absolute", ...(Platform.OS === "web" ? { height: 64 } : {}) }, tabBarItemStyle: { alignSelf: "center" } }}
    >
      {TABS.map((t) => (
        <Tabs.Screen key={t.name} name={t.name} options={{ title: t.label }} />
      ))}
    </Tabs>
  );
}

const styles = StyleSheet.create({
  wrap: { position: "absolute", left: 0, right: 0, alignItems: "center" },
  bar: {
    flexDirection: "row", alignItems: "center", gap: 4, padding: 6, borderRadius: 999, borderWidth: 1,
    shadowColor: "#000", shadowOpacity: 0.08, shadowRadius: 16, shadowOffset: { width: 0, height: 6 }, elevation: 6,
  },
  item: { height: 48, minWidth: 48, borderRadius: 999, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingHorizontal: 12 },
  label: { fontFamily: F.medium, fontSize: 12, letterSpacing: 0.6 },
});
