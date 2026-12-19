import Feather from "@react-native-vector-icons/feather";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import { PropsWithChildren, ReactNode } from "react";
import {
  ActivityIndicator, Modal, Pressable, ScrollView, StyleProp, StyleSheet, Text, TextInput, View, ViewStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";

import { useQ } from "@/src/api";
import { usesNativeTabs } from "@/src/navigation";
import { F, makeStyles, R, ThemeColors, useTheme } from "@/src/theme";
import { ToastView } from "@/src/toast";

export type IconName = React.ComponentProps<typeof Feather>["name"];
export type Tone = "success" | "error" | "info" | "lime" | "premium" | "warning" | "neutral";

export const AVATAR =
  "https://images.unsplash.com/photo-1789972449452-b5d1009f7794?crop=entropy&cs=srgb&fm=jpg&w=200&q=80";

export function tone(c: ThemeColors, t: Tone) {
  switch (t) {
    case "success": return { bg: c.successTint, fg: c.onSuccessTint };
    case "error": return { bg: c.errorTint, fg: c.onErrorTint };
    case "info": return { bg: c.infoTint, fg: c.onInfoTint };
    case "lime": return { bg: c.lime, fg: c.onLime };
    case "premium": return { bg: c.premium, fg: c.onPremium };
    case "warning": return { bg: c.warningTint, fg: c.onWarningTint };
    default: return { bg: c.surfaceTertiary, fg: c.onSurfaceTertiary };
  }
}

export const STATUS: Record<string, { label: string; tone: Tone }> = {
  idle: { label: "Idle", tone: "neutral" },
  planning: { label: "Planning", tone: "info" },
  running: { label: "Running", tone: "info" },
  in_progress: { label: "In progress", tone: "info" },
  waiting_approval: { label: "Waiting approval", tone: "warning" },
  completed: { label: "Completed", tone: "success" },
  failed: { label: "Failed", tone: "error" },
  paused: { label: "Paused", tone: "warning" },
  stopped: { label: "Stopped", tone: "neutral" },
  pending: { label: "Pending", tone: "neutral" },
  cancelled: { label: "Cancelled", tone: "neutral" },
  active: { label: "Active", tone: "success" },
  on_hold: { label: "On hold", tone: "warning" },
  connected: { label: "Connected", tone: "success" },
  approved: { label: "Approved", tone: "success" },
  rejected: { label: "Rejected", tone: "error" },
};

export function timeAgo(iso?: string | null) {
  if (!iso) return "";
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

export function useBottomSpace(inTabs = true) {
  const insets = useSafeAreaInsets();
  if (!inTabs) return insets.bottom + 24;
  return usesNativeTabs ? insets.bottom + 16 : insets.bottom + 100;
}

export function Pill({ label, t = "neutral", icon, testID }: { label: string; t?: Tone; icon?: IconName; testID?: string }) {
  const { colors } = useTheme();
  const s = useStyles();
  const c = tone(colors, t);
  return (
    <View testID={testID} style={[s.pill, { backgroundColor: c.bg }]}>
      {icon && <Feather name={icon} size={11} color={c.fg} />}
      <Text style={[s.pillText, { color: c.fg }]} numberOfLines={1}>{label}</Text>
    </View>
  );
}

export function StatusPill({ status, testID }: { status: string; testID?: string }) {
  const m = STATUS[status] ?? { label: status, tone: "neutral" as Tone };
  return <Pill label={m.label} t={m.tone} testID={testID} />;
}

type BtnVariant = "dark" | "light" | "lavender" | "success" | "danger" | "outline";
export function Btn({
  label, onPress, variant = "dark", icon, loading, disabled, small, testID, style,
}: {
  label: string; onPress?: () => void; variant?: BtnVariant; icon?: IconName; loading?: boolean; disabled?: boolean;
  small?: boolean; testID?: string; style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useTheme();
  const s = useStyles();
  const map: Record<BtnVariant, { bg: string; fg: string; border?: string }> = {
    dark: { bg: colors.brandPrimary, fg: colors.onBrandPrimary },
    light: { bg: colors.surfaceSecondary, fg: colors.onSurfaceSecondary, border: colors.border },
    lavender: { bg: colors.infoTint, fg: colors.onInfoTint },
    success: { bg: colors.successTint, fg: colors.onSuccessTint },
    danger: { bg: colors.errorTint, fg: colors.onErrorTint },
    outline: { bg: "transparent", fg: colors.onSurface, border: colors.borderStrong },
  };
  const v = map[variant];
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        s.btn, small && s.btnSmall,
        { backgroundColor: v.bg, borderColor: v.border ?? v.bg, opacity: disabled ? 0.45 : pressed ? 0.8 : 1, transform: [{ scale: pressed ? 0.98 : 1 }] },
        style,
      ]}
    >
      {loading ? <ActivityIndicator size="small" color={v.fg} /> : icon ? <Feather name={icon} size={small ? 13 : 15} color={v.fg} /> : null}
      <Text style={[s.btnText, small && s.btnTextSmall, { color: v.fg }]} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

export function RoundBtn({ icon, onPress, dark, testID, dot }: { icon: IconName; onPress?: () => void; dark?: boolean; testID?: string; dot?: boolean }) {
  const { colors } = useTheme();
  const s = useStyles();
  return (
    <Pressable testID={testID} onPress={onPress} hitSlop={4}
      style={({ pressed }) => [s.round, dark && { backgroundColor: colors.brandPrimary, borderColor: colors.brandPrimary }, pressed && { opacity: 0.75 }]}>
      <Feather name={icon} size={19} color={dark ? colors.onBrandPrimary : colors.onSurface} />
      {dot && <View style={s.dot} />}
    </Pressable>
  );
}

export function Card({ children, style, onPress, testID }: PropsWithChildren<{ style?: StyleProp<ViewStyle>; onPress?: () => void; testID?: string }>) {
  const s = useStyles();
  if (onPress)
    return (
      <Pressable testID={testID} onPress={onPress} style={({ pressed }) => [s.card, style, pressed && { opacity: 0.85, transform: [{ scale: 0.99 }] }]}>
        {children}
      </Pressable>
    );
  return <View testID={testID} style={[s.card, style]}>{children}</View>;
}

export function IconTile({ icon, size = 34 }: { icon: IconName; size?: number }) {
  const { colors } = useTheme();
  const s = useStyles();
  return (
    <View style={[s.tile, { width: size, height: size }]}>
      <Feather name={icon} size={size * 0.47} color={colors.onSurface} />
    </View>
  );
}

export function Section({ title, action, onAction, testID }: { title: string; action?: string; onAction?: () => void; testID?: string }) {
  const s = useStyles();
  return (
    <View style={s.section}>
      <Text style={s.sectionTitle}>{title}</Text>
      {action && (
        <Pressable testID={testID} onPress={onAction} hitSlop={10}>
          <Text style={s.sectionAction}>{action}</Text>
        </Pressable>
      )}
    </View>
  );
}

// Tab-bar header used on the 5 main tabs: logo/title + bell + avatar (reference image).
export function TopBar({ title, logo }: { title?: string; logo?: boolean }) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const s = useStyles();
  const { colors } = useTheme();
  const { data } = useQ<{ stats: any }>("/dashboard", 15000);
  return (
    <View style={[s.topbar, { paddingTop: insets.top + 8 }]}>
      {logo ? (
        <View style={s.logoRow} testID="velix-logo">
          <View style={s.logoMark}><Text style={[s.logoV, { color: colors.onBrandPrimary }]}>V</Text></View>
          <Text style={s.logoText}>Velix</Text>
        </View>
      ) : (
        <Text style={s.topTitle} numberOfLines={1}>{title}</Text>
      )}
      <View style={s.topRight}>
        <RoundBtn icon="bell" testID="header-notifications-button" onPress={() => router.push("/notifications")} dot={!!data?.stats?.unread} />
        <Pressable testID="header-settings-avatar" onPress={() => router.push("/settings")}>
          <Image source={{ uri: AVATAR }} style={s.avatar} contentFit="cover" />
        </Pressable>
      </View>
    </View>
  );
}

// Stack header for inner screens.
export function Header({ title, right }: { title: string; right?: ReactNode }) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const s = useStyles();
  return (
    <View style={[s.header, { paddingTop: insets.top + 8 }]}>
      <RoundBtn icon="arrow-left" testID="header-back-button" onPress={() => (router.canGoBack() ? router.back() : router.replace("/home"))} />
      <Text style={s.headerTitle} numberOfLines={1}>{title}</Text>
      <View style={s.headerRight}>{right}</View>
    </View>
  );
}

