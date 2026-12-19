import { useMemo, useState } from "react";
import { FlatList, Text, View } from "react-native";

import { useQ } from "@/src/api";
import { makeStyles, useTheme } from "@/src/theme";
import { Card, Empty, ErrorView, Header, Loading, Pill, TextTabs, timeAgo, useBottomSpace, useText } from "@/src/ui";

export default function Activity() {
  const s = useStyles();
  const t = useText();
  const { colors } = useTheme();
  const bottom = useBottomSpace(false);
  const { data, isLoading, error, refetch, isRefetching } = useQ<any[]>("/activity");
  const [k, setK] = useState("all");
  const kinds = useMemo(() => ["all", ...Array.from(new Set((data ?? []).map((a) => a.kind)))], [data]);
  const list = (data ?? []).filter((a) => k === "all" || a.kind === k);
  return (
    <View style={s.root}>
      <Header title="Activity History" />
      <TextTabs testIDPrefix="activity-kind" value={k} onChange={setK} items={kinds.map((x) => ({ key: x, label: x === "all" ? "All" : x.charAt(0).toUpperCase() + x.slice(1) }))} />
      {isLoading ? <Loading /> : error ? <ErrorView message={(error as Error).message} onRetry={refetch} /> : (
        <FlatList
          data={list}
          keyExtractor={(a) => a.id}
          refreshing={isRefetching}
          onRefresh={refetch}
          contentContainerStyle={[s.content, { paddingBottom: bottom }]}
          ListEmptyComponent={<Empty icon="clock" title="No activity yet" testID="activity-empty" />}
          renderItem={({ item }) => (
            <Card style={s.row} testID={`activity-${item.id}`}>
              <View style={[s.dot, { backgroundColor: colors.onSurface }]} />
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={t.body}>{item.message}</Text>
                <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}><Pill label={item.kind} t="neutral" /><Text style={t.small}>{new Date(item.created_at).toLocaleString()} · {timeAgo(item.created_at)}</Text></View>
              </View>
            </Card>
          )}
        />
      )}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  content: { paddingHorizontal: 20, gap: 8, maxWidth: 800, width: "100%", alignSelf: "center" },
  row: { flexDirection: "row", gap: 12, padding: 12 },
  dot: { width: 6, height: 6, borderRadius: 3, marginTop: 7 },
}));
