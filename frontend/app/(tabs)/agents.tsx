import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { RefreshControl, ScrollView, Text, useWindowDimensions, View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";

import { post, useM, useQ } from "@/src/api";
import { F, makeStyles, useTheme } from "@/src/theme";
import { useToast } from "@/src/toast";
import {
  Btn, Card, Empty, ErrorView, IconTile, Loading, Pill, SearchBar, Sheet, StatusPill, TextTabs, TopBar, useBottomSpace, useText,
} from "@/src/ui";

const INTEG: Record<string, string> = { gmail: "Gmail", googlecalendar: "Calendar", notion: "Notion" };
const badgeTone = (b: string) => (b === "Popular" ? "error" : b === "New" ? "lime" : "premium");

export default function Agents() {
  const params = useLocalSearchParams<{ view?: string }>();
  const [view, setView] = useState(params.view === "mine" ? "mine" : "market");
  useEffect(() => { if (params.view) setView(params.view === "mine" ? "mine" : "market"); }, [params.view]);
  const s = useStyles();
  return (
    <View style={s.root}>
      <TopBar title="Explore AI Agents" />
      <TextTabs testIDPrefix="agents-view" value={view} onChange={setView} items={[{ key: "market", label: "Marketplace" }, { key: "mine", label: "My Agents" }]} />
      {view === "market" ? <Market /> : <Mine />}
    </View>
  );
}

function useCols() {
  const { width } = useWindowDimensions();
  const cols = width > 700 ? 3 : 2;
  return (Math.min(width, 1000) - 40 - 12 * (cols - 1)) / cols;
}

function Market() {
  const s = useStyles();
  const t = useText();
  const toast = useToast();
  const router = useRouter();
  const { colors } = useTheme();
  const bottom = useBottomSpace();
  const cardW = useCols();
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("All");
  const [open, setOpen] = useState<any>(null);
  const { data, isLoading, error, refetch, isRefetching } = useQ<any[]>("/marketplace");
  const meta = useQ<any>("/meta");
  const install = useM((id: string) => post(`/marketplace/${id}/install`));
  const list = useMemo(() => (data ?? []).filter((a) => (cat === "All" || a.category === cat) &&
    (a.name + a.description + a.capabilities.join(" ")).toLowerCase().includes(q.toLowerCase())), [data, q, cat]);

  const doInstall = (a: any) => install.mutate(a.id, {
    onSuccess: () => { toast.show(`${a.name} installed`, "success"); setOpen(null); },
    onError: (e) => toast.show(e.message, "error"),
  });

  return (
    <>
      <View style={s.pad}><SearchBar testID="marketplace-search-input" value={q} onChangeText={setQ} placeholder="Search agents: email, content, support" /></View>
      <TextTabs testIDPrefix="marketplace-category" value={cat} onChange={setCat}
        items={["All", ...(meta.data?.categories ?? [])].map((c) => ({ key: c, label: c }))} />
      {isLoading ? <Loading /> : error ? <ErrorView message={(error as Error).message} onRetry={refetch} /> : (
        <ScrollView contentContainerStyle={[s.grid, { paddingBottom: bottom }]} refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} tintColor={colors.onSurface} />}>
          {list.length === 0 && <View style={{ width: "100%" }}><Empty icon="search" title="No agents found" body="Try another search or category." testID="marketplace-empty" /></View>}
          {list.map((a, i) => (
            <Animated.View key={a.id} entering={FadeInDown.delay(i * 30).duration(280)} style={{ width: cardW }}>
              <Card style={s.mCard} onPress={() => setOpen(a)} testID={`marketplace-card-${a.id}`}>
                <View style={s.mTop}>
                  <IconTile icon={a.icon} size={30} />
                  {a.badge && <Pill label={a.badge} t={badgeTone(a.badge) as any} />}
                </View>
                <Text style={s.mName} numberOfLines={1}>{a.name}</Text>
                <Text style={t.small} numberOfLines={2}>{a.description}</Text>
                {a.installed_agent_id ? (
                  <Btn small variant="success" icon="check-circle" label="Installed" onPress={() => router.push(`/agent/${a.installed_agent_id}`)} testID={`marketplace-open-${a.id}`} />
                ) : (
                  <Btn small variant="light" label="Install Now" loading={install.isPending && install.variables === a.id} onPress={() => doInstall(a)} testID={`marketplace-install-${a.id}`} />
                )}
              </Card>
            </Animated.View>
          ))}
        </ScrollView>
      )}
      <Sheet visible={!!open} onClose={() => setOpen(null)} title={open?.name ?? ""}>
        {open && (
          <>
            <Text style={t.muted}>{open.description}</Text>
            <Text style={t.label}>Category</Text>
            <Text style={t.body}>{open.category}</Text>
            <Text style={t.label}>Capabilities</Text>
            <View style={s.wrapRow}>{open.capabilities.map((c: string) => <Pill key={c} label={c} t="info" />)}</View>
            <Text style={t.label}>Required integrations</Text>
            <View style={s.wrapRow}>{open.integrations.length ? open.integrations.map((c: string) => <Pill key={c} label={INTEG[c] ?? c} t="neutral" />) : <Text style={t.small}>None, works with AI reasoning only</Text>}</View>
            <Text style={t.label}>Permissions</Text>
            <View style={s.wrapRow}>{open.permissions.length ? open.permissions.map((p: string) => <Pill key={p} label={meta.data?.permissions?.[p] ?? p} t="warning" />) : <Text style={t.small}>No special permissions</Text>}</View>
            <Text style={t.label}>Instructions</Text>
            <Text style={t.small}>{open.instructions}</Text>
            {open.installed_agent_id ? (
              <Btn label="Open & run agent" icon="play" onPress={() => { setOpen(null); router.push(`/agent/${open.installed_agent_id}`); }} testID="marketplace-sheet-open" />
            ) : (
              <Btn label="Install Now" icon="download" loading={install.isPending} onPress={() => doInstall(open)} testID="marketplace-sheet-install" />
            )}
          </>
        )}
      </Sheet>
    </>
  );
}