export function Field({
  label, value, onChangeText, placeholder, multiline, testID, keyboardType, secure,
}: {
  label?: string; value: string; onChangeText: (t: string) => void; placeholder?: string; multiline?: boolean; testID?: string;
  keyboardType?: "default" | "numeric" | "email-address"; secure?: boolean;
}) {
  const s = useStyles();
  const { colors } = useTheme();
  return (
    <View style={s.field}>
      {label && <Text style={s.label}>{label}</Text>}
      <TextInput
        testID={testID} value={value} onChangeText={onChangeText} placeholder={placeholder} placeholderTextColor={colors.muted}
        multiline={multiline} keyboardType={keyboardType} secureTextEntry={secure} autoCapitalize={secure ? "characters" : undefined}
        style={[s.input, multiline && s.inputMulti]}
      />
    </View>
  );
}

export function SearchBar({ value, onChangeText, placeholder, testID }: { value: string; onChangeText: (t: string) => void; placeholder: string; testID?: string }) {
  const s = useStyles();
  const { colors } = useTheme();
  return (
    <View style={s.search}>
      <Feather name="search" size={17} color={colors.muted} />
      <TextInput testID={testID} value={value} onChangeText={onChangeText} placeholder={placeholder} placeholderTextColor={colors.muted} style={s.searchInput} />
    </View>
  );
}

