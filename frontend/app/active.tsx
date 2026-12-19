import { useRouter } from "expo-router";
import { useState } from "react";
import { RefreshControl, ScrollView, Text, View } from "react-native";

import { useQ } from "@/src/api";
import { makeStyles, useTheme } from "@/src/theme";
import { Card, Empty, ErrorView, Header, Loading, StatusPill, TextTabs, timeAgo, useBottomSpace, useText } from "@/src/ui";

const ACTIVE = ["planning", "running", "waiting_approval", "paused"];

export default function Active() {
  const s = useStyles();
  const t = useText();
  const router = useRouter();
  const { colors } = useTheme();
  const bottom = useBottomSpace(false);
  const [f, setF] = useState("active");
  const { data, isLoading, error, refetch, isRefetching } = useQ<any[]>("/runs", 4000);
  const list = (data ?? []).filter((r) => f === "all" || (f === "active" ? ACTIVE.includes(r.status) : r.status === f));
  return (
    <View style={s.root}>
      <Header title="Active Agents" />
      <TextTabs testIDPrefix="active-filter" value={f} onChange={setF} items={[
        { key: "active", label: "Active" }, { key: "completed", label: "Completed" }, { key: "failed", label: "Failed" },
        { key: "stopped", label: "Stopped" }, { key: "all", label: "All" }]} />
      {isLoading ? <Loading /> : error ? <ErrorView message={(error as Error).message} onRetry={refetch} /> : (
        <ScrollView contentContainerStyle={[s.content, { paddingBottom: bottom }]} refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} tintColor={colors.onSurface} />}>
          {list.length === 0 ? <Empty icon="activity" title="Nothing here" body="Runs appear here as soon as an agent, team or workflow starts working." testID="active-empty" /> : list.map((r) => {
            const pct = r.progress?.total ? (r.progress.done / r.progress.total) * 100 : 0;
            return (
              <Card key={r.id} style={{ gap: 8 }} onPress={() => router.push(`/run/${r.id}`)} testID={`active-run-${r.id}`}>
                <View style={s.row}><Text style={[t.h3, { flex: 1 }]} numberOfLines={2}>{r.title}</Text><StatusPill status={r.status} /></View>
                <Text style={t.small}>{r.executor}{r.current_agent ? ` · ${r.current_agent}` : ""} · step {r.step}</Text>
                <View style={s.track}><View style={[s.fill, { width: `${pct}%` }]} /></View>
                <Text style={t.small}>Started {timeAgo(r.started_at || r.created_at)}{r.completed_at ? ` · ended ${timeAgo(r.completed_at)}` : ""}{Object.keys(r.tool_usage ?? {}).length ? ` · ${Object.values(r.tool_usage).reduce((a: number, b: any) => a + b, 0)} tool calls` : ""}</Text>
                {r.error && <Text style={[t.small, { color: colors.onErrorTint }]} numberOfLines={2}>{r.error}</Text>}
              </Card>
            );
          })}
        </ScrollView>
      )}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  content: { paddingHorizontal: 20, paddingTop: 4, gap: 10, maxWidth: 800, width: "100%", alignSelf: "center" },
  row: { flexDirection: "row", gap: 10, alignItems: "flex-start" },
  track: { height: 5, borderRadius: 3, backgroundColor: c.surfaceTertiary, overflow: "hidden" },
  fill: { height: 5, backgroundColor: c.brandPrimary },
}));
