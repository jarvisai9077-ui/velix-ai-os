import Feather from "@react-native-vector-icons/feather";
import { useMemo, useState } from "react";
import { RefreshControl, ScrollView, Text, useWindowDimensions, View } from "react-native";

import { post, useM, useQ } from "@/src/api";
import { F, makeStyles, useTheme } from "@/src/theme";
import { useToast } from "@/src/toast";
import {
  Btn, Card, Empty, ErrorView, Field, IconTile, Loading, Pill, SearchBar, Sheet, StatusPill, TextTabs, TopBar, timeAgo, useBottomSpace, useText,
} from "@/src/ui";

export default function Apps() {
  const s = useStyles();
  const t = useText();
  const toast = useToast();
  const { colors } = useTheme();
  const bottom = useBottomSpace();
  const { width } = useWindowDimensions();
  const cols = width > 700 ? 3 : 2;
  const cardW = (Math.min(width, 1000) - 40 - 12 * (cols - 1)) / cols;
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("All");
  const [open, setOpen] = useState<any>(null);
  const [unlock, setUnlock] = useState(false);
  const [key, setKey] = useState("");
  const { data, isLoading, error, refetch, isRefetching } = useQ<any[]>("/integrations");
  const logs = useQ<any[]>(open ? `/integrations/${open.key}/logs` : null);
  const unlockM = useM((k: string) => post("/workspace/unlock", { owner_key: k }));
  const toggle = useM((v: { key: string; enabled: boolean }) => post(`/integrations/${v.key}/toggle`, { enabled: v.enabled }));
  const cats = useMemo(() => ["All", ...Array.from(new Set((data ?? []).map((i) => i.category)))], [data]);
  const list = (data ?? []).filter((i) => (cat === "All" || i.category === cat) && (i.name + i.description).toLowerCase().includes(q.toLowerCase()));

  const onPress = (i: any) => {
    if (i.status === "locked") return setUnlock(true);
    if (i.status === "step2") return toast.show(`${i.name} arrives in Step 2. It is not connected yet.`);
    setOpen(i);
  };

  const action = (i: any) => {
    switch (i.status) {
      case "connected": return <Btn small variant="success" icon="check-circle" label="Connected" onPress={() => onPress(i)} testID={`integration-status-${i.key}`} />;
      case "locked": return <Btn small variant="lavender" icon="lock" label="Unlock" onPress={() => onPress(i)} testID={`integration-unlock-${i.key}`} />;
      case "disabled": return <Btn small variant="lavender" label="Connect" onPress={() => onPress(i)} testID={`integration-connect-${i.key}`} />;
      case "error": return <Btn small variant="danger" icon="alert-triangle" label="Error" onPress={() => onPress(i)} testID={`integration-error-${i.key}`} />;
      case "step2": return <Btn small variant="lavender" label="Step 2" disabled testID={`integration-step2-${i.key}`} />;
      default: return <Btn small variant="lavender" label="Not connected" disabled testID={`integration-na-${i.key}`} />;
    }
  };

  return (
    <View style={s.root}>
      <TopBar title="Connect your tools" />
      <View style={s.pad}><SearchBar testID="integrations-search-input" value={q} onChangeText={setQ} placeholder="Search APIs, apps or categories" /></View>
      <TextTabs testIDPrefix="integrations-category" value={cat} onChange={setCat} items={cats.map((c) => ({ key: c, label: c }))} />
      {isLoading ? <Loading /> : error ? <ErrorView message={(error as Error).message} onRetry={refetch} /> : (
        <ScrollView contentContainerStyle={[s.grid, { paddingBottom: bottom }]} refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} tintColor={colors.onSurface} />}>
          {list.length === 0 && <View style={{ width: "100%" }}><Empty icon="search" title="No integrations found" /></View>}
          {list.map((i) => (
            <Card key={i.key} style={[s.card, { width: cardW }]} onPress={() => onPress(i)} testID={`integration-card-${i.key}`}>
              <View style={s.top}>
                <IconTile icon={i.icon} size={30} />
                <Pill label={i.category} t="neutral" />
              </View>
              <Text style={s.name} numberOfLines={1}>{i.name}</Text>
              <Text style={t.small} numberOfLines={2}>{i.description}</Text>
              {action(i)}
            </Card>
          ))}
        </ScrollView>
      )}

      <Sheet visible={unlock} onClose={() => setUnlock(false)} title="Unlock your integrations">
        <Text style={t.muted}>
          Gmail, Calendar and Notion are linked to the owner’s accounts. Enter the owner key once on this device so only you can let agents use them.
          This is not a login: your workspace stays private and no account is created.
        </Text>
        <Field label="Owner key" value={key} onChangeText={setKey} placeholder="VELIX-XXXXXXXX" testID="owner-key-input" secure />
        <Btn label="Unlock" icon="unlock" loading={unlockM.isPending} testID="owner-key-submit"
          onPress={() => unlockM.mutate(key, { onSuccess: () => { toast.show("Integrations unlocked", "success"); setUnlock(false); setKey(""); }, onError: (e) => toast.show(e.message, "error") })} />
      </Sheet>

      <Sheet visible={!!open} onClose={() => setOpen(null)} title={open?.name ?? ""}>
        {open && (
          <>
            <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
              <StatusPill status={open.status} />
              {open.account && <Text style={t.small} testID="integration-account">{open.account}</Text>}
            </View>
            {open.error && <Text style={[t.small, { color: colors.onErrorTint }]}>{open.error}</Text>}
            <Text style={t.muted}>{open.description}</Text>
            <Text style={t.label}>Available actions</Text>
            <View style={s.wrap}>{open.actions.map((a: string) => <Pill key={a} label={a} t="info" />)}</View>
            {open.key !== "ai_models" && (
              <>
                <Text style={t.label}>Recent execution logs</Text>
                {(logs.data ?? []).length === 0 ? <Text style={t.small}>No calls yet.</Text> : logs.data!.slice(0, 15).map((l) => (
                  <View key={l.id} style={s.logRow}>
                    <Feather name={l.ok ? "check" : "x"} size={13} color={l.ok ? colors.onSuccessTint : colors.onErrorTint} />
                    <Text style={[t.small, { flex: 1 }]} numberOfLines={1}>{l.action} · {l.ok ? "ok" : l.message}</Text>
                    <Text style={t.small}>{timeAgo(l.created_at)}</Text>
                  </View>
                ))}
                {open.status === "connected" ? (
                  <Btn variant="danger" label="Disconnect from agents" icon="slash" loading={toggle.isPending} testID="integration-disconnect-button"
                    onPress={() => toggle.mutate({ key: open.key, enabled: false }, { onSuccess: () => { toast.show(`${open.name} disconnected from agents`); setOpen(null); }, onError: (e) => toast.show(e.message, "error") })} />
                ) : open.status === "disabled" ? (
                  <Btn label="Connect to agents" icon="link" loading={toggle.isPending} testID="integration-enable-button"
                    onPress={() => toggle.mutate({ key: open.key, enabled: true }, { onSuccess: () => { toast.show(`${open.name} connected`, "success"); setOpen(null); }, onError: (e) => toast.show(e.message, "error") })} />
                ) : null}
                <Text style={t.small}>Account access itself is managed in Emergent. Sending emails, creating events and writing pages always ask for your approval.</Text>
              </>
            )}
          </>
        )}
      </Sheet>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  pad: { paddingHorizontal: 20, paddingTop: 8 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 12, paddingHorizontal: 20, paddingTop: 4, maxWidth: 1000, width: "100%", alignSelf: "center" },
  card: { gap: 8, padding: 14, minHeight: 180 },
  top: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 10 },
  name: { fontFamily: F.regular, fontSize: 16, color: c.onSurface },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  logRow: { flexDirection: "row", alignItems: "center", gap: 8 },
}));