// Text category tabs (reference: "All Marketing Productivity Support ...").
export function TextTabs({ items, value, onChange, testIDPrefix }: { items: { key: string; label: string }[]; value: string; onChange: (k: string) => void; testIDPrefix: string }) {
  const s = useStyles();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.tabsRow} contentContainerStyle={s.tabsContent}>
      {items.map((i) => (
        <Pressable key={i.key} testID={`${testIDPrefix}-${i.key}`} onPress={() => onChange(i.key)} style={s.textTab}>
          <Text style={[s.textTabLabel, value === i.key && s.textTabActive]}>{i.label}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

// Selectable option pills for forms (single or multi), one horizontal row.
export function Options({ items, selected, onToggle, testIDPrefix }: { items: { key: string; label: string }[]; selected: string[]; onToggle: (k: string) => void; testIDPrefix: string }) {
  const s = useStyles();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.optRow}>
      {items.map((i) => {
        const on = selected.includes(i.key);
        return (
          <Pressable key={i.key} testID={`${testIDPrefix}-${i.key}`} onPress={() => onToggle(i.key)} style={[s.opt, on && s.optOn]}>
            <Text style={[s.optText, on && s.optTextOn]} numberOfLines={1}>{i.label}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

export function Empty({ icon, title, body, action, onAction, testID }: { icon: IconName; title: string; body?: string; action?: string; onAction?: () => void; testID?: string }) {
  const s = useStyles();
  return (
    <View style={s.empty} testID={testID}>
      <IconTile icon={icon} size={52} />
      <Text style={s.emptyTitle}>{title}</Text>
      {body && <Text style={s.emptyBody}>{body}</Text>}
      {action && <Btn label={action} onPress={onAction} small testID={testID ? `${testID}-action` : undefined} />}
    </View>
  );
}

export function Loading() {
  const { colors } = useTheme();
  return <ActivityIndicator style={{ marginTop: 48 }} color={colors.onSurface} />;
}

export function ErrorView({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return <Empty icon="alert-circle" title="Something went wrong" body={message} action={onRetry ? "Retry" : undefined} onAction={onRetry} testID="error-view" />;
}

export function Sheet({ visible, onClose, title, children }: PropsWithChildren<{ visible: boolean; onClose: () => void; title: string }>) {
  const s = useStyles();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView behavior="padding" style={s.modalRoot}>
      <Pressable style={s.backdrop} onPress={onClose} testID="sheet-backdrop" />
      <View style={[s.sheet, { paddingBottom: insets.bottom + 16 }]}>
        <View style={s.grabber} />
        <View style={s.sheetHead}>
          <Text style={s.sheetTitle}>{title}</Text>
          <RoundBtn icon="x" onPress={onClose} testID="sheet-close-button" />
        </View>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 12, paddingBottom: 8 }}>{children}</ScrollView>
      </View>
      </KeyboardAvoidingView>
      <ToastView top />
    </Modal>
  );
}

export function MD({ text, style }: { text: string; style?: any }) {
  const t = useText();
  return (
    <View style={{ gap: 4 }}>
      {text.split("\n").map((line, i) => {
        const h = /^#{1,4}\s+/.test(line);
        const clean = line.replace(/^#{1,4}\s+/, "").replace(/^\s*[-*]\s+/, "• ");
        const parts = clean.split("**");
        return (
          <Text key={i} style={[h ? t.h3 : t.body, style]} selectable>
            {parts.map((p, j) => (j % 2 ? <Text key={j} style={{ fontFamily: F.semibold }}>{p}</Text> : p))}
          </Text>
        );
      })}
    </View>
  );
}

export function Row({ children, style }: PropsWithChildren<{ style?: StyleProp<ViewStyle> }>) {
  return <View style={[{ flexDirection: "row", alignItems: "center", gap: 8 }, style]}>{children}</View>;
}

export const useText = makeStyles((c) => ({
  h1: { fontFamily: F.light, fontSize: 32, color: c.onSurface, letterSpacing: -0.5 },
  h2: { fontFamily: F.regular, fontSize: 20, color: c.onSurface },
  h3: { fontFamily: F.medium, fontSize: 16, color: c.onSurface },
  body: { fontFamily: F.regular, fontSize: 14, color: c.onSurface, lineHeight: 20 },
  small: { fontFamily: F.regular, fontSize: 12, color: c.muted, lineHeight: 17 },
  muted: { fontFamily: F.regular, fontSize: 14, color: c.muted, lineHeight: 20 },
  label: { fontFamily: F.medium, fontSize: 13, color: c.muted },
  mono: { fontFamily: F.regular, fontSize: 12, color: c.onSurfaceTertiary },
}));

const useStyles = makeStyles((c) => ({
  pill: { flexDirection: "row", alignItems: "center", gap: 4, alignSelf: "flex-start", maxWidth: "100%", borderRadius: R.pill, paddingHorizontal: 9, paddingVertical: 3 },
  pillText: { fontFamily: F.medium, fontSize: 11, flexShrink: 1 },
  btn: { height: 44, borderRadius: R.pill, paddingHorizontal: 18, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, borderWidth: 1 },
  btnSmall: { height: 36, paddingHorizontal: 14 },
  btnText: { fontFamily: F.medium, fontSize: 14 },
  btnTextSmall: { fontSize: 13 },
  round: { width: 44, height: 44, borderRadius: 22, backgroundColor: c.surfaceSecondary, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: c.border },
  dot: { position: "absolute", top: 10, right: 11, width: 8, height: 8, borderRadius: 4, backgroundColor: c.error, borderWidth: 1.5, borderColor: c.surfaceSecondary },
  card: { backgroundColor: c.surfaceSecondary, borderRadius: R.lg, padding: 16, borderWidth: 1, borderColor: c.border },
  tile: { borderRadius: 10, backgroundColor: c.surface, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: c.border },
  section: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 24, marginBottom: 12 },
  sectionTitle: { fontFamily: F.regular, fontSize: 18, color: c.onSurface },
  sectionAction: { fontFamily: F.medium, fontSize: 13, color: c.onSurface },
  topbar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 20, paddingBottom: 8, backgroundColor: c.surface },
  logoRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  logoMark: { width: 22, height: 22, borderRadius: 6, backgroundColor: c.brandPrimary, alignItems: "center", justifyContent: "center" },
  logoV: { fontFamily: F.semibold, fontSize: 14 },
  logoText: { fontFamily: F.medium, fontSize: 19, color: c.onSurface },
  topTitle: { fontFamily: F.regular, fontSize: 18, color: c.onSurface, flex: 1 },
  topRight: { flexDirection: "row", alignItems: "center", gap: 10 },
  avatar: { width: 44, height: 44, borderRadius: 12, backgroundColor: c.surfaceTertiary },
  header: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingBottom: 10, backgroundColor: c.surface },
  headerTitle: { flex: 1, fontFamily: F.regular, fontSize: 19, color: c.onSurface },
  headerRight: { flexDirection: "row", gap: 8 },
  field: { gap: 6 },
  label: { fontFamily: F.medium, fontSize: 13, color: c.muted },
  input: { minHeight: 48, borderRadius: R.md, backgroundColor: c.surfaceSecondary, borderWidth: 1, borderColor: c.border, paddingHorizontal: 14, fontFamily: F.regular, fontSize: 15, color: c.onSurface },
  inputMulti: { minHeight: 96, paddingTop: 12, textAlignVertical: "top" },
  search: { height: 48, borderRadius: R.pill, backgroundColor: c.surfaceSecondary, borderWidth: 1, borderColor: c.border, flexDirection: "row", alignItems: "center", paddingHorizontal: 16, gap: 10 },
  searchInput: { flex: 1, fontFamily: F.regular, fontSize: 14, color: c.onSurface, height: 48 },
  tabsRow: { flexGrow: 0, height: 48 },
  tabsContent: { alignItems: "center", gap: 20, paddingHorizontal: 20 },
  textTab: { height: 40, justifyContent: "center", flexShrink: 0 },
  textTabLabel: { fontFamily: F.regular, fontSize: 16, color: c.muted },
  textTabActive: { color: c.onSurface },
  optRow: { gap: 8, paddingVertical: 2 },
  opt: { height: 36, flexShrink: 0, paddingHorizontal: 14, borderRadius: R.pill, borderWidth: 1, borderColor: c.border, backgroundColor: c.surfaceSecondary, justifyContent: "center" },
  optOn: { backgroundColor: c.brandPrimary, borderColor: c.brandPrimary },
  optText: { fontFamily: F.regular, fontSize: 13, color: c.onSurface },
  optTextOn: { color: c.onBrandPrimary },
  empty: { alignItems: "center", gap: 10, paddingVertical: 40, paddingHorizontal: 24 },
  emptyTitle: { fontFamily: F.medium, fontSize: 16, color: c.onSurface, textAlign: "center" },
  emptyBody: { fontFamily: F.regular, fontSize: 13, color: c.muted, textAlign: "center", lineHeight: 19, marginBottom: 6 },
  modalRoot: { flex: 1, justifyContent: "flex-end" },
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.35)" },
  sheet: { maxHeight: "88%", backgroundColor: c.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 20, paddingTop: 8 },
  grabber: { alignSelf: "center", width: 40, height: 4, borderRadius: 2, backgroundColor: c.borderStrong, marginBottom: 8 },
  sheetHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 12 },
  sheetTitle: { fontFamily: F.regular, fontSize: 20, color: c.onSurface, flex: 1 },
}));