function Mine() {
  const s = useStyles();
  const t = useText();
  const router = useRouter();
  const { colors } = useTheme();
  const bottom = useBottomSpace();
  const { data, isLoading, error, refetch, isRefetching } = useQ<any[]>("/agents");
  const runs = useQ<any[]>("/runs?active=true", 5000);
  const busy = new Set((runs.data ?? []).map((r) => r.agent_id));
  return (
    <ScrollView contentContainerStyle={[s.list, { paddingBottom: bottom }]} refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} tintColor={colors.onSurface} />}>
      <View style={{ flexDirection: "row", gap: 10 }}>
        <Btn label="Create Agent" icon="plus" onPress={() => router.push("/builder")} testID="my-agents-create-button" style={{ flex: 1 }} />
        <Btn label="Teams" icon="users" variant="light" onPress={() => router.push("/teams")} testID="my-agents-teams-button" style={{ flex: 1 }} />
      </View>
      {isLoading ? <Loading /> : error ? <ErrorView message={(error as Error).message} onRetry={refetch} /> : (data ?? []).length === 0 ? (
        <Empty icon="cpu" title="No agents in your workspace" body="Install from the marketplace or create your own." testID="my-agents-empty" />
      ) : data!.map((a) => (
        <Card key={a.id} style={s.row} onPress={() => router.push(`/agent/${a.id}`)} testID={`my-agent-${a.id}`}>
          <IconTile icon={a.icon || "cpu"} size={40} />
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={t.h3} numberOfLines={1}>{a.name}</Text>
            <Text style={t.small} numberOfLines={1}>{a.role || a.description || "Custom agent"}</Text>
          </View>
          <StatusPill status={busy.has(a.id) ? "running" : "idle"} />
        </Card>
      ))}
    </ScrollView>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  pad: { paddingHorizontal: 20, paddingTop: 8 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 12, paddingHorizontal: 20, paddingTop: 4, maxWidth: 1000, alignSelf: "center", width: "100%" },
  mCard: { gap: 8, padding: 14, minHeight: 190 },
  mTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 10 },
  mName: { fontFamily: F.regular, fontSize: 15, color: c.onSurface },
  wrapRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  list: { paddingHorizontal: 20, paddingTop: 8, gap: 10, maxWidth: 1000, alignSelf: "center", width: "100%" },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
}));
